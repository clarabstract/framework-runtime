import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { OWNER, TENANT, correctNotes, tablesWith, walledTable, type NotesShape } from '../support/tables.ts';
import type { GuardWorld } from '../support/world.ts';

function setNotes(world: GuardWorld, shape: NotesShape): void {
  world.data.shape = shape;
  world.tables = tablesWith(shape);
}

Given('a notes table with the tenant in every key', function (this: GuardWorld) {
  setNotes(this, correctNotes());
});

Given('row-level security enabled and forced', function (this: GuardWorld) {
  const shape = this.data.shape as NotesShape;
  assert.ok(shape.enabled && shape.forced);
});

Given('a restrictive policy on the tenant and a permissive one', function (this: GuardWorld) {
  assert.deepEqual((this.data.shape as NotesShape).policies, [`AS RESTRICTIVE USING (tenant_id = ${TENANT})`, 'USING (true)']);
});

Given('a correctly walled notes table', function (this: GuardWorld) {
  setNotes(this, correctNotes());
});

const loneListKey = (s: NotesShape): void => {
  s.listKey = 'CONSTRAINT notes_list_id_fkey FOREIGN KEY (list_id) REFERENCES lists (id)';
  s.listsExtra = ',\n  CONSTRAINT lists_id_key UNIQUE (id)';
};

const GAPS: Record<string, (s: NotesShape) => void> = {
  'row-level security is not forced': (s) => void (s.forced = false),
  'row-level security is not enabled': (s) => void (s.enabled = false),
  'its only policies are permissive': (s) => void (s.policies = [`USING (tenant_id = ${TENANT})`, 'USING (true)']),
  'its restrictive policy is USING (true)': (s) => void (s.policies = ['AS RESTRICTIVE USING (true)', 'USING (true)']),
  'its restrictive policy has WITH CHECK (true)': (s) => void (s.policies = [`AS RESTRICTIVE USING (tenant_id = ${TENANT}) WITH CHECK (true)`, 'USING (true)']),
  'its primary key is id alone': (s) => void (s.primaryKey = 'PRIMARY KEY (id)'),
  'a unique key on title leaves out the tenant': (s) => void (s.uniqueTitle = 'CONSTRAINT notes_title_key UNIQUE (title)'),
  'its link to lists is on list_id alone': loneListKey,
  'its tenant column is text': (s) => {
    s.tenantType = 'text';
    s.tenantDefault = "current_setting('app.tenant_id')";
    s.policies = ["AS RESTRICTIVE USING (tenant_id = current_setting('app.tenant_id'))", 'USING (true)'];
    loneListKey(s);
  },
};

Given('a notes table that is correct except that {}', function (this: GuardWorld, gap: string) {
  const change = GAPS[gap];
  if (!change) return 'pending';
  const shape = correctNotes();
  change(shape);
  setNotes(this, shape);
  return undefined;
});

Given("a view over notes made without caller's rights", function (this: GuardWorld) {
  this.after.push({ as: 'owner', text: `CREATE VIEW notes_view AS SELECT id, title FROM notes; GRANT SELECT ON notes_view TO ${this.login};` });
  this.data.names = { 'the view': 'notes_view' };
});

Given('a global currencies table with a foreign key to notes', function (this: GuardWorld) {
  this.after.push({
    as: 'owner',
    text: `CREATE TABLE currencies (code text PRIMARY KEY, note_tenant uuid, note_id uuid, FOREIGN KEY (note_tenant, note_id) REFERENCES notes (tenant_id, id));
    GRANT SELECT ON currencies TO ${this.login};`,
  });
});

Given('notes is partitioned, with one partition in schema archive', function (this: GuardWorld) {
  this.data.partition = { forced: true };
  this.data.names = { 'the partition': 'notes_archived' };
  this.tables = (login) => {
    const wall = (t: string) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tenant_wall ON ${t} AS RESTRICTIVE USING (tenant_id = ${TENANT});
    CREATE POLICY anyone_inside ON ${t} USING (true);
    GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO ${login};`;
    return `
${walledTable('items', 'title text NOT NULL', login)}
CREATE TABLE notes (
  tenant_id uuid NOT NULL DEFAULT ${TENANT},
  id uuid NOT NULL,
  title text NOT NULL,
  author_id uuid NOT NULL DEFAULT current_setting('app.user_id')::uuid,
  PRIMARY KEY (tenant_id, id)
) PARTITION BY HASH (tenant_id);
${wall('notes')}
ALTER TABLE notes FORCE ROW LEVEL SECURITY;
CREATE TABLE public.notes_current PARTITION OF notes FOR VALUES WITH (MODULUS 2, REMAINDER 0);
${wall('public.notes_current')}
ALTER TABLE public.notes_current FORCE ROW LEVEL SECURITY;
CREATE SCHEMA archive;
CREATE TABLE archive.notes_archived PARTITION OF notes FOR VALUES WITH (MODULUS 2, REMAINDER 1);
${wall('archive.notes_archived')}
${this.data.partition.forced ? 'ALTER TABLE archive.notes_archived FORCE ROW LEVEL SECURITY;' : ''}
`;
  };
});

Given("that partition's row-level security is not forced", function (this: GuardWorld) {
  this.data.partition.forced = false;
});

// The wall check takes no list of schemas: it has nothing to be told. Naming the schemas a service
// looks in is the host's setting, and this run shows only that the check doesn't stop at public.
When('the service starts, told to check only schema public', async function (this: GuardWorld) {
  await this.start();
});

Given('a table base_notes with no tenant column that notes inherits', function (this: GuardWorld) {
  const shape = correctNotes();
  shape.before = 'CREATE TABLE base_notes (note_kind text);';
  shape.inherits = ' INHERITS (base_notes)';
  setNotes(this, shape);
});

Given('a materialized view over notes', function (this: GuardWorld) {
  // Made as the superuser, whom the policy doesn't hold back, then given to the owner.
  this.after.push({
    as: 'superuser',
    text: `CREATE MATERIALIZED VIEW notes_copy AS SELECT tenant_id, id, title FROM notes;
    ALTER MATERIALIZED VIEW notes_copy OWNER TO ${OWNER}; GRANT SELECT ON notes_copy TO ${this.login};`,
  });
  this.data.names = { 'the view': 'notes_copy' };
});

// How the cases name each gap, as the wall check's own gap names, with a word the gap must mention.
const REPORTED: Record<string, { checks: string[]; mention?: string }> = {
  'not forced': { checks: ['rls_not_forced'] },
  'not enabled': { checks: ['rls_not_enabled'] },
  'no tenant policy': { checks: ['no_restrictive_tenant_wall'] },
  'no write check': { checks: ['no_restrictive_tenant_wall'] },
  'primary key': { checks: ['primary_key_without_tenant'] },
  'unique key on title': { checks: ['unique_without_tenant', 'unique_index_without_tenant'], mention: 'title' },
  'foreign key list_id': { checks: ['foreign_key_without_tenant'], mention: 'list_id' },
  'tenant column type': { checks: ['tenant_id_not_uuid'] },
};

Then(/^it refuses to start, naming (.+?)(?: and (.+))?$/, function (this: GuardWorld, named: string, reported: string | undefined) {
  assert.ok(this.started, 'the wall check was not run');
  const error = this.startError as any;
  assert.ok(error, 'expected the wall check to refuse; it passed');
  this.log(`Refused with: ${error.message}`);
  assert.equal(error.name, 'TenantWallError', `refused with something else: ${error.stack}`);
  const name: string = this.data.names?.[named] ?? named;
  let expected: { checks: string[]; mention?: string } | undefined;
  if (reported != null) {
    expected = REPORTED[reported];
    if (!expected) return 'pending';
  }
  const found = (error.gaps as any[]).filter(
    (g) =>
      g.kind === 'table' &&
      new RegExp(`(^|\\.)${name}(\\.|$)`).test(g.object) &&
      (!expected || (expected.checks.includes(g.check) && (!expected.mention || `${g.object} ${g.detail ?? ''}`.includes(expected.mention)))),
  );
  assert.ok(found.length > 0, `expected a gap on ${name}${expected ? ` of ${expected.checks.join(' or ')}` : ''}; it said:\n${error.message}`);
  for (const gap of found) assert.ok(error.message.includes(gap.message) && gap.message.includes(name), 'the message leaves out the gap');
  return undefined;
});
