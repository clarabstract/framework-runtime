import { newId } from 'service-surfaces-host';
import type { FrameworkWorld } from './world.ts';

/** A note-adding mutation, or a query, allowed to `roles`; its document is kept for the call. */
export function addGuarded(world: FrameworkWorld, name: string, kind: 'query' | 'mutation', roles: string[], effect?: 'WRITE' | 'DESTRUCTIVE') {
  if (kind === 'query') {
    world.plan.op(name, { kind, sdl: `: [Note!]! @allow(roles: [${roles.join(', ')}])`, handler: world.plan.operations.get('notes')!.handler });
    world.data.documents = { ...(world.data.documents ?? {}), [name]: `query { ${name} { id } }` };
  } else {
    world.plan.op(name, {
      kind,
      sdl: `(title: String!): AddNotePayload! @effect(kind: ${effect ?? 'WRITE'}) @allow(roles: [${roles.join(', ')}])`,
      handler: async ({ tx, args }) => {
        const [row] = await tx`insert into notes (id, title) values (${newId()}, ${args.title}) returning id, title, author_id`;
        return { note: { id: row!.id, title: row!.title, authorId: row!.author_id }, errors: [] };
      },
    });
    world.data.documents = { ...(world.data.documents ?? {}), [name]: `mutation { ${name}(title: "${name} note") { note { id } errors { __typename } } }` };
  }
  world.data.target = name;
}
