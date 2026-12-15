// The world for the cases pg-tenant-guard can satisfy by itself: no service, no surfaces, no tokens.
// "The service starts" is assertTenantWall on the login's own pool; "a handler runs" is work in tenantTransaction.
import { World, setWorldConstructor } from '@cucumber/cucumber';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { assertTenantWall, tenantTransaction } from 'pg-tenant-guard';
import { ROLES, createDatabase, type TestDatabase } from '../../../support/cluster.ts';
import { baseTables } from './tables.ts';

export interface Caller {
  household: string;
  user?: string;
  roles?: string[];
  readOnly?: boolean;
}

export class GuardWorld extends World {
  data: Record<string, any> = {};
  cleanups: (() => Promise<void>)[] = [];
  /** The login the "service" connects as. */
  login: string = ROLES.service;
  /** Connections in the login's pool. */
  max = 2;
  /** The tables, made by the table owner. */
  tables: (login: string) => string = baseTables;
  /** SQL run after the tables, as the owner or the superuser. */
  after: { as: 'owner' | 'superuser'; text: string }[] = [];
  started = false;
  startError: unknown;
  called = false;
  callError: unknown;
  callResult: unknown;
  private database: TestDatabase | undefined;
  private prepared = false;
  private pool: postgres.Sql | undefined;
  private ids = new Map<string, string>();

  private id(kind: string, label: string): string {
    const key = `${kind}:${label}`;
    let id = this.ids.get(key);
    if (!id) this.ids.set(key, (id = randomUUID()));
    return id;
  }

  household(label: string): string {
    return this.id('household', label);
  }

  user(label: string): string {
    return this.id('user', label);
  }

  /** The scenario's database, with its tables made (once). */
  async db(): Promise<TestDatabase> {
    if (!this.database) {
      const db = (this.database = await createDatabase());
      this.cleanups.push(() => db.drop());
      // As the contract's example database: no login may make temporary tables.
      await db.asSuperuser(`REVOKE TEMPORARY ON DATABASE ${db.name} FROM PUBLIC`);
    }
    if (!this.prepared) {
      this.prepared = true;
      await this.database.migrate(this.tables(this.login));
      for (const step of this.after) await (step.as === 'owner' ? this.database.migrate(step.text) : this.database.asSuperuser(step.text));
    }
    return this.database;
  }

  /** The login's own pool. */
  async sql(): Promise<postgres.Sql> {
    const db = await this.db();
    return (this.pool ??= db.connect(this.login, { max: this.max }));
  }

  /** What a service does before serving: the wall check, as its login. The refusal is kept, not thrown. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const sql = await this.sql();
    try {
      await assertTenantWall(sql);
    } catch (error) {
      this.startError = error;
    }
  }

  /** The pool of a service that passed the wall check. */
  async serving(): Promise<postgres.Sql> {
    await this.start();
    if (this.startError) throw new Error(`The wall check refused the test database: ${(this.startError as Error).message}`);
    return this.sql();
  }

  /** Runs a handler's work as one operation for a caller. The outcome is kept in callResult or callError. */
  async call<T>(who: Caller, work: (tx: postgres.TransactionSql) => Promise<T>): Promise<void> {
    const sql = await this.serving();
    this.called = true;
    this.callError = undefined;
    this.callResult = undefined;
    try {
      this.callResult = await tenantTransaction(
        sql,
        { tenantId: this.household(who.household), userId: this.user(who.user ?? `user-of-${who.household}`), roles: who.roles ?? ['CHAT'], readOnly: who.readOnly ?? false },
        work,
      );
    } catch (error) {
      this.callError = error;
    }
  }

  /** As call, but the work must have run to its end and committed. */
  async ran<T>(who: Caller, work: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    await this.call(who, work);
    if (this.callError) throw new Error(`expected the call to run; it failed: ${describeError(this.callError)}`);
    return this.callResult as T;
  }

  /** Rows as the superuser, who skips row-level security. */
  async rows(text: string): Promise<any[]> {
    const db = await this.db();
    return [...(await db.su.unsafe(text))];
  }

  async countIn(table: string, household?: string): Promise<number> {
    const where = household ? ` where tenant_id = '${this.household(household)}'` : '';
    return (await this.rows(`select count(*)::int as n from ${table}${where}`))[0].n;
  }
}

export function describeError(error: unknown): string {
  const e = error as any;
  return `${e?.name ?? typeof e}${e?.reason ? ` (${e.reason})` : ''}${e?.code ? ` [${e.code}]` : ''}: ${e?.message ?? String(e)}`;
}

setWorldConstructor(GuardWorld);
