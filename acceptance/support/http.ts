// HTTP to a running service: fetch for ordinary calls, and a raw-socket client
// for the cases about held-open bodies, pipelining and Expect: 100-continue,
// and Node's own HTTP/2 client (prior knowledge, cleartext) for the HTTP/2 port.
import http2 from 'node:http2';
import net from 'node:net';

export interface HttpResponse {
  status: number;
  headers: Headers;
  text: string;
  /** The parsed JSON body, or undefined when the body isn't JSON. */
  json: any;
}

export async function request(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {},
): Promise<HttpResponse> {
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: init.headers ?? {},
    ...(init.body !== undefined ? { body: init.body as RequestInit['body'] } : {}),
    redirect: 'manual',
  });
  const text = await response.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, text, json };
}

/** What a client saw: the service's answer, or the connection ending with no answer (`closed` says how). */
export type Sent = { response: HttpResponse; closed?: undefined } | { closed: string; response?: undefined };

const CONNECTION_ENDED = /ECONNRESET|EPIPE|UND_ERR_SOCKET|ECONNABORTED|other side closed|terminated|socket hang up/i;

/** Sends a request as a normal client would; a connection the service ended without answering is a result, not an error. */
export async function send(url: string, init: Parameters<typeof request>[1] & { stream?: boolean } = {}): Promise<Sent> {
  try {
    const { stream, ...rest } = init;
    const body = stream && rest.body !== undefined ? streamOf(rest.body as Uint8Array) : rest.body;
    const response = await fetch(url, {
      method: rest.method ?? 'GET',
      headers: rest.headers ?? {},
      ...(body !== undefined ? { body: body as RequestInit['body'], ...(stream ? { duplex: 'half' } : {}) } : {}),
      redirect: 'manual',
    } as RequestInit);
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { response: { status: response.status, headers: response.headers, text, json } };
  } catch (error: any) {
    const detail = [error?.message, error?.cause?.code, error?.cause?.message].filter(Boolean).join(': ');
    if (CONNECTION_ENDED.test(detail)) return { closed: detail };
    throw error;
  }
}

/** The bytes as a stream of 64 KiB chunks, which a client sends with no Content-Length. */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(at, at + 65536));
      at += 65536;
    },
  });
}

export interface GraphqlCall {
  query?: string;
  variables?: Record<string, unknown>;
  operationName?: string;
  /** A registered document's ID, sent in the persisted-operations format instead of query text. */
  documentId?: string;
  /** Bearer token; leave out for none. */
  token?: string;
  headers?: Record<string, string>;
}

export function graphqlBody(call: GraphqlCall): Record<string, unknown> {
  return {
    ...(call.query !== undefined ? { query: call.query } : {}),
    ...(call.documentId !== undefined ? { extensions: { persistedQuery: { version: 1, sha256Hash: call.documentId } } } : {}),
    ...(call.variables ? { variables: call.variables } : {}),
    ...(call.operationName ? { operationName: call.operationName } : {}),
  };
}

export function graphql(baseUrl: string, call: GraphqlCall): Promise<HttpResponse> {
  return request(`${baseUrl}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/graphql-response+json, application/json',
      ...(call.token ? { authorization: `Bearer ${call.token}` } : {}),
      ...(call.headers ?? {}),
    },
    body: JSON.stringify(graphqlBody(call)),
  });
}

export interface RawExchange {
  /** Everything the server sent, as latin1 text. */
  raw: string;
  /** Status codes of every response, interim ones included, in order. */
  statuses: number[];
  /** ms from connecting to the first byte from the server, or null. */
  firstByteMs: number | null;
  /** Bytes of body the client had written when the first response byte arrived. */
  bodyBytesAtFirstByte: number | null;
  /** ms from connecting until the server ended its side (FIN or close), or null. */
  serverEndedMs: number | null;
  /** Bytes of body the client had written when the server ended its side, or null. */
  bodyBytesAtServerEnd: number | null;
  /** ms from connecting until the socket closed, or null if open at the end. */
  closedMs: number | null;
  /** Bytes of body the client managed to write in all. */
  bodyBytesWritten: number;
  /** Whether a `100 Continue` arrived. */
  continued: boolean;
}

export interface RawOptions {
  /** Request line and headers, CRLF-terminated, ending with the blank line. */
  head: string;
  /** Body parts sent after the head; a number is a pause in ms. */
  parts?: (Buffer | string | number)[];
  /** Keep writing this chunk as fast as the socket takes it, until `total` bytes or the server ends. */
  stream?: { chunk: Buffer; total: number; everyMs?: number };
  /** Sent only once a `100 Continue` arrives. */
  onContinue?: Buffer | string;
  /** Give up after this many ms. */
  waitMs?: number;
  /** Resolve as soon as a complete response head has arrived (the socket is then destroyed). */
  untilFirstResponse?: boolean;
}

/** A raw HTTP/1.1 client over a socket, keeping its side open after the server's FIN, as a client still sending would. */
export function rawExchange(port: number, options: RawOptions): Promise<RawExchange> {
  const { head, parts = [], stream, onContinue, waitMs = 5000, untilFirstResponse = false } = options;
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    const start = performance.now();
    const result: RawExchange = {
      raw: '',
      statuses: [],
      firstByteMs: null,
      bodyBytesAtFirstByte: null,
      serverEndedMs: null,
      bodyBytesAtServerEnd: null,
      closedMs: null,
      bodyBytesWritten: 0,
      continued: false,
    };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      result.statuses = [...result.raw.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map((m) => Number(m[1]));
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(finish, waitMs);
    const write = (data: Buffer | string) =>
      new Promise<void>((res) => {
        if (socket.destroyed || !socket.writable) return res();
        const bytes = Buffer.byteLength(data);
        socket.write(data, (err) => {
          if (!err) result.bodyBytesWritten += bytes;
          res();
        });
      });
    socket.on('data', (data) => {
      if (result.firstByteMs === null) {
        result.firstByteMs = performance.now() - start;
        result.bodyBytesAtFirstByte = result.bodyBytesWritten;
      }
      result.raw += data.toString('latin1');
      if (!result.continued && /^HTTP\/1\.1 100 /m.test(result.raw)) {
        result.continued = true;
        if (onContinue !== undefined) void write(onContinue);
      }
      if (untilFirstResponse && /HTTP\/1\.1 [2-5]\d\d [^\r\n]*\r\n[\s\S]*?\r\n\r\n/.test(result.raw)) finish();
    });
    socket.on('end', () => {
      if (result.serverEndedMs === null) {
        result.serverEndedMs = performance.now() - start;
        result.bodyBytesAtServerEnd = result.bodyBytesWritten;
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      result.closedMs = performance.now() - start;
      if (result.serverEndedMs === null) {
        result.serverEndedMs = result.closedMs;
        result.bodyBytesAtServerEnd = result.bodyBytesWritten;
      }
      finish();
    });
    socket.on('connect', async () => {
      socket.write(head);
      for (const part of parts) {
        if (done || socket.destroyed) return;
        if (typeof part === 'number') await new Promise((r) => setTimeout(r, part));
        else await write(part);
      }
      if (stream) {
        // A client that is sending its body keeps sending after the server's FIN, until the connection breaks.
        while (!done && !socket.destroyed && socket.writable && result.bodyBytesWritten < stream.total) {
          const remaining = stream.total - result.bodyBytesWritten;
          await write(remaining < stream.chunk.length ? stream.chunk.subarray(0, remaining) : stream.chunk);
          if (stream.everyMs) await new Promise((r) => setTimeout(r, stream.everyMs));
        }
      }
    });
  });
}

/** Request line and headers for a raw request. */
export function rawHead(method: string, target: string, headers: Record<string, string>): string {
  const lines = [`${method} ${target} HTTP/1.1`, 'Host: 127.0.0.1'];
  for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
  return `${lines.join('\r\n')}\r\n\r\n`;
}

/** One chunk of a chunked body, plus the final empty chunk when `last`. */
export function chunked(payload: Buffer | string, last = false): Buffer {
  const bytes = Buffer.from(payload);
  return Buffer.concat([Buffer.from(`${bytes.length.toString(16)}\r\n`), bytes, Buffer.from(last ? '\r\n0\r\n\r\n' : '\r\n')]);
}

/** A JSON GraphQL body of exactly `size` bytes, padded with a variable. */
export function graphqlBodyOfSize(size: number, query = '{ items { id } }'): Buffer {
  const base = JSON.stringify({ query, variables: { pad: '' } });
  const pad = size - Buffer.byteLength(base);
  if (pad < 0) throw new Error(`a body of ${size} bytes is too small for the query`);
  return Buffer.from(JSON.stringify({ query, variables: { pad: 'x'.repeat(pad) } }));
}

// ---------- HTTP/2 (cleartext, prior knowledge)

/** One HTTP/2 session and the connection under it, whose byte count is everything this client put on the wire. */
export interface Http2Client {
  session: http2.ClientHttp2Session;
  socket: net.Socket;
  /** Set when the server sent a GOAWAY (its error code). */
  goaway: number | null;
  /** Set when the session failed (the error's code or message). */
  error: string | null;
  close(): void;
}

export function http2Client(port: number): Http2Client {
  const socket = net.connect({ port, host: '127.0.0.1' });
  const session = http2.connect(`http://127.0.0.1:${port}`, { createConnection: () => socket });
  const client: Http2Client = { session, socket, goaway: null, error: null, close: () => session.destroy() };
  session.on('goaway', (code) => void (client.goaway = code));
  session.on('error', (e: NodeJS.ErrnoException) => void (client.error = e.code ?? e.message));
  socket.on('error', () => {});
  return client;
}

export interface Http2Exchange {
  /** The answer, if its headers arrived. */
  response: HttpResponse | null;
  /** ms from opening the stream to the answer's headers, or null. */
  answeredMs: number | null;
  /** ms from opening the stream until it was closed, or null if it was still open when the wait ran out. */
  closedMs: number | null;
  /** The code the stream was reset with (0 is NO_ERROR), once closed. */
  rstCode: number | null;
  /** The stream's error, if it ended in one. */
  error: string | null;
  /** Bytes of body the client's stream had accepted (write callbacks without an error) when the stream closed, or at the end. */
  bodyBytesWritten: number;
  /** Bytes the client had put on the connection in all (preface, settings and headers included) when the stream closed. */
  wireBytesAtClose: number | null;
  /** Whether the client had ended its side of the stream itself. */
  clientEnded: boolean;
  /** Whether the session was still open when the stream closed. */
  sessionOpenAtClose: boolean | null;
}

function headersOf(h: http2.IncomingHttpHeaders): Headers {
  const out = new Headers();
  for (const [k, v] of Object.entries(h)) {
    if (k.startsWith(':') || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) out.append(k, one);
  }
  return out;
}

/**
 * One request on a session. With `body` it is sent whole and the stream's sending side ended. With
 * `stream` the client states `total` bytes and writes the chunk for as long as the stream takes it,
 * never ending or resetting the stream itself: if the stream closes, the server closed it.
 */
export function http2Exchange(
  client: Http2Client,
  options: { method: string; path: string; headers: Record<string, string>; body?: Buffer; stream?: { chunk: Buffer; total: number }; waitMs?: number },
): Promise<Http2Exchange> {
  const { method, path, headers, body, stream: flood, waitMs = 5000 } = options;
  return new Promise((resolve) => {
    const result: Http2Exchange = {
      response: null,
      answeredMs: null,
      closedMs: null,
      rstCode: null,
      error: null,
      bodyBytesWritten: 0,
      wireBytesAtClose: null,
      clientEnded: false,
      sessionOpenAtClose: null,
    };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(finish, waitMs);
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const start = performance.now();
    let stream: http2.ClientHttp2Stream;
    try {
      stream = client.session.request({ ':method': method, ':path': path, ...lower }, { endStream: false });
    } catch (e: any) {
      result.error = e?.code ?? String(e?.message ?? e);
      return finish();
    }
    let status = 0;
    let responseHeaders = new Headers();
    let text = '';
    const answer = () => {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      result.response = { status, headers: responseHeaders, text, json };
    };
    stream.on('response', (h) => {
      status = Number(h[':status']);
      responseHeaders = headersOf(h);
      result.answeredMs = performance.now() - start;
      answer();
    });
    stream.on('data', (d: Buffer) => {
      text += d.toString('utf8');
      if (status) answer();
    });
    stream.on('error', (e: NodeJS.ErrnoException) => void (result.error = e.code ?? e.message));
    stream.on('close', () => {
      result.closedMs = performance.now() - start;
      result.rstCode = stream.rstCode ?? null;
      result.wireBytesAtClose = client.socket.bytesWritten;
      result.sessionOpenAtClose = !client.session.closed && !client.session.destroyed && client.goaway === null;
      finish();
    });
    if (body !== undefined) {
      result.clientEnded = true;
      stream.end(body, () => void (result.bodyBytesWritten = body.length));
      return;
    }
    if (flood) {
      void (async () => {
        while (!done && !stream.closed && !stream.destroyed && result.bodyBytesWritten < flood.total) {
          await new Promise<void>((res) => {
            stream.write(flood.chunk, (err) => {
              if (!err && !done) result.bodyBytesWritten += flood.chunk.length;
              res();
            });
          });
        }
      })();
    }
  });
}
