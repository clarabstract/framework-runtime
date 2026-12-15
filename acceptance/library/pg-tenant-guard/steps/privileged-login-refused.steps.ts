import { Given, Then } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { ROLES, clusterSql } from '../../../support/cluster.ts';
import type { GuardWorld } from '../support/world.ts';

interface LoginCase {
  /** Run as the superuser in the cluster's postgres database, before the tables exist. */
  cluster?: (login: string) => string;
  /** Run as the superuser in the scenario's database, after the tables exist. */
  sql?: (login: string, db: string) => string;
  /** The wall-check gaps that say why. */
  why: string[];
}

const LOGINS: Record<string, LoginCase> = {
  'a superuser': { cluster: (l) => `ALTER ROLE ${l} SUPERUSER`, why: ['login_is_superuser'] },
  'a role with BYPASSRLS': { cluster: (l) => `ALTER ROLE ${l} BYPASSRLS`, why: ['login_bypasses_rls'] },
  'the owner of the notes table': { sql: (l) => `ALTER TABLE notes OWNER TO ${l}`, why: ['login_owns_or_is_member_of_owner'] },
  'a member of the role that owns notes': { cluster: (l) => `GRANT ${ROLES.owner} TO ${l}`, why: ['login_owns_or_is_member_of_owner'] },
  'a role whose settings give it a default tenant': {
    sql: (l, d) => `ALTER ROLE ${l} IN DATABASE ${d} SET app.tenant_id = '0195d6f2-0000-7000-8000-00000000000a'`,
    why: ['login_has_app_setting_default'],
  },
  'a role that may truncate notes': { sql: (l) => `GRANT TRUNCATE ON notes TO ${l}`, why: ['login_can_truncate_tenant_table'] },
};

let counter = 0;

async function newLogin(world: GuardWorld): Promise<string> {
  const login = `acc_login_${process.pid}_${++counter}`;
  await clusterSql(`CREATE ROLE ${login} LOGIN PASSWORD '${login}' NOSUPERUSER NOBYPASSRLS`);
  world.login = login;
  return login;
}

Given(/^the service's login is (.+)$/, async function (this: GuardWorld, words: string) {
  const how = LOGINS[words];
  if (!how) return 'pending';
  const login = await newLogin(this);
  if (how.cluster) await clusterSql(how.cluster(login));
  const db = await this.db(); // the tables, with table privileges granted to the login
  if (how.sql) await db.asSuperuser(how.sql(login, db.name));
  this.data.why = how.why;
  return undefined;
});

Then('it refuses to start, saying why', function (this: GuardWorld) {
  assert.ok(this.started, 'the wall check was not run');
  const error = this.startError as any;
  assert.ok(error, 'expected the wall check to refuse; it passed');
  this.log(`Refused with: ${error.message}`);
  assert.equal(error.name, 'TenantWallError', `refused with something else: ${error.stack}`);
  // Which login:
  assert.equal(error.login, this.login);
  assert.ok(error.message.includes(this.login), 'the message does not name the login');
  // And why:
  const said = error.gaps.filter((g: any) => this.data.why.includes(g.check));
  assert.ok(said.length > 0, `expected the refusal to say why (${this.data.why.join(' or ')}); it said:\n${error.message}`);
  for (const gap of said) assert.ok(error.message.includes(gap.message), 'the message leaves out the gap');
});

Given("the service's login only has table privileges on notes", async function (this: GuardWorld) {
  await newLogin(this);
  await this.db();
});
