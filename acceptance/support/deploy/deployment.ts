// One service of a scenario's, its owner's computer and accounts, and the setup run on them.
//
// The accounts are the package's own fakes. What decides whether a caller gets in is real: the membership stub's
// code as the setup installed it in the fake tenant, and the framework's own service, started here with exactly
// the settings the setup gave Cloud Run, on the database the setup prepared. The service on the owner's disk is
// one of the suite's own test services (support/service.ts), described to the setup by the real host.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { settingsFromEnvironment } from 'service-surfaces-host';
import { clusterPort, ROLES } from '../cluster.ts';
import { baseTables, ServicePlan, startService, type RunningService } from '../service.ts';
import type { FrameworkWorld } from '../world.ts';
import { loopbackOnly } from './loopback-only.ts';
import { snapshot } from './snapshot.ts';
import { assertStubIsToldAsConfigured } from './stub-values.ts';

/** The owner's chat app comes back here after a sign-in. */
export const CHAT_CALLBACK = 'https://chat.example.com/callback';
export const TENANT = 'tenant.example.auth0.com';
export const READ_SECRET = 'roles/secretmanager.secretAccessor';

export interface Run {
  code: number;
  out: string;
  err: string;
}

/** What a sign-in or a token request came to. */
export interface Held {
  accessToken?: string;
  refreshToken?: string;
  /** Why there is no token. */
  refused?: string;
}

/** Who the running service took a caller to be, or how it refused. */
export interface Answer {
  status: number;
  roles?: string[];
  userId?: string;
  text: string;
}

const own = (relative: string): string => pathToFileURL(path.join(import.meta.dirname, relative)).href;
const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

export class Deployment {
  /** The package's FakeWorld. */
  readonly w: any;
  readonly plan: ServicePlan;
  /** What the package's fakes call the owner and the wire IDs in the config. */
  readonly names: { OWNER: string; SECOND: string; IDS: { user: string; household: string; script: string }; GOOGLE_CLIENT: { id: string; secret: string } };
  /** Everything any run printed, in order. */
  readonly printed: string[] = [];
  readonly runs: Run[] = [];
  /** The Management API tokens Auth0 gave the setup, and the ones the setup called that API with. */
  readonly management = { given: [] as string[], used: [] as string[] };
  /** Each spend cap the setup asked Google for, as it sent it: the fake fills in some of what it then shows. */
  readonly capsSent: { path: string; body: any }[] = [];
  readonly #key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly #cleanups: FrameworkWorld['cleanups'];
  #running: RunningService | undefined;

  private constructor(w: any, plan: ServicePlan, names: Deployment['names'], cleanups: FrameworkWorld['cleanups']) {
    this.w = w;
    this.plan = plan;
    this.names = names;
    this.#cleanups = cleanups;
  }

  /** `beside` is a service of the same owner's, in the same three accounts. */
  static async make(world: FrameworkWorld, plan: ServicePlan, beside?: Deployment): Promise<Deployment> {
    const { commit, load } = snapshot();
    if (world.data.tried === undefined) {
      world.data.tried = [];
      world.cleanups.push(loopbackOnly(world.data.tried));
    }
    world.log(`service-deployment-setup at commit ${commit}`);
    const { FakeWorld, tempRoot, OWNER, SECOND, IDS, GOOGLE_CLIENT } = await load('test/support/fake-world.ts');
    // Outside any git working tree, as the setup wants its state folder.
    const root: string = tempRoot('acceptance');
    world.cleanups.push(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
    const w = await FakeWorld.make(root);
    world.cleanups.push(() => w.drop());
    const d = new Deployment(w, plan, { OWNER, SECOND, IDS, GOOGLE_CLIENT }, world.cleanups);
    if (beside) {
      for (const account of ['auth0', 'google', 'neon']) w[account] = beside.w[account];
      fs.copyFileSync(path.join(beside.w.folder, 'keys.json'), path.join(w.folder, 'keys.json'));
    } else {
      d.#addSigningKey();
    }
    d.#watchAuth0();
    d.#watchBudgets();
    plan.serviceName = w.name;
    plan.registeredDocuments = { whoami: '{ whoami { handlerRoles } }' };
    // In production, as a hosted service is. Connect would only add a generated contract to each scenario.
    plan.mode = undefined;
    plan.surfaces = { connect: false };
    // Nothing of this computer's own environment, where a real credential could be. No Docker is on this PATH.
    const { SYSTEMROOT, SystemRoot, WINDIR, windir, TEMP, TMP } = process.env;
    const system = SYSTEMROOT ?? SystemRoot;
    w.environment = {
      ...Object.fromEntries(['AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'GOOGLE_OAUTH_ACCESS_TOKEN', 'NEON_API_KEY', 'GOOGLE_SIGN_IN_CLIENT_SECRET'].map((n) => [n, w.environment[n]])),
      PATH: path.dirname(process.execPath), ...(system ? { SYSTEMROOT: system } : {}), ...((WINDIR ?? windir) ? { WINDIR: WINDIR ?? windir } : {}),
      ...(TEMP ? { TEMP } : {}), ...(TMP ? { TMP } : {}),
    };
    await d.writeService();
    return d;
  }

  get serviceFolder(): string {
    return path.join(this.w.folder, 'service');
  }
  get configFile(): string {
    return path.join(this.w.folder, 'config.yaml');
  }

  /** The service's files, as its author has them: the schema, a start file, the migrations and its installed packages. */
  async writeService(note = ''): Promise<void> {
    const { service } = await this.plan.build('postgres://nobody@127.0.0.1/none', []);
    const { handlers: _, ...definition } = service;
    const folder = this.serviceFolder;
    const write = (file: string, text: string): void => {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), text);
    };
    write('package.json', JSON.stringify({
      name: 'acceptance-service', version: '1.0.0', type: 'module', exports: { '.': './index.js' }, files: ['index.js', 'start.js', 'migrations'],
      scripts: { start: 'node start.js' }, dependencies: { 'service-surfaces-host': '1.0.0' },
    }));
    // Describing a service never looks at its handlers. The ones the running service has are the plan's.
    write('index.js', `// ${note}\nexport const service = ${JSON.stringify({ ...definition, handlers: {} }, null, 2)};\n`);
    write('start.js', `import { settingsFromEnvironment, startService } from 'service-surfaces-host';\nimport { service } from './index.js';\nawait startService(service, settingsFromEnvironment(process.env));\n`);
    // The real host, in place of the fakes' stand-in, which would describe any service the same way.
    const guard = `import { loopbackOnly } from ${JSON.stringify(own('loopback-only.ts'))};\nloopbackOnly();\n`;
    write('node_modules/service-surfaces-host/index.js', `${guard}export * from ${JSON.stringify(import.meta.resolve('service-surfaces-host'))};\n`);
    const check = 'node_modules/jwt-tenant-auth/index.js';
    const before = fs.readFileSync(path.join(folder, check), 'utf8');
    if (!before.includes('loopbackOnly')) write(check, `${guard}${before}`);
    // The tables a service's author makes, without the grants, which are the setup's to make.
    fs.rmSync(path.join(folder, 'migrations'), { recursive: true, force: true });
    write('migrations/0001_tables.sql', (this.plan.tables ?? baseTables('nobody')).replace(/^GRANT .*;$/gm, ''));
  }

  #watchAuth0(): void {
    const { auth0 } = this.w;
    const real = auth0.fetch.bind(auth0);
    auth0.fetch = async (url: URL, method: string, headers: Headers, body: any): Promise<Response> => {
      if (url.pathname.startsWith('/api/v2/')) this.management.used.push((headers.get('authorization') ?? '').replace(/^Bearer /, ''));
      const response: Response = await real(url, method, headers, body);
      if (url.pathname !== '/oauth/token' || response.status !== 200 || body.audience !== `https://${TENANT}/api/v2/`) return response;
      // The fake signs the same few claims each time and so gives the same token each time. Auth0 never does.
      const answer: any = await response.json();
      answer.access_token += crypto.randomBytes(12).toString('hex');
      auth0.tokens.push(answer.access_token);
      this.management.given.push(answer.access_token);
      return Response.json(answer);
    };
  }

  #watchBudgets(): void {
    const { google } = this.w;
    const real = google.fetch.bind(google);
    google.fetch = (url: URL, method: string, headers: Headers, body: any): Promise<Response> => {
      if (url.host === 'billingbudgets.googleapis.com' && method !== 'GET') this.capsSent.push({ path: `${method} ${url.pathname}`, body: structuredClone(body) });
      return real(url, method, headers, body);
    };
  }

  /** Runs SQL in the service's database, as the cluster's superuser unless a login is given. */
  async sql<T>(work: (sql: postgres.Sql) => Promise<T>, login: { username: string; password: string } = { username: ROLES.superuser, password: ROLES.superuser }): Promise<T> {
    const sql = postgres({ host: '127.0.0.1', port: clusterPort(), database: this.w.database.name, max: 1, onnotice: () => {}, ...login });
    try {
      return await work(sql);
    } finally {
      await sql.end();
    }
  }

  /** Everything in the three accounts and in the database, to compare two moments. */
  async everything(): Promise<unknown> {
    const { auth0, google } = this.w;
    const database = await this.sql((sql) => Promise.all([
      sql`select n.nspname, c.relname, c.relkind, c.relowner, c.relacl::text, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') order by 1, 2`,
      sql`select r.rolname, r.rolpassword, r.rolsuper, r.rolbypassrls, s.setconfig::text from pg_authid r left join pg_db_role_setting s on s.setrole = r.oid
          where r.rolname like ${`${this.w.name}%`} order by 1`,
      sql`select nspname, nspacl::text from pg_namespace where nspname !~ '^pg_' order by 1`,
    ]).then((rows) => rows.map((r) => r.map((row) => ({ ...row })))));
    return { accounts: JSON.parse(this.w.snapshot()), actionSecrets: [...auth0.actionSecrets], roles: [...google.roles], images: google.registry.changes.length, database };
  }

  /** Changes keys of the config, by their dotted names; undefined takes one out. */
  configure(change: Record<string, unknown>): void {
    const config = JSON.parse(fs.readFileSync(this.configFile, 'utf8'));
    for (const [name, value] of Object.entries(change)) {
      const [section, key] = name.split('.') as [string, string];
      (config[section] ??= {})[key] = value;
    }
    fs.writeFileSync(this.configFile, JSON.stringify(config));
  }

  async #ran(work: () => Promise<Run>): Promise<Run> {
    const result = await work();
    this.runs.push(result);
    this.printed.push(result.out, result.err);
    return result;
  }
  /** The owner runs `apply`, which makes the image from the service's folder. */
  setup(...options: string[]): Promise<Run> {
    return this.#ran(() => this.w.run('apply', this.configFile, ...options));
  }
  /** `apply`, for a Given: it has to end well. */
  async setUp(...options: string[]): Promise<Run> {
    const result = await this.setup(...options);
    assert.equal(result.code, 0, `the setup ended with code ${result.code}: ${result.err}`);
    return result;
  }
  /** The owner runs `confirm-sign-in`: these logins sign in, in turn, and the owner types these answers. */
  async confirmSignIn(users: string[], answers: string[], beforeEach: (user: string) => void = () => {}): Promise<Run> {
    const visits: Promise<unknown>[] = [];
    const left = [...users];
    this.w.answers = [...answers];
    this.w.onOutput = (text: string) => {
      const url = /https:\/\/\S+\/authorize\S+/.exec(text)?.[0];
      if (url === undefined) return;
      const user = left.shift()!;
      beforeEach(user);
      visits.push(fetch(this.w.auth0.authorize(new URL(url), user)));
    };
    try {
      return await this.#ran(() => this.w.run('confirm-sign-in', this.configFile));
    } finally {
      this.w.onOutput = () => {};
      await Promise.allSettled(visits);
    }
  }

  /** The address Google gives the service, by its documented form: name, project number and region. */
  get runAppAddress(): string {
    return `https://${this.w.name}-${this.w.google.number}.us-west1.run.app`;
  }
  /** Where the service is to be, by its config alone: what a client of it would be told. */
  get address(): string {
    const { service } = JSON.parse(fs.readFileSync(this.configFile, 'utf8'));
    return service['custom-domain'] === undefined ? this.runAppAddress : `https://${service['custom-domain']}`;
  }
  get cloudRun(): any {
    const service = this.w.service();
    assert.ok(service, 'the setup made no Cloud Run service');
    return service;
  }

  /** The value of a secret's version, read as the service's own Google account: only where the setup lets it. */
  readAsService(secret: string, version?: string): string {
    const { google } = this.w;
    const allowed = (google.roles.get(secret) ?? []).some((b: any) => b.role === READ_SECRET && b.members.some((m: string) => [...google.accounts].some((a) => m === `serviceAccount:${a}`)));
    if (!allowed) throw new Error(`PERMISSION_DENIED: the service's account can't read ${secret}`);
    const versions = google.secrets.get(secret) ?? [];
    const found = version === undefined ? versions.findLast((v: any) => v.state === 'ENABLED') : versions.find((v: any) => String(v.version) === version);
    if (found?.state !== 'ENABLED') throw new Error(`there is no version ${version} of ${secret}`);
    return found.value;
  }

  /** The environment Cloud Run starts the service with, from what the setup asked for. */
  cloudRunEnvironment(): Record<string, string> {
    const { settings, secretSettings } = this.cloudRun;
    const secrets = Object.entries<any>(secretSettings).map(([variable, { secret, version }]) => [variable, this.readAsService(secret, version)]);
    return { ...settings, ...Object.fromEntries(secrets), PORT: '0', HTTP2_PORT: '0' };
  }

  /**
   * Starts the service as Cloud Run would. Two things are stood in for: Neon's hosts, which are the test
   * cluster, and the address of the tenant's keys, which the fake tenant keeps in a file.
   */
  async startHosted(): Promise<RunningService> {
    await this.#running?.close();
    const environment = this.cloudRunEnvironment();
    // PORT is Cloud Run's own, for HTTP/1.1; the suite's startService wants both listeners.
    const settings: any = { ...settingsFromEnvironment(environment), http1Port: 0, logger: this.plan.logger() };
    for (const name of ['databaseUrl', 'directDatabaseUrl']) {
      const url = new URL(settings[name]);
      assert.match(url.hostname, /^ep(-pooler)?\.neon\.test$/);
      settings[name] = `postgresql://${url.username}:${url.password}@127.0.0.1:${clusterPort()}/${this.w.database.name}?sslmode=disable`;
    }
    const keys = `https://${TENANT}/.well-known/jwks.json`;
    const tokenFetch: typeof fetch = async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url !== keys) throw new Error(`the service fetched ${url}`);
      return new Response(fs.readFileSync(path.join(this.w.folder, 'keys.json')), { headers: { 'content-type': 'application/json' } });
    };
    const { service } = await this.plan.build('postgres://nobody@127.0.0.1/none', []);
    const running = await startService(service, settings, tokenFetch);
    this.#running = running;
    this.#cleanups.push(() => running.close());
    return running;
  }
  async hosted(): Promise<RunningService> {
    return this.#running ?? this.startHosted();
  }

  /** Calls the running service with a token, or none, over REST. */
  async call(token: string | undefined): Promise<Answer> {
    const { url } = await this.hosted();
    const response = await fetch(`${url}/api/whoami`, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
    const text = await response.text();
    if (response.status !== 200) return { status: response.status, text };
    const { handlerRoles, handlerUserId } = JSON.parse(text);
    return { status: 200, roles: handlerRoles, userId: handlerUserId, text };
  }

  /** The status of a call with this token on each surface that is on. */
  async statuses(token: string | undefined): Promise<Record<string, number>> {
    const { url } = await this.hosted();
    const rpc = (method: string, params: object) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
    const calls: [string, string, string?][] = [
      ['REST', '/api/whoami'], ['GraphQL', '/graphql', JSON.stringify({ extensions: { persistedQuery: { version: 1, sha256Hash: 'whoami' } } })],
      ['JSON-RPC', '/jsonrpc', rpc('whoami', {})], ['MCP', '/mcp', rpc('tools/list', {})], ['a change over REST', '/api/addNote', JSON.stringify({ title: 'x' })],
    ];
    const answers: Record<string, number> = {};
    for (const [name, at, body] of calls) {
      const headers = { accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) };
      const response = await fetch(`${url}${at}`, body === undefined ? { headers } : { method: 'POST', headers, body });
      await response.text();
      answers[name] = response.status;
    }
    return answers;
  }

  async #auth0Token(body: Record<string, unknown>): Promise<Held> {
    const response: Response = await this.w.auth0.fetch(new URL(`https://${TENANT}/oauth/token`), 'POST', new Headers(), body);
    const answer: any = await response.json();
    if (response.status !== 200) return { refused: `HTTP ${response.status} ${answer.error} ${answer.error_description ?? ''}`.trim() };
    return { accessToken: answer.access_token, refreshToken: answer.refresh_token };
  }

  /** A login signs in at one of the service's two apps, with Google unless another connection is named. */
  async signIn(app: 'chat' | 'admin', user: string, connection?: string): Promise<Held> {
    return this.signInWith(this.appId(app), app === 'chat' ? CHAT_CALLBACK : `${this.address}/admin/`, user, app === 'chat', connection);
  }
  appId(app: 'chat' | 'admin' | 'script'): string {
    const client = this.w.auth0.client(`${this.w.name}-${app === 'chat' ? 'owner' : app}`);
    assert.ok(client, `the setup made no app for the ${app} sign-in`);
    return client.client_id;
  }
  async signInWith(clientId: string, redirect: string, user: string, offline = false, connection = 'google-oauth2'): Promise<Held> {
    assertStubIsToldAsConfigured(this);
    const verifier = crypto.randomBytes(32).toString('base64url');
    const scope = [`${this.plan.serviceName}:read`, `${this.plan.serviceName}:write`, ...(offline ? ['offline_access'] : [])].join(' ');
    const query = new URLSearchParams({
      response_type: 'code', client_id: clientId, redirect_uri: redirect, audience: `${this.address}/mcp`, scope, state: 'state',
      connection, code_challenge_method: 'S256', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    });
    let back: URL;
    try {
      back = this.w.auth0.authorize(new URL(`https://${TENANT}/authorize?${query}`), user);
    } catch (error) {
      return { refused: (error as Error).message };
    }
    const code = back.searchParams.get('code');
    if (code === null) return { refused: back.searchParams.get('error_description') ?? 'no code' };
    return this.#auth0Token({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect });
  }
  refresh(refreshToken: string): Promise<Held> {
    return this.#auth0Token({ grant_type: 'refresh_token', client_id: this.appId('chat'), refresh_token: refreshToken });
  }
  /** An app asks for a token for itself. */
  clientCredentials(clientId: string, clientSecret: string, audience = `${this.address}/mcp`): Promise<Held> {
    assertStubIsToldAsConfigured(this);
    return this.#auth0Token({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, audience });
  }
  /** The script's credential, from where the owner finds it. */
  scriptCredential(): { client_id: string; client_secret: string } {
    return JSON.parse(this.w.secret('script-credential'));
  }
  scriptToken(): Promise<Held> {
    const { client_id, client_secret } = this.scriptCredential();
    return this.clientCredentials(client_id, client_secret);
  }

  #addSigningKey(): void {
    const file = path.join(this.w.folder, 'keys.json');
    const { keys } = JSON.parse(fs.readFileSync(file, 'utf8'));
    keys.push({ ...this.#key.publicKey.export({ format: 'jwk' }), kid: 'acceptance', use: 'sig', alg: 'RS256' });
    fs.writeFileSync(file, JSON.stringify({ keys }));
  }

  /**
   * The token Auth0 would give this login if everything before the Actions let it through, with every scope: a
   * worst case, so that a refusal by the service doesn't rest on how the fake tenant refuses. The Actions are the
   * ones the setup installed, with the values it gave them.
   */
  async tokenWhateverAuth0Refuses(login: { user?: Record<string, unknown>; clientId: string }): Promise<string> {
    assertStubIsToldAsConfigured(this);
    const { auth0 } = this.w;
    const audience = `${this.address}/mcp`;
    const trigger = login.user ? 'post-login' : 'credentials-exchange';
    const claims: Record<string, unknown> = {};
    let ran = 0;
    for (const binding of auth0.bindings[trigger]) {
      const action = auth0.actions.find((a: any) => a.id === binding.action.id);
      const module = { exports: {} as Record<string, Function> };
      new Function('exports', 'module', 'require', action.code)(module.exports, module, () => { throw new Error('the Action has no dependencies'); });
      const handler = module.exports[login.user ? 'onExecutePostLogin' : 'onExecuteCredentialsExchange']!;
      await handler(
        { secrets: auth0.actionSecrets.get(action.id), resource_server: { identifier: audience }, client: { client_id: login.clientId }, transaction: { protocol: 'oidc-basic-profile' }, ...(login.user ? { user: login.user } : {}) },
        { accessToken: { setCustomClaim: (name: string, value: unknown) => void (claims[name] = value) }, access: { deny: () => {} } },
      );
      ran++;
    }
    assert.ok(ran > 0, `no Action runs at ${trigger}`);
    const now = Math.floor(Date.now() / 1000);
    const head = `${part({ alg: 'RS256', typ: 'at+jwt', kid: 'acceptance' })}.${part({
      iss: `https://${TENANT}/`, sub: login.user?.user_id ?? `${login.clientId}@clients`, aud: audience, iat: now, exp: now + 3600,
      client_id: login.clientId, jti: crypto.randomUUID(), scope: `${this.plan.serviceName}:read ${this.plan.serviceName}:write`, ...claims,
    })}`;
    return `${head}.${crypto.sign('RSA-SHA256', Buffer.from(head), this.#key.privateKey).toString('base64url')}`;
  }
}

export const payloadOf = (token: string): Record<string, any> => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());

/** The scenario's service, not set up yet. Its schema has a role besides the two every service has. */
export async function newDeployment(world: FrameworkWorld): Promise<Deployment> {
  world.plan.roles = ['CHAT', 'SCRIPT', 'EDITOR'];
  return (world.data.deploy ??= await Deployment.make(world, world.plan));
}

/** The scenario's service, set up. */
export async function setUpDeployment(world: FrameworkWorld): Promise<Deployment> {
  const d = await newDeployment(world);
  if (d.runs.length === 0) await d.setUp();
  return d;
}

/** A second service of the same owner's. */
export async function secondDeployment(world: FrameworkWorld): Promise<Deployment> {
  const first = await setUpDeployment(world);
  const plan = new ServicePlan();
  plan.roles = ['CHAT', 'SCRIPT', 'EDITOR'];
  const second = await Deployment.make(world, plan, first);
  // Each service's run has to be told that the other's copy of the stub is the owner's.
  second.configure({ 'auth0.known-items': first.w.auth0.actions.map((a: any) => a.id) });
  return (world.data.second = second);
}

/** Says why the rest can't be checked here, and ends the scenario pending. */
export function needsRealAccounts(world: FrameworkWorld, reason: string): 'pending' {
  world.log(`Pending: ${reason}`);
  return 'pending';
}
