import { Given } from '@cucumber/cucumber';
import type { FrameworkWorld } from '../../support/world.ts';

/** For each shape: the types to add, the query's return type, and the field the refusal should name. */
const SHAPES: Record<string, { types: string; returns: string; field: string }> = {
  'a payer that is a Person or a Company': {
    types: `type Person { name: String! }\ntype Company { name: String! }\nunion Payer = Person | Company\ntype Bill { total: String! payer: Payer! }`,
    returns: 'Bill',
    field: 'payer',
  },
  'a party typed by the interface Contact': {
    types: `interface Contact { name: String! }\ntype Person implements Contact { name: String! }\ntype Deal { title: String! party: Contact! }`,
    returns: 'Deal',
    field: 'party',
  },
  'a grid typed [[Int!]!]!': {
    types: 'type Board { name: String! grid: [[Int!]!]! }',
    returns: 'Board',
    field: 'grid',
  },
  'tags typed [String]!': {
    types: 'type Labels { name: String! tags: [String]! }',
    returns: 'Labels',
    field: 'tags',
  },
  'a notes field that takes a format argument': {
    types: 'type Visit { name: String! notes(format: String): String }',
    returns: 'Visit',
    field: 'notes',
  },
  'a payload field typed Query': {
    types: 'type Escape { name: String! root: Query! }',
    returns: 'Escape',
    field: 'root',
  },
  'a payload field typed Mutation': {
    types: 'type Escape { name: String! root: Mutation! }',
    returns: 'Escape',
    field: 'root',
  },
};

Given('a query whose response would hold {}', function (this: FrameworkWorld, shape: string) {
  const s = SHAPES[shape];
  if (!s) return 'pending';
  this.plan.types.push(s.types);
  this.plan.op('shapeQuery', { kind: 'query', sdl: `: ${s.returns} @allow(roles: [CHAT, SCRIPT])`, handler: () => null });
  this.data.names = { 'the query': 'shapeQuery', 'the type': s.returns, 'the field': s.field };
  return undefined;
});

Given('a Booking whose room links to a Room entity', function (this: FrameworkWorld) {
  this.plan.types.push(`type Booking @spec(path: "entities.booking") {\n  id: ID!\n  room: Room!\n}`);
  this.plan.op('booking', { kind: 'query', sdl: '(id: ID!): Booking @allow(roles: [CHAT, SCRIPT])', handler: () => null });
});

Given('Room has a union-typed field', function (this: FrameworkWorld) {
  this.plan.types.push(`type Person { name: String! }
type Company { name: String! }
union Occupant = Person | Company
type Room @spec(path: "entities.room") {
  id: ID!
  name: String!
  occupant: Occupant
}
type RoomName @spec(path: "entities.room") {
  id: ID!
  name: String!
}`);
  // Every entity's label has to be on something an operation returns, so the room is returned without its occupant.
  this.plan.op('roomName', { kind: 'query', sdl: '(id: ID!): RoomName @allow(roles: [CHAT, SCRIPT])', handler: () => null });
});

Given("a mutation whose payload's errors are NotFound or SlotTaken", function (this: FrameworkWorld) {
  this.plan.types.push(`type SlotTaken implements Error {
  message: String!
}
union BookSlotError = NotFound | SlotTaken
type BookSlotPayload {
  slot: String
  errors: [BookSlotError!]!
}`);
  this.plan.op('bookSlot', {
    kind: 'mutation',
    sdl: '(slot: String!): BookSlotPayload! @effect(kind: WRITE) @allow(roles: [CHAT])',
    handler: ({ args }) => ({ slot: args.slot, errors: [] }),
  });
});
