// auth.valid-token: what the admin page gives a caller with no token.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { adminPage, signInButton } from '../../support/admin/admin-page.ts';
import { request, type HttpResponse } from '../../support/http.ts';
import { ServicePlan } from '../../support/service.ts';
import { FrameworkWorld } from '../../support/world.ts';

function keepsWishlist(plan: ServicePlan): void {
  plan.mode = 'production';
  plan.adminUi = true;
  plan.serviceName = 'wishlist';
  plan.schemaDescription = 'Keeps the household wishlist.';
}

Given('a service that keeps a wishlist, with its admin page on', function (this: FrameworkWorld) {
  keepsWishlist(this.plan);
});

When('a caller with no token opens the page', async function (this: FrameworkWorld) {
  const { page, origin } = await adminPage(this);
  this.data.opened = await page.goto(`${origin}/admin/`, { waitUntil: 'commit' });
});

Then('it loads and offers sign-in', async function (this: FrameworkWorld) {
  const { page, origin, issuer } = await adminPage(this);
  assert.equal(this.data.opened.status(), 200);
  assert.equal(new URL(this.data.opened.url()).origin, origin);
  // Either on a screen of its own, or by taking the person straight to the issuer, which asks them to sign in.
  const atIssuer = page.getByRole('button', { name: 'Continue', exact: true });
  await signInButton(page).or(atIssuer).first().waitFor();
  if (await atIssuer.isVisible()) {
    const asked = new URL(page.url());
    assert.equal(asked.href.split('?')[0], 'https://issuer.notes.example.test/authorize');
    assert.equal(asked.searchParams.get('client_id'), 'admin-page-app');
  }
  assert.deepEqual(issuer.tokens, [], 'a token was given without a sign-in');
  const shown = await page.locator('body').innerText();
  for (const name of [...this.plan.operations.keys(), this.plan.schemaDescription!]) assert.ok(!shown.includes(name), `the page shows ${name} before sign-in`);
});

Then('asking it what operations there are is refused as unauthenticated', async function (this: FrameworkWorld) {
  const { url } = await this.service();
  const r = await request(`${url}/admin/description.json`);
  assert.equal(r.status, 401, this.describe(r));
  assert.match(r.headers.get('www-authenticate') ?? '', /^Bearer\b/i);
  for (const name of [...this.plan.operations.keys(), this.plan.schemaDescription!]) assert.ok(!r.text.includes(name), `the refusal mentions ${name}`);
});

Given('two services with different schemas and their admin pages on', function (this: FrameworkWorld) {
  keepsWishlist(this.plan);
  const other = new FrameworkWorld({ attach: this.attach, log: this.log, link: this.link, parameters: this.parameters });
  this.cleanups.push(async () => {
    for (const f of other.cleanups.reverse()) await f();
  });
  other.plan.mode = 'production';
  other.plan.adminUi = true;
  other.plan.serviceName = 'bookings';
  other.plan.schemaDescription = 'Books rooms.';
  other.plan.publicBaseUrl = 'https://bookings.example.test';
  other.plan.types.push('type Room {\n  name: String!\n}');
  other.plan.operations.clear();
  other.plan.op('rooms', { kind: 'query', sdl: ': [Room!]! @allow(roles: [CHAT, SCRIPT])', handler: () => [] });
  this.data.other = other;
});

const SIGN_IN = '/admin/sign-in.json';

/** Every file of the page a caller can find: the page, then each address in a file already read, and the sign-in details. */
async function readPage(world: FrameworkWorld): Promise<Map<string, HttpResponse>> {
  const { url } = await world.service();
  const files = new Map<string, HttpResponse>();
  const waiting = ['/admin/', SIGN_IN];
  for (let path = waiting.shift(); path; path = waiting.shift()) {
    if (files.has(path)) continue;
    const r = await request(url + path);
    assert.equal(r.status, 200, `${path}: ${world.describe(r)}`);
    files.set(path, r);
    if (/\.(png|ico|woff2?)$/.test(path)) continue;
    for (const [, found] of r.text.matchAll(/["'(](?:\.?\/)?(?:admin\/)?(assets\/[\w.\/-]+\.\w+)["')]/g)) waiting.push(`/admin/${found}`);
  }
  world.log(`Files read: ${[...files.keys()].join(', ')}`);
  return files;
}

When('a caller with no token reads the files of both pages', async function (this: FrameworkWorld) {
  this.data.pages = [await readPage(this), await readPage(this.data.other)];
});

Then('they differ only in where and how to sign in', function (this: FrameworkWorld) {
  const [one, other] = this.data.pages as [Map<string, HttpResponse>, Map<string, HttpResponse>];
  assert.ok([...one.keys()].some((p) => p.endsWith('.js')), 'no script was found, so not every file was read');
  assert.deepEqual([...one.keys()].sort(), [...other.keys()].sort());
  for (const [path, file] of one) {
    if (path !== SIGN_IN) assert.equal(file.text, other.get(path)!.text, `${path} differs`);
  }
  for (const [files, world] of [[one, this], [other, this.data.other as FrameworkWorld]] as const) {
    // Only the issuer, the app there, and what to ask it for: the service's address and its two scopes.
    const name = world.plan.serviceName;
    assert.deepEqual(files.get(SIGN_IN)!.json, {
      app: { issuer: 'https://issuer.notes.example.test/', clientId: 'admin-page-app', audience: world.plan.audience, scopes: [`${name}:read`, `${name}:write`] },
      tokenByHand: false,
    });
  }
});
