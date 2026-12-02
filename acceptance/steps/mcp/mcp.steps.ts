// mcp.tool-per-operation and mcp.login-discovery. What a client sees goes through the official SDK client
// (@modelcontextprotocol/client); the discovery document and the challenge headers are read off the wire.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { FrameworkWorld } from '../../support/world.ts';
import { mcpClient, type Surface } from '../../support/surfaces.ts';
import { showOutcome } from '../../support/surface-outcomes.ts';
import { credentialsFor } from '../../support/tokens.ts';
import { registerItGets } from '../../support/it-gets.ts';

const METADATA_PATH = '/.well-known/oauth-protected-resource/mcp';

// ---------- login-discovery

Given(/^a service set up with the MCP address https:\/\/notes\.example\/mcp$/, function (this: FrameworkWorld) {
  this.plan.publicBaseUrl = 'https://notes.example';
  assert.equal(this.plan.audience, 'https://notes.example/mcp');
});

/** A GET with exactly these headers (node:http, which lets a step set Host, unlike fetch). */
async function getRaw(port: number, path: string, headers: Record<string, string>): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', headers, setHost: !Object.keys(headers).some((h) => h.toLowerCase() === 'host') }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json: any;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function fetchMetadata(world: FrameworkWorld, headers: Record<string, string>): Promise<any> {
  const service = await world.service();
  const r = await getRaw(service.port, METADATA_PATH, headers);
  world.log(`GET ${METADATA_PATH} ${JSON.stringify(headers)} -> ${r.status} ${r.text.slice(0, 600)}`);
  assert.equal(r.status, 200, `expected the metadata: ${r.status} ${r.text.slice(0, 300)}`);
  world.data.metadata = r.json;
  return r.json;
}

When('a client with no token fetches the protected-resource metadata', async function (this: FrameworkWorld) {
  await fetchMetadata(this, { accept: 'application/json' });
});

When(/^a client fetches the metadata, sending (Host|X-Forwarded-Host|X-Forwarded-Proto): (.+)$/, async function (this: FrameworkWorld, name: string, value: string) {
  await fetchMetadata(this, { accept: 'application/json', [name]: value });
});

registerItGets(function (this: FrameworkWorld, what: string) {
  let m: RegExpMatchArray | null;
  if (what === "the MCP endpoint's URL as the resource") {
    assert.equal(this.data.metadata?.resource, `${this.plan.publicBaseUrl}/mcp`, JSON.stringify(this.data.metadata));
    return undefined;
  }
  if ((m = what.match(/^(https:\/\/\S+) as the resource$/))) {
    assert.equal(this.data.metadata?.resource, m[1], JSON.stringify(this.data.metadata));
    return undefined;
  }
  return 'pending';
});

Then('the trusted issuers as authorization servers', async function (this: FrameworkWorld) {
  const issuer = await this.issuer();
  // The scenario's service trusts the local issuer alone.
  assert.deepEqual(this.data.metadata?.authorization_servers, [issuer.issuer], JSON.stringify(this.data.metadata));
});

Then("the service's read and write scopes as the scopes supported", function (this: FrameworkWorld) {
  const got = [...(this.data.metadata?.scopes_supported ?? [])].sort();
  assert.deepEqual(got, [`${this.plan.serviceName}:read`, `${this.plan.serviceName}:write`], JSON.stringify(this.data.metadata));
});

When('a caller with a token that expired a minute ago calls an operation over {surface}', async function (this: FrameworkWorld, surface: Surface) {
  const creds = await credentialsFor(this, 'a token that expired a minute ago');
  this.markCalls();
  await this.callOver(surface, 'items', {}, { token: creds!.token! });
});

/** The parameters of the Bearer challenge in the last answer's WWW-Authenticate. */
function challenge(world: FrameworkWorld): Record<string, string> {
  const o = world.lastOutcome();
  const header = o.response?.headers.get('www-authenticate');
  assert.ok(header, `no WWW-Authenticate header: ${showOutcome(o)}`);
  assert.match(header, /^Bearer\b/i, header);
  const params: Record<string, string> = {};
  for (const m of header.matchAll(/([a-z_]+)="((?:[^"\\]|\\.)*)"/gi)) params[m[1]!.toLowerCase()] = m[2]!.replace(/\\(.)/g, '$1');
  world.log(`WWW-Authenticate: ${header}`);
  return params;
}

const metadataUrl = (world: FrameworkWorld) => `${world.plan.publicBaseUrl}${METADATA_PATH}`;

Then(/^(?:the challenge's|its) resource_metadata points at the metadata$/, function (this: FrameworkWorld) {
  assert.equal(challenge(this).resource_metadata, metadataUrl(this));
});

Given('a token issued for the resource the metadata names', async function (this: FrameworkWorld) {
  const metadata = await fetchMetadata(this, { accept: 'application/json' });
  assert.equal(typeof metadata?.resource, 'string');
  this.token = await this.tokenFor({ audience: metadata.resource });
});

When('the client calls a tool', async function (this: FrameworkWorld) {
  this.data.target = 'items';
  this.markCalls();
  await this.callOver('MCP', 'items', {});
});

Given('a token that grants only the read scope', async function (this: FrameworkWorld) {
  this.token = await this.tokenFor({ scopes: [`${this.plan.serviceName}:read`] });
});

When('the client calls a tool that writes', async function (this: FrameworkWorld) {
  this.markCalls();
  await this.callOver('MCP', 'addItem', { title: 'Dune' });
});

Then('the challenge names the write scope', function (this: FrameworkWorld) {
  const c = challenge(this);
  assert.equal(c.error, 'insufficient_scope');
  assert.deepEqual((c.scope ?? '').split(' ').filter(Boolean), [`${this.plan.serviceName}:write`]);
});

// ---------- tool-per-operation

/** Every operation gets a description, and the schema one, so the names-and-descriptions case has something to compare. */
function describeEverything(world: FrameworkWorld): void {
  if (world.started) return;
  world.plan.schemaDescription ??= 'A small notes service the acceptance suite runs.';
  for (const [name, def] of world.plan.operations) def.description ??= `What ${name} does, in the schema.`;
}

async function listTools(world: FrameworkWorld): Promise<void> {
  describeEverything(world);
  const service = await world.service();
  const token = world.token ?? (await world.tokenFor());
  const client = await mcpClient(service.url, { token });
  try {
    const tools: any[] = [];
    let cursor: string | undefined;
    do {
      const page: any = await client.listTools(cursor ? { cursor } : undefined);
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    world.data.tools = tools;
    world.data.instructions = client.getInstructions();
    world.log(`tools: ${JSON.stringify(tools).slice(0, 3000)}`);
  } finally {
    await client.close().catch(() => {});
  }
}

When(/^(?:a|the) client lists the tools$/, async function (this: FrameworkWorld) {
  await listTools(this);
});

function tool(world: FrameworkWorld, name: string): any {
  const t = (world.data.tools as any[]).find((x) => x.name === name);
  assert.ok(t, `no tool ${name}; tools: ${(world.data.tools as any[]).map((x) => x.name).join(', ')}`);
  return t;
}

Then(/^its tool's hints are (true|false), (true|false), (true|false)$/, function (this: FrameworkWorld, ro: string, de: string, id: string) {
  const t = tool(this, 'effectOp');
  const a = t.annotations ?? {};
  // As a client reads them: a hint left out has the MCP specification's default (readOnly false, destructive true, idempotent false).
  const seen = [a.readOnlyHint ?? false, a.destructiveHint ?? true, a.idempotentHint ?? false];
  assert.deepEqual(seen, [ro === 'true', de === 'true', id === 'true'], `annotations: ${JSON.stringify(t.annotations)}`);
});

Given('an operation taking a required title, an optional tag list', function (this: FrameworkWorld) {
  this.data.shaped = { title: 'String!', tags: '[String!]' };
});

Given('a filter input whose range input holds from and to', function (this: FrameworkWorld) {
  this.plan.types.push(`input ShapedRange {
  from: Int
  to: Int
}

input ShapedFilter {
  range: ShapedRange
}`);
  this.plan.op('shaped', {
    kind: 'query',
    sdl: `(title: String!, tags: [String!], filter: ShapedFilter): [Item!]! ${this.plan.allow()}`,
    handler: async () => [],
  });
});

/** The object schema inside `s`, looking through anyOf/oneOf (a nullable type may be written that way). */
function objectSchema(s: any): any {
  if (!s || typeof s !== 'object') return undefined;
  if (s.properties) return s;
  for (const alt of [...(s.anyOf ?? []), ...(s.oneOf ?? []), ...(s.allOf ?? [])]) {
    const o = objectSchema(alt);
    if (o) return o;
  }
  return undefined;
}

Then("the tool's input schema requires title and not tags", function (this: FrameworkWorld) {
  const schema = tool(this, 'shaped').inputSchema;
  const required: string[] = schema.required ?? [];
  assert.ok(required.includes('title'), `required: ${JSON.stringify(required)}`);
  assert.ok(!required.includes('tags'), `required: ${JSON.stringify(required)}`);
  assert.ok(schema.properties?.tags, 'no tags property');
});

Then('it spells out filter and range in place, with no $ref', function (this: FrameworkWorld) {
  const schema = tool(this, 'shaped').inputSchema;
  const text = JSON.stringify(schema);
  assert.ok(!text.includes('$ref'), `the input schema has a $ref: ${text}`);
  assert.ok(!text.includes('$defs') && !text.includes('definitions'), `the input schema has definitions: ${text}`);
  const filter = objectSchema(schema.properties?.filter);
  assert.ok(filter, `filter isn't spelled out: ${text}`);
  const range = objectSchema(filter.properties.range);
  assert.ok(range, `range isn't spelled out: ${text}`);
  assert.deepEqual(Object.keys(range.properties).sort(), ['from', 'to'], text);
});

When("a client calls a tool with an argument it doesn't declare", async function (this: FrameworkWorld) {
  this.markCalls();
  await this.callOver('MCP', 'items', { notAnArgument: 1 });
});

Then("each tool has its operation's name and description", function (this: FrameworkWorld) {
  const tools = this.data.tools as any[];
  assert.deepEqual(tools.map((t) => t.name).sort(), [...this.plan.operations.keys()].sort());
  for (const [name, def] of this.plan.operations) {
    assert.ok(def.description, `the test gave ${name} no description`);
    assert.equal(tool(this, name).description, def.description, `${name}'s description`);
  }
});

Then("the server's instructions are the schema's description", function (this: FrameworkWorld) {
  assert.ok(this.plan.schemaDescription);
  assert.equal(this.data.instructions, this.plan.schemaDescription);
});

Given('a client whose token lists household H only', async function (this: FrameworkWorld) {
  this.token = await this.tokenFor({ tenants: { H: this.plan.roles } });
});

Given('a client whose token lists households H and G', async function (this: FrameworkWorld) {
  this.token = await this.tokenFor({ tenants: { H: this.plan.roles, G: this.plan.roles } });
});

Then("no tool's input has a tenant argument", function (this: FrameworkWorld) {
  for (const t of this.data.tools as any[]) assert.ok(!('tenant' in (t.inputSchema.properties ?? {})), `${t.name} takes a tenant: ${JSON.stringify(t.inputSchema)}`);
});

Then("each tool's input has an optional tenant, H or G", function (this: FrameworkWorld) {
  const want = [this.household('H'), this.household('G')].sort();
  for (const t of this.data.tools as any[]) {
    const tenant = t.inputSchema.properties?.tenant;
    assert.ok(tenant, `${t.name} takes no tenant: ${JSON.stringify(t.inputSchema)}`);
    assert.ok(!(t.inputSchema.required ?? []).includes('tenant'), `${t.name}'s tenant is required`);
    // "one of those tenants": an enum of them, or (the README's choice) a string whose examples are them.
    const offered = [...(tenant.enum ?? tenant.examples ?? [])].map((x: string) => String(x).toLowerCase()).sort();
    assert.deepEqual(offered, want, `${t.name}'s tenant offers ${JSON.stringify(tenant)}`);
  }
});

Given('the token gives H the SCRIPT role and G the CHAT role', async function (this: FrameworkWorld) {
  this.token = await this.tokenFor({ tenants: { H: ['SCRIPT'], G: ['CHAT'] }, defaultTenant: 'H' });
  this.plan.op('scriptOnly', {
    kind: 'query',
    sdl: ': [Item!]! @allow(roles: [SCRIPT])',
    handler: async ({ tx }) => tx`select id, title from items order by title`,
  });
});

When(/^the client calls the list tool with (?:no tenant|tenant (\w))(?: and header (\w))?$/, async function (this: FrameworkWorld, t: string | undefined, h: string | undefined) {
  this.markCalls();
  const args = t ? { tenant: this.household(t) } : {};
  await this.callOver('MCP', 'items', args, h ? { headers: { 'Tenant-Id': this.household(h) } } : {});
});

When('the client calls a tool allowed only to SCRIPT, with tenant G', async function (this: FrameworkWorld) {
  this.markCalls();
  await this.callOver('MCP', 'scriptOnly', { tenant: this.household('G') });
});
