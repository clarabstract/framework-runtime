// What an outcome means, read on each surface in the terms the cases give
// (errors.codes-per-surface's table): a Connect code name, a REST status, a
// JSON-RPC error code, an MCP tool error, a GraphQL error code.
import assert from 'node:assert/strict';
import type { Outcome } from './surfaces.ts';

export function showOutcome(o: Outcome): string {
  const { response, connectError, text, ...rest } = o;
  void response;
  void connectError;
  return `${JSON.stringify(rest).slice(0, 900)}${text ? `\n  as sent: ${text.slice(0, 600)}` : ''}`;
}

export type Refusal = 'bad input' | 'not allowed' | 'unauthenticated' | 'internal';

/** The code each surface gives a refusal, from the cases' table. */
const TABLE: Record<Refusal, { Connect: string; REST: number; 'JSON-RPC': number | 'http401'; GraphQL: string }> = {
  'bad input': { Connect: 'invalid_argument', REST: 400, 'JSON-RPC': -32602, GraphQL: 'BAD_USER_INPUT' },
  'not allowed': { Connect: 'permission_denied', REST: 403, 'JSON-RPC': -32003, GraphQL: 'FORBIDDEN' },
  unauthenticated: { Connect: 'unauthenticated', REST: 401, 'JSON-RPC': 'http401', GraphQL: 'http401' },
  internal: { Connect: 'internal', REST: 500, 'JSON-RPC': -32603, GraphQL: 'INTERNAL_SERVER_ERROR' },
};

/** A refusal in the surface's own form. Over MCP a tool error, or for a check made before the call (token, tenant) the HTTP refusal. */
export function assertRefusedAs(o: Outcome, kind: Refusal): void {
  const show = showOutcome(o);
  assert.ok(!o.closed, `expected the ${kind} refusal; the connection closed: ${show}`);
  assert.ok(o.failed, `expected the call to be refused as ${kind}; it ran: ${show}`);
  switch (o.surface) {
    case 'Connect':
      assert.equal(o.code, TABLE[kind].Connect, `expected ${TABLE[kind].Connect}: ${show}`);
      return;
    case 'REST':
      assert.equal(o.status, TABLE[kind].REST, `expected HTTP ${TABLE[kind].REST}: ${show}`);
      return;
    case 'JSON-RPC': {
      const want = TABLE[kind]['JSON-RPC'];
      if (want === 'http401') assert.equal(o.status, 401, `expected HTTP 401: ${show}`);
      else assert.equal(o.code, want, `expected error code ${want}: ${show}`);
      return;
    }
    case 'GraphQL': {
      const want = TABLE[kind].GraphQL;
      if (want === 'http401') assert.equal(o.status, 401, `expected HTTP 401: ${show}`);
      else {
        // The name of the not-allowed code is errors.codes-per-surface's alone (assertNotAllowed in outcomes.ts).
        const code = kind === 'not allowed' && o.code === 'PERMISSION_DENIED' ? want : o.code;
        assert.equal(code, want, `expected a top-level ${want} error: ${show}`);
        assert.ok(o.data == null, `expected no data: ${show}`);
      }
      return;
    }
    case 'MCP':
      if (kind === 'unauthenticated') {
        assert.equal(o.status, 401, `expected HTTP 401: ${show}`);
        return;
      }
      if (o.code === 'tool error') {
        assert.ok(o.message && o.message.length > 0, `expected a tool error with a message: ${show}`);
        if (kind === 'internal') assertSaysFailed(o);
        // An MCP tool error has no code, so the message is all there is: it can't say the call failed unexpectedly.
        else assert.ok(!/unexpected error/i.test(o.message), `expected the ${kind} refusal, not an unexpected failure: ${show}`);
        return;
      }
      // Refused before the call ran, from the request's headers.
      assert.equal(o.status, kind === 'bad input' ? 400 : kind === 'not allowed' ? 403 : 500, `expected a tool error or the ${kind} refusal: ${show}`);
      return;
  }
}

function assertSaysFailed(o: Outcome): void {
  assert.ok(/unexpected error|failed|failure/i.test(o.message ?? ''), `expected a message saying it failed: ${showOutcome(o)}`);
}

/** The operation ran: no error of any kind, and a result. */
export function assertRanOutcome(o: Outcome): void {
  const show = showOutcome(o);
  assert.ok(!o.closed, `expected the call to run; the connection closed: ${show}`);
  assert.ok(!o.failed, `expected the call to run: ${show}`);
  assert.ok(o.data !== undefined && o.data !== null, `expected a result: ${show}`);
  const errors = (o.data as any)?.errors;
  if (Array.isArray(errors)) assert.equal(errors.length, 0, `expected no declared error: ${show}`);
}

/** Not found in the surface's own form (the table's NotFound row, or a null single record on GraphQL). */
export function assertNotFoundOutcome(o: Outcome): void {
  const show = showOutcome(o);
  switch (o.surface) {
    case 'Connect':
      assert.equal(o.code, 'not_found', show);
      return;
    case 'REST':
      assert.equal(o.status, 404, show);
      return;
    case 'JSON-RPC':
      assert.equal(o.code, -32004, show);
      return;
    case 'MCP':
      assert.equal(o.code, 'tool error', show);
      assert.equal(o.declared?.typename, 'NotFound', show);
      return;
    case 'GraphQL':
      assert.ok(o.data === null || o.declared?.typename === 'NotFound', show);
      return;
  }
}

/** "the caller gets <answer>" for a call made with callOver. Returns false when the answer isn't one this knows. */
export function assertAnswer(o: Outcome, answer: string): boolean {
  const show = showOutcome(o);
  let m: RegExpMatchArray | null;
  if ((m = answer.match(/^(?:HTTP )?(\d{3})$/))) {
    assert.ok(!o.closed, `expected ${answer}; the connection closed: ${show}`);
    assert.equal(o.status, Number(m[1]), `expected HTTP ${m[1]}: ${show}`);
    return true;
  }
  if ((m = answer.match(/^error code (-?\d+)$/))) {
    assert.equal(o.surface, 'JSON-RPC', `"${answer}" is a JSON-RPC answer, but the call was over ${o.surface}`);
    assert.equal(o.code, Number(m[1]), `expected error code ${m[1]}: ${show}`);
    return true;
  }
  if (answer === 'a tool error with a message' || answer === 'a tool error saying it failed') {
    assert.equal(o.surface, 'MCP', `"${answer}" is an MCP answer, but the call was over ${o.surface}`);
    assert.equal(o.code, 'tool error', `expected a tool error: ${show}`);
    assert.ok(o.message && o.message.trim().length > 0, `expected a message: ${show}`);
    if (answer === 'a tool error saying it failed') assertSaysFailed(o);
    return true;
  }
  if ((m = answer.match(/^(\d{3}) with an? (\w+) challenge$/))) {
    assert.equal(o.status, Number(m[1]), `expected HTTP ${m[1]}: ${show}`);
    const header = o.response?.headers.get('www-authenticate') ?? '';
    assert.match(header, new RegExp(`^Bearer\\b.*\\berror="${m[2]}"`, 'i'), `expected a Bearer challenge with error="${m[2]}"; got ${JSON.stringify(header)}: ${show}`);
    return true;
  }
  if ((m = answer.match(/^a single error with code (-?\d+)$/))) {
    assert.equal(o.surface, 'JSON-RPC', `"${answer}" is a JSON-RPC answer, but the call was over ${o.surface}`);
    const json = o.response?.json;
    assert.ok(json && !Array.isArray(json) && json.error, `expected one error object, not an array: ${show}`);
    assert.equal(json.error.code, Number(m[1]), `expected error code ${m[1]}: ${show}`);
    return true;
  }
  if (answer === 'a tool error saying it is not allowed') {
    assert.equal(o.surface, 'MCP', `"${answer}" is an MCP answer, but the call was over ${o.surface}`);
    assert.equal(o.code, 'tool error', `expected a tool error: ${show}`);
    assert.match(o.message ?? '', /not allowed|not permitted|forbidden|permission|isn't allowed|is not allowed/i, `expected a message saying it is not allowed: ${show}`);
    return true;
  }
  if (/^[a-z]+(_[a-z]+)*$/.test(answer)) {
    assert.equal(o.surface, 'Connect', `"${answer}" is a Connect code, but the call was over ${o.surface}`);
    assert.ok(!o.closed, `expected ${answer}; the connection closed: ${show}`);
    assert.equal(o.code, answer, `expected ${answer}: ${show}`);
    return true;
  }
  return false;
}

/**
 * The result of an operation that returns a list. Over Connect a list can't be the response message
 * itself, so it is the response's one field, named after the operation; everywhere else it is the result.
 */
export function resultList(o: Outcome, operation: string): any[] {
  const data = o.data as any;
  const list = Array.isArray(data) ? data : data?.[operation];
  assert.ok(Array.isArray(list), `expected a list from ${operation}: ${showOutcome(o)}`);
  return list;
}
