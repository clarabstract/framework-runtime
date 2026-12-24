// idempotency.retry-returns-first-result. Rows naming a surface other than
// GraphQL call it through callOver (support/surfaces.ts).
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { declaredError } from '../../support/handler-results.ts';
import { graphql, type HttpResponse } from '../../support/http.ts';
import { assertRan, assertTopLevel, errorsOf } from '../../support/outcomes.ts';
import { baseTables } from '../../support/service.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Outcome, Surface } from '../../support/surfaces.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';

/** Sends addNote with a key over a surface other than GraphQL, keeping each reply. */
async function addNoteOver(world: FrameworkWorld, surface: Surface, title: string, key: string, token?: string): Promise<Outcome> {
  const t = token ?? world.token ?? (await world.tokenFor());
  world.data.lastAdd = { title, token: t } satisfies LastAdd;
  world.markCalls();
  const o = await world.callOver(surface, 'addNote', { title, idempotencyKey: key }, { token: t });
  (world.data.surfaceReplies ??= []).push(o);
  return o;
}

const SURFACE = '(GraphQL|MCP|REST|JSON-RPC|Connect)';

const ADD_NOTE = `mutation($title: String!, $key: String) {
  addNote(title: $title, idempotencyKey: $key) { note { id title authorId } errors { __typename ... on Error { message } } }
}`;
const ADD_TAG = `mutation($label: String!, $key: String) {
  addTag(label: $label, idempotencyKey: $key) { tag { id label } errors { __typename ... on Error { message } } }
}`;

interface LastAdd {
  title: string;
  token: string;
}

/** Sends addNote as `user` in `household` (or as the scenario's default caller), with or without a key. */
async function addNote(world: FrameworkWorld, title: string, key: string | undefined, token?: string): Promise<HttpResponse> {
  const t = token ?? world.token ?? (await world.tokenFor());
  world.data.lastAdd = { title, token: t } satisfies LastAdd;
  world.markCalls();
  return world.gql({ query: ADD_NOTE, variables: { title, ...(key !== undefined ? { key } : {}) }, token: t });
}

function noteOf(r: HttpResponse): any {
  return r.json?.data?.addNote?.note;
}

async function notesTitled(world: FrameworkWorld, title: string, household?: string): Promise<any[]> {
  const where = household ? ` and tenant_id = '${world.householdUuid(household)}'` : '';
  return world.rows(`select id, tenant_id, title, author_id from notes where title = '${title.replace(/'/g, "''")}'${where}`);
}

// Background
Given(/^a mutation (\w+) that isn't declared idempotent$/, function (this: FrameworkWorld, name: string) {
  if (name === 'addNote') {
    // These cases need a household to hold two notes with one title.
    this.plan.tables = baseTables(this.plan.login, { uniqueNoteTitles: false });
    // So a token that lists only another role is a real loss of the role.
    this.plan.defaultAllow = ['CHAT'];
    // A handler of this service that reads every remembered result its transaction can see.
    this.plan.op('rememberedResults', {
      kind: 'query',
      sdl: ': [String!]! @allow(roles: [CHAT])',
      misbehaves: true,
      handler: async ({ tx }) => (await tx`select result::text as r from idempotency_key`).map((r) => r.r),
    });
  } else if (name === 'addTag') {
    this.plan.types.push(`
type AddTagPayload {
  tag: Tag
  errors: [AddNoteError!]!
}`);
    this.plan.op('addTag', {
      kind: 'mutation',
      sdl: '(label: String!): AddTagPayload! @effect(kind: WRITE) @allow(roles: [CHAT])',
      handler: async ({ tx, args }) => {
        const [row] = await tx`insert into tags (id, label) values (${newId()}, ${args.label}) returning id, label`;
        return { tag: row, errors: [] };
      },
    });
  } else assert.fail(`no mutation called ${name} in the test service`);
  const sdl = this.plan.operations.get(name)?.sdl ?? '';
  assert.ok(/@effect\(kind: WRITE\)/.test(sdl) && !/idempotent:\s*true/.test(sdl), `${name} is declared idempotent: ${sdl}`);
});

Given('addNote ends in a declared error the first time only', function (this: FrameworkWorld) {
  const op = this.plan.operations.get('addNote')!;
  const inner = op.handler;
  let first = true;
  op.handler = (ctx) => {
    if (first) {
      first = false;
      return { note: null, errors: [declaredError('NotFound', { message: 'Not this time.' })] };
    }
    return inner(ctx);
  };
});

// Adding notes
When(new RegExp(`^a caller adds the note (\\w+) with key (\\w+)(?: over ${SURFACE})?$`), async function (this: FrameworkWorld, title: string, key: string, surface?: string) {
  if (surface && surface !== 'GraphQL') {
    assertRanOutcome(await addNoteOver(this, surface as Surface, title, key));
    return undefined;
  }
  assertRan(await addNote(this, title, key));
  return undefined;
});

Given(/^a caller added the note (\w+) with key (\w+)$/, async function (this: FrameworkWorld, title: string, key: string) {
  assertRan(await addNote(this, title, key));
});

When(new RegExp(`^sends the same call again with key (\\w+)(?: over ${SURFACE})?$`), async function (this: FrameworkWorld, key: string, surface?: string) {
  const last = this.data.lastAdd as LastAdd;
  if (surface && surface !== 'GraphQL') {
    assertRanOutcome(await addNoteOver(this, surface as Surface, last.title, key, last.token));
    return undefined;
  }
  assertRan(await addNote(this, last.title, key, last.token));
  return undefined;
});

When(/^a caller adds the note (\w+) twice with no key$/, async function (this: FrameworkWorld, title: string) {
  assertRan(await addNote(this, title, undefined));
  assertRan(await addNote(this, title, undefined));
});

When(/^a caller adds (\w+) with key (\w+), then (\w+) with key (\w+)$/, async function (this: FrameworkWorld, t1: string, k1: string, t2: string, k2: string) {
  assertRan(await addNote(this, t1, k1));
  this.data.callsAtSecond = this.plan.calls.length;
  await addNote(this, t2, k2);
});

When(/^then adds the tag (\w+) with key (\w+)$/, async function (this: FrameworkWorld, label: string, key: string) {
  const first = this.data.lastAdd as LastAdd;
  this.data.callsAtSecond = this.plan.calls.length;
  this.markCalls();
  await this.gql({ query: ADD_TAG, variables: { label, key }, token: first.token });
});

When(/^a caller adds (\w+) with key (\w+) and gets the error$/, async function (this: FrameworkWorld, title: string, key: string) {
  const r = await addNote(this, title, key);
  assert.equal(r.status, 200, this.describe(r));
  assert.equal(errorsOf(r).length, 0, this.describe(r));
  assert.ok(r.json?.data?.addNote?.errors?.some((e: any) => e.__typename === 'NotFound'), `expected the declared error: ${this.describe(r)}`);
});

// Users and households
When(/^user (\w+) in household (\w+) adds the note (\w+) with key (\w+)$/, async function (this: FrameworkWorld, user: string, household: string, title: string, key: string) {
  const token = await this.tokenFor({ user, tenants: { [household]: this.plan.roles }, defaultTenant: household });
  assertRan(await addNote(this, title, key, token));
});

// A user who belongs to both households, acting in the second.
When(/^user (\w+), acting in household (\w+), adds the note (\w+) with key (\w+)$/, async function (this: FrameworkWorld, user: string, household: string, title: string, key: string) {
  const token = await this.tokenFor({ user, tenants: { A: this.plan.roles, B: this.plan.roles }, defaultTenant: household });
  assertRan(await addNote(this, title, key, token));
});

Given(/^user (\w+) in household (\w+) added the note (\w+) with key (\w+)$/, async function (this: FrameworkWorld, user: string, household: string, title: string, key: string) {
  const token = await this.tokenFor({ user, tenants: { [household]: this.plan.roles }, defaultTenant: household });
  assertRan(await addNote(this, title, key, token));
});

// A replay that must be checked again: the call is staged and the token step sends it.
When(/^the caller sends the same call with key (\w+)$/, function (this: FrameworkWorld, key: string) {
  this.data.staged = { ...(this.data.lastAdd as LastAdd), key };
});

async function sendStaged(world: FrameworkWorld, token: string): Promise<void> {
  const staged = world.data.staged as LastAdd & { key: string };
  assert.ok(staged, 'no call was staged');
  await addNote(world, staged.title, staged.key, token);
}

When('a token granting only the read scope', async function (this: FrameworkWorld) {
  await sendStaged(this, await this.tokenFor({ scopes: [`${this.plan.serviceName}:read`] }));
});

When('a token that no longer lists the role', async function (this: FrameworkWorld) {
  // The operation allows only CHAT; the new token lists the household's other role.
  await sendStaged(this, await this.tokenFor({ tenants: { A: ['SCRIPT'] } }));
});

// Remembered results are walled off
When('a handler for household B reads every remembered result', async function (this: FrameworkWorld) {
  const asA = await this.gql({ query: '{ rememberedResults }', token: await this.tokenFor({ user: 'U1', tenants: { A: this.plan.roles } }) });
  assert.equal(errorsOf(asA).length, 0, this.describe(asA));
  assert.equal(asA.json.data.rememberedResults.length, 1, `household A's handler should see its own remembered result: ${this.describe(asA)}`);
  const asB = await this.gql({ query: '{ rememberedResults }', token: await this.tokenFor({ user: 'U1', tenants: { B: this.plan.roles }, defaultTenant: 'B' }) });
  assert.equal(errorsOf(asB).length, 0, this.describe(asB));
  this.data.remembered = asB.json.data.rememberedResults;
});

// Two at once
When(/^two calls add (\w+) with key (\w+) at the same moment$/, async function (this: FrameworkWorld, title: string, key: string) {
  const op = this.plan.operations.get('addNote')!;
  const inner = op.handler;
  // Held long enough that the second call arrives while the first is still open.
  op.handler = async (ctx) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return inner(ctx);
  };
  const service = await this.service();
  await this.baseline();
  const token = await this.tokenFor();
  const send = () => graphql(service.url, { query: ADD_NOTE, variables: { title, key }, token });
  const replies = await Promise.all([send(), send()]);
  this.responses.push(...replies);
  this.response = replies[1]!;
  this.data.pairOfReplies = replies;
  for (const r of replies) assertRan(r);
});

// Which operations take a key
When('a caller calls it with an idempotency key', async function (this: FrameworkWorld) {
  const op = this.plan.operations.get('effectOp')!;
  const query =
    op.kind === 'query'
      ? 'query { effectOp(idempotencyKey: "k1") { id } }'
      : 'mutation { effectOp(title: "Milk", idempotencyKey: "k1") { note { id } errors { __typename } } }';
  this.markCalls();
  await this.gql({ query, token: await this.tokenFor() });
});

// Outcomes
Then('both replies hold the same note', function (this: FrameworkWorld) {
  const overSurface = this.data.surfaceReplies as Outcome[] | undefined;
  if (overSurface) {
    assert.equal(overSurface.length, 2, 'expected two replies');
    const [a, b] = overSurface as [Outcome, Outcome];
    assertRanOutcome(a);
    assertRanOutcome(b);
    const note = (o: Outcome) => (o.data as any)?.note;
    assert.ok(note(a)?.id, `the first reply holds no note: ${showOutcome(a)}`);
    assert.deepEqual(note(b), note(a), `the replies differ:
${showOutcome(a)}
${showOutcome(b)}`);
    assert.equal(this.callsOf('addNote'), 1, 'expected addNote to run once');
    return;
  }
  const replies = (this.data.pairOfReplies as HttpResponse[] | undefined) ?? this.responses.slice(-2);
  assert.equal(replies.length, 2, 'expected two replies');
  const [a, b] = replies as [HttpResponse, HttpResponse];
  assertRan(a);
  assertRan(b);
  assert.ok(noteOf(a)?.id, `the first reply holds no note: ${this.describe(a)}`);
  assert.deepEqual(noteOf(b), noteOf(a), `the replies differ:\n${this.describe(a)}\n${this.describe(b)}`);
  assert.equal(this.callsOf('addNote'), 1, 'expected addNote to run once');
});

Then(/^there (?:is|are) (one|two) notes? (\w+)$/, async function (this: FrameworkWorld, count: string, title: string) {
  const rows = await notesTitled(this, title);
  assert.equal(rows.length, count === 'one' ? 1 : 2, `notes titled ${title}: ${JSON.stringify(rows)}`);
});

Then('there is no note Eggs', async function (this: FrameworkWorld) {
  assert.equal((await notesTitled(this, 'Eggs')).length, 0, 'a note Eggs exists');
});

Then('the second call is refused as bad input', function (this: FrameworkWorld) {
  assertTopLevel(this.lastResponse(), 'BAD_USER_INPUT');
  assert.equal(this.plan.calls.length, this.data.callsAtSecond, 'the second call ran a handler');
});

Then('the note Milk is added', async function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assertRan(r);
  assert.ok(noteOf(r)?.id, this.describe(r));
  assert.equal((await notesTitled(this, 'Milk')).length, 1, 'expected exactly one note Milk');
});

Then('each of them has their own note Milk', async function (this: FrameworkWorld) {
  const rows = await notesTitled(this, 'Milk', 'A');
  assert.equal(rows.length, 2, `expected two notes Milk in household A: ${JSON.stringify(rows)}`);
  assert.deepEqual(rows.map((r) => r.author_id).sort(), [this.userUuid('U1'), this.userUuid('U2')].sort());
  assert.equal(this.callsOf('addNote'), 2, 'expected both calls to run');
});

Then('each household has its own note Milk', async function (this: FrameworkWorld) {
  for (const h of ['A', 'B']) {
    const rows = await notesTitled(this, 'Milk', h);
    assert.equal(rows.length, 1, `expected one note Milk in household ${h}: ${JSON.stringify(rows)}`);
  }
  assert.equal(this.callsOf('addNote'), 2, 'expected both calls to run');
});

Then('it gets none', function (this: FrameworkWorld) {
  assert.deepEqual(this.data.remembered, [], `household B's handler read ${JSON.stringify(this.data.remembered)}`);
});
