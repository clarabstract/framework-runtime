// How long a sign-in lasts is up to Auth0 and Google. Where a setting the setup asks for is what decides it, the
// setting is checked, as the real OpenTofu plans it. Where only the vendor's own behaviour decides, it is pending.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { FrameworkWorld } from '../../support/world.ts';
import { asked } from '../../support/deploy/asked.ts';
import { needsRealAccounts, setUpDeployment, type Deployment, type Held } from '../../support/deploy/deployment.ts';

const long = { timeout: 180_000 };
const DAY = 86_400;
/** Eleven months, counted as long as they can be. */
const ELEVEN_MONTHS = 337 * DAY;

/** What the setup asks Auth0 for the chat app's refresh token. */
async function refreshSettings(d: Deployment): Promise<Record<string, any>> {
  const plan = await asked(d, 'auth0');
  assert.ok(plan.resource('auth0_client.owner').grant_types.includes('refresh_token'));
  assert.equal(plan.all('auth0_resource_server')[0]!.asked.allow_offline_access, true);
  return plan.resource('auth0_client.owner').refresh_token[0];
}

const lasts = (seconds: number, infinite: boolean, wanted: number): boolean => infinite || seconds >= wanted;

Given('the owner signed in through the chat app eleven months ago', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.held = await d.signIn('chat', d.names.OWNER);
  this.data.settings = await refreshSettings(d);
  assert.ok(this.data.held.refreshToken, 'the app got nothing to stay signed in with');
  const { token_lifetime, infinite_token_lifetime } = this.data.settings;
  assert.ok(lasts(token_lifetime, infinite_token_lifetime, ELEVEN_MONTHS), `it lasts ${token_lifetime / DAY} days from the sign-in`);
});

Given(/^has (used it each week|never used it) since$/, function (this: FrameworkWorld, used: string) {
  const { idle_token_lifetime, infinite_idle_token_lifetime } = this.data.settings;
  const unused = used === 'never used it' ? ELEVEN_MONTHS : 7 * DAY;
  assert.ok(lasts(idle_token_lifetime, infinite_idle_token_lifetime, unused), `it ends after ${idle_token_lifetime / DAY} days without use`);
});

When('they use the service through it again', long, async function (this: FrameworkWorld) {
  this.data.held = await this.data.deploy.refresh(this.data.held.refreshToken);
});

Then('it answers without asking them to sign in', long, async function (this: FrameworkWorld) {
  const { accessToken, refused } = this.data.held as Held;
  assert.ok(accessToken, refused);
  assert.deepEqual((await this.data.deploy.call(accessToken)).roles, ['CHAT']);
});

Given('the owner has used the admin page before in this browser', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  assert.ok((await d.signIn('admin', d.names.OWNER)).accessToken);
});

Given("they haven't signed out of the page", function () {});
Given('the browser is still signed in to their Google account', function () {});
Given(/^Auth0 (still remembers|no longer remembers) the browser$/, function (this: FrameworkWorld, remembers: string) {
  this.data.remembers = remembers;
});

When('they open the page', function (this: FrameworkWorld) {
  // Google is the only way in, so Auth0 has no password to ask for, and Google is asked to offer the accounts.
  const { auth0 } = this.data.deploy.w;
  const on = auth0.connections.filter((c: any) => c.clients.includes(this.data.deploy.appId('admin')));
  assert.deepEqual(on.map((c: any) => c.strategy), ['google-oauth2']);
  assert.deepEqual(on[0].options.upstream_params, { prompt: { value: 'select_account' } });
  return needsRealAccounts(
    this,
    `whether Auth0 ${this.data.remembers} the browser changes only Auth0's own screens. Nothing the setup asks for differs between the two rows, so both check the same: Google is the page's only sign-in and is asked to show the accounts to choose from`,
  );
});

Then(/^they are in after no more than (choosing the account|one click, then choosing the account)$/, function (this: FrameworkWorld) {
  return needsRealAccounts(this, "the screens are Auth0's and Google's own");
});

Then('they type no password', function (this: FrameworkWorld) {
  return needsRealAccounts(this, "the screens are Auth0's and Google's own");
});

Given("the owner has taken the chat app's access away", long, async function (this: FrameworkWorld) {
  // Once Auth0 gives the app nothing new, what it still holds ends within the hour.
  const [api] = (await asked(await setUpDeployment(this), 'auth0')).all('auth0_resource_server');
  assert.ok(api!.asked.token_lifetime <= 3600);
  return needsRealAccounts(this, 'the owner takes it away in Auth0, which then refuses the app; the setup only makes a token end within an hour');
});

When("the app's current token has lapsed", function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'follows from access taken away in Auth0');
});

Then("it can't get another until the owner signs in", function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'Auth0 does the refusing');
});

Given('someone copied what keeps the chat app signed in', long, async function (this: FrameworkWorld) {
  this.data.settings = await refreshSettings(await setUpDeployment(this));
});

When('both the copy and the app have been used to get a new token', function (this: FrameworkWorld) {
  // Auth0 replaces a rotating token at each use, and ends the whole sign-in when a replaced one is used again,
  // but for the leeway in seconds, when it takes the second use for a repeat of the first.
  const { rotation_type, leeway } = this.data.settings;
  assert.equal(rotation_type, 'rotating');
  assert.ok(leeway <= 60, `a copy goes unnoticed for ${leeway} seconds`);
});

Then('neither can get another until the owner signs in', function (this: FrameworkWorld) {
  return needsRealAccounts(this, "Auth0 ends the sign-in; the setup asks for refresh tokens that are replaced at each use, which is what makes Auth0 notice a copy");
});
