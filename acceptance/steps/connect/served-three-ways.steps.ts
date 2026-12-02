// connect.served-three-ways: one query over each protocol connect-es speaks, compared with REST.
// Native gRPC is called with connect-node's gRPC client over HTTP/2, on the service's HTTP/2 port.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import { connectMethod, type CallOptions } from '../../support/surfaces.ts';
import { assertRanOutcome, resultList, showOutcome } from '../../support/surface-outcomes.ts';
import { request } from '../../support/http.ts';
import { seedItems } from '../../support/seed.ts';

const PROTOCOLS: Record<string, CallOptions['connect']> = {
  'Connect with JSON': 'json',
  'Connect with binary': 'binary',
  gRPC: 'grpc',
  'gRPC-Web': 'grpc-web',
  'Connect with GET': 'get',
};

When(/^a caller lists items over (Connect with JSON|Connect with binary|gRPC|gRPC-Web|Connect with GET)$/, async function (this: FrameworkWorld, protocol: string) {
  const how = PROTOCOLS[protocol]!;
  await seedItems(this, 'A', ['Alien', 'Dune', 'Heat']);
  const rest = await this.callOver('REST', 'items', {});
  assertRanOutcome(rest);
  this.data.restItems = rest.data;
  await this.callOver('Connect', 'items', {}, { connect: how });
  return undefined;
});

Then('they get the same items, fields and IDs as over REST', function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assertRanOutcome(o);
  const got = resultList(o, 'items');
  const rest = this.data.restItems as any[];
  assert.equal(rest.length, 3, `REST gave ${JSON.stringify(rest)}`);
  assert.deepEqual(got, rest, `${showOutcome(o)}\nREST: ${JSON.stringify(rest)}`);
});

// ---------- a page: a result that is an object, with a nullable cursor

const DEFAULT_PAGE = 2;

function addPage(world: FrameworkWorld): void {
  if (world.plan.operations.has('page')) return;
  world.plan.types.push(`type ItemPage {
  items: [Item!]!
  next: Cursor
}`);
  world.plan.op('page', {
    kind: 'query',
    sdl: `(first: Int, after: Cursor): ItemPage! ${world.plan.allow()}`,
    handler: async ({ tx, args }) => {
      // `first` left out is the default page size; given, it is used as it is (0 gives an empty page).
      const first = args.first ?? DEFAULT_PAGE;
      const after = (args.after as string | null | undefined) ?? '';
      const rows = await tx<{ id: string; title: string }[]>`select id, title from items where title > ${after} order by title limit ${first + 1}`;
      const items = rows.slice(0, first);
      return { items, next: rows.length > first ? items.at(-1)!.title : null };
    },
  });
}

Given('a query returning a page with items and a next cursor', async function (this: FrameworkWorld) {
  addPage(this);
  await seedItems(this, 'A', ['Alien', 'Dune', 'Heat']);
});

When('a caller calls its method', async function (this: FrameworkWorld) {
  await this.callOver('Connect', 'page', {});
});

Then("the response message's own fields are items and next", async function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assertRanOutcome(o);
  const method = connectMethod(this.plan.contract!.service, 'page');
  const fields = method.output.fields.map((f) => f.name).sort();
  assert.deepEqual(fields, ['items', 'next'], `${method.output.typeName} has fields ${fields.join(', ')}`);
  const data = o.data as Record<string, unknown>;
  assert.deepEqual(Object.keys(data).sort(), ['items', 'next'], showOutcome(o));
  assert.equal((data.items as unknown[]).length, DEFAULT_PAGE, showOutcome(o));
});

Given('a query with an optional first argument and a nullable next', async function (this: FrameworkWorld) {
  addPage(this);
  await seedItems(this, 'A', ['Alien', 'Dune', 'Heat']);
});

When(/^a caller lists items over (Connect with binary|gRPC) with first left out$/, async function (this: FrameworkWorld, protocol: string) {
  const how = PROTOCOLS[protocol]!;
  const first = await this.callOver('Connect', 'page', {}, { connect: how });
  assertRanOutcome(first);
  this.data.firstPage = first;
  const next = (first.data as any).next;
  if (typeof next === 'string' && next !== '') {
    this.data.lastPage = await this.callOver('Connect', 'page', { after: next }, { connect: how });
  }
  return undefined;
});

Then('the page holds the default number of items, not none', function (this: FrameworkWorld) {
  const o = this.data.firstPage;
  assert.equal((o.data as any).items.length, DEFAULT_PAGE, `expected the default page of ${DEFAULT_PAGE}: ${showOutcome(o)}`);
  const firstArgs = this.plan.calls.filter((c) => c.operation === 'page')[0]?.args as Record<string, unknown>;
  this.log(`The handler was given ${JSON.stringify(firstArgs)}`);
});

Then('on the last page next is unset, not an empty string', function (this: FrameworkWorld) {
  const first = this.data.firstPage;
  assert.ok(typeof (first.data as any).next === 'string' && (first.data as any).next !== '', `the first page has no next cursor: ${showOutcome(first)}`);
  const o = this.data.lastPage;
  assert.ok(o, 'no last page was fetched');
  assertRanOutcome(o);
  const data = o.data as Record<string, unknown>;
  assert.equal((data.items as unknown[]).length, 1, showOutcome(o));
  // The response as JSON with zero values written out: an unset wrapper is absent, an empty string would be "".
  assert.ok(!('next' in data) || data.next === null, `expected next unset; got ${JSON.stringify(data.next)}: ${showOutcome(o)}`);
});

// ---------- no GET for a mutation

When('a caller sends a GET for a method that adds an item', async function (this: FrameworkWorld) {
  const service = await this.service();
  const contract = this.plan.contract;
  assert.ok(contract, `no Connect contract: ${this.plan.contractError}`);
  const method = connectMethod(contract.service, 'addItem');
  this.data.itemsBefore = await this.countIn('items');
  this.markCalls();
  const message = encodeURIComponent(JSON.stringify({ title: 'Dune' }));
  const url = `${service.url}/${method.parent.typeName}/${method.name}?connect=v1&encoding=json&message=${message}`;
  const r = await request(url, { headers: { authorization: `Bearer ${await this.tokenFor()}` } });
  this.log(`GET ${url.slice(service.url.length)} -> ${r.status} ${r.text.slice(0, 300)}`);
  const failed = r.status !== 200;
  this.recordOutcome({
    surface: 'Connect',
    status: r.status,
    ...(failed ? { code: r.json?.code ?? `HTTP ${r.status}` } : {}),
    failed,
    ...(failed ? {} : { data: r.json }),
    text: `${[...r.headers].map(([k, v]) => `${k}: ${v}`).join('\n')}\n${r.text}`,
    response: r,
  });
  this.data.target = 'addItem';
});
