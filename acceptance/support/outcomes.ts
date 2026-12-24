// What a GraphQL answer says, read the way a caller would.
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import type { HttpResponse } from './http.ts';

export function errorsOf(response: HttpResponse): any[] {
  const errors = response.json?.errors;
  return Array.isArray(errors) ? errors : [];
}

export function codesOf(response: HttpResponse): string[] {
  return errorsOf(response).map((e) => e?.extensions?.code);
}

const show = (r: HttpResponse) => `HTTP ${r.status} ${r.text.slice(0, 800)}`;

/** The operation ran and answered without any error. */
export function assertRan(r: HttpResponse): void {
  assert.equal(r.status, 200, `expected the call to run: ${show(r)}`);
  assert.equal(errorsOf(r).length, 0, `expected no errors: ${show(r)}`);
  assert.ok(r.json?.data && Object.values(r.json.data).every((v) => v !== null), `expected data: ${show(r)}`);
  // A payload whose errors list isn't empty is a declared error, not a run.
  for (const value of Object.values(r.json.data as Record<string, any>)) {
    if (value && typeof value === 'object' && Array.isArray(value.errors)) {
      assert.equal(value.errors.length, 0, `expected no declared error: ${show(r)}`);
    }
  }
}

/** A top-level error with this code, and no data for the operation. */
export function assertTopLevel(r: HttpResponse, code: string): void {
  assert.ok(codesOf(r).includes(code), `expected a top-level ${code} error: ${show(r)}`);
  const data = r.json?.data;
  assert.ok(data == null || Object.values(data).every((v) => v === null), `expected no data: ${show(r)}`);
}

/**
 * Refused as not allowed, for a case that names no code. The code itself is errors.codes-per-surface's alone, so
 * that a disagreement about it shows there and not in every case that ends in a refusal: either name passes here.
 */
export function assertNotAllowed(r: HttpResponse): void {
  assertTopLevel(r, codesOf(r).includes('FORBIDDEN') ? 'FORBIDDEN' : 'PERMISSION_DENIED');
}

export function assertUnauthenticated(r: HttpResponse): void {
  assert.equal(r.status, 401, `expected HTTP 401: ${show(r)}`);
}

export function assertInternal(r: HttpResponse): void {
  assertTopLevel(r, 'INTERNAL_SERVER_ERROR');
  const messages = errorsOf(r).map((e) => e.message);
  assert.ok(messages.every((m) => m === 'Unexpected error.'), `expected only the generic message: ${show(r)}`);
}

/** Refused in any form: not a 200 with data, or a 200 with errors and no data. */
export function assertRefused(r: HttpResponse): void {
  const data = r.json?.data;
  const noData = data == null || Object.values(data).every((v) => v === null);
  assert.ok(r.status !== 200 || (errorsOf(r).length > 0 && noData), `expected a refusal: ${show(r)}`);
  assert.ok(noData, `expected no data: ${show(r)}`);
}

/** Not found: a NotFound in the payload's errors, or a null result for a single record. */
export function assertNotFound(r: HttpResponse): void {
  assert.equal(r.status, 200, show(r));
  assert.equal(errorsOf(r).length, 0, `expected no top-level error: ${show(r)}`);
  const [value] = Object.values((r.json?.data ?? {}) as Record<string, any>);
  if (value === null) return;
  assert.ok(
    value && Array.isArray(value.errors) && value.errors.some((e: any) => e?.__typename === 'NotFound'),
    `expected NotFound: ${show(r)}`,
  );
}

export function deepText(value: unknown): string {
  return inspect(value, { depth: Infinity, breakLength: Infinity, maxStringLength: Infinity, maxArrayLength: Infinity, showHidden: true });
}
