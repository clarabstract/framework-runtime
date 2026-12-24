import { createHash } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { captureServerLog } from '../../support/cluster.ts';
import { seedNote } from '../../support/seed.ts';
import { request } from '../../support/http.ts';
import { assertRan, assertRefused } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import { linkNotesToTags, seedNoteLinkedToTag, type LinkedNote } from '../../support/note-tag-link.ts';

const ADD = (alias = '', title = 'a new note') => `${alias ? `${alias}: ` : ''}addNote(title: "${title}") { note { id } errors { __typename } }`;

// graphql.one-operation-per-document
const DOCUMENTS: Record<string, (w: FrameworkWorld) => Promise<string> | string> = {
  'adds one note': () => `mutation { ${ADD()} }`,
  'adds one note as first': () => `mutation { ${ADD('first')} }`,
  'adds a note and removes another': async (w) => {
    const other = await seedNote(w, 'A', 'U', 'the note to remove');
    w.data.removable = other;
    return `mutation { ${ADD()} removeNote(id: "${other.wire}") { id errors { __typename } } }`;
  },
  'adds a note under 200 aliases': () => `mutation { ${Array.from({ length: 200 }, (_, i) => ADD(`a${i}`, `note ${i}`)).join(' ')} }`,
  'lists notes and lists tags': () => '{ notes { id } tags { id } }',
  'whose two root fields sit in a fragment': () => 'query { ...Both } fragment Both on Query { notes { id } tags { id } }',
  // graphql.links-are-ids (the rest of its steps are in links-are-ids.steps.ts). The tag's name is its `label` field.
  "reads the note's tag ID": (w) => `{ note(id: "${linkedNote(w).note.wire}") { tag { id } } }`,
  "reads the note's tag name": (w) => `{ note(id: "${linkedNote(w).note.wire}") { tag { label } } }`,
  // No Given: the note is made here, in the schema that has the link, so "whole" is said of an entity that has one.
  "reads a note's own text and ID": async (w) => {
    linkNotesToTags(w);
    const { note } = await seedNoteLinkedToTag(w);
    return `{ note(id: "${note.wire}") { id title } }`;
  },
};

function linkedNote(w: FrameworkWorld): LinkedNote {
  assert.ok(w.data.linked, 'no note linked to a tag was set up');
  return w.data.linked;
}

When('a caller sends a document that {}', async function (this: FrameworkWorld, what: string) {
  const document = DOCUMENTS[what];
  if (!document) return 'pending';
  const text = await document(this);
  if (what === 'adds a note under 200 aliases') await captureStatements(this);
  this.markCalls();
  await this.gqlAs(text);
  return undefined;
});

/** From here on every statement the service's login sends is in the server's log, for "no transaction was opened". */
async function captureStatements(world: FrameworkWorld): Promise<void> {
  const db = await world.prepareDatabase();
  await db.asSuperuser(`ALTER ROLE ${world.plan.login} IN DATABASE ${db.name} SET log_statement = 'all'`);
  await world.service();
  world.data.capture = captureServerLog();
}

// A document too big to check. Each is valid against the schema and names one root field (notes, a query
// that would run), so only its size or its depth can refuse it; both fit well inside the 1 MiB body limit.
const TOO_BIG: Record<string, () => string> = {
  // 20,000 aliased selections of a scalar inside the one root field's result: about 60,000 tokens.
  'of 20,000 fields': () => `{ notes { ${Array.from({ length: 20_000 }, (_, i) => `a${i}: id`).join(' ')} } }`,
  // 3,000 inline fragments, each inside the last, around one real field. About 9,000 tokens, so under the
  // token bound: a chain of 3,000 named fragments would be about 24,000 tokens and refused for its size instead.
  'of fragments nested 3,000 deep': () => `{ notes { ${'... { '.repeat(3_000)}id${' }'.repeat(3_000)} } }`,
};

When(/^a caller sends a document (of 20,000 fields|of fragments nested 3,000 deep)$/, async function (this: FrameworkWorld, shape: string) {
  const text = TOO_BIG[shape]!();
  await captureStatements(this);
  this.markCalls();
  const r = await this.gqlAs(text);
  this.log(`${text.length} bytes sent; the service answered ${this.describe(r)}`);
});

When('a caller sends a document whose two root fields sit in a fragment', async function (this: FrameworkWorld) {
  this.markCalls();
  await this.gqlAs(await DOCUMENTS['whose two root fields sit in a fragment']!(this));
});

Then('the note is added', async function (this: FrameworkWorld) {
  assertRan(this.lastResponse());
  const [row] = await this.rows(`select count(*)::int as n from notes where title = 'a new note'`);
  assert.equal(row.n, 1);
});

Then('no note was added or removed', async function (this: FrameworkWorld) {
  const [added] = await this.rows(`select count(*)::int as n from notes where title = 'a new note'`);
  assert.equal(added.n, 0, 'a note was added');
  const [kept] = await this.rows(`select count(*)::int as n from notes where id = '${this.data.removable.uuid}'`);
  assert.equal(kept.n, 1, 'the other note was removed');
});

/** The service's statements in the captured server log: `<database>|<login>|LOG:  statement: ...` or `execute ...`. */
function statements(world: FrameworkWorld, lines: string[], dbName: string): string[] {
  const prefix = `${dbName}|${world.plan.login}|`;
  return lines.filter((l) => l.includes(prefix) && /(statement|execute [^:]*):/.test(l));
}

Then('no transaction was opened', async function (this: FrameworkWorld) {
  const db = await this.prepareDatabase();
  await new Promise((r) => setTimeout(r, 500));
  const refused = statements(this, [...this.data.capture.lines], db.name);
  // A control call, to show the log does show a transaction when one opens.
  const mark = this.data.capture.lines.length;
  assertRan(await this.gqlAs('{ notes { id } }'));
  await new Promise((r) => setTimeout(r, 500));
  const control = statements(this, this.data.capture.lines.slice(mark), db.name);
  this.data.capture.stop();
  assert.ok(control.some((l) => /\bbegin\b/i.test(l)), `can't see transactions in the server's log; a call that ran logged: ${control.join('\n') || '(nothing)'}`);
  assert.deepEqual(refused, [], 'the refused document sent SQL');
});

Given('a registered document that lists notes and lists tags', function (this: FrameworkWorld) {
  this.plan.registeredDocuments = { 'notes-and-tags-v1': '{ notes { id } tags { id } }' };
  this.data.names = { 'the document': 'notes-and-tags-v1' };
});

// graphql.registered-documents-only
const LIST_ITEMS = 'query ListItems { items { id title } }';

Given('a service with one registered document, listItems', function (this: FrameworkWorld) {
  this.plan.registeredDocuments = { listItems: LIST_ITEMS };
});

Given(/^the service runs in (?!.* with (?:its admin page on|no documents of its own)$)(.+)$/, function (this: FrameworkWorld, mode: string) {
  this.plan.mode = mode === 'no mode set' ? undefined : mode;
});

When(/^a caller sends (listItems by its ID|listItems as query text|an unknown document ID|an introspection query|any query text)$/, async function (this: FrameworkWorld, what: string) {
  const call: { query?: string; documentId?: string } = {};
  switch (what) {
    case 'listItems by its ID':
      call.documentId = 'listItems';
      break;
    case 'listItems as query text':
      call.query = LIST_ITEMS;
      break;
    case 'an unknown document ID':
      call.documentId = 'no-such-document-v1';
      break;
    case 'an introspection query':
      call.query = '{ __schema { queryType { name } types { name } } }';
      break;
    case 'any query text':
      call.query = '{ items { id title } }';
      break;
    default:
      return 'pending';
  }
  this.data.target = what === 'an introspection query' ? undefined : 'items';
  this.markCalls();
  await this.gql({ ...call, token: await this.tokenFor() });
  if (what === 'an introspection query') assert.ok(!this.lastResponse().json?.data?.__schema, `introspection answered: ${this.describe()}`);
  return undefined;
});

// The admin page's own documents.
const ADD_ITEM = 'mutation AddItem($title: String!) { addItem(title: $title) { item { id } errors { __typename } } }';

Given(/^its admin page is (on|off)$/, function (this: FrameworkWorld, page: string) {
  this.plan.adminUi = page === 'on';
});

Given('the service runs in production with its admin page on', function (this: FrameworkWorld) {
  this.plan.mode = 'production';
  this.plan.adminUi = true;
});

When('a caller sends the generated document of addItem by its ID', async function (this: FrameworkWorld) {
  // The ID admin-ui-surface's contract gives it. With the page on, what the page is told has to agree.
  const documentId = 'admin-ui:addItem';
  const token = await this.tokenFor();
  if (this.plan.adminUi) {
    const { url } = await this.service();
    const told = await request(`${url}/admin/description.json`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(told.json?.operations?.find((o: any) => o.name === 'addItem')?.documentId, documentId, this.describe(told));
  }
  this.data.target = 'addItem';
  this.markCalls();
  await this.gql({ documentId, variables: { title: 'lamp' }, token });
});

When('a caller sends addItem in a document of their own', async function (this: FrameworkWorld) {
  const token = await this.tokenFor();
  this.data.target = 'addItem';
  this.markCalls();
  // As text with its own hash, which some servers take as a request to register it, and then as text alone.
  assertRefused(await this.gql({ query: ADD_ITEM, documentId: createHash('sha256').update(ADD_ITEM).digest('hex'), variables: { title: 'lamp' }, token }));
  await this.gql({ query: ADD_ITEM, variables: { title: 'lamp' }, token });
  assert.equal(this.callsOf('addItem'), 0, 'addItem ran');
});
