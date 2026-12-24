import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { listed, openList, valueOf } from '../../support/admin/actions.ts';
import { adminPage, callsTo, settled } from '../../support/admin/admin-page.ts';
import { notesService, seedAdminNote } from '../../support/admin/notes.ts';
import { addBookings, addRoomLookup, seedBooking, seedRoom } from '../../support/admin/rooms.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// "rooms are labelled by their code and then their name" is in steps/shared/admin-rooms.steps.ts.
When('the page lists the room 3.14, called Pi', async function (this: FrameworkWorld) {
  this.data.room = await seedRoom(this, '3.14', 'Pi');
  await openList(this, 'listRooms');
});

Then('it is shown as 3.14 Pi', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const heading = listed(page, this.data.room).getByRole('heading').first();
  await heading.filter({ hasText: '3.14 Pi' }).waitFor();
});

// A linked record
async function bookingOfPi(world: FrameworkWorld): Promise<void> {
  world.plan.operations.clear();
  addBookings(world);
  world.data.room = await seedRoom(world, '3.14', 'Pi');
  world.data.booking = await seedBooking(world, world.data.room);
}

Given('a booking links to the room labelled 3.14 Pi', async function (this: FrameworkWorld) {
  await bookingOfPi(this);
});

Given('a booking links to a room', async function (this: FrameworkWorld) {
  await bookingOfPi(this);
});

Given('the service has a query that finds a room by its ID', function (this: FrameworkWorld) {
  addRoomLookup(this);
});

Given('the service has no query that finds a room by its ID', function (this: FrameworkWorld) {
  assert.ok(![...this.plan.operations.values()].some((o) => o.kind === 'query' && o.sdl.includes('ID')));
});

Given("the person's roles don't allow the query that finds one", function (this: FrameworkWorld) {
  addRoomLookup(this, { roles: ['SCRIPT'] });
  this.data.person = { tenants: { A: ['CHAT'] } };
});

Given('the query that finds one fails', function (this: FrameworkWorld) {
  addRoomLookup(this, { fails: true });
  this.data.lookupFails = true;
});

When('the page shows the booking', async function (this: FrameworkWorld) {
  await openList(this, 'listBookings');
});

Then('its room is shown as 3.14 Pi', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await valueOf(listed(page, this.data.booking), 'room').getByText('3.14 Pi', { exact: true }).waitFor();
});

Then('its room is shown by its ID', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await settled(admin);
  assert.equal(callsTo(admin, 'room').length > 0, this.data.lookupFails === true, 'whether the page looked the room up');
  const room = await valueOf(listed(admin.page, this.data.booking), 'room').innerText();
  assert.ok(room.includes(this.data.room), `the room is shown as ${room}`);
  assert.ok(!room.includes('3.14') && !room.includes('Pi'), `the room is shown as ${room}`);
});

Then('the rest of the booking is shown as usual', async function (this: FrameworkWorld) {
  const booking = listed((await adminPage(this)).page, this.data.booking);
  assert.match(await booking.getByRole('heading').first().innerText(), /\bAda\b/);
  assert.equal((await valueOf(booking, 'guest').innerText()).trim(), 'Ada');
  assert.equal((await valueOf(booking, 'state').innerText()).trim(), 'HELD');
});

// An empty label
Given('notes are labelled by their title, which can be left out', function (this: FrameworkWorld) {
  notesService(this, { titleOptional: true });
  assert.ok(this.plan.entitySpecs().some((s) => JSON.parse(s).label === '{properties.title}'));
});

When('the page lists a note with no title', async function (this: FrameworkWorld) {
  this.data.note = await seedAdminNote(this, null);
  await openList(this, 'listNotes');
});

Then('it is shown by its ID', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  const heading = (await listed(page, this.data.note).getByRole('heading').first().innerText()).replace(/\s+/g, ' ').trim();
  // The page numbers the items of a list.
  assert.match(heading, new RegExp(`^(1 )?${this.data.note}$`));
});
