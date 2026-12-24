// Rows put in place as the superuser (who skips row-level security), as a
// migration or another service would, so a case's setup doesn't depend on
// the service under test.
import { newId } from 'service-surfaces-host';
import { encodeId } from './ids.ts';
import type { FrameworkWorld } from './world.ts';

export interface Seeded {
  uuid: string;
  wire: string;
  title: string;
}

export async function seedItems(world: FrameworkWorld, household: string, titles: string[]): Promise<Seeded[]> {
  const db = await world.prepareDatabase();
  const tenant = world.householdUuid(household);
  const out: Seeded[] = [];
  for (const title of titles) {
    const uuid = newId();
    await db.su`insert into items (tenant_id, id, title) values (${tenant}, ${uuid}, ${title})`;
    out.push({ uuid, wire: encodeId(uuid)!, title });
  }
  const all = (world.data.items ??= {}) as Record<string, Seeded[]>;
  (all[household] ??= []).push(...out);
  return out;
}

export async function seedNote(world: FrameworkWorld, household: string, author: string, title: string): Promise<Seeded> {
  const db = await world.prepareDatabase();
  const uuid = newId();
  await db.su`insert into notes (tenant_id, id, title, author_id) values (${world.householdUuid(household)}, ${uuid}, ${title}, ${world.userUuid(author)})`;
  return { uuid, wire: encodeId(uuid)!, title };
}

export async function seedTag(world: FrameworkWorld, household: string, label: string): Promise<Seeded> {
  const db = await world.prepareDatabase();
  const uuid = newId();
  await db.su`insert into tags (tenant_id, id, label) values (${world.householdUuid(household)}, ${uuid}, ${label})`;
  return { uuid, wire: encodeId(uuid)!, title: label };
}

/** A note linked to a tag: needs the notes table's tag_id column (support/note-tag-link.ts). */
export async function seedLinkedNote(world: FrameworkWorld, household: string, author: string, title: string, tag: Seeded): Promise<Seeded> {
  const db = await world.prepareDatabase();
  const uuid = newId();
  await db.su`insert into notes (tenant_id, id, title, author_id, tag_id) values (${world.householdUuid(household)}, ${uuid}, ${title}, ${world.userUuid(author)}, ${tag.uuid})`;
  return { uuid, wire: encodeId(uuid)!, title };
}

let roleCounter = 0;

/** A cluster-wide role name no other scenario uses. */
export function uniqueRole(label: string): string {
  return `acc_${label}_${process.pid}_${++roleCounter}`;
}
