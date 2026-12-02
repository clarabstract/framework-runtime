import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { graphqlBodyOfSize, rawExchange, rawHead, request, send } from '../../support/http.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import type { Surface } from '../../support/surfaces.ts';
import { addMeasure, measureBodyOfSize, wireTarget } from '../../support/wire.ts';

const MiB = 1024 * 1024;

/** Sends a valid body calling `measure` to a surface, as that surface's client would; a closed connection is a result. */
async function sendBody(world: FrameworkWorld, surface: Surface, body: Buffer, stream: boolean) {
  const service = await world.service();
  world.markCalls();
  const target = wireTarget(surface, 'measure');
  const headers = Object.fromEntries(Object.entries(target.headers).map(([k, v]) => [k.toLowerCase(), v]));
  world.data.sent = await send(`${service.url}${target.path}`, {
    method: target.method,
    headers: { ...headers, authorization: `Bearer ${world.token}` },
    body,
    ...(stream ? { stream: true } : {}),
  });
  const sent = world.data.sent;
  world.log(`${surface}, ${body.length} bytes${stream ? ' with no stated length' : ''}: ${sent.closed ? `closed (${sent.closed})` : `${sent.response.status} ${sent.response.text.slice(0, 300)}`}`);
}

Given('a service with a body limit of {int} MiB', function (this: FrameworkWorld, mib: number) {
  this.plan.maxRequestBodySize = mib * MiB;
  addMeasure(this.plan);
});

Given('a caller with a valid token', async function (this: FrameworkWorld) {
  this.token = await this.tokenFor();
});

When(/^the caller sends 1 MiB plus one byte to (GraphQL|MCP|REST|JSON-RPC|Connect)$/, async function (this: FrameworkWorld, surface: Surface) {
  if (surface !== 'GraphQL') return sendBody(this, surface, measureBodyOfSize(surface, MiB + 1), false);
  const service = await this.service();
  this.markCalls();
  this.data.sent = await send(`${service.url}/graphql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: graphqlBodyOfSize(MiB + 1),
  });
  return undefined;
});

When('the caller sends a valid 1 MiB body to {surface}', async function (this: FrameworkWorld, surface: Surface) {
  await sendBody(this, surface, measureBodyOfSize(surface, MiB), false);
});

Then('the operation runs', function (this: FrameworkWorld) {
  const sent = this.data.sent;
  assert.ok(sent && !sent.closed, `the connection closed: ${sent?.closed}`);
  assert.equal(sent.response.status, 200, this.describe(sent.response));
  assert.equal(this.callsOf('measure'), 1, 'the operation did not run');
  this.log(`It answered ${sent.response.text.slice(0, 100)}`);
});

When(/^the caller streams 2 MiB to (GraphQL|MCP|REST|JSON-RPC|Connect) with no Content-Length$/, async function (this: FrameworkWorld, surface: Surface) {
  if (surface !== 'GraphQL') return sendBody(this, surface, measureBodyOfSize(surface, 2 * MiB), true);
  const service = await this.service();
  this.markCalls();
  // A valid JSON body padded past the limit, sent as a stream, so the client states no length.
  this.data.sent = await send(`${service.url}/graphql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: graphqlBodyOfSize(2 * MiB),
    stream: true,
  });
  return undefined;
});

Given('a service with a request timeout of {int} seconds', function (this: FrameworkWorld, seconds: number) {
  this.plan.requestTimeoutSeconds = seconds;
});

When('the caller sends half of a body and then nothing', async function (this: FrameworkWorld) {
  const service = await this.service();
  this.markCalls();
  // A valid GraphQL body whose stated length is the whole of it; only the first half is sent.
  const body = graphqlBodyOfSize(4096, 'mutation { addNote(title: "half") { note { id } } }');
  const head = rawHead('POST', '/graphql', {
    Authorization: `Bearer ${this.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Content-Length': String(body.length),
  });
  this.data.raw = await rawExchange(service.port, {
    head,
    parts: [body.subarray(0, body.length / 2)],
    waitMs: 15_000,
  });
  return undefined;
});

Then('the service drops the connection within {int} seconds', function (this: FrameworkWorld, seconds: number) {
  const raw = this.data.raw;
  assert.ok(raw, 'no raw exchange was made');
  const ended = raw.serverEndedMs;
  this.log(`The server ended the connection ${ended === null ? 'never (within 15 s)' : `${Math.round(ended)} ms`} after it opened; it sent: ${raw.raw.slice(0, 200) || '(nothing)'}`);
  assert.ok(ended !== null, `the connection was still open after 15 s; the server sent: ${raw.raw.slice(0, 300) || '(nothing)'}`);
  assert.ok(ended <= seconds * 1000, `the server ended the connection only after ${Math.round(ended)} ms`);
  assert.ok(!raw.statuses.some((s: number) => s >= 200 && s < 300), `the half-sent request was answered as a success: ${raw.raw.slice(0, 300)}`);
});

When('the caller sends a multipart request to GraphQL', async function (this: FrameworkWorld) {
  const service = await this.service();
  this.markCalls();
  const boundary = '----acceptance-boundary';
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="operations"',
    '',
    JSON.stringify({ query: 'mutation($f: String) { addNote(title: "uploaded") { note { id } } }', variables: { f: null } }),
    `--${boundary}`,
    'Content-Disposition: form-data; name="map"',
    '',
    JSON.stringify({ 0: ['variables.f'] }),
    `--${boundary}`,
    'Content-Disposition: form-data; name="0"; filename="a.txt"',
    'Content-Type: text/plain',
    '',
    'file contents',
    `--${boundary}--`,
    '',
  ].join('\r\n');
  this.response = await request(`${service.url}/graphql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${this.token}`, 'content-type': `multipart/form-data; boundary=${boundary}`, accept: 'application/json' },
    body,
  });
});

Then('it is refused and no operation runs', async function (this: FrameworkWorld) {
  const r = this.lastResponse();
  assert.ok(r.status >= 400 && r.status < 500, `expected a refusal: ${this.describe(r)}`);
  assert.equal(this.plan.calls.length - this.data.callMark, 0, 'a handler ran');
  assert.equal(await this.countIn('notes'), 0, 'a note was added');
});
