// author.entity-label. 'rooms are labelled by their code and then their name' is in steps/shared/admin-rooms.steps.ts.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { request } from '../../support/http.ts';
import { refusalText } from '../../support/naming.ts';
import type { FrameworkWorld } from '../../support/world.ts';

When('something asks the runtime about the room entity', async function (this: FrameworkWorld) {
  // What the runtime says about an entity goes out in the admin page's description.
  const { url } = await this.service();
  this.response = await request(`${url}/admin/description.json`, { headers: { authorization: `Bearer ${await this.tokenFor()}` } });
  assert.equal(this.response.status, 200, this.describe());
});

Then('it is told the label is the code, a space and the name', function (this: FrameworkWorld) {
  const room = this.lastResponse().json.entities.find((e: any) => e.name === 'room');
  assert.ok(room, `nothing about the room entity: ${this.describe()}`);
  assert.deepEqual(room.label.parts, [
    { kind: 'property', property: 'code', link: null },
    { kind: 'text', text: ' ' },
    { kind: 'property', property: 'name', link: null },
  ]);
});

Given('a service whose booking entity gives no label', function (this: FrameworkWorld) {
  this.plan.types.push('type Booking @spec(path: "entities.booking") {\n  id: ID!\n  title: String!\n}');
  this.plan.op('bookings', { kind: 'query', sdl: ': [Booking!]! @allow(roles: [CHAT, SCRIPT])', handler: () => [] });
  this.plan.editEntitySpecs = (specs) => void delete specs.booking!.label;
});

Given('rooms are labelled by a code the schema leaves out of a room', function (this: FrameworkWorld) {
  this.plan.types.push('type Room @spec(path: "entities.room") {\n  id: ID!\n  name: String!\n}');
  this.plan.op('rooms', { kind: 'query', sdl: ': [Room!]! @allow(roles: [CHAT, SCRIPT])', handler: () => [] });
  this.plan.editEntitySpecs = (specs) => {
    specs.room!.properties.code = { type: 'short-text', required: true };
    specs.room!.label = '{properties.code}';
  };
});

When('the service is started', async function (this: FrameworkWorld) {
  await this.start();
});

/** The refusal's text, which has to be about this one entity's label and nothing else. */
function refusedOverLabel(world: FrameworkWorld, object: string): string {
  assert.ok(world.startError, 'expected it to refuse to start; it started');
  const text = refusalText(world.startError);
  world.log(`Refused with: ${text}`);
  const { problems } = world.startError as { problems?: { object: string }[] };
  assert.deepEqual(problems?.map((p) => p.object), [object], text);
  return (world.startError as Error).message;
}

Then('it refuses to start, and says booking has no label', function (this: FrameworkWorld) {
  assert.match(refusedOverLabel(this, 'entities.booking'), /\bbooking\b[^\n]*\bno `?label\b/i);
});

Then("it refuses to start, and names the room's code", function (this: FrameworkWorld) {
  assert.match(refusedOverLabel(this, 'entities.room.label'), /\broom\b[^\n]*\bcode\b/);
});
