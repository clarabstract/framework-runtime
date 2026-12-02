// A link between two entities for the cases that need one: a note's `tag`, a nullable link to a Tag.
// The default plan has no link (every other case's schema, contract and answers stay as they were);
// a scenario asks for this one, before the service starts.
import assert from 'node:assert/strict';
import type { FrameworkWorld } from './world.ts';
import { seedLinkedNote, seedTag, type Seeded } from './seed.ts';

export type LinkForm = 'the bare ID' | 'the whole tag';

export interface LinkedNote {
  note: Seeded;
  tag: Seeded;
}

/**
 * Gives Note a `tag: Tag` field, the notes table a `tag_id` column, and the service a `note(id)` query
 * whose handler returns the link in `form`: the tag's ID alone, or the tag loaded whole (`{ id, label }`).
 * What the handler returned for the link, each time it ran, is kept in `world.data.linkReturned`.
 */
export function linkNotesToTags(world: FrameworkWorld, form: LinkForm = 'the bare ID'): void {
  assert.ok(!world.started, 'the link must be added before the service starts');
  if (world.data.noteTagLink) {
    world.data.noteTagLink = form;
    return;
  }
  world.data.noteTagLink = form;
  const plan = world.plan;
  const before = plan.types[0]!;
  plan.types[0] = before.replace(/(type Note @spec\(path: "entities\.note"\) \{[^}]*?)\n\}/, '$1\n  tag: Tag\n}');
  assert.notEqual(plan.types[0], before, 'the Note type was not found in the base types');
  // The link's foreign key carries the tenant, as pg-tenant-guard asks of a link between tenant tables.
  plan.superuserSql.push(
    'ALTER TABLE notes ADD COLUMN tag_id uuid, ADD CONSTRAINT notes_tag_fkey FOREIGN KEY (tenant_id, tag_id) REFERENCES tags (tenant_id, id)',
  );
  const returned: unknown[] = (world.data.linkReturned = []);
  plan.op('note', {
    kind: 'query',
    get sdl() {
      return `(id: ID!): Note ${plan.allow()}`;
    },
    handler: async ({ tx, args }) => {
      const [r] = await tx`
        select n.id, n.title, n.author_id, n.tag_id, t.label
        from notes n left join tags t on t.id = n.tag_id
        where n.id = ${args.id}`;
      if (!r) return null;
      const tag = r.tag_id === null ? null : world.data.noteTagLink === 'the whole tag' ? { id: r.tag_id, label: r.label } : r.tag_id;
      returned.push(tag);
      return { id: r.id, title: r.title, authorId: r.author_id, tag };
    },
  });
}

export const LINKED_NOTE_TITLE = 'Milk';
export const LINKED_TAG_LABEL = 'groceries-tag-label';

/** A note in household A (the default caller's) linked to a tag there; kept in `world.data.linked`. */
export async function seedNoteLinkedToTag(world: FrameworkWorld): Promise<LinkedNote> {
  assert.ok(world.data.noteTagLink, 'linkNotesToTags was not called');
  const tag = await seedTag(world, 'A', LINKED_TAG_LABEL);
  const note = await seedLinkedNote(world, 'A', 'U', LINKED_NOTE_TITLE, tag);
  const linked: LinkedNote = { note, tag };
  world.data.linked = linked;
  return linked;
}
