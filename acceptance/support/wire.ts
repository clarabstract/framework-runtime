// Requests written by hand, for the cases about the wire (held-open bodies,
// stated lengths, Expect: 100-continue, bodies over the limit): for each
// surface, where a call goes and the headers its client would send, and a
// valid body for it, padded to an exact size where a case needs one.
import { CONNECT_PREFIX } from './connect-contract.ts';
import type { Surface } from './surfaces.ts';

export interface WireTarget {
  method: string;
  path: string;
  headers: Record<string, string>;
}

const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Where a POST calling `operation` goes on a surface, with the content headers that surface's client sends. */
export function wireTarget(surface: Surface, operation: string): WireTarget {
  switch (surface) {
    case 'GraphQL':
      return { method: 'POST', path: '/graphql', headers: { 'Content-Type': 'application/json', Accept: 'application/graphql-response+json, application/json' } };
    case 'MCP':
      return { method: 'POST', path: '/mcp', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' } };
    case 'REST':
      return { method: 'POST', path: `/api/${operation}`, headers: { 'Content-Type': 'application/json', Accept: 'application/json' } };
    case 'JSON-RPC':
      return { method: 'POST', path: '/jsonrpc', headers: { 'Content-Type': 'application/json', Accept: 'application/json' } };
    case 'Connect':
      return { method: 'POST', path: `${CONNECT_PREFIX}${cap(operation)}`, headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' } };
  }
}

/** The JSON body calling `operation` with `args` on a surface. */
export function wireBody(surface: Surface, operation: string, args: Record<string, unknown>, graphqlDocument?: string): unknown {
  switch (surface) {
    case 'GraphQL':
      return { query: graphqlDocument ?? `{ ${operation} }`, variables: args };
    case 'MCP':
      return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: operation, arguments: args } };
    case 'REST':
    case 'Connect':
      return args;
    case 'JSON-RPC':
      return { jsonrpc: '2.0', id: 1, method: operation, params: args };
  }
}

/**
 * A valid body of exactly `size` bytes calling `measure(text: String!)` on a surface, the text padded to fit.
 * (Steps that use it add the `measure` query, which only counts its text, so a body this big can run.)
 */
export function measureBodyOfSize(surface: Surface, size: number): Buffer {
  const document = 'query($text: String!) { measure(text: $text) }';
  const base = Buffer.byteLength(JSON.stringify(wireBody(surface, 'measure', { text: '' }, document)));
  const pad = size - base;
  if (pad < 0) throw new Error(`a body of ${size} bytes is too small for ${surface}`);
  const body = Buffer.from(JSON.stringify(wireBody(surface, 'measure', { text: 'x'.repeat(pad) }, document)));
  if (body.length !== size) throw new Error(`built ${body.length} bytes, wanted ${size}`);
  return body;
}

/** Adds the query `measure(text: String!): Int!`, which answers the text's length and stores nothing. */
export function addMeasure(plan: import('./service.ts').ServicePlan): void {
  if (plan.operations.has('measure')) return;
  plan.op('measure', { kind: 'query', sdl: `(text: String!): Int! ${plan.allow()}`, handler: ({ args }) => String(args.text).length });
}
