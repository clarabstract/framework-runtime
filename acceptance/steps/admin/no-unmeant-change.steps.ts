import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { box, choose, confirm, confirmButton, listed, NOT_KNOWN, openList, openOperation, press, said, submitButton, worked, WORKED } from '../../support/admin/actions.ts';
import { adminPage, callsTo, eventually, screen, settled } from '../../support/admin/admin-page.ts';
import { notesService, noteTitles, seedAdminNote } from '../../support/admin/notes.ts';
import { addBookings, seedBooking, seedRoom } from '../../support/admin/rooms.ts';
import type { FrameworkWorld } from '../../support/world.ts';

const LONG_TEXT = 'Buy them on Saturday, from the farm and not the shop.\nTwo dozen. '.repeat(40);

async function chooseToRemoveEggs(world: FrameworkWorld): Promise<Page> {
  notesService(world);
  await seedAdminNote(world, 'Milk');
  await seedAdminNote(world, 'Eggs');
  const page = await openList(world, 'listNotes');
  await choose(world, listed(page, 'Eggs'), 'note', 'removeNote');
  return page;
}

async function fillIn(page: Page, values: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(values)) await box(page, name).fill(value);
}

// Confirming a removal
When('the person chooses to remove the note Eggs', async function (this: FrameworkWorld) {
  await chooseToRemoveEggs(this);
});

Then('they are asked to confirm, and Eggs is named', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await confirmButton(page).waitFor();
  const text = await screen(page).innerText();
  assert.match(text, /\bEggs\b/);
  assert.doesNotMatch(text, /\bMilk\b/);
});

Then('nothing is removed until they do', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await settled(admin);
  assert.equal(callsTo(admin, 'removeNote').length, 0);
  assert.deepEqual(await noteTitles(this), ['Milk', 'Eggs']);
  await confirm(admin.page);
  await eventually(async () => assert.deepEqual(await noteTitles(this), ['Milk']));
});

// A record whose label is empty
Given('a booking whose label comes out empty', async function (this: FrameworkWorld) {
  this.plan.operations.clear();
  addBookings(this);
  this.data.booking = await seedBooking(this, await seedRoom(this, '3.14', 'Pi'), 'HELD', null);
});

When('the person chooses to cancel it', async function (this: FrameworkWorld) {
  const page = await openList(this, 'listBookings');
  await choose(this, listed(page, this.data.booking), 'booking', 'cancelBooking');
});

Then('they are asked to confirm, and its ID is shown', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await confirmButton(admin.page).waitFor();
  await screen(admin.page).getByText(this.data.booking).first().waitFor();
  await settled(admin);
  assert.equal(callsTo(admin, 'cancelBooking').length, 0);
});

// Backing out
Given('the person is asked to confirm removing Eggs', async function (this: FrameworkWorld) {
  await confirmButton(await chooseToRemoveEggs(this)).waitFor();
});

When('they back out', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await press(screen(page).getByRole('button', { name: 'Cancel', exact: true }));
  await confirmButton(page).waitFor({ state: 'detached' });
});

Then('Eggs is still there', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await listed(await openList(this, 'listNotes'), 'Eggs').waitFor();
  await settled(admin);
  assert.equal(callsTo(admin, 'removeNote').length, 0);
  assert.deepEqual(await noteTitles(this), ['Milk', 'Eggs']);
});

// An ordinary write
When('the person fills in and submits a new note', async function (this: FrameworkWorld) {
  notesService(this);
  const page = await openOperation(this, 'addNote');
  await fillIn(page, { title: 'Bread', text: 'Rye' });
  await press(submitButton(page));
});

Then('it is added without a second question', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await said(admin.page, WORKED).or(confirmButton(admin.page)).first().waitFor();
  assert.equal(await confirmButton(admin.page).count(), 0, 'the page asked to confirm');
  assert.deepEqual(admin.dialogs, []);
  assert.deepEqual(await noteTitles(this), ['Bread']);
});

// Pressing twice
When('the person presses submit twice in a row on a new note', async function (this: FrameworkWorld) {
  notesService(this);
  const page = await openOperation(this, 'addNote');
  await fillIn(page, { title: 'Bread' });
  await submitButton(page).scrollIntoViewIfNeeded();
  const at = (await submitButton(page).boundingBox())!;
  // The mouse itself, so that nothing waits for the button to be ready for the second press.
  await page.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2);
});

Then('one note is added', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await worked(admin.page);
  await settled(admin);
  assert.equal(callsTo(admin, 'addNote').length, 1);
  assert.deepEqual(await noteTitles(this), ['Bread']);
});

// The answer is lost
Given("adding a note isn't declared idempotent", function (this: FrameworkWorld) {
  notesService(this);
  assert.doesNotMatch(this.plan.operations.get('addNote')!.sdl, /idempotent/);
});

/** Adds a note whose answer the service gives and the page never gets. */
async function addWithLostAnswer(world: FrameworkWorld, values: Record<string, string>): Promise<void> {
  const admin = await adminPage(world);
  await admin.page.clock.install();
  const page = await openOperation(world, 'addNote');
  admin.lose = { operation: 'addNote', how: 'held', times: Infinity };
  await fillIn(page, values);
  await press(submitButton(page));
  await eventually(async () => assert.deepEqual(await noteTitles(world), [values.title]));
  world.data.typed = values;
}

/** Five minutes pass for the page: more than it waits for an answer, and time for any try of its own. */
async function untilItStopsWaiting(world: FrameworkWorld): Promise<void> {
  const { page } = await adminPage(world);
  for (let minute = 0; minute < 5; minute++) await page.clock.fastForward(60_000);
  await said(page, /Sending/).waitFor({ state: 'detached' });
}

Given('a new note was added but the answer never reached the page', async function (this: FrameworkWorld) {
  await addWithLostAnswer(this, { title: 'Bread', text: 'Rye' });
});

When('the page stops waiting for it', async function (this: FrameworkWorld) {
  await untilItStopsWaiting(this);
});

Then('the page has sent it once, and there is one such note', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await settled(admin);
  assert.equal(callsTo(admin, 'addNote').length, 1);
  assert.deepEqual(await noteTitles(this), [this.data.typed.title]);
});

Then("the person is told it isn't known whether the note was added", async function (this: FrameworkWorld) {
  await said((await adminPage(this)).page, NOT_KNOWN).waitFor();
});

Then('what they typed is still there', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  for (const [name, value] of Object.entries(this.data.typed as Record<string, string>)) assert.equal(await box(page, name).inputValue(), value);
});

// Sending again after a lost answer
Given("the page doesn't know whether the note Eggs was added", async function (this: FrameworkWorld) {
  await addWithLostAnswer(this, { title: 'Eggs' });
  await untilItStopsWaiting(this);
  await said((await adminPage(this)).page, NOT_KNOWN).waitFor();
});

When('the person goes back to the form to send it again', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await press(screen(page).getByRole('button', { name: 'Change it', exact: true }));
});

Then('they are warned that there may be two such notes', async function (this: FrameworkWorld) {
  await said((await adminPage(this)).page, /again may make the change twice/).waitFor();
});

Then('nothing is sent until they submit it', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  for (let minute = 0; minute < 5; minute++) await admin.page.clock.fastForward(60_000);
  await settled(admin);
  assert.equal(callsTo(admin, 'addNote').length, 1);
  admin.lose = undefined;
  await press(submitButton(admin.page));
  await worked(admin.page);
  assert.equal(callsTo(admin, 'addNote').length, 2);
});

// The answer to an idempotent change is lost
Given('renaming a note is declared idempotent', function (this: FrameworkWorld) {
  notesService(this);
  assert.match(this.plan.operations.get('renameNote')!.sdl, /idempotent: true/);
});

Given('a rename to Eggs was made but the answer never reached the page', async function (this: FrameworkWorld) {
  await seedAdminNote(this, 'Milk');
  const admin = await adminPage(this);
  const page = await openList(this, 'listNotes');
  await choose(this, listed(page, 'Milk'), 'note', 'renameNote');
  await box(page, 'title').fill('Eggs');
  admin.lose = { operation: 'renameNote', how: 'dropped', times: Infinity };
  await press(submitButton(page));
  await eventually(async () => assert.deepEqual(await noteTitles(this), ['Eggs']));
});

When('the connection is back a few seconds later', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  // It is still down for the page's second try.
  await eventually(() => assert.ok(callsTo(admin, 'renameNote').length >= 2, 'the page did not try again by itself'), 15_000);
  admin.lose = undefined;
});

Then('the page shows that it worked, and the note is named Eggs', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await said(page, WORKED).or(said(page, NOT_KNOWN)).first().waitFor({ timeout: 20_000 });
  assert.equal(await said(page, WORKED).count(), 1, `the page says: ${await screen(page).innerText()}`);
  assert.equal(await valueOfNoteTitle(page), 'Eggs');
  assert.deepEqual(await noteTitles(this), ['Eggs']);
});

const valueOfNoteTitle = async (page: Page) =>
  (await screen(page).getByRole('region', { name: 'What came back' }).getByRole('term').filter({ hasText: /^title/ }).locator('xpath=following::dd[1]').innerText()).trim();

Then("the person wasn't asked to send it again", async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  assert.deepEqual(admin.dialogs, []);
  // Nobody pressed anything since the first press: the page came to this by itself.
  assert.equal(await screen(admin.page).getByRole('button', { name: /try again/i }).count(), 0);
});

// A second note on purpose
Given('the person has added the note Eggs and seen it succeed', async function (this: FrameworkWorld) {
  notesService(this);
  const page = await openOperation(this, 'addNote');
  await fillIn(page, { title: 'Eggs' });
  await press(submitButton(page));
  await worked(page);
});

When('they fill in and submit Eggs again', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await press(screen(page).getByRole('button', { name: 'Run it again', exact: true }));
  await fillIn(page, { title: 'Eggs' });
  await press(submitButton(page));
});

Then('a second note Eggs is asked for', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await eventually(async () => assert.deepEqual(await noteTitles(this), ['Eggs', 'Eggs']));
  assert.deepEqual(callsTo(admin, 'addNote').map((c) => c.variables.title), ['Eggs', 'Eggs']);
});

// Refused
Given('the title Eggs is taken', async function (this: FrameworkWorld) {
  notesService(this, { uniqueTitles: true });
  await seedAdminNote(this, 'Eggs');
});

When('the person submits a note titled Eggs with a long text', async function (this: FrameworkWorld) {
  const page = await openOperation(this, 'addNote');
  await fillIn(page, { title: 'Eggs', text: LONG_TEXT });
  await press(submitButton(page));
});

Then('they see that the title is taken', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await screen(page).getByText('The title Eggs is already taken.').waitFor();
  assert.equal(await said(page, WORKED).count(), 0);
  assert.deepEqual(await noteTitles(this), ['Eggs']);
});

Then('the long text is still in the form', async function (this: FrameworkWorld) {
  assert.equal(await box((await adminPage(this)).page, 'text').inputValue(), LONG_TEXT);
});
