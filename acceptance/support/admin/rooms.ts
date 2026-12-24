// Rooms, for the cases about labels: a room has a code and a name, and one query returns them.
import { newId } from 'service-surfaces-host';
import { ROLES } from '../cluster.ts';
import { declaredError } from '../handler-results.ts';
import { encodeId } from '../ids.ts';
import { baseTables, walledTable } from '../service.ts';
import { uuidOf, type FrameworkWorld } from '../world.ts';

export const ROOM_TABLE = walledTable('admin_rooms', 'code text NOT NULL, name text NOT NULL', ROLES.service);

/** Changes the entity specs on top of whatever earlier steps changed. */
export function editSpecs(world: FrameworkWorld, edit: (specs: Record<string, Record<string, any>>) => void): void {
  const before = world.plan.editEntitySpecs;
  world.plan.editEntitySpecs = (specs) => {
    before?.(specs);
    edit(specs);
  };
}

/** Adds rooms, labelled by their code and then their name, and the query listRooms to the plan's service. */
export function addRooms(world: FrameworkWorld): void {
  if (world.data.rooms) return;
  world.data.rooms = {};
  const { plan } = world;
  plan.tables = `${plan.tables ?? baseTables(plan.login)}\n${ROOM_TABLE}`;
  plan.types.push(`
type Room @spec(path: "entities.room") {
  id: ID!
  code: String!
  name: String!
}`);
  plan.op('listRooms', {
    kind: 'query',
    sdl: `: [Room!]! ${plan.allow()}`,
    handler: async ({ tx }) => tx`select id, code, name from admin_rooms order by id`,
  });
  editSpecs(world, (specs) => {
    specs.room!.label = '{properties.code} {properties.name}';
    specs.room!.identity['same-when'] = 'Two rooms are the same when they have the same {properties.code}.';
  });
}

/** A room put in place behind the service's back; its ID as the page would show it. */
export async function seedRoom(world: FrameworkWorld, code: string, name: string): Promise<string> {
  const db = await world.prepareDatabase();
  const id = newId();
  await db.su`insert into admin_rooms (tenant_id, id, code, name) values (${world.householdUuid('A')}, ${id}, ${code}, ${name})`;
  return encodeId(id)!;
}

const BOOKING_TABLE = walledTable('admin_bookings', `guest text, room_id uuid NOT NULL, state text NOT NULL DEFAULT 'HELD'`, ROLES.service);
const toBooking = (r: any) => ({ id: r.id, guest: r.guest, room: r.room_id, state: r.state });

/** Adds bookings of rooms: held at first, confirmed while held, cancelled while held or confirmed. */
export function addBookings(world: FrameworkWorld): void {
  addRooms(world);
  if (world.data.bookings) return;
  world.data.bookings = {};
  const { plan } = world;
  plan.tables = `${plan.tables}\n${BOOKING_TABLE}`;
  plan.types.push(`
enum BookingState @spec(path: "entities.booking.lifecycles.state") {
  HELD
  CONFIRMED
  CANCELLED
}

type Booking @spec(path: "entities.booking") {
  id: ID!
  guest: String
  room: Room!
  state: BookingState!
}

"""The booking isn't in a state that allows it."""
type WrongState implements Error {
  message: String!
}

union BookingError = NotFound | WrongState

type BookingPayload {
  booking: Booking
  errors: [BookingError!]!
}`);
  plan.op('listBookings', {
    kind: 'query',
    sdl: `: [Booking!]! ${plan.allow()}`,
    handler: async ({ tx }) => (await tx`select * from admin_bookings order by id`).map(toBooking),
  });
  const move = (name: string, transition: string, from: string[], to: string, effect: string) =>
    plan.op(name, {
      kind: 'mutation',
      sdl: `(id: ID!): BookingPayload! @effect(kind: ${effect}) ${plan.allow()} @spec(performs: ["entities.booking.lifecycles.state.transitions.${transition}"])`,
      handler: async ({ tx, args }) => {
        const [booking] = await tx`select * from admin_bookings where id = ${args.id}`;
        if (!booking) return { booking: null, errors: [declaredError('NotFound', { message: 'There is no such booking.' })] };
        if (!from.includes(booking.state)) return { booking: null, errors: [declaredError('WrongState', { message: `The booking is already ${booking.state.toLowerCase()}.` })] };
        const [row] = await tx`update admin_bookings set state = ${to} where id = ${args.id} returning *`;
        return { booking: toBooking(row), errors: [] };
      },
    });
  move('confirmBooking', 'confirm', ['HELD'], 'CONFIRMED', 'WRITE');
  move('cancelBooking', 'cancel', ['HELD', 'CONFIRMED'], 'CANCELLED', 'DESTRUCTIVE');
  editSpecs(world, (specs) => {
    specs.booking!.label = '{properties.guest}';
    specs.booking!.properties.state = { type: 'lifecycles.state', required: true };
    specs.booking!.lifecycles = {
      state: {
        starts: 'states.held',
        states: { held: 'the room is kept for the guest', confirmed: 'the guest is coming', cancelled: 'the room is free again' },
        transitions: {
          confirm: { from: ['states.held'], to: 'states.confirmed' },
          cancel: { from: ['states.held', 'states.confirmed'], to: 'states.cancelled' },
        },
        final: ['states.cancelled'],
      },
    };
  });
}

/** Adds the query `room`, which finds one by its ID. */
export function addRoomLookup(world: FrameworkWorld, options: { roles?: string[]; fails?: boolean } = {}): void {
  const allow = options.roles ? `@allow(roles: [${options.roles.join(', ')}])` : world.plan.allow();
  world.plan.op('room', {
    kind: 'query',
    sdl: `(id: ID!): Room ${allow}`,
    handler: async ({ tx, args }) => {
      if (options.fails) throw new Error('the rooms could not be read');
      return (await tx`select id, code, name from admin_rooms where id = ${args.id}`)[0] ?? null;
    },
  });
}

/** A booking put in place behind the service's back; its ID as the page would show it. */
export async function seedBooking(world: FrameworkWorld, room: string, state = 'HELD', guest: string | null = 'Ada'): Promise<string> {
  const db = await world.prepareDatabase();
  const id = newId();
  await db.su`insert into admin_bookings (tenant_id, id, guest, room_id, state) values (${world.householdUuid('A')}, ${id}, ${guest}, ${uuidOf(room)}, ${state})`;
  return encodeId(id)!;
}
