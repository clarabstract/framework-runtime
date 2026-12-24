import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import { asked } from '../../support/deploy/asked.ts';
import { newDeployment, payloadOf, setUpDeployment, type Deployment } from '../../support/deploy/deployment.ts';

const long = { timeout: 180_000 };

Given('a service with no custom domain', long, async function (this: FrameworkWorld) {
  await newDeployment(this);
});

Given('a service that names wishlist.example.org', long, async function (this: FrameworkWorld) {
  const d = await newDeployment(this);
  d.configure({ 'service.custom-domain': 'wishlist.example.org' });
  // The owner has put in the DNS records, so the domain leads to the service once the setup has mapped it.
  d.w.domainAnswers = true;
});

Given('a service whose address label would be over 63 characters', long, async function (this: FrameworkWorld) {
  const d = await newDeployment(this);
  const name = `wishlist-${'a'.repeat(42)}`;
  // The label is the name, a hyphen and the project's number.
  assert.equal(`${name}-${d.w.google.number}`.length, 64);
  d.configure({ 'service.name': name });
});

Given('a service already set up on its run.app address', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

When('the owner runs the setup', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  this.data.before = await d.everything();
  this.data.run = await d.setup();
});

When('the owner runs the setup for the first time', long, async function (this: FrameworkWorld) {
  this.data.run = await this.data.deploy.setup();
});

When('the owner adds a custom domain and runs the setup', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  d.configure({ 'service.custom-domain': 'wishlist.example.org' });
  d.w.domainAnswers = true;
  this.data.before = await d.everything();
  this.data.run = await d.setup();
});

/** Every token there is for the service names this address, and it is what the real configuration makes in Auth0. */
async function assertTokensName(d: Deployment, run: { code: number; err: string }, audience: string): Promise<void> {
  assert.equal(run.code, 0, `the setup failed: ${run.err}`);
  // Auth0 gives a token only for an API that has exactly the identifier asked for.
  const held = [await d.signInWith(d.appId('chat'), 'https://chat.example.com/callback', d.names.OWNER), await d.scriptToken()];
  for (const { accessToken, refused } of held) {
    assert.ok(accessToken, `no token for ${audience}: ${refused}`);
    assert.equal(payloadOf(accessToken).aud, audience);
  }
  const apis = (await asked(d, 'auth0')).all('auth0_resource_server');
  assert.deepEqual(apis.map((api) => api.asked.identifier), [audience]);
}

Then('tokens for it name its run.app address followed by \\/mcp', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await assertTokensName(d, this.data.run, `${d.runAppAddress}/mcp`);
});

Then('tokens for it name https:\\/\\/wishlist.example.org\\/mcp', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await assertTokensName(d, this.data.run, 'https://wishlist.example.org/mcp');
  // The service takes them, so it goes by the same address.
  assert.equal((await d.call((await d.scriptToken()).accessToken)).status, 200);
});

Then('the service answers at that address', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { name, region, ingress, settings } = d.cloudRun;
  assert.equal(`https://${name}-${d.w.google.number}.${region}.run.app`, d.runAppAddress);
  assert.equal(ingress, 'INGRESS_TRAFFIC_ALL');
  assert.equal(settings.PUBLIC_ADDRESS, d.runAppAddress);
  assert.equal((await d.call((await d.scriptToken()).accessToken)).status, 200);
});

Then('it stops before creating anything, saying why', async function (this: FrameworkWorld) {
  const { deploy: d, run, before } = this.data;
  assert.notEqual(run.code, 0, 'the run went on');
  assert.match(run.err, /name[^\n]*\b(49|63) characters/);
  assert.deepEqual(await d.everything(), before);
  assert.equal(d.w.tofu.runs.length, 0);
});

Then('it stops before changing anything', async function (this: FrameworkWorld) {
  const { deploy: d, run, before } = this.data;
  assert.notEqual(run.code, 0, 'the run went on');
  assert.deepEqual(await d.everything(), before);
});

Then('it says a new API and new apps would be needed', function (this: FrameworkWorld) {
  assert.match(this.data.run.err, /new API/i);
  assert.match(this.data.run.err, /new apps/i);
});
