// One way to call an operation over any of the five surfaces, the way a real
// client of that surface would, and one shape for what came back.
//
//   GraphQL   POST /graphql with a document built from the schema (every field the
//             result has, so the answer is comparable with the others)
//   MCP       the official SDK client (@modelcontextprotocol/client), tools/call
//   REST      fetch: GET /api/<op>?args for a query, POST JSON for a mutation
//   JSON-RPC  POST /jsonrpc with one request object
//   Connect   a connect-es client over the Connect protocol (JSON); `connect: 'grpc-web'`
//             or `connect: 'get'` for gRPC-Web or a Connect GET; `connect: 'grpc'` for native
//             gRPC, which goes to the service's HTTP/2 port
//
// What comes back is in the surface's own terms (`code`): a Connect code name
// such as `not_found`, a JSON-RPC error code, an MCP tool error, the REST
// status, GraphQL's `extensions.code`. Steps compare those with the case text.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Code, ConnectError, createClient, type Transport } from '@connectrpc/connect';
import { createConnectTransport, createGrpcTransport, createGrpcWebTransport, Http2SessionManager } from '@connectrpc/connect-node';
import { fromBinary, fromJson, toJson, type DescMessage, type DescMethodUnary, type DescService } from '@bufbuild/protobuf';
import {
  buildSchema,
  getNamedType,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
  isUnionType,
  type GraphQLField,
  type GraphQLInputType,
  type GraphQLOutputType,
  type GraphQLSchema,
} from 'graphql';
import fs from 'node:fs';
import { FRAMEWORK_SCHEMA, type ServicePlan } from './service.ts';
import { graphql, type HttpResponse } from './http.ts';

export const SURFACE_LABELS = ['GraphQL', 'MCP', 'REST', 'JSON-RPC', 'Connect'] as const;
export type Surface = (typeof SURFACE_LABELS)[number];

/** A declared error as the caller reads it: its type name and its fields. */
export interface DeclaredError {
  typename: string;
  message?: string;
  fields: Record<string, unknown>;
}

export interface Outcome {
  surface: Surface;
  /** The HTTP status of the answer (for Connect through the client: unknown unless the call succeeded). */
  status?: number;
  /** The outcome in the surface's own terms: GraphQL `extensions.code`, MCP `'tool error'`, REST status, JSON-RPC error code, Connect code name. Undefined on success. */
  code?: string | number;
  /** Whether the surface said the call failed. */
  failed: boolean;
  /** The operation's result as the surface gave it (Connect: the response message as JSON, zero values written out). */
  data?: unknown;
  /** The declared error, when the call ended in one. */
  declared?: DeclaredError;
  /** The error message the caller was given, if any. */
  message?: string;
  /** Set when the connection ended with no answer. */
  closed?: string;
  /** Everything the caller was given, as text (body, headers, error details), for "nothing mentions". */
  text: string;
  /** The HTTP answer, where the client exposes it. */
  response?: HttpResponse;
  /** Connect: the error's raw details and metadata. */
  connectError?: ConnectError;
  /** Connect: the response headers of a successful call (the client exposes no other HTTP answer). */
  headers?: Headers;
}

export interface CallOptions {
  /** Bearer token; null for none. */
  token: string | null;
  /** Extra request headers, e.g. Tenant-Id. */
  headers?: Record<string, string>;
  /** Connect: how to call (default the Connect protocol with JSON). `grpc` is native gRPC over HTTP/2, on the service's HTTP/2 port. */
  connect?: 'json' | 'binary' | 'grpc' | 'grpc-web' | 'get' | 'raw-json';
  /** REST: send a query as POST JSON instead of GET. */
  restPost?: boolean;
}

export interface Target {
  url: string;
  /** The service's HTTP/2 port (cleartext, prior knowledge), which native gRPC needs. */
  http2Url?: string;
  plan: ServicePlan;
}

const CONNECTION_ENDED = /ECONNRESET|EPIPE|UND_ERR_SOCKET|ECONNABORTED|other side closed|terminated|socket hang up/i;

const parse = (text: string): any => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const headerText = (headers: Headers | Record<string, string> | undefined): string =>
  headers ? [...(headers instanceof Headers ? headers : Object.entries(headers))].map(([k, v]) => `${k}: ${v}`).join('\n') : '';

function auth(options: CallOptions): Record<string, string> {
  return { ...(options.token ? { authorization: `Bearer ${options.token}` } : {}), ...(options.headers ?? {}) };
}

/** A declared error out of a payload `{ errors: [{ __typename, message, ... }] }`, if it holds one. */
function declaredIn(payload: any): DeclaredError | undefined {
  const first = Array.isArray(payload?.errors) ? payload.errors.find((e: any) => e && typeof e.__typename === 'string') : undefined;
  if (!first) return undefined;
  const { __typename, ...fields } = first;
  return { typename: __typename, message: fields.message, fields };
}

export async function callOver(surface: Surface, target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  try {
    switch (surface) {
      case 'GraphQL':
        return await overGraphql(target, operation, args, options);
      case 'MCP':
        return await overMcp(target, operation, args, options);
      case 'REST':
        return await overRest(target, operation, args, options);
      case 'JSON-RPC':
        return await overJsonRpc(target, operation, args, options);
      case 'Connect':
        return await overConnect(target, operation, args, options);
    }
  } catch (error: any) {
    const detail = [error?.message, error?.cause?.code, error?.cause?.message].filter(Boolean).join(': ');
    if (CONNECTION_ENDED.test(detail)) return { surface, failed: true, closed: detail, text: '' };
    throw error;
  }
}

// ---------- GraphQL

const schemas = new WeakMap<ServicePlan, { text: string; schema: GraphQLSchema }>();

/** The service's schema, as graphql-js reads it, for building documents and query strings. */
export function schemaOf(plan: ServicePlan): GraphQLSchema {
  const text = `${fs.readFileSync(FRAMEWORK_SCHEMA, 'utf8')}\n${plan.schemaText()}`;
  const cached = schemas.get(plan);
  if (cached?.text === text) return cached.schema;
  const schema = buildSchema(text, { assumeValidSDL: true });
  schemas.set(plan, { text, schema });
  return schema;
}

export function fieldOf(plan: ServicePlan, operation: string): { field: GraphQLField<unknown, unknown>; kind: 'query' | 'mutation' } {
  const schema = schemaOf(plan);
  const q = schema.getQueryType()?.getFields()[operation];
  if (q) return { field: q, kind: 'query' };
  const m = schema.getMutationType()?.getFields()[operation];
  if (m) return { field: m, kind: 'mutation' };
  throw new Error(`the test service has no operation ${operation}`);
}

/** An entity, by the framework's rule: an object type with `@spec(path: "entities.<entity>")`. */
function isEntity(type: unknown): boolean {
  if (!isObjectType(type)) return false;
  return (type.astNode?.directives ?? []).some(
    (d) => d.name.value === 'spec' && (d.arguments ?? []).some((a) => a.name.value === 'path' && a.value.kind === 'StringValue' && a.value.value.startsWith('entities.')),
  );
}

/**
 * A selection of every field a result has (fields with arguments left out), unions and interfaces by type.
 * A link (an entity reached from inside another entity) is selected by its ID alone: GraphQL refuses more.
 */
export function selectionFor(type: GraphQLOutputType, depth = 0, insideEntity = false): string {
  const named = getNamedType(type);
  if (isScalarType(named) || isEnumType(named)) return '';
  if (depth > 5) return '{ __typename }';
  if (isUnionType(named) || isInterfaceType(named)) {
    const possible = isUnionType(named) ? named.getTypes() : [];
    const parts = possible.map((t) => `... on ${t.name} ${selectionFor(t, depth + 1, insideEntity)}`);
    if (isInterfaceType(named)) parts.push(fieldsOf(named.getFields(), depth, insideEntity));
    return `{ __typename ${parts.join(' ')} }`;
  }
  if (isObjectType(named)) {
    if (insideEntity && isEntity(named)) return '{ __typename id }';
    return `{ __typename ${fieldsOf(named.getFields(), depth, insideEntity || isEntity(named))} }`;
  }
  return '';
}

function fieldsOf(fields: Record<string, GraphQLField<unknown, unknown>>, depth: number, insideEntity: boolean): string {
  return Object.values(fields)
    .filter((f) => f.args.length === 0)
    .map((f) => `${f.name} ${selectionFor(f.type, depth + 1, insideEntity)}`.trim())
    .join(' ');
}

const typeText = (t: GraphQLInputType): string => t.toString();

export function graphqlDocument(plan: ServicePlan, operation: string, args: Record<string, unknown>): string {
  const { field, kind } = fieldOf(plan, operation);
  const given = field.args.filter((a) => a.name in args);
  const unknown = Object.keys(args).filter((k) => !field.args.some((a) => a.name === k));
  const vars = given.map((a) => `$${a.name}: ${typeText(a.type)}`);
  // An argument the schema doesn't have is still sent, as a caller would, for the service to refuse.
  const pass = [...given.map((a) => `${a.name}: $${a.name}`), ...unknown.map((k) => `${k}: ${JSON.stringify(args[k])}`)];
  return `${kind}${vars.length ? `(${vars.join(', ')})` : ''} { ${operation}${pass.length ? `(${pass.join(', ')})` : ''} ${selectionFor(field.type)} }`;
}

async function overGraphql(target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const query = graphqlDocument(target.plan, operation, args);
  const variables = Object.fromEntries(Object.entries(args).filter(([k]) => fieldOf(target.plan, operation).field.args.some((a) => a.name === k)));
  const r = await graphql(target.url, { query, variables, ...(options.token ? { token: options.token } : {}), headers: options.headers ?? {} });
  const errors: any[] = Array.isArray(r.json?.errors) ? r.json.errors : [];
  const data = r.json?.data?.[operation];
  const declared = declaredIn(data);
  return {
    surface: 'GraphQL',
    status: r.status,
    code: errors[0]?.extensions?.code ?? (r.status !== 200 ? r.status : undefined),
    failed: r.status !== 200 || errors.length > 0 || !!declared,
    data,
    ...(declared ? { declared } : {}),
    message: errors[0]?.message ?? declared?.message,
    text: `${headerText(r.headers)}\n${r.text}`,
    response: r,
  };
}

// ---------- REST

/** Whether every argument given can go in a query string: scalars, enums and lists of them. */
function queryStringable(plan: ServicePlan, operation: string, args: Record<string, unknown>): boolean {
  const { field } = fieldOf(plan, operation);
  return Object.keys(args).every((k) => {
    const a = field.args.find((x) => x.name === k);
    if (!a) return typeof args[k] !== 'object' || args[k] === null;
    let t: GraphQLInputType = a.type;
    if (isNonNullType(t)) t = t.ofType;
    if (isListType(t)) t = getNamedType(t) as GraphQLInputType;
    return !isInputObjectType(t) && args[k] !== null;
  });
}

export function restQuery(args: Record<string, unknown>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (Array.isArray(v)) for (const x of v) q.append(k, String(x));
    else q.append(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

async function overRest(target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const { kind } = fieldOf(target.plan, operation);
  const get = kind === 'query' && !options.restPost && queryStringable(target.plan, operation, args);
  const headers: Record<string, string> = { accept: 'application/json', ...auth(options) };
  let response: Response;
  if (get) {
    response = await fetch(`${target.url}/api/${operation}${restQuery(args)}`, { headers, redirect: 'manual' });
  } else {
    response = await fetch(`${target.url}/api/${operation}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      redirect: 'manual',
    });
  }
  const text = await response.text();
  const json = parse(text);
  const r: HttpResponse = { status: response.status, headers: response.headers, text, json };
  const failed = response.status >= 400;
  const declared = failed ? declaredIn(json) : undefined;
  return {
    surface: 'REST',
    status: response.status,
    ...(failed ? { code: response.status } : {}),
    failed,
    ...(failed ? {} : { data: json }),
    ...(declared ? { declared } : {}),
    message: failed ? (json?.errors?.[0]?.message ?? json?.message) : undefined,
    text: `${headerText(response.headers)}\n${text}`,
    response: r,
  };
}

// ---------- JSON-RPC

let rpcId = 0;

export async function jsonRpcPost(url: string, body: unknown, options: CallOptions): Promise<HttpResponse> {
  const response = await fetch(`${url}/jsonrpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...auth(options) },
    body: JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: parse(text) };
}

async function overJsonRpc(target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const id = ++rpcId;
  const r = await jsonRpcPost(target.url, { jsonrpc: '2.0', id, method: operation, params: args }, options);
  const error = r.json?.error;
  const declared = declaredIn(error?.data);
  return {
    surface: 'JSON-RPC',
    status: r.status,
    ...(error ? { code: error.code } : r.status !== 200 ? { code: r.status } : {}),
    failed: !!error || r.status !== 200,
    ...(r.json && 'result' in r.json ? { data: r.json.result } : {}),
    ...(declared ? { declared } : {}),
    message: error?.message ?? r.json?.message,
    text: `${headerText(r.headers)}\n${r.text}`,
    response: r,
  };
}

// ---------- MCP

/** A fetch that remembers each HTTP answer the SDK got, so a refusal's status and body can be read. */
function recordingFetch(seen: HttpResponse[], streams: Promise<void>[] = []): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const type = response.headers.get('content-type') ?? '';
    if (type.includes('text/event-stream')) {
      // The stream ends with the request (the service is stateless); a copy of it is read in full alongside the SDK.
      const entry: HttpResponse = { status: response.status, headers: response.headers, text: '', json: undefined };
      seen.push(entry);
      streams.push(response.clone().text().then((t) => void (entry.text = t), () => {}));
      return response;
    }
    const text = await response.text();
    seen.push({ status: response.status, headers: response.headers, text, json: parse(text) });
    return new Response(response.status === 204 || response.status === 304 ? null : text, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}

/** Connects the official MCP client; the caller closes it. */
export async function mcpClient(url: string, options: CallOptions, seen: HttpResponse[] = [], streams: Promise<void>[] = []): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
    requestInit: { headers: auth(options) },
    fetch: recordingFetch(seen, streams),
    onInsufficientScope: 'throw',
  } as any);
  const client = new Client({ name: 'acceptance', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function overMcp(target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const seen: HttpResponse[] = [];
  const streams: Promise<void>[] = [];
  let client: Client | undefined;
  try {
    client = await mcpClient(target.url, options, seen, streams);
    const result: any = await client.callTool({ name: operation, arguments: args });
    await Promise.all(streams);
    const text = (result.content ?? []).map((c: any) => (c.type === 'text' ? c.text : JSON.stringify(c))).join('\n');
    const json = parse(text);
    const last = seen.at(-1);
    const isError = result.isError === true;
    const declared = isError ? (declaredIn(json) ?? (typeof json?.__typename === 'string' ? declaredIn({ errors: [json] }) : undefined)) : undefined;
    return {
      surface: 'MCP',
      ...(last ? { status: last.status } : {}),
      ...(isError ? { code: 'tool error' } : {}),
      failed: isError,
      ...(isError ? {} : { data: json === undefined ? text : json }),
      ...(declared ? { declared } : {}),
      ...(isError ? { message: text } : {}),
      text: `${seen.map((r) => `${headerText(r.headers)}\n${r.text}`).join('\n')}\n${text}`,
      ...(last ? { response: last } : {}),
    };
  } catch (error: any) {
    // The SDK throws for an HTTP refusal (no token, the scope challenge, a tenant refusal) or a protocol error.
    await Promise.race([Promise.all(streams), new Promise((r) => setTimeout(r, 1000))]);
    const detail = [error?.message, error?.cause?.code, error?.cause?.message].filter(Boolean).join(': ');
    if (CONNECTION_ENDED.test(detail) && !seen.some((r) => r.status >= 400)) return { surface: 'MCP', failed: true, closed: detail, text: '' };
    const refusal = [...seen].reverse().find((r) => r.status >= 400);
    const rpcError = refusal?.json?.error;
    return {
      surface: 'MCP',
      ...(refusal ? { status: refusal.status, response: refusal } : {}),
      code: refusal ? `HTTP ${refusal.status}` : (error?.code ?? 'error'),
      failed: true,
      message: rpcError?.message ?? refusal?.json?.error_description ?? error?.message,
      text: `${seen.map((r) => `${headerText(r.headers)}\n${r.text}`).join('\n')}\n${error?.message ?? ''}`,
    };
  } finally {
    await client?.close().catch(() => {});
  }
}

// ---------- Connect

/** `NotFound` -> `not_found`: the Connect protocol's own name for a code. */
export function connectCodeName(code: Code): string {
  return (Code[code] as string).replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
}

export function connectTransport(url: string, how: Exclude<CallOptions['connect'], 'grpc'> = 'json'): Transport {
  if (how === 'grpc-web') return createGrpcWebTransport({ baseUrl: url, httpVersion: '1.1' });
  return createConnectTransport({ baseUrl: url, httpVersion: '1.1', useBinaryFormat: how === 'binary', useHttpGet: how === 'get' });
}

export function connectMethod(service: DescService, operation: string): DescMethodUnary {
  const name = operation[0]!.toUpperCase() + operation.slice(1);
  const method = service.methods.find((m) => m.name === name);
  if (!method) throw new Error(`the Connect contract has no method ${name}`);
  if (method.methodKind !== 'unary') throw new Error(`${name} is not unary`);
  return method as DescMethodUnary;
}

/** A Connect error detail as a declared error, decoded with the contract's message for its type. */
function declaredFromConnect(error: ConnectError, module: Record<string, any>): DeclaredError | undefined {
  for (const d of error.details) {
    if (!('type' in d) || !('value' in d) || !(d.value instanceof Uint8Array)) continue;
    const typeName = String(d.type);
    const short = typeName.split('.').at(-1)!;
    const schema = module[`${short}Schema`] as DescMessage | undefined;
    if (!schema || schema.typeName !== typeName) continue;
    const fields = toJson(schema, fromBinary(schema, d.value), { alwaysEmitImplicit: true }) as Record<string, unknown>;
    return { typename: short, message: fields.message as string | undefined, fields };
  }
  return undefined;
}

async function overConnect(target: Target, operation: string, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const contract = target.plan.contract;
  if (!contract) throw new Error(`the service has no Connect contract: ${target.plan.contractError ?? 'Connect is switched off'}`);
  const method = connectMethod(contract.service, operation);
  if (options.connect === 'raw-json') return overConnectRawJson(target, method, args, options);
  // Native gRPC: connect-node's own gRPC client over an HTTP/2 session to the HTTP/2 port, closed after the call.
  let grpcSession: Http2SessionManager | undefined;
  let transport: Transport;
  if (options.connect === 'grpc') {
    if (!target.http2Url) throw new Error("native gRPC needs the service's HTTP/2 port, and none was given");
    grpcSession = new Http2SessionManager(target.http2Url);
    transport = createGrpcTransport({ baseUrl: target.http2Url, sessionManager: grpcSession });
  } else {
    transport = connectTransport(target.url, options.connect);
  }
  const client = createClient(contract.service, transport) as any;
  const request = fromJson(method.input, args as any);
  let responseHeaders: Headers | undefined;
  try {
    const response = await client[method.localName](request, { headers: auth(options), onHeader: (h: Headers) => (responseHeaders = h) });
    const data = toJson(method.output, response, { alwaysEmitImplicit: true });
    return { surface: 'Connect', status: 200, failed: false, data, ...(responseHeaders ? { headers: responseHeaders } : {}), text: `${headerText(responseHeaders)}\n${JSON.stringify(data)}` };
  } catch (error) {
    if (!(error instanceof ConnectError)) throw error;
    const detail = [error.rawMessage, (error.cause as any)?.code, (error.cause as any)?.message].filter(Boolean).join(': ');
    if (error.code === Code.Unavailable && CONNECTION_ENDED.test(detail)) return { surface: 'Connect', failed: true, closed: detail, text: '' };
    const declared = declaredFromConnect(error, contract.module);
    const details = error.details.map((d: any) => `${d.type}: ${d.value instanceof Uint8Array ? Buffer.from(d.value).toString('latin1') : JSON.stringify(d)} ${d.debug ? JSON.stringify(d.debug) : ''}`);
    return {
      surface: 'Connect',
      code: connectCodeName(error.code),
      failed: true,
      ...(declared ? { declared } : {}),
      message: error.rawMessage,
      text: `${headerText(error.metadata)}\n${error.rawMessage}\n${details.join('\n')}`,
      connectError: error,
    };
  } finally {
    grpcSession?.abort();
  }
}

/**
 * The Connect protocol's unary JSON request written by hand, for a request a typed client can't express
 * (a field the contract doesn't have): POST /<package>.<Service>/<Method> with the JSON as the body.
 */
async function overConnectRawJson(target: Target, method: DescMethodUnary, args: Record<string, unknown>, options: CallOptions): Promise<Outcome> {
  const response = await fetch(`${target.url}/${method.parent.typeName}/${method.name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', ...auth(options) },
    body: JSON.stringify(args),
    redirect: 'manual',
  });
  const text = await response.text();
  const json = parse(text);
  const r: HttpResponse = { status: response.status, headers: response.headers, text, json };
  const failed = response.status !== 200;
  return {
    surface: 'Connect',
    status: response.status,
    ...(failed ? { code: json?.code ?? `HTTP ${response.status}` } : {}),
    failed,
    ...(failed ? {} : { data: json }),
    message: failed ? json?.message : undefined,
    text: `${headerText(response.headers)}\n${text}`,
    response: r,
  };
}

/**
 * An answer to a request a step sent by hand (fetch or a raw socket), read in the surface's own terms the
 * way the surface's client would read it: Connect's code from its JSON error body, JSON-RPC's error code,
 * MCP's JSON-RPC error, REST's and GraphQL's status (GraphQL's error code when it has one).
 */
export function outcomeFromHttp(surface: Surface, r: HttpResponse): Outcome {
  const json = r.json;
  let code: string | number | undefined;
  let failed = r.status >= 400;
  let message: string | undefined;
  switch (surface) {
    case 'Connect':
      if (r.status !== 200 || typeof json?.code === 'string') {
        failed = true;
        code = typeof json?.code === 'string' ? json.code : `HTTP ${r.status}`;
        message = json?.message;
      }
      break;
    case 'JSON-RPC':
    case 'MCP':
      if (json?.error) {
        failed = true;
        code = json.error.code;
        message = json.error.message;
      } else if (failed) {
        code = r.status;
        message = json?.message ?? json?.error_description;
      }
      break;
    case 'GraphQL':
      if (Array.isArray(json?.errors) && json.errors.length) {
        failed = true;
        code = json.errors[0]?.extensions?.code ?? r.status;
        message = json.errors[0]?.message;
      } else if (failed) code = r.status;
      break;
    case 'REST':
      if (failed) {
        code = r.status;
        message = json?.errors?.[0]?.message ?? json?.message;
      }
      break;
  }
  return {
    surface,
    status: r.status,
    ...(code !== undefined ? { code } : {}),
    failed,
    ...(!failed ? { data: json } : {}),
    ...(message !== undefined ? { message } : {}),
    text: `${headerText(r.headers)}\n${r.text}`,
    response: r,
  };
}
