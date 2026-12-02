// graphql.links-are-ids: a link from one entity to another gives only the linked entity's ID.
// The link is a note's tag (support/note-tag-link.ts); the tag's name is its `label` field.
// The documents sent by "a caller sends a document that ..." are in graphql.steps.ts.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { assertRan } from '../../support/outcomes.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';
import { refusalText } from '../../support/naming.ts';
import { LINKED_NOTE_TITLE, LINKED_TAG_LABEL, linkNotesToTags, seedNoteLinkedToTag, type LinkForm, type LinkedNote } from '../../support/note-tag-link.ts';

const linked = (world: FrameworkWorld): LinkedNote => {
  assert.ok(world.data.linked, 'no note linked to a tag was set up');
  return world.data.linked;
};

Given('a note linked to a tag', async function (this: FrameworkWorld) {
  linkNotesToTags(this);
  await seedNoteLinkedToTag(this);
});

When("a caller sends a document whose fragment reads the tag's name", async function (this: FrameworkWorld) {
  this.markCalls();
  await this.gqlAs(`{ note(id: "${linked(this).note.wire}") { id tag { ...TagName } } } fragment TagName on Tag { label }`);
});

Then("they get the tag's ID", function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assertRan(r);
  assert.deepEqual(r.json.data, { note: { tag: { id: linked(this).tag.wire } } }, this.describe(r));
});

const REGISTERED_ID = 'note-tag-name-v1';

Given("a registered document that reads a note's tag name", function (this: FrameworkWorld) {
  // The schema has the link and the tag has the field, so the document is a valid one but for reading past the ID.
  linkNotesToTags(this);
  this.plan.registeredDocuments = { [REGISTERED_ID]: 'query NoteTagName($id: ID!) { note(id: $id) { id tag { label } } }' };
  this.data.names = {
    'the document': REGISTERED_ID,
    'the field': (error: unknown) => {
      const text = refusalText(error);
      assert.match(text, /(^|[^A-Za-z0-9_])label($|[^A-Za-z0-9_])/, `expected the refusal to name the field "label"; it said:\n${text}`);
      // Not the refusal of a document that doesn't fit the schema: the field exists.
      assert.doesNotMatch(text, /Cannot query field|Unknown (type|argument|fragment)/i, `the document was refused for another reason:\n${text}`);
    },
  };
});

Given(/^a handler that returns a note's tag as (the bare ID|the whole tag)$/, async function (this: FrameworkWorld, form: LinkForm) {
  linkNotesToTags(this, form);
  await seedNoteLinkedToTag(this);
});

When('a caller reads the note over {surface}', async function (this: FrameworkWorld, surface: Surface) {
  this.markCalls();
  await this.callOver(surface, 'note', { id: linked(this).note.wire });
});

Then("the note's tag is the tag's ID", function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  const show = showOutcome(o);
  assertRanOutcome(o);
  const { note, tag } = linked(this);
  // What the handler itself returned for the link, so the form the case names is the one that ran.
  const returned = this.data.linkReturned as unknown[];
  assert.equal(returned.length, 1, `expected the note's handler to run once; it ran ${returned.length} times`);
  if (this.data.noteTagLink === 'the whole tag') assert.deepEqual(returned[0], { id: tag.uuid, label: LINKED_TAG_LABEL }, 'the handler did not return the whole tag');
  else assert.equal(returned[0], tag.uuid, 'the handler did not return the bare ID');
  const data = o.data as any;
  assert.equal(data.id, note.wire, `the note's ID: ${show}`);
  assert.equal(data.title, LINKED_NOTE_TITLE, `the note's title: ${show}`);
  // The ID in each surface's form of a link: `{ id }` on GraphQL (the generic client also asks its type name),
  // a message holding only the ID over Connect, the bare ID elsewhere.
  if (o.surface === 'GraphQL') assert.deepEqual(data.tag, { __typename: 'Tag', id: tag.wire }, `the note's tag: ${show}`);
  else if (o.surface === 'Connect') assert.deepEqual(data.tag, { id: tag.wire }, `the note's tag: ${show}`);
  else assert.equal(data.tag, tag.wire, `the note's tag: ${show}`);
  assert.ok(!o.text.includes(LINKED_TAG_LABEL), `more of the tag than its ID came back: ${show}`);
});

Then('they get both', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assertRan(r);
  const { note } = linked(this);
  assert.deepEqual(r.json.data, { note: { id: note.wire, title: LINKED_NOTE_TITLE } }, this.describe(r));
});
