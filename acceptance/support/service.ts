// Builds a small notes-style test service from a schema and handlers and
// starts it with service-surfaces-host's startService (an HTTP/1.1 port and an
// HTTP/2 port in the one process), on a scenario's own database. The entity
// specs and `@spec`s every service needs are filled in (service-definition.ts). Steps change the plan in Given steps; the service starts on first
// use, so a later Given can still change it.
import http from 'node:http';
import type http2 from 'node:http2';
import net from 'node:net';
import { startService as startHost, newId, type Handler, type HostedService, type ServiceSettings } from 'service-surfaces-host';
import { ROLES } from './cluster.ts';
import { contractFor, ContractUnavailable, type Contract } from './connect-contract.ts';
import { declaredError } from './handler-results.ts';
import { countedFetch, type TrustedIssuer } from './issuer.ts';
import { entitiesNotReturned, entitySpecsFor, usedDefinitions, withValueTypeSpecs } from './service-definition.ts';

/** The admin page's app at the issuer, in every test service's settings. */
export const ADMIN_CLIENT_ID = 'admin-page-app';

export const PUBLIC_BASE_URL = 'https://notes.example.test';
export const AUDIENCE = `${PUBLIC_BASE_URL}/mcp`;

const TENANT = "current_setting('app.tenant_id')::uuid";

/** One tenant table, walled off the way pg-tenant-guard asks. */
export function walledTable(name: string, columns: string, grantTo: string = ROLES.service, extra = ''): string {
  return `
CREATE TABLE ${name} (
  tenant_id uuid NOT NULL DEFAULT ${TENANT},
  id uuid NOT NULL,
  ${columns},
  PRIMARY KEY (tenant_id, id)${extra}
);
ALTER TABLE ${name} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${name} FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_wall ON ${name} AS RESTRICTIVE USING (tenant_id = ${TENANT});
CREATE POLICY anyone_inside ON ${name} USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON ${name} TO ${grantTo};
`;
}

/** The tables most cases use. `uniqueNoteTitles: false` lets one tenant hold two notes with the same title. */
export function baseTables(login: string = ROLES.service, options: { uniqueNoteTitles?: boolean } = {}): string {
  return [
    walledTable('items', 'title text NOT NULL', login, ',\n  CONSTRAINT items_title_key UNIQUE (tenant_id, title)'),
    walledTable(
      'notes',
      `title text NOT NULL,\n  author_id uuid NOT NULL DEFAULT current_setting('app.user_id')::uuid`,
      login,
      options.uniqueNoteTitles === false ? '' : ',\n  CONSTRAINT notes_title_key UNIQUE (tenant_id, title)',
    ),
    walledTable('tags', `label text NOT NULL CHECK (label <> 'fail')`, login),
    walledTable('events', 'day date, at timestamptz, amount numeric', login),
  ].join('\n');
}

/** The default types. A service declares those its operations use, since a type nothing returns is refused. */
const BASE_TYPES = `
type Item @spec(path: "entities.item") {
  id: ID!
  title: String!
}

type Note @spec(path: "entities.note") {
  id: ID!
  title: String!
  authorId: ID!
}

type Tag @spec(path: "entities.tag") {
  id: ID!
  label: String!
}

type Event @spec(path: "entities.event") {
  id: ID!
  day: Date
  at: DateTime
  amount: Decimal
}

"""What the database and the handler see as the caller."""
type Whoami {
  tenantId: String!
  userId: String!
  roles: String!
  readOnly: Boolean!
  dbUser: String!
  handlerUserId: ID!
  handlerRoles: [String!]!
}

type Snapshot {
  notes: [String!]!
  tags: [String!]!
}

type AddItemPayload {
  item: Item
  errors: [AddItemError!]!
}

union AddItemError = TitleTaken

"""The household already has an item with that title."""
type TitleTaken implements Error {
  message: String!
  item: Item!
}

type AddNotePayload {
  note: Note
  errors: [AddNoteError!]!
}

union AddNoteError = NotFound

type RemovePayload {
  id: ID
  errors: [RemoveError!]!
}

union RemoveError = NotFound

type AddEventPayload {
  event: Event
  errors: [AddNoteError!]!
}
`;

export interface OperationDef {
  kind: 'query' | 'mutation';
  /** The field line without its name, e.g. `(id: ID!): Item @allow(roles: [CHAT])`. */
  sdl: string;
  handler: Handler;
  /** A handler written to misbehave on purpose; left out of "no handler's SQL mentions a tenant". */
  misbehaves?: boolean;
  /** The field's description in the schema, if any. */
  description?: string;
}

export interface Call {
  operation: string;
  userId: string;
  roles: readonly string[];
  args: unknown;
}

export interface LogEntry {
  level: 'error' | 'warn';
  message: string;
  details: unknown;
}

export interface RunningService {
  /** The HTTP/1.1 listener. */
  server: http.Server;
  port: number;
  url: string;
  /** The HTTP/2 listener (cleartext, prior knowledge), in the same process: the same service on a second port. */
  http2Server: http2.Http2Server;
  http2Port: number;
  http2Url: string;
  /** Every connection the HTTP/1.1 listener accepted, with the bytes Node read from it (live until it closes). */
  connections: { socket: import('node:net').Socket; bytesRead: number; closed: boolean }[];
  /** The same for the HTTP/2 listener: one entry per session's connection. */
  http2Connections: { socket: import('node:net').Socket; bytesRead: number; closed: boolean }[];
  close(): Promise<void>;
}

interface Row {
  [key: string]: any;
}

const ALL = (roles: string[]) => `@allow(roles: [${roles.join(', ')}])`;

export class ServicePlan {
  serviceName = 'notes';
  /** The service's public origin; its MCP address (and so the tokens' audience) is this + /mcp. */
  publicBaseUrl = PUBLIC_BASE_URL;
  /** The schema's own description, if any. */
  schemaDescription: string | undefined;
  roles: string[] = ['CHAT', 'SCRIPT'];
  /** Roles every default operation allows. */
  defaultAllow: string[] | undefined;
  types: string[] = [BASE_TYPES];
  operations = new Map<string, OperationDef>();
  /** When set, the handlers given to the service instead of one per operation. */
  handlerNames: string[] | undefined;
  tables: string | undefined;
  /** SQL run as the superuser after the tables. */
  superuserSql: string[] = [];
  mode: string | undefined = 'development';
  surfaces: Record<string, boolean> | undefined;
  registeredDocuments: Record<string, string> | undefined;
  login: string = ROLES.service;
  databaseSchemas: string[] | undefined;
  maxRequestBodySize: number | undefined;
  requestTimeoutSeconds: number | undefined;
  trustedIssuers: TrustedIssuer[] | undefined;
  /** The admin UI's sign-in app: by default one at the first trusted issuer; null for none. */
  signInApp: { issuer: string; clientId: string } | null | undefined;
  /** The service's own switch for the admin UI, if it gives one. */
  adminUi: boolean | undefined;
  /** Changes the entity specs written from the schema, by entity key, before they are given to the service. */
  editEntitySpecs: ((specs: Record<string, Record<string, any>>) => void) | undefined;
  /** False leaves an entity that no operation returns in full as it is, for a case about that. */
  returnEveryEntity = true;
  tokenFetch: typeof fetch | undefined;
  /** Observations handlers make (e.g. the database's user setting), in order. */
  observed: { operation: string; userId: string; connection: number }[] = [];
  calls: Call[] = [];
  log: LogEntry[] = [];
  /** The Connect contract the service was started with, if any. */
  contract: Contract | undefined;
  /** Why no Connect contract could be written for the schema, if that happened. */
  contractError: string | undefined;

  constructor() {
    this.addDefaults();
  }

  /** The audience tokens for this service name: its MCP address. */
  get audience(): string {
    return `${this.publicBaseUrl}/mcp`;
  }

  allow(): string {
    return ALL(this.defaultAllow ?? this.roles);
  }

  op(name: string, def: OperationDef): void {
    this.operations.set(name, def);
  }

  private addDefaults(): void {
    const plan = this;
    // The default operations take their @allow from the plan when the schema is written.
    const lazy = (kind: 'query' | 'mutation', sdl: string, handler: Handler, effect?: string): OperationDef => ({
      kind,
      get sdl() {
        return `${sdl} ${effect ?? ''} ${plan.allow()}`;
      },
      handler,
    });
    this.op('items', lazy('query', ': [Item!]!', async ({ tx }) => tx`select id, title from items order by title`));
    this.op('item', lazy('query', '(id: ID!): Item', async ({ tx, args }) => (await tx<Row[]>`select id, title from items where id = ${args.id}`)[0] ?? null));
    this.op(
      'notes',
      lazy('query', ': [Note!]!', async ({ tx }) => {
        const [seen] = await tx<Row[]>`select current_setting('app.user_id', true) as u, pg_backend_pid() as pid`;
        plan.observed.push({ operation: 'notes', userId: String(seen?.u), connection: seen?.pid });
        const rows = await tx<Row[]>`select id, title, author_id from notes order by title`;
        return rows.map((r) => ({ id: r.id, title: r.title, authorId: r.author_id }));
      }),
    );
    this.op('tags', lazy('query', ': [Tag!]!', async ({ tx }) => tx`select id, label from tags order by label`));
    this.op(
      'whoami',
      lazy('query', ': Whoami!', async ({ tx, caller }) => {
        const [row] = await tx<Row[]>`
          select current_setting('app.tenant_id', true) t, current_setting('app.user_id', true) u,
                 current_setting('app.roles', true) r, current_setting('transaction_read_only') ro, current_user::text cu`;
        return {
          tenantId: row!.t,
          userId: row!.u,
          roles: row!.r,
          readOnly: row!.ro === 'on',
          dbUser: row!.cu,
          handlerUserId: caller.userId,
          handlerRoles: [...caller.roles],
        };
      }),
    );
    this.op(
      'notesAndTags',
      lazy('query', ': Snapshot!', async ({ tx }) => ({
        notes: (await tx<Row[]>`select title from notes order by title`).map((r) => r.title),
        tags: (await tx<Row[]>`select label from tags order by label`).map((r) => r.label),
      })),
    );
    this.op(
      'addItem',
      lazy(
        'mutation',
        '(title: String!): AddItemPayload!',
        async ({ tx, args }) => {
          const [row] = await tx<Row[]>`insert into items (id, title) values (${newId()}, ${args.title}) on conflict do nothing returning id, title`;
          if (row) return { item: row, errors: [] };
          const [existing] = await tx<Row[]>`select id, title from items where title = ${args.title}`;
          return { item: null, errors: [declaredError('TitleTaken', { message: 'An item with that title exists.', item: existing! })] };
        },
        '@effect(kind: WRITE)',
      ),
    );
    this.op(
      'removeItem',
      lazy(
        'mutation',
        '(id: ID!): RemovePayload!',
        async ({ tx, args }) => {
          const deleted = await tx`delete from items where id = ${args.id}`;
          if (deleted.count === 0) return { id: null, errors: [declaredError('NotFound', { message: 'No item has that ID.' })] };
          return { id: args.id, errors: [] };
        },
        '@effect(kind: DESTRUCTIVE)',
      ),
    );
    this.op(
      'addNote',
      lazy(
        'mutation',
        '(title: String!): AddNotePayload!',
        async ({ tx, args }) => {
          const [row] = await tx<Row[]>`insert into notes (id, title) values (${newId()}, ${args.title}) returning id, title, author_id`;
          return { note: { id: row!.id, title: row!.title, authorId: row!.author_id }, errors: [] };
        },
        '@effect(kind: WRITE)',
      ),
    );
    this.op(
      'removeNote',
      lazy(
        'mutation',
        '(id: ID!): RemovePayload!',
        async ({ tx, args }) => {
          const deleted = await tx`delete from notes where id = ${args.id}`;
          if (deleted.count === 0) return { id: null, errors: [declaredError('NotFound', { message: 'No note has that ID.' })] };
          return { id: args.id, errors: [] };
        },
        '@effect(kind: DESTRUCTIVE)',
      ),
    );
  }

  /** The schema as the service's author writes it, with what every service needs filled in. */
  schemaText(): string {
    const text = this.writeSchema(this.operations);
    if (!this.returnEveryEntity) return text;
    const missing = entitiesNotReturned(text);
    if (!missing.length) return text;
    return this.writeSchema(new Map([...this.operations, ...this.lookupsFor(missing)]));
  }

  /** A lookup by ID for each of these entity types, as a service whose operations only link to them would have. */
  private lookupsFor(types: string[]): [string, OperationDef][] {
    return types.map((type) => {
      const name = `${type[0]!.toLowerCase()}${type.slice(1)}`;
      return [this.operations.has(name) ? `${name}ById` : name, { kind: 'query', sdl: `(id: ID!): ${type} ${this.allow()}`, handler: () => null }];
    });
  }

  entitySpecs(): string[] {
    const specs = entitySpecsFor(this.schemaText());
    this.editEntitySpecs?.(specs);
    return Object.values(specs).map((s) => JSON.stringify(s, null, 2));
  }

  private writeSchema(operations: Map<string, OperationDef>): string {
    const fields = (kind: 'query' | 'mutation') =>
      [...operations]
        .filter(([, d]) => d.kind === kind)
        .map(([name, d]) => `${d.description ? `  ${JSON.stringify(d.description)}
` : ''}  ${name}${d.sdl}`)
        .join('\n');
    const queries = fields('query');
    const mutations = fields('mutation');
    const own = this.types.slice(1);
    const roots = [`type Query {\n${queries}\n}`, mutations ? `type Mutation {\n${mutations}\n}` : ''];
    const text = [
      `${this.schemaDescription ? `${JSON.stringify(this.schemaDescription)}\n` : ''}schema {\n  query: Query${mutations ? '\n  mutation: Mutation' : ''}\n}`,
      `enum Role {\n${this.roles.map((r) => `  ${r}`).join('\n')}\n}`,
      usedDefinitions(this.types[0]!, [...own, ...roots].join('\n')),
      ...own,
      ...roots,
    ].join('\n\n');
    return withValueTypeSpecs(text);
  }

  handlers(): Record<string, Handler> {
    const out: Record<string, Handler> = {};
    const names = this.handlerNames ?? [...this.operations.keys()];
    for (const name of names) {
      const def = this.operations.get(name);
      const inner: Handler = def?.handler ?? (() => null);
      out[name] = (ctx) => {
        this.calls.push({ operation: name, userId: ctx.caller.userId, roles: ctx.caller.roles, args: ctx.args });
        return inner(ctx);
      };
    }
    // The lookups schemaText() adds have handlers too, which no case calls.
    if (this.returnEveryEntity) for (const [name, def] of this.lookupsFor(entitiesNotReturned(this.writeSchema(this.operations)))) out[name] ??= def.handler;
    return out;
  }

  logger() {
    return {
      error: (message: string, details?: unknown) => void this.log.push({ level: 'error', message, details }),
      warn: (message: string, details?: unknown) => void this.log.push({ level: 'warn', message, details }),
    };
  }

  /** The service and its settings, as its start file would have them. */
  async build(databaseUrl: string, defaultIssuers: TrustedIssuer[]): Promise<{ service: HostedService; settings: ServiceSettings }> {
    const schema = this.schemaText();
    const entitySpecs = this.entitySpecs();
    let surfaces = this.surfaces;
    // Every surface is on, as for a real service; Connect needs the contract written from this very schema.
    this.contract = undefined;
    this.contractError = undefined;
    if (surfaces?.connect !== false) {
      try {
        this.contract = await contractFor({ name: this.serviceName, schema, entitySpecs });
      } catch (error) {
        if (!(error instanceof ContractUnavailable)) throw error;
        // The author couldn't write a contract for this schema, so it can't serve Connect: the service is
        // started without it, so its own checks still speak, and a call over Connect fails saying why.
        this.contractError = error.message;
        surfaces = { ...(surfaces ?? {}), connect: false };
      }
    }
    const trustedIssuers = this.trustedIssuers ?? defaultIssuers;
    const signInApp = this.signInApp === undefined && trustedIssuers[0] ? { issuer: trustedIssuers[0].issuer, clientId: ADMIN_CLIENT_ID } : this.signInApp;
    const url = `${databaseUrl}?sslmode=disable`;
    return {
      service: {
        name: this.serviceName,
        schema,
        entitySpecs,
        handlers: this.handlers(),
        ...(surfaces ? { surfaces } : {}),
        ...(this.adminUi !== undefined ? { adminUi: this.adminUi } : {}),
        ...(this.contract ? { connectService: this.contract.service } : {}),
        ...(this.registeredDocuments ? { documents: this.registeredDocuments } : {}),
        ...(this.databaseSchemas ? { schemas: this.databaseSchemas } : {}),
      },
      settings: {
        databaseUrl: url,
        directDatabaseUrl: url,
        publicAddress: this.publicBaseUrl,
        trustedIssuers,
        ...(signInApp ? { signInApp } : {}),
        http1Port: 0,
        http2Port: 0,
        logger: this.logger(),
        ...(this.mode !== undefined ? { mode: this.mode } : {}),
        ...(this.maxRequestBodySize !== undefined ? { maxRequestBodyBytes: this.maxRequestBodySize } : {}),
        ...(this.requestTimeoutSeconds !== undefined ? { requestTimeoutSeconds: this.requestTimeoutSeconds } : {}),
      },
    };
  }
}

/**
 * Starts the service and keeps hold of what the host doesn't hand out: its two servers, taken as they start to
 * listen (always on the loopback address, whatever the host asks for, so a test opens no port to the network),
 * and its key fetches, since the token check takes the process's `fetch` as it is set up.
 */
export async function startService(service: HostedService, settings: ServiceSettings, tokenFetch: typeof fetch = countedFetch): Promise<RunningService> {
  const servers: net.Server[] = [];
  const { listen } = net.Server.prototype;
  const realFetch = globalThis.fetch;
  net.Server.prototype.listen = function (this: net.Server, options: net.ListenOptions, ...rest: unknown[]) {
    servers.push(this);
    return (listen as Function).call(this, { ...options, host: '127.0.0.1' }, ...rest);
  } as typeof listen;
  globalThis.fetch = tokenFetch;
  let host;
  try {
    host = await startHost(service, settings);
  } finally {
    net.Server.prototype.listen = listen;
    globalThis.fetch = realFetch;
  }
  const server = servers.find((s): s is http.Server => s instanceof http.Server)!;
  const http2Server = servers.find((s) => s !== server) as unknown as http2.Http2Server;
  const port = host.http1Port!;
  const http2Port = host.http2Port!;
  // What the service took off each connection, read from Node's own count, for the cases about bodies it must not take.
  const track = (listener: import('node:net').Server): RunningService['connections'] => {
    const connections: RunningService['connections'] = [];
    listener.on('connection', (socket) => {
      const entry = { socket, bytesRead: 0, closed: false };
      connections.push(entry);
      socket.on('close', () => {
        entry.bytesRead = socket.bytesRead;
        entry.closed = true;
      });
    });
    return connections;
  };
  return {
    server,
    port,
    connections: track(server),
    url: `http://127.0.0.1:${port}`,
    http2Server,
    http2Port,
    http2Url: `http://127.0.0.1:${http2Port}`,
    http2Connections: track(http2Server),
    async close() {
      // A scenario's clients are done by now: whatever they left open is dropped, not waited for.
      server.closeAllConnections();
      await host.close();
    },
  };
}
