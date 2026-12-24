// responses.same-everywhere: one booking, read over REST, JSON-RPC, Connect and MCP.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { declaredError } from '../../support/handler-results.ts';
import { encodeId } from '../../support/ids.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Outcome, Surface } from '../../support/surfaces.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';

interface BookingData {
  id: string;
  start: string;
  status: string;
  price: { amount: string; currency: string };
  room: { id: string; name: string };
  guests: { id: string; name: string }[];
  notes: string;
}

const wire = (uuid: string) => encodeId(uuid)!;

const BOOKING_TYPE = (withNotes: boolean) => `type Booking @spec(path: "entities.booking") {
  id: ID!
  start: DateTime!
  status: BookingStatus!
  price: Money!
  room: Room!
  guests: [Guest!]!${withNotes ? '\n  notes(format: String): String' : ''}
}`;

Given('the entity specs make Booking, Room and Guest entities', function (this: FrameworkWorld) {
  this.plan.types.push(`type Room @spec(path: "entities.room") {
  id: ID!
  name: String!
}

type Guest @spec(path: "entities.guest") {
  id: ID!
  name: String!
}

enum BookingStatus {
  HELD
  CONFIRMED
}`);
  this.data.bookingEntity = true;
});

Given('Money a value type', function (this: FrameworkWorld) {
  // A value type: an object type that is not an entity (no entities.* spec path).
  this.plan.types.push(`type Money {
  amount: Decimal!
  currency: String!
}`);
});

Given('a Booking with a start, a price in Money, one room, two guests', function (this: FrameworkWorld) {
  assert.ok(this.data.bookingEntity);
  const booking: BookingData = {
    id: newId(),
    start: '2026-11-26T09:00:00Z',
    status: 'CONFIRMED',
    price: { amount: '120.50', currency: 'EUR' },
    room: { id: newId(), name: 'Garden room' },
    guests: [
      { id: newId(), name: 'Ada' },
      { id: newId(), name: 'Grace' },
    ],
    notes: 'late arrival',
  };
  this.data.booking = booking;
  this.plan.types.push(BOOKING_TYPE(false));
  this.data.bookingTypeIndex = this.plan.types.length - 1;
  this.plan.types.push(`"""The room is already held for that time."""
type BookingConflict implements Error {
  message: String!
  booking: Booking!
}

union HoldBookingError = BookingConflict

type HoldBookingPayload {
  booking: Booking
  errors: [HoldBookingError!]!
}

type BookingPage {
  items: [Booking!]!
  next: Cursor
}`);
  const allow = this.plan.allow();
  this.plan.op('booking', { kind: 'query', sdl: `(id: ID!): Booking ${allow}`, handler: ({ args }) => (args.id === booking.id ? booking : null) });
  this.plan.op('bookings', { kind: 'query', sdl: `: BookingPage! ${allow}`, handler: () => ({ items: [booking], next: null }) });
  this.plan.op('holdBooking', {
    kind: 'mutation',
    sdl: `(roomId: ID!): HoldBookingPayload! @effect(kind: WRITE) ${allow}`,
    handler: () => ({ booking: null, errors: [declaredError('BookingConflict', { message: 'The room is already held for that time.', booking })] }),
  });
});

Given('a notes field that takes a format argument', function (this: FrameworkWorld) {
  this.plan.types[this.data.bookingTypeIndex] = BOOKING_TYPE(true);
});

When('a caller gets the booking over {surface}', async function (this: FrameworkWorld, surface: Surface) {
  this.markCalls();
  await this.callOver(surface, 'booking', { id: wire(this.data.booking.id) });
});

const bookingOf = (world: FrameworkWorld): { o: Outcome; data: any } => {
  const o = world.outcome;
  assert.ok(o, 'no call was made');
  assertRanOutcome(o);
  return { o, data: o.data };
};

/** An enum value as the surface sends it: its name, or over Connect protobuf's `<ENUM>_<VALUE>` form of it. */
const enumIs = (o: Outcome, sent: unknown, value: string, enumName: string) =>
  sent === value || (o.surface === 'Connect' && sent === `${enumName}_${value}`);

function assertBookingFields(o: Outcome, data: any, b: BookingData): void {
  const show = showOutcome(o);
  assert.equal(data?.id, wire(b.id), `the booking's ID: ${show}`);
  assert.ok(typeof data?.start === 'string' && Date.parse(data.start) === Date.parse(b.start), `the booking's start: ${show}`);
  assert.ok(enumIs(o, data?.status, b.status, 'BOOKING_STATUS'), `the booking's status: ${show}`);
}

Then("the response has the booking's ID, start and status", function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  assertBookingFields(o, data, this.data.booking);
});

Then('its price with both amount and currency', function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  assert.deepEqual(data.price, { amount: '120.50', currency: 'EUR' }, showOutcome(o));
});

/** A link as the case says each surface carries it: the bare ID, or over Connect a message holding only the ID. */
function assertLink(o: Outcome, value: unknown, id: string, what: string): void {
  if (o.surface === 'Connect') assert.deepEqual(value, { id }, `${what} over Connect: ${showOutcome(o)}`);
  else assert.equal(value, id, `${what}: ${showOutcome(o)}`);
}

Then("its room as the room's ID", function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  assertLink(o, data.room, wire(this.data.booking.room.id), 'the room');
});

Then('its guests as a list of two guest IDs', function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  const b = this.data.booking as BookingData;
  assert.ok(Array.isArray(data.guests) && data.guests.length === 2, `two guests: ${showOutcome(o)}`);
  b.guests.forEach((g, i) => assertLink(o, data.guests[i], wire(g.id), `guest ${i + 1}`));
});

Then('no notes', function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  assert.ok(!('notes' in data), `notes came back: ${showOutcome(o)}`);
  assert.ok(!o.text.includes(this.data.booking.notes), `the notes' text came back: ${showOutcome(o)}`);
});

// An entity inside an error
Given('a declared error that carries the conflicting booking', function (this: FrameworkWorld) {
  assert.match(this.plan.schemaText(), /type BookingConflict implements Error \{\s*message: String!\s*booking: Booking!/);
});

When('a call over {surface} ends in that error', async function (this: FrameworkWorld, surface: Surface) {
  this.markCalls();
  await this.callOver(surface, 'holdBooking', { roomId: wire(this.data.booking.room.id) });
  const o = this.outcome!;
  assert.equal(o.declared?.typename, 'BookingConflict', `the call didn't end in the declared error: ${showOutcome(o)}`);
});

Then("the error holds the conflicting booking's fields", function (this: FrameworkWorld) {
  const o = this.outcome!;
  const booking = o.declared?.fields.booking as any;
  assertBookingFields(o, booking, this.data.booking);
  assert.deepEqual(booking.price, { amount: '120.50', currency: 'EUR' }, showOutcome(o));
  this.data.inError = booking;
});

Then('its room as an ID', function (this: FrameworkWorld) {
  const o = this.outcome!;
  assertLink(o, this.data.inError.room, wire(this.data.booking.room.id), 'the room');
});

// A page of entities
When('a caller lists bookings over {surface}', async function (this: FrameworkWorld, surface: Surface) {
  this.markCalls();
  await this.callOver(surface, 'bookings', {});
});

Then('each booking on the page comes in full, with its room as an ID', function (this: FrameworkWorld) {
  const { o, data } = bookingOf(this);
  const b = this.data.booking as BookingData;
  assert.ok(Array.isArray(data.items) && data.items.length === 1, `one booking on the page: ${showOutcome(o)}`);
  for (const item of data.items) {
    assertBookingFields(o, item, b);
    assert.deepEqual(item.price, { amount: '120.50', currency: 'EUR' }, showOutcome(o));
    assertLink(o, item.room, wire(b.room.id), 'the room');
    assert.equal(item.guests?.length, 2, showOutcome(o));
    b.guests.forEach((g, i) => assertLink(o, item.guests[i], wire(g.id), `guest ${i + 1}`));
  }
});

// The form of a link
Then(/^its room is (?!shown )(.+)$/, function (this: FrameworkWorld, form: string) {
  const { o, data } = bookingOf(this);
  const id = wire(this.data.booking.room.id);
  switch (form) {
    case "the room's ID as a string":
      assert.equal(typeof data.room, 'string', showOutcome(o));
      assert.equal(data.room, id, showOutcome(o));
      return;
    case 'a message whose only field is that ID':
      assert.equal(o.surface, 'Connect');
      assert.deepEqual(data.room, { id }, showOutcome(o));
      // The contract itself: the room field's type is a message with one field, the ID.
      assert.match(this.plan.contract!.proto, /message \w+ \{\s*string id = 1;\s*\}/, 'no one-field message for the link in the contract');
      return;
    default:
      return 'pending';
  }
});
