import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright';
import { box, openList, openOperation, operationHeading, press, readAbout, submitButton, valueOf, worked } from '../../support/admin/actions.ts';
import { adminPage, callsTo, screen } from '../../support/admin/admin-page.ts';
import { notesService } from '../../support/admin/notes.ts';
import type { FrameworkWorld } from '../../support/world.ts';

/** Adds a mutation that takes `args` and keeps what it was called with; opening "its form" opens this one. */
function takes(world: FrameworkWorld, name: string, args: string, types = ''): void {
  notesService(world);
  if (types) world.plan.types.push(types);
  world.plan.op(name, { kind: 'mutation', sdl: `(${args}): Boolean! @effect(kind: WRITE) ${world.plan.allow()}`, handler: () => true });
  world.data.form = name;
}

/** What the operation's handler was called with, once the form was sent. */
async function ranWith(world: FrameworkWorld): Promise<any> {
  const { page } = await adminPage(world);
  await press(submitButton(page));
  await worked(page);
  const { idempotencyKey, ...args } = world.plan.calls.findLast((c) => c.operation === world.data.form)!.args as Record<string, unknown>;
  return args;
}

const group = (page: Page, name: string) => screen(page).getByRole('group', { name, exact: true });

When('a person opens its form', async function (this: FrameworkWorld) {
  await openOperation(this, this.data.form);
});

When('a person opens the form that takes it', async function (this: FrameworkWorld) {
  await openOperation(this, this.data.form);
});

// A mutation
Given('a mutation addNote takes a title and then a list of tags', function (this: FrameworkWorld) {
  takes(this, 'addNote', 'title: String!, tags: [String!]');
});

Then('it is headed addNote, and shown to be a mutation', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await operationHeading(page, 'addNote').waitFor();
  await screen(page).getByText('mutation', { exact: true }).waitFor();
});

Then('title and tags are inside it, in that order', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const tops = [];
  for (const part of [operationHeading(page, 'addNote'), box(page, 'title'), group(page, 'tags'), submitButton(page)]) tops.push((await part.boundingBox())!.y);
  assert.deepEqual(tops, tops.toSorted((a, b) => a - b), 'the heading, title, tags and the button that sends come in that order');
});

// A nested input
Given('holdRoom takes a slot, an input with a start and an end', function (this: FrameworkWorld) {
  takes(this, 'holdRoom', 'slot: Slot!', 'input Slot {\n  start: Date!\n  end: Date!\n}');
});

Then('start and end sit inside slot, not beside it', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  for (const name of ['start', 'end']) {
    const inSlot = group(page, 'slot').getByLabel(name, { exact: true });
    await inSlot.first().waitFor();
    assert.equal(await screen(page).getByLabel(name, { exact: true }).count(), await inSlot.count(), `${name} is also outside slot`);
  }
});

// A type seen in its control
const TYPES: Record<string, { type: string; types?: string }> = {
  'a Boolean': { type: 'Boolean!' },
  'an enum of three values': { type: 'Colour!', types: 'enum Colour {\n  RED\n  GREEN\n  BLUE\n}' },
  'a list of String': { type: '[String!]!' },
  'a Date': { type: 'Date!' },
};

Given(/^an operation takes an argument that is (.+)$/, function (this: FrameworkWorld, words: string) {
  const { type, types } = TYPES[words]!;
  takes(this, 'setThing', `thing: ${type}`, types);
});

Then('the argument is given with something that is on or off', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  // A switch, a checkbox, or two choices that exclude each other.
  const single = screen(page).getByRole('checkbox', { name: 'thing' }).or(screen(page).getByRole('switch', { name: 'thing' }));
  if (await single.count()) await single.check();
  else {
    const choices = screen(page).getByRole('radiogroup', { name: 'thing' }).getByRole('radio');
    assert.equal(await choices.count(), 2);
    await choices.nth(1).check();
    await choices.nth(0).check();
    assert.equal(await choices.nth(1).isChecked(), false);
  }
  assert.deepEqual(await ranWith(this), { thing: true });
});

Then('the argument is given with a choice of those three', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const choice = screen(page).getByRole('combobox', { name: 'thing', exact: true });
  const options = await choice.getByRole('option').evaluateAll((all: any[]) => all.map((o) => ({ text: o.textContent.trim(), value: o.value })));
  // One that stands for no choice made yet isn't one of the choices.
  assert.deepEqual(options.filter((o) => o.value !== '').map((o) => o.text), ['RED', 'GREEN', 'BLUE']);
  await choice.selectOption('GREEN');
  assert.deepEqual(await ranWith(this), { thing: 'GREEN' });
});

Then('the argument is given with as many text entries as they like', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const entries = ['one', 'two', 'three', 'four'];
  for (const [i, entry] of entries.entries()) {
    await screen(page).getByRole('button', { name: 'Add an item to thing', exact: true }).click();
    await group(page, 'thing').getByRole('textbox').nth(i).fill(entry);
  }
  assert.deepEqual(await ranWith(this), { thing: entries });
});

Then('the argument is given with something that takes only a date', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const date = screen(page).getByLabel('thing', { exact: true });
  await date.click();
  await page.keyboard.type('soon');
  assert.equal(await date.inputValue(), '', 'it took a text');
  await date.fill('2026-12-24T10:30');
  assert.equal(await date.inputValue(), '', 'it took a time as well');
  await date.fill('2026-12-24');
  assert.deepEqual(await ranWith(this), { thing: '2026-12-24' });
});

// A type its control doesn't tell
Given('an operation takes an ID and a String, both typed as text', function (this: FrameworkWorld) {
  takes(this, 'linkThings', 'target: ID!, nickname: String!');
});

Then('they can tell which of the two is the ID', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  for (const name of ['target', 'nickname']) await box(page, name).waitFor();
  assert.match(await readAbout(page, 'target', 'nickname'), /\bID\b/);
  assert.doesNotMatch(await readAbout(page, 'nickname'), /\bID\b/);
});

// Required or not
Given('addNote needs a title and can do without tags', function (this: FrameworkWorld) {
  takes(this, 'addNote', 'title: String!, tags: [String!]');
});

/** What tells a person, by sight or through a screen reader, whether an argument is needed. */
async function signsOf(control: Locator, visible: string): Promise<{ required: boolean; optional: boolean }> {
  const { marked, described } = await control.evaluate((e: any) => ({
    marked: e.required === true || e.getAttribute('aria-required') === 'true',
    described: (e.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id: string) => e.ownerDocument.getElementById(id)?.textContent ?? '').join(' '),
  }));
  const text = `${visible} ${described}`;
  return { required: marked || /\brequired\b|\bneeded\b|\*/i.test(text), optional: /\boptional\b|\bleft out\b/i.test(text) };
}

Then("they can tell that title is required and tags isn't", async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const title = await signsOf(box(page, 'title'), await readAbout(page, 'title', 'tags'));
  const tags = await signsOf(group(page, 'tags'), await readAbout(page, 'tags'));
  assert.ok(title.required || tags.optional, 'nothing tells the two apart');
  assert.ok(!title.optional, 'title is shown as one that can be left out');
  assert.ok(!tags.required, 'tags is shown as required');
});

// What comes back
Given('the query listNotes returns notes, each with a title and tags', async function (this: FrameworkWorld) {
  notesService(this);
  const db = await this.prepareDatabase();
  await db.su`insert into admin_notes (tenant_id, id, title, tags) values (${this.householdUuid('A')}, gen_random_uuid(), 'Milk', ${['dairy', 'cold']})`;
});

When('a person runs it', async function (this: FrameworkWorld) {
  await openList(this, 'listNotes');
});

Then('the title and tags are shown inside notes, by those names', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const notes = valueOf(screen(page), 'notes');
  assert.equal((await valueOf(notes, 'title').innerText()).trim(), 'Milk');
  assert.deepEqual((await valueOf(notes, 'tags').innerText()).match(/dairy|cold/g), ['dairy', 'cold']);
  assert.equal(await screen(page).getByRole('term').filter({ hasText: /^(title|tags)/ }).count(), await notes.getByRole('term').filter({ hasText: /^(title|tags)/ }).count());
});

// Names stay as they are
Given('an argument named roomCode', function (this: FrameworkWorld) {
  takes(this, 'closeRoom', 'roomCode: String!');
});

Then('it is called roomCode there, not Room code', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await box(page, 'roomCode').waitFor();
  const text = await screen(page).innerText();
  assert.match(text, /\broomCode\b/);
  assert.doesNotMatch(text, /room code/i);
});

// No GraphQL to write
Given('a mutation with a list argument and a nested input', function (this: FrameworkWorld) {
  takes(this, 'planTrip', 'guests: [String!]!, stay: Stay!', 'input Stay {\n  hotel: String!\n  nights: Int!\n}');
});

const TRIP = { guests: ['Ada', 'Grace'], stay: { hotel: 'Pi', nights: 3 } };

When('a person fills in its form and submits it', async function (this: FrameworkWorld) {
  const page = await openOperation(this, 'planTrip');
  for (const [i, guest] of TRIP.guests.entries()) {
    await press(screen(page).getByRole('button', { name: 'Add an item to guests', exact: true }));
    await group(page, 'guests').getByRole('textbox').nth(i).pressSequentially(guest);
  }
  await group(page, 'stay').getByRole('textbox', { name: 'hotel', exact: true }).pressSequentially(TRIP.stay.hotel);
  await group(page, 'stay').getByRole('spinbutton', { name: 'nights', exact: true }).pressSequentially(String(TRIP.stay.nights));
  this.data.ranWith = await ranWith(this);
});

Then('it runs with those values', function (this: FrameworkWorld) {
  assert.deepEqual(this.data.ranWith, TRIP);
});

Then("the person has typed no braces, quotes or commas of GraphQL's", async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  // The page still shows what was typed, and that alone became the list and the nested input on the wire.
  const controls = await screen(admin.page).getByRole('textbox').or(screen(admin.page).getByRole('spinbutton')).all();
  const shown = await Promise.all(controls.map((c) => c.inputValue()));
  assert.deepEqual(shown, ['Ada', 'Grace', 'Pi', '3']);
  const { idempotencyKey, ...sent } = callsTo(admin, 'planTrip')[0]!.variables;
  assert.deepEqual(sent, TRIP);
});
