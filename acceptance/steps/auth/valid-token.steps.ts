import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { startLocalIssuer } from 'jwt-tenant-auth/local-issuer';
import { countedFetch } from '../../support/issuer.ts';
import { credentialsFor, validPayload } from '../../support/tokens.ts';
import { request } from '../../support/http.ts';
import { assertInternal, assertRan } from '../../support/outcomes.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import { outcomeFromHttp, type Surface } from '../../support/surfaces.ts';
import { CONNECT_PREFIX } from '../../support/connect-contract.ts';

import { callItems } from '../../support/call-items.ts';
export { callItems };

When('a caller calls an operation over {surface} with {}', async function (this: FrameworkWorld, surface: string, words: string) {
  const creds = await credentialsFor(this, words);
  if (!creds) return 'pending';
  await this.start();
  this.markCalls();
  if (surface !== 'GraphQL') {
    // The credentials go as headers only; a token in the query string is a GraphQL-only row.
    if (creds.query) return 'pending';
    await this.callOver(surface as Surface, 'items', {}, { token: null, headers: creds.headers });
    return undefined;
  }
  await callItems(this, creds.headers, creds.query);
  return undefined;
});

// 'a caller with no token calls an operation over {surface}' is in steps/shared/no-token.steps.ts (mcp uses it too).

/** Requests without a token that name no operation, or are broken before any operation is found. */
When(/^a caller with no token sends (.+)$/, async function (this: FrameworkWorld, what: string) {
  const service = await this.service();
  this.markCalls();
  let r;
  switch (what) {
    case 'a GET for the OpenAPI document':
      this.recordOutcome(outcomeFromHttp('REST', await request(`${service.url}/api/openapi.json`, { headers: { accept: 'application/json' } })));
      return undefined;
    case 'a GET to a REST route that names no operation':
      this.recordOutcome(outcomeFromHttp('REST', await request(`${service.url}/api/noSuchOperation`, { headers: { accept: 'application/json' } })));
      return undefined;
    case "a call to a Connect method that doesn't exist":
      this.recordOutcome(
        outcomeFromHttp(
          'Connect',
          await request(`${service.url}${CONNECT_PREFIX}NoSuchMethod`, { method: 'POST', headers: { 'content-type': 'application/json', 'connect-protocol-version': '1' }, body: '{}' }),
        ),
      );
      return undefined;
    case "JSON-RPC a body that isn't valid JSON":
      this.recordOutcome(outcomeFromHttp('JSON-RPC', await request(`${service.url}/jsonrpc`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: '{"jsonrpc": "2.0", "method": "items", ' })));
      return undefined;
    case "MCP a body that isn't valid JSON":
      this.recordOutcome(
        outcomeFromHttp('MCP', await request(`${service.url}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{"jsonrpc": "2.0", "method": "tools/call", ' })),
      );
      return undefined;
    case 'REST a query of ?__proto__[admin]=true':
      this.recordOutcome(outcomeFromHttp('REST', await request(`${service.url}/api/items?__proto__[admin]=true`, { headers: { accept: 'application/json' } })));
      return undefined;
    case 'REST a query of 1,001 distinct keys': {
      const query = Array.from({ length: 1001 }, (_, i) => `k${i}=${i}`).join('&');
      this.recordOutcome(outcomeFromHttp('REST', await request(`${service.url}/api/items?${query}`, { headers: { accept: 'application/json' } })));
      return undefined;
    }
    case 'Connect a GET with an invalid message': {
      const message = encodeURIComponent('{"not": valid json');
      this.recordOutcome(outcomeFromHttp('Connect', await request(`${service.url}${CONNECT_PREFIX}Items?connect=v1&encoding=json&message=${message}`)));
      return undefined;
    }
    case "a browser's GET for the GraphQL endpoint's page":
      r = await request(`${service.url}/graphql`, { headers: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'user-agent': 'Mozilla/5.0' } });
      break;
    case 'a CORS preflight for the GraphQL endpoint':
      r = await request(`${service.url}/graphql`, {
        method: 'OPTIONS',
        headers: { origin: 'https://elsewhere.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type' },
      });
      break;
    case "GraphQL a GET with query text that can't parse":
      r = await request(`${service.url}/graphql?query=${encodeURIComponent('{ items { id ')}`, { headers: { accept: 'application/json' } });
      break;
    default:
      return 'pending';
  }
  this.response = r;
  return undefined;
});

// Two issuers, and one signing for the other.
Given('the trusted list holds issuers {word} and {word}', async function (this: FrameworkWorld, x: string, y: string) {
  this.plan.trustedIssuers = [(await this.issuer(x)).trustedIssuer, (await this.issuer(y)).trustedIssuer];
});

When('callers present valid tokens from {word} and from {word}', async function (this: FrameworkWorld, x: string, y: string) {
  this.markCalls();
  this.data.both = [
    await callItems(this, { authorization: `Bearer ${await this.tokenFor({ issuer: await this.issuer(x) })}` }),
    await callItems(this, { authorization: `Bearer ${await this.tokenFor({ issuer: await this.issuer(y) })}` }),
  ];
});

Then('both calls run', function (this: FrameworkWorld) {
  for (const r of this.data.both) assertRan(r);
  assert.equal(this.callsOf('items'), 2);
});

When(/^a caller presents a token naming (.+)$/, async function (this: FrameworkWorld, what: string) {
  let m: RegExpMatchArray | null;
  let token: string;
  if ((m = what.match(/^(\w+), signed with (\w+)'s key$/))) {
    const named = await this.issuer(m[1]);
    const signer = await this.issuer(m[2]);
    token = await signer.signToken(await validPayload(this, { iss: named.issuer, [`${named.namespace}user_id`]: this.user('U') }));
  } else if ((m = what.match(/^the issuer (.+)$/))) {
    const local = await this.issuer();
    const iss = m[1] === 'the local development issuer' ? local.issuer : m[1]!;
    token = await this.tokenFor({ claims: { iss } });
    this.data.namedIssuer = iss;
  } else {
    return 'pending';
  }
  await this.start();
  this.markCalls();
  await callItems(this, { authorization: `Bearer ${token}` });
  return undefined;
});

Given('a token whose audience lists this service and another', async function (this: FrameworkWorld) {
  const { AUDIENCE } = await import('../../support/service.ts');
  this.token = await this.tokenFor({ audience: [AUDIENCE, 'https://other.example.test/mcp'] });
});

When('the caller calls an operation', async function (this: FrameworkWorld) {
  this.markCalls();
  this.data.target = 'items';
  await callItems(this, { authorization: `Bearer ${this.token}` });
});

/** A stand-in for the network the token check fetches keys over: records every URL and serves the listed issuer's keys from the local issuer. */
function recordingFetch(world: FrameworkWorld, servedFrom: Record<string, () => Promise<string>>): typeof fetch {
  const urls: string[] = (world.data.fetched = []);
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    const local = servedFrom[url];
    if (local) return countedFetch(await local(), init);
    if (world.data.unreachable) throw new TypeError('fetch failed: the issuer is unreachable');
    return countedFetch(input, init);
  };
}

Given('the trusted list holds only {word}', async function (this: FrameworkWorld, issuer: string) {
  const local = await this.issuer();
  const keysUrl = `${issuer}.well-known/jwks.json`;
  this.plan.trustedIssuers = [{ issuer, keysUrl, claims: local.trustedIssuer.claims }];
  this.plan.tokenFetch = recordingFetch(this, { [keysUrl]: async () => local.keysUrl });
});

Then('the service made no request to that issuer', async function (this: FrameworkWorld) {
  const issuer = this.data.namedIssuer as string;
  const fetched = this.data.fetched as string[];
  const to = fetched.filter((u) => u.startsWith(issuer) || new URL(u).host === new URL(issuer).host);
  assert.deepEqual(to, [], `the service fetched from ${issuer}`);
  if (issuer === (await this.issuer()).issuer) assert.equal((await this.issuer()).keyFetches, 0, 'the local issuer was asked for its keys');
});

// Key fetching, on the token check's clock.
async function fetchKeysNow(world: FrameworkWorld): Promise<void> {
  assertRan(await callItems(world, { authorization: `Bearer ${await world.tokenFor()}` }));
  world.data.fetchesBefore = (await world.issuer()).keyFetches;
  assert.ok(world.data.fetchesBefore >= 1, 'the service did not fetch the keys');
}

Given("the service fetched the issuer's keys a minute ago", async function (this: FrameworkWorld) {
  await fetchKeysNow(this);
  this.advanceClock(60_000);
});

Given("the service has fetched the issuer's keys", async function (this: FrameworkWorld) {
  await fetchKeysNow(this);
});

Given(/^the issuer (?:has since started|then starts) signing with a newly published key$/, async function (this: FrameworkWorld) {
  this.data.oldKey = (await this.issuer()).currentKeyId;
  await (await this.issuer()).rotateKey();
});

When(/^a caller presents a token signed with (.+)$/, async function (this: FrameworkWorld, what: string) {
  const issuer = await this.issuer();
  let token: string;
  switch (what) {
    case 'the new key':
    case 'the new key at once':
    case 'a key published since':
      if (what === 'a key published since') await issuer.rotateKey();
      token = await this.tokenFor();
      assert.ok(!this.data.oldKey || JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString()).kid !== this.data.oldKey);
      break;
    case 'a key fetched earlier':
      token = await this.tokenFor();
      break;
    case 'it 11 minutes later':
      this.advanceClock(11 * 60_000);
      token = this.data.withdrawnToken;
      break;
    default:
      return 'pending';
  }
  this.token = token;
  this.markCalls();
  await callItems(this, { authorization: `Bearer ${token}` });
  return undefined;
});

When('a caller sends {int} tokens in {int} seconds', function (this: FrameworkWorld, count: number, seconds: number) {
  this.data.burst = { count, seconds };
});

When('each names a key the issuer never published', async function (this: FrameworkWorld) {
  const { count, seconds } = this.data.burst as { count: number; seconds: number };
  const issuer = await this.issuer();
  this.markCalls();
  this.data.burstResponses = [];
  for (let i = 0; i < count; i++) {
    const token = await issuer.signToken(await validPayload(this), { kid: `made-up-${i}-${Math.random().toString(36).slice(2)}` });
    this.data.burstResponses.push(await callItems(this, { authorization: `Bearer ${token}` }));
    this.advanceClock((seconds * 1000) / count);
  }
});

Then('no call runs', function (this: FrameworkWorld) {
  const ran = (this.data.burstResponses as any[]).filter((r) => r.status === 200 && !r.json?.errors);
  assert.equal(ran.length, 0, `${ran.length} calls ran`);
  assert.equal(this.plan.calls.length - this.data.callMark, 0, 'a handler ran');
});

Then("the service fetched the issuer's keys at most once more", async function (this: FrameworkWorld) {
  const more = (await this.issuer()).keyFetches - this.data.fetchesBefore;
  assert.ok(more <= 1, `the service fetched the keys ${more} more times`);
});

Given('a caller has just sent a token naming a made-up key', async function (this: FrameworkWorld) {
  // Long enough after the first fetch that this token may make the service fetch again.
  this.advanceClock(31_000);
  const issuer = await this.issuer();
  const token = await issuer.signToken(await validPayload(this), { kid: 'made-up-key' });
  const r = await callItems(this, { authorization: `Bearer ${token}` });
  assert.notEqual(r.status, 200, 'a token naming a made-up key ran');
});

Then('the call fails as an internal error, not as unauthenticated', function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.notEqual(r.status, 401, `refused as unauthenticated: ${this.describe(r)}`);
  assertInternal(r);
});

Then('the same token runs {int} seconds later', async function (this: FrameworkWorld, seconds: number) {
  this.advanceClock(seconds * 1000);
  this.markCalls();
  assertRan(await callItems(this, { authorization: `Bearer ${this.token}` }));
});

Given('a trusted list giving {word} as an issuer', async function (this: FrameworkWorld, issuer: string) {
  const local = await this.issuer();
  this.data.listed = { issuer, claims: local.trustedIssuer.claims };
});

Given('{word} as where its keys are', function (this: FrameworkWorld, keysUrl: string) {
  this.plan.trustedIssuers = [{ ...this.data.listed, keysUrl: `${keysUrl}.well-known/jwks.json` }];
});

Given('the issuer then withdraws one of them', async function (this: FrameworkWorld) {
  const issuer = await this.issuer();
  this.data.withdrawn = issuer.currentKeyId;
  // The issuer can't sign with a key it has withdrawn, so the token to try later is made now, valid past then.
  this.data.withdrawnToken = await this.tokenFor({ expiresIn: 3600 });
  await issuer.rotateKey({ retire: true });
  assert.ok(!(await issuer.publishedKeyIds()).includes(this.data.withdrawn));
});

Given('the issuer has been unreachable for {int} minutes', async function (this: FrameworkWorld, minutes: number) {
  const local = await this.issuer();
  this.plan.trustedIssuers = [local.trustedIssuer];
  this.plan.tokenFetch = recordingFetch(this, {});
  await fetchKeysNow(this);
  this.data.unreachable = true;
  this.advanceClock(minutes * 60_000);
});

// Modes.
Given('a trusted list holding {}', async function (this: FrameworkWorld, what: string) {
  const local = await this.issuer();
  if (what === 'the local development issuer') {
    this.plan.trustedIssuers = [local.trustedIssuer];
  } else {
    this.plan.trustedIssuers = [{ issuer: what, keysUrl: `${what}.well-known/jwks.json`, claims: local.trustedIssuer.claims }];
  }
});

const modeOf = (words: string): string | undefined => (words === 'no mode' ? undefined : words);

When('the service starts in {word}', async function (this: FrameworkWorld, words: string) {
  this.plan.mode = modeOf(words === 'no' ? 'no mode' : words);
  await this.start();
});

When('the service starts in no mode', async function (this: FrameworkWorld) {
  this.plan.mode = undefined;
  await this.start();
});

When('the local development issuer is started in {word}', async function (this: FrameworkWorld, words: string) {
  await startIssuerIn(this, modeOf(words));
});

When('the local development issuer is started in no mode', async function (this: FrameworkWorld) {
  await startIssuerIn(this, undefined);
});

async function startIssuerIn(world: FrameworkWorld, mode: string | undefined): Promise<void> {
  try {
    const issuer = await startLocalIssuer((mode === undefined ? {} : { mode }) as { mode: string });
    await issuer.close();
    world.data.issuerStart = { started: true, error: undefined };
  } catch (error) {
    world.data.issuerStart = { started: false, error };
  }
}

When('the local development issuer is started twice', async function (this: FrameworkWorld) {
  const keys = [];
  for (let i = 0; i < 2; i++) {
    const issuer = await startLocalIssuer({ mode: 'development' });
    try {
      keys.push(((await (await fetch(issuer.trustedIssuer.keysUrl)).json()) as { keys: Record<string, unknown>[] }).keys);
    } finally {
      await issuer.close();
    }
  }
  this.data.publishedKeys = keys;
});

Then('the two publish different keys', function (this: FrameworkWorld) {
  const [a, b] = this.data.publishedKeys as Record<string, unknown>[][];
  const material = (k: Record<string, unknown>) => JSON.stringify([k.x, k.y, k.n, k.e, k.crv]);
  assert.ok(a!.length > 0 && b!.length > 0, 'an issuer published no key');
  for (const k of a!) assert.ok(!b!.some((j) => material(j) === material(k)), 'both publish the same key');
});
