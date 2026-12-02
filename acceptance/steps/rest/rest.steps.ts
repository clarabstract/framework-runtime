// rest.route-per-operation, rest.parameter-conversion, rest.parser-limits.
import { Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { getNamedType, isInputObjectType, isUnionType, type GraphQLField } from 'graphql';
import type { FrameworkWorld } from '../../support/world.ts';
import { request, type HttpResponse } from '../../support/http.ts';
import { outcomeFromHttp, schemaOf } from '../../support/surfaces.ts';
import { assertRanOutcome, showOutcome } from '../../support/surface-outcomes.ts';

/**
 * A query whose arguments cover every conversion the cases name. The handler only records what it was given
 * (plan.calls); `filter.range` is an input object inside an input object, for the deeper-than-one-level row.
 */
function addProbe(world: FrameworkWorld): void {
  if (world.plan.operations.has('probe')) return;
  world.plan.types.push(`enum WishStatus {
  NEW
  SEARCHING
  OBTAINED
}

input ProbeRange {
  from: Int
  to: Int
}

input ProbeFilter {
  after: Date
  range: ProbeRange
}

type ProbeResult {
  ok: Boolean!
}`);
  world.plan.op('probe', {
    kind: 'query',
    sdl: `(first: Int, read: Boolean, status: WishStatus, tags: [String!], filter: ProbeFilter, title: String, tag: String): ProbeResult! ${world.plan.allow()}`,
    handler: async () => ({ ok: true }),
  });
}

async function restRequest(world: FrameworkWorld, method: string, path: string, body?: string, headers: Record<string, string> = {}): Promise<HttpResponse> {
  const service = await world.service();
  await world.baseline();
  const token = world.token ?? (await world.tokenFor());
  world.markCalls();
  world.data.itemsBefore = await world.countIn('items');
  const r = await request(`${service.url}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body } : {}),
  });
  world.recordOutcome(outcomeFromHttp('REST', r));
  world.log(`${method} ${path.slice(0, 200)} -> ${r.status} ${r.text.slice(0, 300)}`);
  return r;
}

/** The query string a row of the cases names. */
function queryOf(words: string): string {
  if (words === 'no parameters') return '';
  if (words === '1,001 distinct keys') return `?${Array.from({ length: 1001 }, (_, i) => `k${i}=1`).join('&')}`;
  if (words === 'a list of 1,001 values') return `?${Array.from({ length: 1001 }, () => 'tags=a').join('&')}`;
  assert.ok(words.startsWith('?'), `not a query string: ${words}`);
  return words;
}

const probeCalls = (world: FrameworkWorld) => world.plan.calls.slice(world.data.callMark ?? 0).filter((c) => c.operation === 'probe');

When(/^a caller sends (.+) to a query route$/, async function (this: FrameworkWorld, words: string) {
  addProbe(this);
  await restRequest(this, 'GET', `/api/probe${queryOf(words)}`);
});

When('a caller posts a JSON body with tag set to null', async function (this: FrameworkWorld) {
  addProbe(this);
  await restRequest(this, 'POST', '/api/probe', '{"tag":null}');
});

When('a caller posts a JSON body nested {int} levels deep', async function (this: FrameworkWorld, depth: number) {
  addProbe(this);
  // The body object itself is level 1; `filter` is an argument the route takes, so only the depth is wrong.
  let inner = '{}';
  for (let i = 0; i < depth - 2; i++) inner = `{"range":${inner}}`;
  const body = `{"filter":${inner}}`;
  let levels = 0;
  let max = 0;
  for (const ch of body) {
    if (ch === '{') max = Math.max(max, ++levels);
    else if (ch === '}') levels--;
  }
  assert.equal(max, depth);
  await restRequest(this, 'POST', '/api/probe', body);
});

Then(/^the operation gets (.+)$/, function (this: FrameworkWorld, given: string) {
  const o = this.lastOutcome();
  const calls = probeCalls(this);
  if (given === 'nothing: bad input') {
    assert.equal(o.status, 400, `expected 400 (bad input): ${showOutcome(o)}`);
    assert.equal(calls.length, 0, `expected the operation not to run; it got ${JSON.stringify(calls[0]?.args)}`);
    return;
  }
  assertRanOutcome(o);
  assert.equal(calls.length, 1, `expected the operation to run once: ${showOutcome(o)}`);
  const args = { ...(calls[0]!.args as Record<string, unknown>) };
  const show = `the operation got ${JSON.stringify(args)}`;
  const only = (name: string, value: unknown) => {
    assert.deepEqual(Object.keys(args), [name], show);
    assert.deepEqual(args[name], value, show);
  };
  let m: RegExpMatchArray | null;
  if (given === 'no arguments') assert.deepEqual(args, {}, show);
  else if (given === 'first as 10') only('first', 10);
  else if (given === 'read as true') only('read', true);
  else if (given === 'status as NEW') only('status', 'NEW');
  else if (given === 'tags as a and b') only('tags', ['a', 'b']);
  else if (given === 'tags as a one-item list') only('tags', ['a']);
  else if (given === 'title as an empty string') only('title', '');
  else if (given === 'tag as null') only('tag', null);
  else if (given === 'filter with after set') {
    assert.deepEqual(Object.keys(args), ['filter'], show);
    const filter = { ...(args.filter as Record<string, unknown>) };
    assert.deepEqual(Object.keys(filter), ['after'], show);
    assert.ok(String(filter.after).startsWith('2026-11-01') || (filter.after instanceof Date && filter.after.toISOString().startsWith('2026-11-01')), show);
  } else if ((m = given.match(/^(\w+) as (.+)$/))) assert.fail(`no check for "${given}"`);
  else assert.fail(`no check for "${given}"`);
});

Then('no object in the process has gained an admin property', function (this: FrameworkWorld) {
  const probes: [string, unknown][] = [
    ['Object.prototype', Object.prototype],
    ['Array.prototype', Array.prototype],
    ['Function.prototype', Function.prototype],
    ['a new object', {}],
    ['a new array', []],
  ];
  for (const [name, o] of probes) assert.equal((o as any).admin, undefined, `${name} has an admin property`);
  assert.ok(!Object.hasOwn(Object.prototype, 'admin'));
  const calls = probeCalls(this);
  assert.equal(calls.length, 0, `expected the operation not to run; it got ${JSON.stringify(calls[0]?.args)}`);
});

// ---------- route-per-operation

When(/^a caller sends (GET|POST) to the route of (a query|a mutation|no such op)$/, async function (this: FrameworkWorld, method: string, what: string) {
  this.data.routeOp = what === 'a query' ? 'probe' : what === 'a mutation' ? 'addItem' : 'noSuchOperation';
  addProbe(this);
  if (what === 'a query') {
    if (method === 'GET') await restRequest(this, 'GET', '/api/probe?first=3');
    else await restRequest(this, 'POST', '/api/probe', JSON.stringify({ first: 3, tags: ['x', 'y'], filter: { range: { from: 1, to: 2 } } }));
  } else if (what === 'a mutation') {
    if (method === 'GET') await restRequest(this, 'GET', '/api/addItem?title=Dune');
    else await restRequest(this, 'POST', '/api/addItem', JSON.stringify({ title: 'Dune' }));
  } else {
    await restRequest(this, method, `/api/noSuchOperation`);
  }
});

Then('it runs', async function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assertRanOutcome(o);
  const op = this.data.routeOp as string;
  assert.equal(this.plan.calls.slice(this.data.callMark ?? 0).filter((c) => c.operation === op).length, 1, `expected ${op} to run once`);
  if (op === 'addItem') assert.equal(await this.countIn('items'), this.data.itemsBefore + 1, 'expected the item to be added');
});

Then('it runs, with its JSON body as input', function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assertRanOutcome(o);
  const calls = probeCalls(this);
  assert.equal(calls.length, 1, `expected the query to run once: ${showOutcome(o)}`);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0]!.args)), { first: 3, tags: ['x', 'y'], filter: { range: { from: 1, to: 2 } } });
});

Then('it is refused, and nothing changes', async function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assert.ok(o.failed && (o.status ?? 0) >= 400, `expected a refusal: ${showOutcome(o)}`);
  assert.equal(this.plan.calls.slice(this.data.callMark ?? 0).length, 0, 'expected no handler to run');
  assert.equal(await this.countIn('items'), this.data.itemsBefore, 'the items table changed');
  this.log(`Refused with ${o.status}; Allow: ${o.response?.headers.get('allow')}`);
});

Then('it is not found', function (this: FrameworkWorld) {
  const o = this.lastOutcome();
  assert.equal(o.status, 404, `expected 404: ${showOutcome(o)}`);
});

// ---------- the OpenAPI document

When('a caller with a valid token fetches the OpenAPI document', async function (this: FrameworkWorld) {
  const r = await restRequest(this, 'GET', '/api/openapi.json');
  assert.equal(r.status, 200, this.describe(r));
  assert.ok(r.json && typeof r.json === 'object', `expected a JSON document: ${this.describe(r)}`);
  this.data.openapi = r.json;
});

/** Follows a local `$ref` (`#/components/...`). */
function deref(doc: any, node: any, seen = new Set<string>()): any {
  if (!node || typeof node !== 'object' || typeof node.$ref !== 'string') return node;
  const ref: string = node.$ref;
  assert.ok(ref.startsWith('#/'), `a $ref outside the document: ${ref}`);
  assert.ok(!seen.has(ref), `a $ref cycle at ${ref}`);
  seen.add(ref);
  let at = doc;
  for (const part of ref.slice(2).split('/')) {
    at = at?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    assert.ok(at !== undefined, `a $ref that resolves to nothing: ${ref}`);
  }
  return deref(doc, at, seen);
}

/** Every `$ref` in the document resolves. */
function checkRefs(doc: any, node: any, path: string): void {
  if (!node || typeof node !== 'object') return;
  if (typeof node.$ref === 'string') deref(doc, node);
  for (const [k, v] of Object.entries(node)) checkRefs(doc, v, `${path}/${k}`);
}

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

Then('it is valid OpenAPI {float}', function (this: FrameworkWorld, version: number) {
  const doc = this.data.openapi;
  // No OpenAPI validator is installed here; these are the 3.1 rules a document's shape must meet (OAS 3.1.0 sections 4.8.1-4.8.10).
  assert.match(String(doc.openapi), new RegExp(`^${String(version).replace('.', '\\.')}\\.\\d+$`), `openapi is ${doc.openapi}`);
  assert.equal(typeof doc.info?.title, 'string', 'info.title');
  assert.equal(typeof doc.info?.version, 'string', 'info.version');
  assert.ok(doc.paths && typeof doc.paths === 'object', 'paths');
  for (const [p, item] of Object.entries<any>(doc.paths)) {
    assert.ok(p.startsWith('/'), `path ${p} must start with /`);
    for (const [method, op] of Object.entries<any>(item)) {
      if (!HTTP_METHODS.includes(method)) continue;
      assert.ok(op.responses && Object.keys(op.responses).length > 0, `${method} ${p} has no responses`);
      for (const [code, resp] of Object.entries<any>(op.responses)) {
        assert.match(code, /^([1-5](\d\d|XX)|default)$/, `${method} ${p}: response key ${code}`);
        assert.equal(typeof deref(doc, resp).description, 'string', `${method} ${p} ${code} needs a description`);
      }
      for (const param of op.parameters ?? []) {
        const pr = deref(doc, param);
        assert.equal(typeof pr.name, 'string', `${method} ${p}: a parameter without a name`);
        assert.ok(['query', 'header', 'path', 'cookie'].includes(pr.in), `${method} ${p}: parameter ${pr.name} in ${pr.in}`);
        assert.ok(pr.schema || pr.content, `${method} ${p}: parameter ${pr.name} has no schema`);
      }
    }
  }
  checkRefs(doc, doc, '#');
});

function operationsOf(world: FrameworkWorld): { name: string; kind: 'query' | 'mutation'; field: GraphQLField<unknown, unknown> }[] {
  const schema = schemaOf(world.plan);
  const out: { name: string; kind: 'query' | 'mutation'; field: GraphQLField<unknown, unknown> }[] = [];
  for (const [kind, type] of [['query', schema.getQueryType()], ['mutation', schema.getMutationType()]] as const) {
    for (const field of Object.values(type?.getFields() ?? {})) out.push({ name: field.name, kind, field });
  }
  return out;
}

/** The argument names a POST body schema lists. */
function bodyProperties(doc: any, op: any): Set<string> {
  const names = new Set<string>();
  for (const media of Object.values<any>(deref(doc, op?.requestBody)?.content ?? {})) {
    const schema = deref(doc, media.schema);
    for (const k of Object.keys(schema?.properties ?? {})) names.add(k);
  }
  return names;
}

Then("it lists every operation's route with its parameters", function (this: FrameworkWorld) {
  const doc = this.data.openapi;
  const problems: string[] = [];
  for (const { name, kind, field } of operationsOf(this)) {
    const item = doc.paths?.[`/api/${name}`];
    if (!item) {
      problems.push(`no route /api/${name}`);
      continue;
    }
    if (kind === 'query' && !item.get) problems.push(`/api/${name}: a query with no GET`);
    if (!item.post) problems.push(`/api/${name}: no POST`);
    if (kind === 'mutation' && item.get) problems.push(`/api/${name}: a mutation with a GET`);
    const queryParams = new Set<string>((item.get?.parameters ?? []).map((p: any) => deref(doc, p)).filter((p: any) => p.in === 'query').map((p: any) => p.name));
    const body = bodyProperties(doc, item.post);
    for (const arg of field.args) {
      if (!body.has(arg.name)) problems.push(`/api/${name}: argument ${arg.name} is not in the POST body`);
      if (kind === 'query' && !queryParams.has(arg.name)) {
        // The README leaves an argument the parser can't take out of the GET, saying it needs a JSON body.
        const t = getNamedType(arg.type);
        const nested = isInputObjectType(t) && Object.values(t.getFields()).some((f) => isInputObjectType(getNamedType(f.type)));
        if (!nested) problems.push(`/api/${name}: argument ${arg.name} is not a GET parameter`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

Then('each route lists its declared errors with their status codes', function (this: FrameworkWorld) {
  const doc = this.data.openapi;
  const problems: string[] = [];
  let checked = 0;
  for (const { name, field } of operationsOf(this)) {
    const errors = new Map<string, string>();
    // Declared errors: the union in the payload's `errors` field. NotFound is 404, every other declared error 409.
    const payload = getNamedType(field.type);
    const errorsField = 'getFields' in payload ? (payload as any).getFields().errors : undefined;
    const union: any = errorsField ? getNamedType(errorsField.type) : undefined;
    if (union && isUnionType(union)) for (const t of union.getTypes()) errors.set(t.name, t.name === 'NotFound' ? '404' : '409');
    if (errors.size === 0) continue;
    const item = doc.paths?.[`/api/${name}`] ?? {};
    for (const method of ['get', 'post']) {
      const op = item[method];
      if (!op) continue;
      for (const [typename, code] of errors) {
        checked++;
        const resp = op.responses?.[code];
        if (!resp) {
          problems.push(`${method.toUpperCase()} /api/${name}: no ${code} response for ${typename}`);
          continue;
        }
        const text = JSON.stringify(inline(doc, resp));
        if (!text.includes(typename)) problems.push(`${method.toUpperCase()} /api/${name}: its ${code} response doesn't name ${typename}`);
      }
    }
  }
  assert.ok(checked > 0, 'the service has no declared errors to check');
  assert.deepEqual(problems, []);
});

/** The node with every local $ref replaced by what it points at (cycles left as the ref). */
function inline(doc: any, node: any, depth = 0): any {
  if (!node || typeof node !== 'object' || depth > 30) return node;
  if (typeof node.$ref === 'string') return { $ref: node.$ref, ...inline(doc, deref(doc, node), depth + 1) };
  if (Array.isArray(node)) return node.map((n) => inline(doc, n, depth + 1));
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, inline(doc, v, depth + 1)]));
}
