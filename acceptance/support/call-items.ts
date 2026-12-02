// The items query over GraphQL with whatever credentials a step gives, as a caller would send it.
import type { FrameworkWorld } from './world.ts';
import { request } from './http.ts';

const ITEMS = '{ items { id title } }';

/** POSTs the items query with the given credentials, as a caller would. */
export async function callItems(world: FrameworkWorld, headers: Record<string, string>, query = '') {
  const service = await world.service();
  await world.baseline();
  const r = await request(`${service.url}/graphql${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/graphql-response+json, application/json', ...headers },
    body: JSON.stringify({ query: ITEMS }),
  });
  world.response = r;
  world.responses.push(r);
  return r;
}

