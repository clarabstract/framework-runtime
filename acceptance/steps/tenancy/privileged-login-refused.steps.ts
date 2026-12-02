import { Given, Then } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { ROLES, clusterSql } from '../../support/cluster.ts';
import { uniqueRole } from '../../support/seed.ts';
import { refusalText } from '../../support/naming.ts';
import type { FrameworkWorld } from '../../support/world.ts';

interface LoginCase {
  /** SQL run as the superuser in the scenario's database after the tables exist; `L` is the login, `D` the database. */
  sql: (login: string, db: string) => string;
  /** Run in the cluster's postgres database before anything else. */
  cluster?: (login: string) => string;
  /** The wall-check gaps that say why. */
  why: string[];
}

const LOGINS: Record<string, LoginCase> = {
  'a superuser': { cluster: (l) => `ALTER ROLE ${l} SUPERUSER`, sql: () => '', why: ['login_is_superuser'] },
  'a role with BYPASSRLS': { cluster: (l) => `ALTER ROLE ${l} BYPASSRLS`, sql: () => '', why: ['login_bypasses_rls'] },
  'the owner of the notes table': { sql: (l) => `ALTER TABLE notes OWNER TO ${l}`, why: ['login_owns_or_is_member_of_owner'] },
  'a member of the role that owns notes': { cluster: (l) => `GRANT ${ROLES.owner} TO ${l}`, sql: () => '', why: ['login_owns_or_is_member_of_owner'] },
  'a role whose settings give it a default tenant': {
    sql: (l, d) => `ALTER ROLE ${l} IN DATABASE ${d} SET app.tenant_id = '0195d6f2-0000-7000-8000-00000000000a'`,
    why: ['login_has_app_setting_default'],
  },
  'a role that may truncate notes': { sql: (l) => `GRANT TRUNCATE ON notes TO ${l}`, why: ['login_can_truncate_tenant_table'] },
};

async function makeLogin(world: FrameworkWorld, how: LoginCase): Promise<void> {
  const login = uniqueRole('login');
  await clusterSql(`CREATE ROLE ${login} LOGIN PASSWORD '${login}' NOSUPERUSER NOBYPASSRLS`);
  if (how.cluster) await clusterSql(how.cluster(login));
  world.plan.login = login;
  const db = await world.prepareDatabase(); // the tables, with table privileges granted to the login
  const extra = how.sql(login, db.name);
  if (extra) await db.asSuperuser(extra);
  world.data.why = how.why;
}

Given("the service's login is {}", async function (this: FrameworkWorld, words: string) {
  const how = LOGINS[words];
  if (!how) return 'pending';
  await makeLogin(this, how);
  return undefined;
});

Then('it refuses to start, saying why', function (this: FrameworkWorld) {
  assert.ok(this.started, 'the service was not started');
  const error = this.startError as any;
  assert.ok(error, 'expected it to refuse to start; it started');
  const text = refusalText(error);
  this.log(`Refused with: ${text}`);
  const checks: string[] = (error.gaps ?? []).map((g: any) => g.check);
  assert.ok(
    checks.some((c) => this.data.why.includes(c)),
    `expected the refusal to say why (${this.data.why.join(' or ')}); it said:\n${text}`,
  );
});

Given("the service's login only has table privileges on notes", async function (this: FrameworkWorld) {
  const login = uniqueRole('login');
  await clusterSql(`CREATE ROLE ${login} LOGIN PASSWORD '${login}' NOSUPERUSER NOBYPASSRLS`);
  this.plan.login = login;
  await this.prepareDatabase();
});
