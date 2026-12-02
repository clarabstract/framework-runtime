// "A caller in household X lists items over <surface>", and what a GET's answer may be cached as:
// tenancy, rest and connect use these.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { seedItems } from '../../support/seed.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';

When('a caller in household {word} lists items over {surface}', async function (this: FrameworkWorld, h: string, surface: string) {
  this.markCalls();
  const token = await this.tokenFor({ user: `user-of-${h}`, tenants: { [h]: this.plan.roles } });
  if (surface !== 'GraphQL') {
    await this.callOver(surface as Surface, 'items', {}, { token });
    return;
  }
  await this.gql({ query: '{ items { id title } }', token });
});

When('a caller in household {word} lists items over Connect with GET', async function (this: FrameworkWorld, h: string) {
  this.markCalls();
  const token = await this.tokenFor({ user: `user-of-${h}`, tenants: { [h]: this.plan.roles } });
  await this.callOver('Connect', 'items', {}, { token, connect: 'get' });
});

/** RFC 9111: `private` or `no-store` keeps a shared cache from storing the answer. */
Then('the answer forbids shared caches from storing it', function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assertRanOutcome(o);
  const headers = o.headers ?? o.response?.headers;
  assert.ok(headers, `no response headers were seen: ${showOutcome(o)}`);
  const cc = headers.get('cache-control') ?? '';
  const directives = cc.split(',').map((d) => d.trim().toLowerCase().split('=')[0]);
  assert.ok(directives.includes('private') || directives.includes('no-store'), `expected Cache-Control: private (or no-store); got ${JSON.stringify(cc)}: ${showOutcome(o)}`);
  this.log(`Cache-Control: ${cc}`);
});

/** Steps that send something set `itemsBefore` to the item count just before. */
Then('no item is added', async function (this: FrameworkWorld) {
  assert.ok(this.data.itemsBefore !== undefined, 'the item count before the call was not taken');
  assert.equal(await this.countIn('items'), this.data.itemsBefore, 'the items table changed');
});

Given('households {word} and {word} each have one item', async function (this: FrameworkWorld, h: string, g: string) {
  await seedItems(this, h, [`${h}'s item`]);
  await seedItems(this, g, [`${g}'s item`]);
});
