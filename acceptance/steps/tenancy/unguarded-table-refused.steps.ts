import { Given, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { ROLES } from '../../support/cluster.ts';
import { walledTable } from '../../support/service.ts';
import { NAME_ALIASES, refusalText } from '../../support/naming.ts';
import type { FrameworkWorld } from '../../support/world.ts';

const TENANT = "current_setting('app.tenant_id')::uuid";
const S = ROLES.service;

/** How the notes table differs from a correctly walled one. */
interface NotesShape {
  enabled: boolean;
  forced: boolean;
  /** The policies, as CREATE POLICY bodies after `ON notes`. */
  policies: string[];
  primaryKey: string;
  uniqueTitle: string;
  listKey: string;
  tenantType: string;
  tenantDefault: string;
  before: string;
}

const correct = (): NotesShape => ({
  enabled: true,
  forced: true,
  policies: [`AS RESTRICTIVE USING (tenant_id = ${TENANT})`, 'USING (true)'],
  primaryKey: 'PRIMARY KEY (tenant_id, id)',
  uniqueTitle: 'CONSTRAINT notes_title_key UNIQUE (tenant_id, title)',
  listKey: 'CONSTRAINT notes_list_id_fkey FOREIGN KEY (tenant_id, list_id) REFERENCES lists (tenant_id, id)',
  tenantType: 'uuid',
  tenantDefault: TENANT,
  before: '',
});

function notesSql(shape: NotesShape): string {
  return `
${shape.before}
CREATE TABLE notes (
  tenant_id ${shape.tenantType} NOT NULL DEFAULT ${shape.tenantDefault},
  id uuid NOT NULL,
  title text NOT NULL,
  author_id uuid NOT NULL DEFAULT current_setting('app.user_id')::uuid,
  list_id uuid,
  ${shape.primaryKey},
  ${shape.uniqueTitle},
  ${shape.listKey}
);
${shape.enabled ? 'ALTER TABLE notes ENABLE ROW LEVEL SECURITY;' : ''}
${shape.forced ? 'ALTER TABLE notes FORCE ROW LEVEL SECURITY;' : ''}
${shape.policies.map((p, i) => `CREATE POLICY notes_policy_${i} ON notes ${p};`).join('\n')}
GRANT SELECT, INSERT, UPDATE, DELETE ON notes TO ${S};
`;
}

function tablesWith(shape: NotesShape, listsExtra = ''): string {
  return [
    walledTable('items', 'title text NOT NULL', S, ',\n  CONSTRAINT items_title_key UNIQUE (tenant_id, title)'),
    walledTable('tags', `label text NOT NULL CHECK (label <> 'fail')`, S),
    walledTable('events', 'day date, at timestamptz, amount numeric', S),
    walledTable('lists', 'name text NOT NULL', S, listsExtra),
    notesSql(shape),
  ].join('\n');
}

function setNotes(world: FrameworkWorld, shape: NotesShape, listsExtra = ''): void {
  world.data.shape = shape;
  world.plan.tables = tablesWith(shape, listsExtra);
}

/** Expects a wall gap of one of `checks` on an object whose name includes `object`, with `mention` in its text if given. */
function gapCheck(checks: string[], object?: string, mention?: string) {
  return (error: any) => {
    const gaps: any[] = error?.gaps ?? [];
    const found = gaps.some(
      (g) =>
        checks.includes(g.check) &&
        (!object || String(g.object).includes(object)) &&
        (!mention || `${g.object} ${g.detail ?? ''} ${g.message}`.includes(mention)),
    );
    assert.ok(found, `expected a gap ${checks.join(' or ')}${object ? ` on ${object}` : ''}${mention ? ` mentioning ${mention}` : ''}; the refusal said:\n${refusalText(error)}`);
  };
}

// How the cases name each gap, as the wall check's own gap names.
const GAP_NAMES: Record<string, (error: any) => void> = {
  'not forced': gapCheck(['rls_not_forced']),
  'not enabled': gapCheck(['rls_not_enabled']),
  'no tenant policy': gapCheck(['no_restrictive_tenant_wall']),
  'no write check': gapCheck(['no_restrictive_tenant_wall']),
  'primary key': gapCheck(['primary_key_without_tenant']),
  'unique key on title': gapCheck(['unique_without_tenant', 'unique_index_without_tenant'], undefined, 'title'),
  'foreign key list_id': gapCheck(['foreign_key_without_tenant'], undefined, 'list_id'),
  'tenant column type': gapCheck(['tenant_id_not_uuid']),
};
for (const [name, check] of Object.entries(GAP_NAMES)) NAME_ALIASES.set(name, check);

Given('a notes table with the tenant in every key', function (this: FrameworkWorld) {
  setNotes(this, correct());
});

Given('row-level security enabled and forced', function (this: FrameworkWorld) {
  const shape = this.data.shape as NotesShape;
  assert.ok(shape.enabled && shape.forced);
});

Given('a restrictive policy on the tenant and a permissive one', function (this: FrameworkWorld) {
  const shape = this.data.shape as NotesShape;
  assert.deepEqual(shape.policies, [`AS RESTRICTIVE USING (tenant_id = ${TENANT})`, 'USING (true)']);
});

const GAPS: Record<string, (s: NotesShape) => string | void> = {
  'row-level security is not forced': (s) => void (s.forced = false),
  'row-level security is not enabled': (s) => void (s.enabled = false),
  'its only policies are permissive': (s) => void (s.policies = [`USING (tenant_id = ${TENANT})`, 'USING (true)']),
  'its restrictive policy is USING (true)': (s) => void (s.policies = ['AS RESTRICTIVE USING (true)', 'USING (true)']),
  'its restrictive policy has WITH CHECK (true)': (s) => void (s.policies = [`AS RESTRICTIVE USING (tenant_id = ${TENANT}) WITH CHECK (true)`, 'USING (true)']),
  'its primary key is id alone': (s) => void (s.primaryKey = 'PRIMARY KEY (id)'),
  'a unique key on title leaves out the tenant': (s) => void (s.uniqueTitle = 'CONSTRAINT notes_title_key UNIQUE (title)'),
  'its link to lists is on list_id alone': (s) => {
    s.listKey = 'CONSTRAINT notes_list_id_fkey FOREIGN KEY (list_id) REFERENCES lists (id)';
    return ',\n  CONSTRAINT lists_id_key UNIQUE (id)';
  },
  'its tenant column is text': (s) => {
    s.tenantType = 'text';
    s.tenantDefault = "current_setting('app.tenant_id')";
    s.policies = ["AS RESTRICTIVE USING (tenant_id = current_setting('app.tenant_id'))", 'USING (true)'];
    s.listKey = 'CONSTRAINT notes_list_id_fkey FOREIGN KEY (list_id) REFERENCES lists (id)';
    return ',\n  CONSTRAINT lists_id_key UNIQUE (id)';
  },
};

Given('a notes table that is correct except that {}', function (this: FrameworkWorld, gap: string) {
  const change = GAPS[gap];
  if (!change) return 'pending';
  const shape = correct();
  const listsExtra = change(shape) ?? '';
  setNotes(this, shape, listsExtra);
  return undefined;
});

Given("a view over notes made without caller's rights", function (this: FrameworkWorld) {
  setNotes(this, correct());
  this.plan.superuserSql.push(`SET ROLE ${ROLES.owner}; CREATE VIEW notes_view AS SELECT id, title FROM notes; GRANT SELECT ON notes_view TO ${S}; RESET ROLE;`);
  this.data.names = { 'the view': 'notes_view' };
});

Given('a global currencies table with a foreign key to notes', function (this: FrameworkWorld) {
  setNotes(this, correct());
  this.plan.superuserSql.push(`SET ROLE ${ROLES.owner};
    CREATE TABLE currencies (code text PRIMARY KEY, note_tenant uuid, note_id uuid, FOREIGN KEY (note_tenant, note_id) REFERENCES notes (tenant_id, id));
    GRANT SELECT ON currencies TO ${S}; RESET ROLE;`);
});

Given('notes is partitioned, with one partition in schema archive', function (this: FrameworkWorld) {
  const wall = (t: string) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY tenant_wall ON ${t} AS RESTRICTIVE USING (tenant_id = ${TENANT});
    CREATE POLICY anyone_inside ON ${t} USING (true);
    GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO ${S};`;
  this.data.partition = { forced: true };
  this.data.names = { 'the partition': 'notes_archived' };
  const build = () => `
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
  this.data.buildPartitioned = build;
});

Given("that partition's row-level security is not forced", function (this: FrameworkWorld) {
  this.data.partition.forced = false;
});

When('the service starts, told to check only schema public', async function (this: FrameworkWorld) {
  this.plan.databaseSchemas = ['public'];
  this.plan.tables = [
    walledTable('items', 'title text NOT NULL', S, ',\n  CONSTRAINT items_title_key UNIQUE (tenant_id, title)'),
    walledTable('tags', `label text NOT NULL CHECK (label <> 'fail')`, S),
    walledTable('events', 'day date, at timestamptz, amount numeric', S),
    this.data.buildPartitioned(),
  ].join('\n');
  await this.start();
});

Given('a table base_notes with no tenant column that notes inherits', function (this: FrameworkWorld) {
  const shape = correct();
  shape.before = 'CREATE TABLE base_notes (note_kind text);';
  setNotes(this, shape);
  this.plan.tables = this.plan.tables!.replace(/\n\);\nALTER TABLE notes ENABLE/, '\n) INHERITS (base_notes);\nALTER TABLE notes ENABLE');
  assert.ok(this.plan.tables.includes('INHERITS (base_notes)'));
});

Given('a correctly walled notes table', function (this: FrameworkWorld) {
  setNotes(this, correct());
});

Given('a materialized view over notes', function (this: FrameworkWorld) {
  // A copy of every household's notes, readable by the login. Made as the superuser, whom the policy doesn't
  // hold back (the tables' owner is held by the forced policy, with no tenant set), then given to the owner.
  this.plan.superuserSql.push(`CREATE MATERIALIZED VIEW notes_copy AS SELECT tenant_id, id, title FROM notes;
    ALTER MATERIALIZED VIEW notes_copy OWNER TO ${ROLES.owner}; GRANT SELECT ON notes_copy TO ${S};`);
  this.data.names = { 'the view': 'notes_copy' };
});
