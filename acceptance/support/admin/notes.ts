// A service that keeps notes, with the operations the admin cases name. Each scenario starts from it and
// changes what it is about.
import { newId } from 'service-surfaces-host';
import { declaredError } from '../handler-results.ts';
import { encodeId } from '../ids.ts';
import { ROLES } from '../cluster.ts';
import { walledTable, baseTables } from '../service.ts';
import type { FrameworkWorld } from '../world.ts';

export const NOTE_TABLE = walledTable('admin_notes', `title text, body text, tags text[] NOT NULL DEFAULT '{}'`, ROLES.service);

const toNote = (r: any) => ({ id: r.id, title: r.title, text: r.body, tags: r.tags });

export interface NotesOptions {
  /** `title: String` in place of `title: String!`. */
  titleOptional?: boolean;
  /** addNote reports TitleTaken for a title there already. */
  uniqueTitles?: boolean;
  /** Roles for each operation, by name. Default: every role of the plan. */
  allow?: Record<string, string[]>;
}

/** Makes the plan's service the notes service, with the given operations and no others. */
export function notesService(world: FrameworkWorld, options: NotesOptions = {}): void {
  const { plan } = world;
  const bang = options.titleOptional ? '' : '!';
  const allow = (name: string) => `@allow(roles: [${(options.allow?.[name] ?? plan.roles).join(', ')}])`;
  plan.operations.clear();
  plan.tables = `${baseTables(plan.login)}\n${NOTE_TABLE}`;
  plan.types.push(`
type Note @spec(path: "entities.note") {
  id: ID!
  title: String${bang}
  text: String
  tags: [String!]!
}

type NoteList {
  notes: [Note!]!
}

"""A note has that title already."""
type TitleTaken implements Error {
  message: String!
}

union AddNoteError = TitleTaken

type AddNotePayload {
  note: Note
  errors: [AddNoteError!]!
}

union NoteGoneError = NotFound

type RenameNotePayload {
  note: Note
  errors: [NoteGoneError!]!
}

type RemoveNotePayload {
  id: ID
  errors: [NoteGoneError!]!
}`);
  plan.types.shift();
  plan.op('listNotes', {
    kind: 'query',
    sdl: `: NoteList! ${allow('listNotes')}`,
    handler: async ({ tx }) => ({ notes: (await tx`select * from admin_notes order by id`).map(toNote) }),
  });
  plan.op('addNote', {
    kind: 'mutation',
    sdl: `(title: String${bang}, text: String, tags: [String!]): AddNotePayload! @effect(kind: WRITE) ${allow('addNote')} @spec(creates: ["entities.note"])`,
    handler: async ({ tx, args }) => {
      if (options.uniqueTitles && (await tx`select 1 from admin_notes where title = ${args.title}`).length) {
        return { note: null, errors: [declaredError('TitleTaken', { message: `The title ${args.title} is already taken.` })] };
      }
      const [row] = await tx`insert into admin_notes (id, title, body, tags) values (${newId()}, ${args.title ?? null}, ${args.text ?? null}, ${args.tags ?? []}) returning *`;
      return { note: toNote(row), errors: [] };
    },
  });
  plan.op('renameNote', {
    kind: 'mutation',
    sdl: `(id: ID!, title: String! @spec(path: "entities.note.properties.title")): RenameNotePayload! @effect(kind: WRITE, idempotent: true) ${allow('renameNote')} @spec(changes: ["entities.note.properties.title"])`,
    handler: async ({ tx, args }) => {
      const [row] = await tx`update admin_notes set title = ${args.title} where id = ${args.id} returning *`;
      return row ? { note: toNote(row), errors: [] } : { note: null, errors: [declaredError('NotFound', { message: 'There is no such note.' })] };
    },
  });
  plan.op('removeNote', {
    kind: 'mutation',
    sdl: `(id: ID!): RemoveNotePayload! @effect(kind: DESTRUCTIVE) ${allow('removeNote')} @spec(removes: ["entities.note"])`,
    handler: async ({ tx, args }) => {
      const { count } = await tx`delete from admin_notes where id = ${args.id}`;
      return count ? { id: args.id, errors: [] } : { id: null, errors: [declaredError('NotFound', { message: 'There is no such note.' })] };
    },
  });
}

/** A note put in place behind the service's back; its ID as the page would show it. */
export async function seedAdminNote(world: FrameworkWorld, title: string | null, household = 'A'): Promise<string> {
  const db = await world.prepareDatabase();
  const id = newId();
  await db.su`insert into admin_notes (tenant_id, id, title) values (${world.householdUuid(household)}, ${id}, ${title})`;
  return encodeId(id)!;
}

export async function noteTitles(world: FrameworkWorld): Promise<(string | null)[]> {
  return (await world.rows('select title from admin_notes order by id')).map((r) => r.title);
}
