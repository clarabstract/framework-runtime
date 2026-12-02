import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { newId } from 'service-surfaces-host';
import { addGuarded } from '../../support/guarded.ts';
import type { FrameworkWorld } from '../../support/world.ts';

const list = (words: string): string[] => (words === 'no roles' ? [] : words.split(/,\s*/));

// auth.roles-allowed
Given('an operation that allows {}', function (this: FrameworkWorld, allowed: string) {
  addGuarded(this, 'guarded', 'query', list(allowed));
});

Given('an operation that adds a note and allows only {word}', function (this: FrameworkWorld, role: string) {
  addGuarded(this, 'guardedAdd', 'mutation', [role]);
});

When('a caller holding {} calls it', async function (this: FrameworkWorld, held: string) {
  const token = await this.tokenFor({ tenants: { A: list(held) } });
  this.markCalls();
  await this.gql({ query: this.data.documents[this.data.target], token });
});

Given('one mutation allowed to {word} and another only to {word}', function (this: FrameworkWorld, a: string, b: string) {
  addGuarded(this, `${a.toLowerCase()}Add`, 'mutation', [a]);
  addGuarded(this, `${b.toLowerCase()}Add`, 'mutation', [b]);
  this.data.pair = [`${a.toLowerCase()}Add`, `${b.toLowerCase()}Add`];
});

When('a caller holding {word} sends one document calling both', async function (this: FrameworkWorld, role: string) {
  const [x, y] = this.data.pair as string[];
  const token = await this.tokenFor({ tenants: { A: [role] } });
  this.markCalls();
  await this.gql({
    query: `mutation { ${x}(title: "first") { note { id } } ${y}(title: "second") { note { id } } }`,
    token,
  });
});

Then('the one allowed only to {word} never runs', async function (this: FrameworkWorld, role: string) {
  const name = `${role.toLowerCase()}Add`;
  assert.equal(this.callsOf(name), 0, `${name} ran: ${this.describe()}`);
  const [row] = await this.rows(`select count(*)::int as n from notes where title = 'second'`);
  assert.equal(row.n, 0, "the SCRIPT-only mutation's note exists");
});

Given('a schema with a {word} that declares no allowed roles', function (this: FrameworkWorld, kind: string) {
  const name = kind === 'query' ? 'nobodysQuery' : 'nobodysMutation';
  this.plan.op(name, {
    kind: kind === 'query' ? 'query' : 'mutation',
    sdl: kind === 'query' ? ': [Note!]! @allow(roles: [])' : '(title: String!): AddNotePayload! @effect(kind: WRITE) @allow(roles: [])',
    handler: () => null,
  });
  this.data.names = { [`the ${kind}`]: name };
});

// auth.scope-by-effect
Given('a service named {word}', function (this: FrameworkWorld, name: string) {
  this.plan.serviceName = name;
});

Given('a service named {word} and an operation that adds a note', function (this: FrameworkWorld, name: string) {
  this.plan.serviceName = name;
  addGuarded(this, 'effectOp', 'mutation', this.plan.roles);
});

When(/^a caller whose token grants (only )?(.+) calls it$/, async function (this: FrameworkWorld, _only: string | undefined, scopes: string) {
  const granted = scopes === 'no scope at all' ? [] : scopes.split(' ');
  const token = await this.tokenFor({ scopes: granted });
  this.markCalls();
  await this.gql({ query: this.data.documents[this.data.target], token });
});
