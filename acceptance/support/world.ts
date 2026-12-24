import { World, setWorldConstructor, setDefaultTimeout, type IWorldOptions } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { LocalTokenRequest } from 'jwt-tenant-auth/local-issuer';
import { IDEMPOTENCY_KEY_TABLE_SQL } from 'service-surfaces-host';
import { advanceClock, resetClock } from './clock.ts';
import { createDatabase, ROLES, type TestDatabase } from './cluster.ts';
import { baseTables, ServicePlan, startService, type RunningService } from './service.ts';
import { decodeId, newWireId } from './ids.ts';
import { countedFetch, startTestIssuer, type TestIssuer, type TrustedIssuer } from './issuer.ts';
import { graphql, type GraphqlCall, type HttpResponse } from './http.ts';
import { callOver, SURFACE_LABELS, type CallOptions, type Outcome, type Surface } from './surfaces.ts';
import { showOutcome } from './surface-outcomes.ts';

setDefaultTimeout(60_000);

/** The surfaces the case files name. Native gRPC is Connect's, on the service's HTTP/2 port. */
export const SURFACES = SURFACE_LABELS;
export type SurfaceLabel = Surface;

/** The https name the local issuer goes by when the service runs in production, where plain http can't be listed. */
export const HTTPS_ISSUER = 'https://issuer.notes.example.test/';

export interface TokenOptions extends Partial<Omit<LocalTokenRequest, 'tenants' | 'userId'>> {
  /** Household letters (or wire IDs) to role names. Default: household A with every declared role. */
  tenants?: Record<string, unknown>;
  /** Household letter or wire ID. */
  defaultTenant?: string;
  /** User name (or wire ID). Default U. */
  user?: string;
  issuer?: TestIssuer;
}

export class FrameworkWorld extends World {
  plan = new ServicePlan();
  private database: TestDatabase | undefined;
  private running: RunningService | undefined;
  /** What starting the service rejected with, for steps about startup. */
  startError: unknown;
  started = false;
  issuers = new Map<string, TestIssuer>();
  households = new Map<string, string>();
  users = new Map<string, string>();
  response: HttpResponse | undefined;
  responses: HttpResponse[] = [];
  private lastCall: { outcome: Outcome; response: HttpResponse | undefined } | undefined;
  outcomes: Outcome[] = [];
  /**
   * What the last call made with callOver came back with, on whichever surface, while it is still the
   * last thing sent: a request made another way since (gql, a step setting `response`) hides it.
   */
  get outcome(): Outcome | undefined {
    return this.lastCall && this.lastCall.response === this.response ? this.lastCall.outcome : undefined;
  }
  token: string | undefined;
  /** Why the scenario will end skipped, when a step could check only part of what it says. */
  unbuiltReason: string | undefined;
  /** Things to undo after the scenario. */
  cleanups: (() => Promise<void> | void)[] = [];
  /** Free-form per-scenario data shared between steps. */
  data: Record<string, any> = {};

  constructor(options: IWorldOptions) {
    super(options);
  }

  /** The time the service and the issuers see. */
  now = (): number => Date.now();

  advanceClock(ms: number): void {
    if (!this.data.clockMoved) this.cleanups.push(resetClock);
    this.data.clockMoved = true;
    advanceClock(ms);
  }

  household(letter: string): string {
    if (/^[0-9a-hjkmnp-tv-z]{26}$/.test(letter)) return letter;
    let id = this.households.get(letter);
    if (id === undefined) {
      id = newWireId();
      this.households.set(letter, id);
    }
    return id;
  }

  householdUuid(letter: string): string {
    return uuidOf(this.household(letter));
  }

  userUuid(name: string): string {
    return uuidOf(this.user(name));
  }

  user(name: string): string {
    if (/^[0-9a-hjkmnp-tv-z]{26}$/.test(name)) return name;
    let id = this.users.get(name);
    if (id === undefined) {
      id = newWireId();
      this.users.set(name, id);
    }
    return id;
  }

  async db(): Promise<TestDatabase> {
    if (!this.database) {
      this.database = await createDatabase();
      const db = this.database;
      this.cleanups.push(() => db.drop());
      // As the packages' contracts ask of a service's database: no login may make temporary tables.
      await db.asSuperuser(`REVOKE TEMPORARY ON DATABASE ${db.name} FROM PUBLIC`);
    }
    return this.database;
  }

  async issuer(name = 'local'): Promise<TestIssuer> {
    let issuer = this.issuers.get(name);
    if (!issuer) {
      issuer = await startTestIssuer();
      this.issuers.set(name, issuer);
      const i = issuer;
      this.cleanups.push(() => i.close());
    }
    return issuer;
  }

  /** Creates the tables (once). */
  async prepareDatabase(): Promise<TestDatabase> {
    const db = await this.db();
    if (!this.data.tablesMade) {
      this.data.tablesMade = true;
      // The service refuses to start without the key table, so every database gets it, as a service's migration would.
      const keyTable = `${IDEMPOTENCY_KEY_TABLE_SQL}\nGRANT SELECT, INSERT, UPDATE ON idempotency_key TO "${this.plan.login}";`;
      await db.migrate(`${this.plan.tables ?? baseTables(this.plan.login)}
${keyTable}`);
      for (const sql of this.plan.superuserSql) await db.asSuperuser(sql);
    }
    return db;
  }

  /** Starts the service from the plan; records the refusal instead of throwing. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const db = await this.prepareDatabase();
    let defaults: TrustedIssuer[] = [];
    if (!this.plan.trustedIssuers) {
      const local = await this.issuer();
      if (this.tokenIssuerName()) {
        // Only the transport is stood in for: the keys and signatures are the local issuer's own.
        const keysUrl = `${HTTPS_ISSUER}.well-known/jwks.json`;
        defaults = [{ issuer: HTTPS_ISSUER, keysUrl, claims: local.trustedIssuer.claims }];
        const inner = this.plan.tokenFetch ?? countedFetch;
        this.plan.tokenFetch = (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          return url === keysUrl ? inner(local.keysUrl, init) : inner(input, init);
        };
      } else {
        defaults = [local.trustedIssuer];
      }
    }
    try {
      const { service, settings } = await this.plan.build(db.url(this.plan.login), defaults);
      if (this.plan.contractError) this.log(`No Connect contract for this schema, so Connect is off: ${this.plan.contractError}`);
      this.running = await startService(service, settings, this.plan.tokenFetch);
      const r = this.running;
      this.cleanups.push(() => r.close());
    } catch (error) {
      this.startError = error;
    }
  }

  /** The running service, started if need be. Fails the step if it refused to start. */
  async service(): Promise<RunningService> {
    await this.start();
    if (!this.running) {
      const e = this.startError as Error | undefined;
      throw new Error(`The test service refused to start: ${e?.stack ?? String(e)}`);
    }
    return this.running;
  }

  /** The `iss` tokens must carry when the local issuer stands behind an https name, else undefined. */
  tokenIssuerName(): string | undefined {
    return !this.plan.trustedIssuers && this.plan.mode !== 'development' && this.plan.mode !== 'test' ? HTTPS_ISSUER : undefined;
  }

  /** A token from a local issuer for this service's audience. */
  async tokenFor(options: TokenOptions = {}): Promise<string> {
    const issuer = options.issuer ?? (await this.issuer());
    const tenants: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(options.tenants ?? { A: this.plan.roles })) tenants[this.household(k)] = v as string[];
    const httpsName = this.tokenIssuerName();
    const iss = httpsName && !options.issuer ? { iss: httpsName } : {};
    const request: LocalTokenRequest = {
      audience: options.audience ?? this.plan.audience,
      userId: this.user(options.user ?? 'U'),
      tenants,
      scopes: options.scopes ?? [`${this.plan.serviceName}:read`, `${this.plan.serviceName}:write`],
      ...(options.defaultTenant !== undefined ? { defaultTenant: this.household(options.defaultTenant) } : {}),
      ...(options.expiresIn !== undefined ? { expiresIn: options.expiresIn } : {}),
      claims: { ...iss, ...(options.claims ?? {}) },
    };
    return issuer.issueToken(request);
  }

  /** Claim name in the local issuer's namespace. */
  async claim(name: 'user_id' | 'tenants' | 'default_tenant'): Promise<string> {
    return `${(await this.issuer()).namespace}${name}`;
  }

  async gql(call: GraphqlCall): Promise<HttpResponse> {
    const service = await this.service();
    await this.baseline();
    const response = await graphql(service.url, call);
    this.lastCall = undefined;
    this.response = response;
    this.responses.push(response);
    return response;
  }

  /**
   * Calls an operation over a surface as a real client of it would (support/surfaces.ts), as the
   * default caller unless `options.token` says otherwise (null: no token). Sets `outcome`, and
   * `response` when the surface's client exposes the HTTP answer.
   */
  async callOver(surface: Surface, operation: string, args: Record<string, unknown> = {}, options: Partial<CallOptions> = {}): Promise<Outcome> {
    const service = await this.service();
    await this.baseline();
    const token = options.token === undefined ? (this.token ?? (await this.tokenFor())) : options.token;
    const outcome = await callOver(surface, { url: service.url, http2Url: service.http2Url, plan: this.plan }, operation, args, { ...options, token });
    this.outcomes.push(outcome);
    this.log(`${surface} ${operation}(${JSON.stringify(args).slice(0, 200)}) -> ${showOutcome(outcome)}`);
    this.response = outcome.response;
    if (outcome.response) this.responses.push(outcome.response);
    this.lastCall = { outcome, response: this.response };
    return outcome;
  }

  /** Records an outcome read from a request sent by hand (a raw request a step wrote), as the last call. */
  recordOutcome(outcome: Outcome): Outcome {
    this.outcomes.push(outcome);
    this.log(`${outcome.surface} (sent by hand) -> ${showOutcome(outcome)}`);
    this.response = outcome.response;
    this.lastCall = { outcome, response: this.response };
    return outcome;
  }

  lastOutcome(): Outcome {
    assert.ok(this.outcome, 'no call was made');
    return this.outcome;
  }

  /** Counts notes before the scenario's first call, for "no note was added". */
  async baseline(): Promise<void> {
    if (this.data.notesBefore !== undefined) return;
    try {
      this.data.notesBefore = await this.countIn('notes');
    } catch {
      this.data.notesBefore = null;
    }
  }

  /** Marks where the scenario's action starts, for "the operation never runs". */
  markCalls(): void {
    this.data.callMark = this.plan.calls.length;
  }

  /** Calls as the default caller (a token for household A) unless a token is given. */
  async gqlAs(query: string, options: Omit<GraphqlCall, 'query'> = {}): Promise<HttpResponse> {
    const token = options.token ?? this.token ?? (await this.tokenFor());
    return this.gql({ ...options, query, token });
  }

  /** Rows of a table as the superuser, who skips row-level security. */
  async rows(sqlText: string): Promise<any[]> {
    const db = await this.prepareDatabase();
    return [...(await db.su.unsafe(sqlText))];
  }

  async countIn(table: string, household?: string): Promise<number> {
    const where = household ? ` where tenant_id = '${this.householdUuid(household)}'` : '';
    const [row] = await this.rows(`select count(*)::int as n from ${table}${where}`);
    return row.n;
  }

  callsOf(operation: string): number {
    return this.plan.calls.filter((c) => c.operation === operation).length;
  }

  lastResponse(): HttpResponse {
    assert.ok(this.response, 'no request was made');
    return this.response;
  }

  describe(response: HttpResponse = this.lastResponse()): string {
    return `HTTP ${response.status} ${response.text.slice(0, 600)}`;
  }

  /** Marks the step skipped because it needs a surface or feature not built yet. */
  notBuilt(what: string): 'skipped' {
    this.log(`Skipped: needs ${what}, which is not built yet.`);
    return 'skipped';
  }
}

export const SERVICE_LOGIN = ROLES.service;

export function uuidOf(wire: string): string {
  const uuid = decodeId(wire);
  if (!uuid) throw new Error(`not a wire-form ID: ${wire}`);
  return uuid;
}

setWorldConstructor(FrameworkWorld);
