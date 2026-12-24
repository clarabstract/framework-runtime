import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { badInput, declaredError } from '../../support/handler-results.ts';
import { seedItems } from '../../support/seed.ts';
import { request } from '../../support/http.ts';
import { deepText } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { showOutcome } from '../../support/surface-outcomes.ts';

const SLOT_FOR: Record<string, string> = { NotFound: 'missing', SlotTaken: 'taken', 'bad input': 'unreadable', 'an unexpected failure': 'boom', 'role not allowed': 'any', 'missing scope': 'any', 'no valid token': 'any' };

// errors.codes-per-surface: the table
Given('an operation that can return NotFound and SlotTaken', function (this: FrameworkWorld) {
  this.plan.types.push(`
"""The slot is already booked."""
type SlotTaken implements Error {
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
    handler: ({ args }) => {
      switch (args.slot) {
        case 'missing':
          return { slot: null, errors: [declaredError('NotFound', { message: 'No such slot.' })] };
        case 'taken':
          return { slot: null, errors: [declaredError('SlotTaken', { message: 'That slot is taken.' })] };
        case 'unreadable':
          throw badInput('That slot is not one this service can read.');
        case 'boom':
          throw new Error('the booking backend fell over');
        default:
          return { slot: args.slot, errors: [] };
      }
    },
  });
  this.data.target = 'bookSlot';
});

const BOOK = (slot: string) => `mutation { bookSlot(slot: "${slot}") { slot errors { __typename ... on Error { message } } } }`;

When(/^a call over (GraphQL|MCP|REST|JSON-RPC|Connect) ends in (?!that error$)(.+)$/, async function (this: FrameworkWorld, surface: string, outcome: string) {
  if (surface !== 'GraphQL') {
    const slot = SLOT_FOR[outcome];
    if (!slot) return 'pending';
    this.markCalls();
    const token = outcome === 'no valid token' ? null : await this.tokenFor({
      tenants: { A: [outcome === 'role not allowed' ? 'SCRIPT' : 'CHAT'] },
      ...(outcome === 'missing scope' ? { scopes: [`${this.plan.serviceName}:read`] } : {}),
    });
    await this.callOver(surface as Surface, 'bookSlot', { slot }, { token });
    return undefined;
  }
  this.markCalls();
  switch (outcome) {
    case 'NotFound':
      await this.gqlAs(BOOK('missing'), { token: await this.tokenFor({ tenants: { A: ['CHAT'] } }) });
      break;
    case 'SlotTaken':
      await this.gqlAs(BOOK('taken'), { token: await this.tokenFor({ tenants: { A: ['CHAT'] } }) });
      break;
    case 'bad input':
      await this.gqlAs(BOOK('unreadable'), { token: await this.tokenFor({ tenants: { A: ['CHAT'] } }) });
      break;
    case 'an unexpected failure':
      await this.gqlAs(BOOK('boom'), { token: await this.tokenFor({ tenants: { A: ['CHAT'] } }) });
      break;
    case 'role not allowed':
      await this.gqlAs(BOOK('any'), { token: await this.tokenFor({ tenants: { A: ['SCRIPT'] } }) });
      break;
    case 'missing scope':
      await this.gqlAs(BOOK('any'), { token: await this.tokenFor({ tenants: { A: ['CHAT'] }, scopes: [`${this.plan.serviceName}:read`] }) });
      break;
    case 'no valid token':
      await this.gql({ query: BOOK('any') });
      break;
    case 'TitleTaken':
      return 'pending';
    default:
      return 'pending';
  }
  return undefined;
});

// A declared error keeps its type and fields
Given('a declared error TitleTaken that carries the existing item', async function (this: FrameworkWorld) {
  assert.match(this.plan.schemaText(), /type TitleTaken implements Error \{\s*message: String!\s*item: Item!/);
  this.data.existing = (await seedItems(this, 'A', ['Dune']))[0];
});

When(/^an add over (GraphQL|MCP|REST|JSON-RPC|Connect) ends in TitleTaken$/, async function (this: FrameworkWorld, surface: string) {
  this.markCalls();
  if (surface !== 'GraphQL') {
    await this.callOver(surface as Surface, 'addItem', { title: 'Dune' });
    return undefined;
  }
  await this.gqlAs('mutation { addItem(title: "Dune") { item { id title } errors { __typename ... on Error { message } ... on TitleTaken { item { id title } } } } }');
  return undefined;
});

Then('the body names TitleTaken', function (this: FrameworkWorld) {
  if (this.outcome) {
    assert.equal(this.outcome.declared?.typename, 'TitleTaken', showOutcome(this.outcome));
    return;
  }
  const r = this.lastResponse();
  assert.equal(r.json?.data?.addItem?.errors?.[0]?.__typename, 'TitleTaken', this.describe(r));
});

Then("it holds the error's message and the existing item's fields", function (this: FrameworkWorld) {
  if (this.outcome) {
    const error = this.outcome.declared;
    assert.ok(error && typeof error.message === 'string' && error.message.length > 0, showOutcome(this.outcome));
    assert.deepEqual(error.fields.item, { id: this.data.existing.wire, title: 'Dune' }, showOutcome(this.outcome));
    return;
  }
  const r = this.lastResponse();
  const error = r.json.data.addItem.errors[0];
  assert.ok(typeof error.message === 'string' && error.message.length > 0, this.describe(r));
  assert.deepEqual(error.item, { id: this.data.existing.wire, title: 'Dune' }, this.describe(r));
});

// A handler refuses its arguments
/** A title the handler can't take: it refuses titles that are blank once trimmed. */
const UNTAKEABLE_TITLE = '   ';

Given('an add mutation whose handler refuses a title it can\'t take', function (this: FrameworkWorld) {
  const world = this;
  this.plan.op('addCheckedNote', {
    kind: 'mutation',
    sdl: '(title: String!): AddNotePayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx, args }) => {
      if (world.data.writeBeforeRefusing) {
        const [row] = await tx<{ id: string }[]>`insert into notes (id, title) values (${newId()}, ${'written before refusing'}) returning id`;
        world.data.wroteBeforeRefusing = Boolean(row);
      }
      if (args.title.trim() === '') throw badInput('A title must not be blank.');
      const [row] = await tx<{ id: string; title: string; author_id: string }[]>`insert into notes (id, title) values (${newId()}, ${args.title}) returning id, title, author_id`;
      return { note: { id: row!.id, title: row!.title, authorId: row!.author_id }, errors: [] };
    },
  });
  this.data.target = 'addCheckedNote';
});

Given('the handler wrote a note before refusing', function (this: FrameworkWorld) {
  this.data.writeBeforeRefusing = true;
});

When(/^a caller sends such a title over (GraphQL|MCP|REST|JSON-RPC|Connect)$/, async function (this: FrameworkWorld, surface: string) {
  this.token = await this.tokenFor();
  this.markCalls();
  if (surface !== 'GraphQL') await this.callOver(surface as Surface, 'addCheckedNote', { title: UNTAKEABLE_TITLE });
  else await this.gqlAs('mutation($title: String!) { addCheckedNote(title: $title) { note { id } errors { __typename } } }', { variables: { title: UNTAKEABLE_TITLE } });
  // The case is about a handler that ran, wrote, and then refused: make sure that is what happened.
  assert.equal(this.callsOf('addCheckedNote'), 1, 'the handler did not run');
  assert.equal(this.data.wroteBeforeRefusing, true, 'the handler did not write its note before refusing');
  return undefined;
});

// Requests GraphQL can't take
When(/^a caller with a valid token sends GraphQL (.+)$/, async function (this: FrameworkWorld, what: string) {
  this.plan.registeredDocuments = { listItems: 'query ListItems { items { id title } }' };
  const service = await this.service();
  const token = await this.tokenFor();
  const auth = { authorization: `Bearer ${token}` };
  const json = 'application/graphql-response+json, application/json';
  this.markCalls();
  switch (what) {
    case 'a GET naming a registered query': {
      const ext = encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: 'listItems' } }));
      this.response = await request(`${service.url}/graphql?extensions=${ext}`, { headers: { ...auth, accept: json } });
      break;
    }
    case 'a PUT with a JSON body':
      this.response = await request(`${service.url}/graphql`, { method: 'PUT', headers: { ...auth, accept: json, 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ items { id } }' }) });
      break;
    case 'a POST whose body is text/plain':
      this.response = await request(`${service.url}/graphql`, { method: 'POST', headers: { ...auth, accept: json, 'content-type': 'text/plain' }, body: JSON.stringify({ query: '{ items { id } }' }) });
      break;
    case 'a POST that accepts only text/html':
      this.response = await request(`${service.url}/graphql`, { method: 'POST', headers: { ...auth, accept: 'text/html', 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ items { id } }' }) });
      break;
    default:
      return 'pending';
  }
  return undefined;
});

// errors.no-internals
const SECRET_VALUE = 'secret-value-7731';
const CONSTRAINT = 'notes_title_key';

Given('a handler that fails with a unique-key error quoting a value', function (this: FrameworkWorld) {
  this.plan.op('addNoteTwice', {
    kind: 'mutation',
    sdl: ': AddNotePayload! @effect(kind: WRITE) @allow(roles: [CHAT, SCRIPT])',
    handler: async ({ tx }) => {
      await tx`insert into notes (id, title) values (${newId()}, ${SECRET_VALUE})`;
      await tx`insert into notes (id, title) values (${newId()}, ${SECRET_VALUE})`;
      return { note: null, errors: [] };
    },
  });
  this.data.target = 'addNoteTwice';
});

When(/^a caller calls it over (GraphQL|MCP|REST|JSON-RPC|Connect)$/, async function (this: FrameworkWorld, surface: string) {
  this.token = await this.tokenFor();
  this.markCalls();
  if (surface !== 'GraphQL') await this.callOver(surface as Surface, 'addNoteTwice', {});
  else await this.gqlAs('mutation { addNoteTwice { note { id } } }');
  assert.equal(this.callsOf('addNoteTwice'), 1, 'the handler did not run');
  return undefined;
});

Then('nothing in the response mentions the constraint or the value', function (this: FrameworkWorld) {
  if (this.outcome) {
    for (const secret of [CONSTRAINT, SECRET_VALUE, '23505', 'duplicate key']) assert.ok(!this.outcome.text.includes(secret), `the response mentions ${secret}: ${showOutcome(this.outcome)}`);
    return;
  }
  const r = this.lastResponse();
  const all = `${r.text}\n${[...r.headers].map(([k, v]) => `${k}: ${v}`).join('\n')}`;
  for (const secret of [CONSTRAINT, SECRET_VALUE, '23505', 'duplicate key']) assert.ok(!all.includes(secret), `the response mentions ${secret}: ${this.describe(r)}`);
});

Then("the server's log records the failure", function (this: FrameworkWorld) {
  const text = deepText(this.plan.log.filter((e) => e.level === 'error'));
  assert.ok(/addNoteTwice/.test(text), `the log doesn't name the operation:\n${text.slice(0, 2000)}`);
  assert.ok(text.includes(CONSTRAINT) || text.includes('23505'), `the log has nothing to find the cause with:\n${text.slice(0, 2000)}`);
});

Then("the log holds no part of the caller's token", function (this: FrameworkWorld) {
  const text = deepText(this.plan.log);
  const token = this.token!;
  for (const part of token.split('.')) {
    for (let i = 0; i + 16 <= part.length; i += 4) {
      const piece = part.slice(i, i + 16);
      assert.ok(!text.includes(piece), `the log holds part of the token: ${piece}`);
    }
  }
});

// Over MCP, refused outside a tool call. Sent by hand, since a client library would hide the HTTP answer.
When(/^a client with a token listing (?:no household|(\w) only) lists the tools, sending (?:no Tenant-Id|a Tenant-Id (?:naming (\w)|of (\S+)))$/, async function (this: FrameworkWorld, h: string | undefined, named: string | undefined, literal: string | undefined) {
  const token = await this.tokenFor({ tenants: h ? { [h]: this.plan.roles } : {} });
  const tenant = named ? this.household(named) : literal;
  const { url } = await this.service();
  this.markCalls();
  this.response = await request(`${url}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(tenant ? { 'tenant-id': tenant } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
});

Then('the answer carries no login challenge', function (this: FrameworkWorld) {
  assert.equal(this.lastResponse().headers.get('www-authenticate'), null, this.describe());
});

// No code for a declared error over GraphQL.
Then("SlotTaken is in the payload's errors", function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.equal(r.status, 200, this.describe(r));
  assert.ok(r.json?.data?.bookSlot?.errors?.some((e: any) => e.__typename === 'SlotTaken'), this.describe(r));
});

Then('the response holds no error code', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.equal(r.json?.errors, undefined, this.describe(r));
  assert.doesNotMatch(r.text, /"(code|extensions)"/, this.describe(r));
});
