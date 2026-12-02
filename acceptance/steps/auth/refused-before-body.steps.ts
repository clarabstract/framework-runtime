import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { credentialsFor } from '../../support/tokens.ts';
import { http2Client, http2Exchange, rawExchange, rawHead, type Http2Client, type Http2Exchange, type RawExchange } from '../../support/http.ts';
import type { FrameworkWorld } from '../../support/world.ts';
import { outcomeFromHttp, type Surface } from '../../support/surfaces.ts';
import { assertRefusedAs } from '../../support/surface-outcomes.ts';
import { wireBody, wireTarget } from '../../support/wire.ts';
import { registerItGets } from '../../support/it-gets.ts';

const MiB = 1024 * 1024;
/** The items query, as each surface's client would send it. */
const ITEMS_DOC = '{ items { id title } }';
const bodyFor = (surface: Surface) => Buffer.from(JSON.stringify(wireBody(surface, 'items', {}, ITEMS_DOC)));

function headFor(surface: Surface, headers: Record<string, string>): string {
  const target = wireTarget(surface, 'items');
  return rawHead(target.method, target.path, { ...target.headers, ...headers });
}

Given('a client that sends its headers with {}', async function (this: FrameworkWorld, words: string) {
  const creds = await credentialsFor(this, words);
  if (!creds) return 'pending';
  this.data.creds = creds;
  return undefined;
});

Given('then keeps the body open without sending it', function (this: FrameworkWorld) {
  this.data.holdBody = true;
});

Given('a client that sends Expect: 100-continue with {}', async function (this: FrameworkWorld, words: string) {
  const creds = await credentialsFor(this, words);
  if (!creds) return 'pending';
  this.data.creds = creds;
  this.data.expectContinue = true;
  return undefined;
});

Given('waits to be told before it sends its body', function (this: FrameworkWorld) {
  assert.ok(this.data.expectContinue);
});

When('it calls {surface}', async function (this: FrameworkWorld, surface: Surface) {
  const service = await this.service();
  this.markCalls();
  const headers = this.data.creds.headers as Record<string, string>;
  const body = bodyFor(surface);
  if (this.data.expectContinue) {
    this.data.raw = await rawExchange(service.port, {
      head: headFor(surface, { ...headers, 'Content-Length': String(body.length), Expect: '100-continue' }),
      onContinue: body,
      waitMs: 3000,
    });
  } else {
    // States a body, then sends none of it.
    this.data.raw = await rawExchange(service.port, {
      head: headFor(surface, { ...headers, 'Content-Length': '1000' }),
      waitMs: 3000,
      untilFirstResponse: true,
    });
  }
  this.log(`${surface} answered: ${shown(this.data.raw)}`);
});

Given('a client with no token that states a {int} MiB body', function (this: FrameworkWorld, mib: number) {
  this.data.statedBytes = mib * MiB;
});

When('it starts sending the body to {surface}', async function (this: FrameworkWorld, surface: Surface) {
  const service = await this.service();
  this.markCalls();
  this.data.raw = await rawExchange(service.port, {
    head: headFor(surface, { 'Content-Length': String(this.data.statedBytes) }),
    stream: { chunk: Buffer.alloc(64 * 1024, 0x61), total: this.data.statedBytes },
    waitMs: 5000,
  });
  const x = this.data.raw as RawExchange;
  this.log(`Answers: ${x.statuses.join(', ') || 'none'}; body bytes the client wrote: ${x.bodyBytesWritten}; server ended its side at ${x.serverEndedMs?.toFixed(0) ?? 'never'} ms`);
});

// ---------- the same over HTTP/2: Node's http2 client (prior knowledge) on the service's HTTP/2 port

const showH2 = (x: Http2Exchange) =>
  `${x.response ? `HTTP ${x.response.status} ${x.response.text.slice(0, 300)}` : 'no answer'}; stream ${
    x.closedMs === null ? 'still open' : `closed after ${x.closedMs.toFixed(0)} ms (reset code ${x.rstCode})`
  }${x.error ? `, error ${x.error}` : ''}`;

When('it starts sending the body to {surface} over HTTP\\/2', async function (this: FrameworkWorld, surface: Surface) {
  const service = await this.service();
  this.markCalls();
  const client = http2Client(service.http2Port);
  this.cleanups.push(() => client.close());
  const target = wireTarget(surface, 'items');
  // No token. The client states the whole length and writes for as long as the stream takes it; it never
  // ends or resets the stream itself, so a stream that closes was closed by the service.
  const x = await http2Exchange(client, {
    method: target.method,
    path: target.path,
    headers: { ...target.headers, 'Content-Length': String(this.data.statedBytes) },
    stream: { chunk: Buffer.alloc(16 * 1024, 0x61), total: this.data.statedBytes },
    waitMs: 5000,
  });
  const connection = service.http2Connections.at(-1);
  this.data.h2 = { client, surface, first: x, serviceRead: connection ? connection.socket.bytesRead : null };
  this.log(
    `${surface} over HTTP/2 with a stated body of ${this.data.statedBytes} bytes: ${showH2(x)}; the client's stream had accepted ${x.bodyBytesWritten} body bytes and the client had put ${x.wireBytesAtClose ?? client.socket.bytesWritten} bytes on the connection in all by then; the service had read ${this.data.h2.serviceRead} bytes off it; session ${x.sessionOpenAtClose ? 'open' : 'not open'}, GOAWAY ${client.goaway ?? 'none'}`,
  );
});

Then('a second call on the same connection is still answered', async function (this: FrameworkWorld) {
  const { client, surface } = this.data.h2 as { client: Http2Client; surface: Surface };
  assert.ok(!client.session.destroyed && !client.session.closed, `the session is gone after the refusal (GOAWAY ${client.goaway ?? 'none'}, error ${client.error ?? 'none'})`);
  assert.equal(client.goaway, null, `the service sent a GOAWAY (code ${client.goaway}) on the session after the refusal`);
  const socketBefore = client.socket;
  // A whole call this time, a write, still with no token: so its own answer is the unauthenticated one,
  // and had it run it would have left a note behind.
  const target = wireTarget(surface, 'addNote');
  const body = Buffer.from(JSON.stringify(wireBody(surface, 'addNote', { title: 'second' }, 'mutation($title: String!) { addNote(title: $title) { note { id } } }')));
  const x = await http2Exchange(client, {
    method: target.method,
    path: target.path,
    headers: { ...target.headers, 'Content-Length': String(body.length) },
    body,
    waitMs: 5000,
  });
  this.data.sentWrites = true;
  this.log(`Second call on the same session: ${showH2(x)}; session ${client.session.destroyed || client.session.closed ? 'closed' : 'open'}, GOAWAY ${client.goaway ?? 'none'}`);
  assert.ok(x.response, `the second call on the same session got no answer: ${showH2(x)} (session error ${client.error ?? 'none'}, GOAWAY ${client.goaway ?? 'none'})`);
  assert.ok(client.socket === socketBefore && !client.socket.destroyed, 'the second call did not go over the same connection');
  // It carries no token either, so the answer it is owed is its own unauthenticated one.
  assertRefusedAs(outcomeFromHttp(surface, x.response), 'unauthenticated');
});

Given('a client with no token', function (this: FrameworkWorld) {
  this.data.creds = { headers: {} };
});

When(/^it sends ([\d,]+) GraphQL requests on one connection at once$/, async function (this: FrameworkWorld, howMany: string) {
  const count = Number(howMany.replace(/,/g, ''));
  const service = await this.service();
  this.markCalls();
  // Each one a write, so that one running would leave a note behind.
  const body = Buffer.from(JSON.stringify({ query: 'mutation { addNote(title: "queued") { note { id } } }' }));
  const one = Buffer.concat([Buffer.from(headFor('GraphQL', { ...(this.data.creds?.headers ?? {}), 'Content-Length': String(body.length) })), body]);
  const all = Buffer.concat(Array.from({ length: count }, () => one));
  this.data.raw = await rawExchange(service.port, { head: '', parts: [all], waitMs: 5000 });
  this.data.sentWrites = true;
  const x = this.data.raw as RawExchange;
  this.log(`${count} requests, ${all.length} bytes, written in one write (${x.bodyBytesWritten} bytes accepted by the socket); answers: ${x.statuses.join(', ') || 'none'}; first byte at ${x.firstByteMs?.toFixed(0) ?? 'never'} ms; server ended its side at ${x.serverEndedMs?.toFixed(0) ?? 'never'} ms`);
});

// "no operation runs" is in steps/shared/service.steps.ts (graphql.links-are-ids uses it too); `sentWrites`, set above, adds its check that no note was written.

When('it sends the body to {surface} as fast as the service takes it', async function (this: FrameworkWorld, surface: Surface) {
  const service = await this.service();
  this.markCalls();
  // Writes as fast as the socket takes it, and keeps going after the service's FIN, until the connection breaks.
  this.data.raw = await rawExchange(service.port, {
    head: headFor(surface, { 'Content-Length': String(this.data.statedBytes) }),
    stream: { chunk: Buffer.alloc(64 * 1024, 0x61), total: this.data.statedBytes },
    waitMs: 10_000,
  });
  const x = this.data.raw as RawExchange;
  // The service's side of that connection: what Node read off it, headers included.
  const connection = service.connections.at(-1);
  if (connection && !connection.closed) await new Promise((r) => setTimeout(r, 200));
  this.data.serviceRead = connection ? (connection.closed ? connection.bytesRead : connection.socket.bytesRead) : null;
  this.data.serviceClosed = connection?.closed ?? false;
  this.log(
    `Answers: ${x.statuses.join(', ') || 'none'}; ended at ${x.serverEndedMs?.toFixed(0) ?? 'never'} ms; the client had handed ${x.bodyBytesAtServerEnd} body bytes to its socket by then (${x.bodyBytesWritten} in all); the service read ${this.data.serviceRead} bytes off the connection`,
  );
});

Then('the service has taken no more than 1 MiB when it closes', function (this: FrameworkWorld) {
  const x = raw(this);
  assert.ok(x.serverEndedMs !== null, `the service never closed the connection (waited 10 s); it sent ${shown(x)}`);
  assert.ok(this.data.serviceClosed, 'the service still holds the connection open');
  // Taken = read by the service off the connection (Node's socket.bytesRead), not what sits unread in socket buffers.
  assert.ok(this.data.serviceRead !== null && this.data.serviceRead <= MiB, `the service read ${this.data.serviceRead} bytes off the connection`);
});

const raw = (world: FrameworkWorld): RawExchange => {
  assert.ok(world.data.raw, 'no raw exchange was made');
  return world.data.raw;
};

const shown = (x: RawExchange) => (x.raw ? x.raw.slice(0, 400) : '(nothing)');

Then('the service closes the connection within a second', function (this: FrameworkWorld) {
  const x = raw(this);
  // Counted from when the request went out: the refusal is due as soon as the headers arrive, and the
  // caller may see a reset instead of an answer.
  assert.ok(x.serverEndedMs !== null, `the service never closed the connection (waited 5 s); it sent ${shown(x)}`);
  this.log(`Answer ${x.firstByteMs === null ? 'none' : `after ${x.firstByteMs.toFixed(0)} ms`}; the service ended the connection ${x.serverEndedMs.toFixed(0)} ms after the request went out; ${x.bodyBytesWritten} bytes written by the client`);
  // Measured at the client, which sees a reset only on its next write: 50 ms is allowed for that and for timer resolution.
  assert.ok(x.serverEndedMs <= 1050, `closed ${x.serverEndedMs.toFixed(0)} ms after the request went out`);
});

/** Every "it gets ..." the auth cases use about a raw exchange (the shared step in steps/shared/it-gets.steps.ts asks each area in turn). */
const RAW_ANSWERS = [
  "the surface's refusal while the body is still unsent",
  'no more than one answer, the unauthenticated one',
  "the surface's unauthenticated answer",
  'the refusal and no 100 Continue',
  '100 Continue, and the call runs',
];

registerItGets(function (this: FrameworkWorld, what: string) {
  if (what === 'the unauthenticated answer and that call is ended') {
    const h2 = this.data.h2 as { surface: Surface; first: Http2Exchange; serviceRead: number | null } | undefined;
    assert.ok(h2, 'no HTTP/2 call was made');
    const x = h2.first;
    assert.ok(x.response, `no answer came: ${showH2(x)}`);
    assertRefusedAs(outcomeFromHttp(h2.surface, x.response), 'unauthenticated');
    // The client never ended or reset its stream, so a closed stream is one the service ended.
    assert.ok(!x.clientEnded, 'the client ended the stream itself');
    assert.ok(x.closedMs !== null, `the service answered but left the call open (waited 5 s): ${showH2(x)}`);
    // ...and it was ended with the body still mostly unsent: counted on the client's connection (every
    // byte it put on the wire, headers and all) and, where known, by what the service read off its end.
    const stated = this.data.statedBytes as number;
    assert.ok(x.bodyBytesWritten < stated, 'the client got its whole body out before the call was ended');
    assert.ok(x.wireBytesAtClose !== null && x.wireBytesAtClose <= MiB, `the client had sent ${x.wireBytesAtClose} bytes of a stated ${stated} when the call was ended`);
    if (h2.serviceRead !== null) assert.ok(h2.serviceRead <= MiB, `the service had read ${h2.serviceRead} bytes off the connection`);
    return undefined;
  }
  if (!RAW_ANSWERS.includes(what)) return 'pending';
  const x = raw(this);
  switch (what) {
    case "the surface's refusal while the body is still unsent": {
      const status = x.statuses[0];
      assert.ok(status !== undefined, `no answer came while the body was held open; the server sent ${shown(x)}`);
      assert.ok(status >= 400 && status < 500, `expected a refusal; got ${shown(x)}`);
      assert.equal(x.bodyBytesWritten, 0, 'the body was sent');
      assert.equal(this.plan.calls.length - (this.data.callMark ?? 0), 0, 'a handler ran');
      return undefined;
    }
    case 'no more than one answer, the unauthenticated one':
      assert.ok(x.statuses.length <= 1, `got ${x.statuses.length} answers (${x.statuses.slice(0, 10).join(', ')}...)`);
      if (x.statuses.length === 1) assert.equal(x.statuses[0], 401, `expected the unauthenticated answer (401); got ${shown(x)}`);
      return undefined;
    case "the surface's unauthenticated answer":
      assert.equal(x.statuses[0], 401, `expected 401; got ${shown(x)}`);
      return undefined;
    case 'the refusal and no 100 Continue':
      assert.ok(!x.statuses.includes(100), `a 100 Continue was sent: ${shown(x)}`);
      assert.equal(x.statuses[0], 401, `expected the refusal (401); got ${shown(x)}`);
      assert.equal(x.bodyBytesWritten, 0, 'the body was sent');
      return undefined;
    case '100 Continue, and the call runs':
      assert.ok(x.continued, `no 100 Continue: ${shown(x)}`);
      assert.ok(x.statuses.includes(200), `the call didn't run: ${shown(x)}`);
      return undefined;
    default:
      return 'pending';
  }
});
