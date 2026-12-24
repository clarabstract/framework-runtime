import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { box, choose, confirm, confirmButton, listed, offersOn, openList, openOperation, press, submitButton, valueOf } from '../../support/admin/actions.ts';
import { adminPage, callsTo, eventually, screen, settled } from '../../support/admin/admin-page.ts';
import { notesService, noteTitles, seedAdminNote } from '../../support/admin/notes.ts';
import { addBookings, addRooms, seedBooking, seedRoom } from '../../support/admin/rooms.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// Removing a listed record
Given('a list showing the notes Milk and Eggs', async function (this: FrameworkWorld) {
  notesService(this);
  await seedAdminNote(this, 'Milk');
  await seedAdminNote(this, 'Eggs');
  const page = await openList(this, 'listNotes');
  for (const title of ['Milk', 'Eggs']) await listed(page, title).waitFor();
});

When('the person chooses to remove Eggs', async function (this: FrameworkWorld) {
  await choose(this, listed((await adminPage(this)).page, 'Eggs'), 'note', 'removeNote');
});

Then('they are never asked for an ID', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await confirmButton(page).waitFor();
  assert.equal(await screen(page).getByRole('textbox').count(), 0, 'the page asks for something to be typed');
});

Then('Eggs is removed and Milk is not', async function (this: FrameworkWorld) {
  await confirm((await adminPage(this)).page);
  await eventually(async () => assert.deepEqual(await noteTitles(this), ['Milk']));
});

// What a state allows
Given('a booking can be confirmed only while held', function (this: FrameworkWorld) {
  this.plan.operations.clear();
  addBookings(this);
  this.data.lifecycle = JSON.parse(this.plan.entitySpecs().find((s) => JSON.parse(s).entity === 'booking')!).lifecycles.state;
  assert.deepEqual(this.data.lifecycle.transitions.confirm.from, ['states.held']);
});

Given('cancelled while held or confirmed', function (this: FrameworkWorld) {
  assert.deepEqual(this.data.lifecycle.transitions.cancel.from, ['states.held', 'states.confirmed']);
});

When(/^the page lists a booking that is (held|confirmed|cancelled)$/, async function (this: FrameworkWorld, state: string) {
  this.data.booking = await seedBooking(this, await seedRoom(this, '3.14', 'Pi'), state.toUpperCase());
  await openList(this, 'listBookings');
});

const OFFERED: Record<string, string[]> = { 'confirm and cancel': ['confirmBooking', 'cancelBooking'], 'cancel only': ['cancelBooking'], neither: [] };

Then(/^it offers (confirm and cancel|cancel only|neither)$/, async function (this: FrameworkWorld, offered: string) {
  const booking = listed((await adminPage(this)).page, this.data.booking);
  await booking.waitFor();
  assert.deepEqual(await offersOn(this, booking, 'booking'), OFFERED[offered]);
});

// Found by something other than an ID
Given('rooms are removed by their code', function (this: FrameworkWorld) {
  this.plan.operations.clear();
  addRooms(this);
  this.plan.op('removeRoom', {
    kind: 'mutation',
    sdl: `(code: String! @spec(path: "entities.room.properties.code")): Boolean! @effect(kind: DESTRUCTIVE) ${this.plan.allow()} @spec(removes: ["entities.room"])`,
    handler: async ({ tx, args }) => (await tx`delete from admin_rooms where code = ${args.code}`).count > 0,
  });
});

When('the person chooses to remove the listed room 3.14', async function (this: FrameworkWorld) {
  await seedRoom(this, '2.72', 'E');
  await seedRoom(this, '3.14', 'Pi');
  await choose(this, listed(await openList(this, 'listRooms'), '3.14 Pi'), 'room', 'removeRoom');
});

Then('room 3.14 is removed without its code being typed', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await confirm(page);
  await eventually(async () => assert.deepEqual((await this.rows('select code from admin_rooms')).map((r) => r.code), ['2.72']));
});

// A name that only looks right
Given('a listed booking holds the ID of its room', async function (this: FrameworkWorld) {
  this.plan.operations.clear();
  addBookings(this);
  this.data.room = await seedRoom(this, '3.14', 'Pi');
  this.data.booking = await seedBooking(this, this.data.room);
});

Given("holding a room takes the room's code, in an argument named room", function (this: FrameworkWorld) {
  // Both act on a booking, whose own property `room` is the room's ID: the first says that its argument is a
  // room's code, and the second leaves only the name to go by.
  const holds = (name: string, room: string) =>
    this.plan.op(name, {
      kind: 'mutation',
      sdl: `(booking: ID! @spec(path: "entities.booking"), room: String!${room}): BookingPayload! @effect(kind: WRITE) ${this.plan.allow()} @spec(changes: ["entities.booking.properties.room"])`,
      handler: () => {
        throw new Error('no case holds a room');
      },
    });
  holds('holdRoom', ' @spec(path: "entities.room.properties.code")');
  holds('holdOtherRoom', '');
});

/** Opens the form from the listed booking, so that the page has the booking's room ID at hand. */
async function openFromBooking(world: FrameworkWorld, operation: string): Promise<void> {
  const booking = listed(await openList(world, 'listBookings'), world.data.booking);
  assert.ok((await valueOf(booking, 'room').innerText()).includes(world.data.room), "the list doesn't show the booking's room ID");
  await choose(world, booking, 'booking', operation);
}

async function assertRoomBoxEmpty(world: FrameworkWorld): Promise<void> {
  const admin = await adminPage(world);
  await box(admin.page, 'room').waitFor();
  await settled(admin);
  assert.equal(await box(admin.page, 'booking').inputValue(), world.data.booking, "the form isn't about the booking");
  assert.equal(await box(admin.page, 'room').inputValue(), '');
}

When('the person opens the form for holding a room', async function (this: FrameworkWorld) {
  await openFromBooking(this, 'holdRoom');
});

Then("the room box is empty, and the booking's room ID isn't in it", async function (this: FrameworkWorld) {
  await assertRoomBoxEmpty(this);
  await openFromBooking(this, 'holdOtherRoom');
  await assertRoomBoxEmpty(this);
});

// A state that changed meanwhile
Given('the page lists a booking as held', async function (this: FrameworkWorld) {
  this.plan.operations.clear();
  addBookings(this);
  this.data.booking = await seedBooking(this, await seedRoom(this, '3.14', 'Pi'));
  const booking = listed(await openList(this, 'listBookings'), this.data.booking);
  assert.equal((await valueOf(booking, 'state').innerText()).trim(), 'HELD');
});

Given('someone else has cancelled it since', async function (this: FrameworkWorld) {
  await this.rows(`update admin_bookings set state = 'CANCELLED'`);
});

When('the person confirms it', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await choose(this, listed(page, this.data.booking), 'booking', 'confirmBooking');
  await press(submitButton(page));
});

Then('they see why it was refused', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await screen(page).getByText('The booking is already cancelled.').waitFor();
});

Then('the list no longer shows it as held', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await page.goBack();
  await screen(page).getByRole('heading', { level: 1, name: 'listBookings' }).waitFor();
  const state = valueOf(listed(page, this.data.booking), 'state');
  await eventually(async () => assert.equal((await state.innerText({ timeout: 1_000 })).trim(), 'CANCELLED'));
});

// An operation that names no record's kind
Given('an operation takes two IDs and says of neither what it is', async function (this: FrameworkWorld) {
  notesService(this);
  this.plan.op('mergeNotes', { kind: 'mutation', sdl: `(from: ID!, into: ID!): Boolean! @effect(kind: WRITE) ${this.plan.allow()}`, handler: () => true });
});

When('the person opens it', async function (this: FrameworkWorld) {
  await openOperation(this, 'mergeNotes');
});

Then('it has a form with a box for each ID', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  const [from, into] = [await seedAdminNote(this, 'Milk'), await seedAdminNote(this, 'Eggs')];
  await box(admin.page, 'from').fill(from);
  await box(admin.page, 'into').fill(into);
  await press(submitButton(admin.page));
  await eventually(() => assert.equal(callsTo(admin, 'mergeNotes').length, 1));
  const { from: sentFrom, into: sentInto } = callsTo(admin, 'mergeNotes')[0]!.variables;
  assert.deepEqual([sentFrom, sentInto], [from, into]);
});
