# framework-runtime-acceptance

Holdout acceptance tests for the framework-runtime service framework. It runs the Gherkin requirement files in `..\spec\requirements\` with cucumber-js against the framework packages. The feature files are read where they are; nothing is copied here.

Anyone building the framework packages must not read this folder, for the same reason they must not read the cases: see `..\AGENTS.md`.

Status: step definitions for every scenario, on every surface the cases name, against a service started with `service-surfaces-host`'s `startService` with all five surfaces on (GraphQL, MCP, REST, JSON-RPC, Connect) and both listeners: HTTP/1.1 (`service.url`, `service.port`), which every call uses unless it says otherwise, and cleartext prior-knowledge HTTP/2 (`service.http2Url`, `service.http2Port`), which native gRPC and the HTTP/2 cases use. No area is pending (`PENDING_AREAS` in `support/hooks.ts` is empty). `NOT_BUILT_AREAS` (skipped whole) is empty.

## Calling a surface

`world.callOver(surface, operation, args, { token, headers, connect })` (`support/surfaces.ts`) calls an operation the way that surface's own client would, and returns one `Outcome` (`surface`, `status`, `code` in the surface's own terms, `failed`, `data`, `declared` error, `message`, `closed`, `text`):

| Surface | Client | `code` |
| --- | --- | --- |
| GraphQL | POST `/graphql`, a document selecting every field (built from the schema) | `extensions.code` |
| MCP | `@modelcontextprotocol/client` 2.4.0 (the version mcp-tools-surface's tests use), `tools/call` | `'tool error'`, or `'HTTP <status>'` for a refusal before the call |
| REST | fetch: GET `/api/<op>?args` for a query, POST JSON otherwise | the HTTP status |
| JSON-RPC | POST `/jsonrpc`, one request object | the error's code |
| Connect | connect-es over the Connect protocol, JSON (`connect: 'binary' \| 'grpc-web' \| 'get'`; `'grpc'` is native gRPC, connect-node's `createGrpcTransport` over an HTTP/2 session to the HTTP/2 port; `'raw-json'` writes the request by hand, for a field the contract lacks) | the code's name, `not_found` |

`world.outcome` is that last call while it is still the last thing sent (a Connect success also carries the response `headers`); the shared Then steps (`the call runs`, `is refused as ...`, `the caller gets ...`) read it, else the last GraphQL answer. What each refusal is on each surface comes from errors.codes-per-surface's table (`support/surface-outcomes.ts`). For the wire (held-open bodies, stated lengths, raw requests): `support/wire.ts` (each surface's address and headers, padded bodies), `rawExchange` in `support/http.ts`, `outcomeFromHttp` to read a hand-sent answer as an `Outcome`, and `connections` on the running service (bytes the service read per connection; `http2Connections` for the HTTP/2 port). For HTTP/2 by hand: `http2Client` and `http2Exchange` in `support/http.ts` (Node's `http2` client; a stated body it keeps writing and never ends itself, so a stream that closes was closed by the service).

**Connect contracts.** Connect needs a descriptor generated from the very schema a scenario serves, so `support/connect-contract.ts` does what a service author does: `connect-surface-contract` (package `notes.v1`, service `NotesService`, so methods are under `/notes.v1.NotesService/`) then `buf generate` (`protoc-gen-es`, `target=js+dts`), and imports the generated descriptor. Results are cached in `.contracts/<sha256 of the schema text>/` across runs (about 1.4 s per new schema, nothing once cached); delete the folder to rebuild them. A schema the generator refuses gets no Connect (the scenario log says why), so the service's own checks still answer; a Connect call then fails naming the reason.

**A link between entities.** The default test schema has none. `linkNotesToTags(world, form)` (`support/note-tag-link.ts`), called before the service starts, gives Note a nullable `tag: Tag`, the notes table a `tag_id` column, and the service a `note(id)` query whose handler returns the link as the bare ID or as the whole tag; only scenarios that call it get that schema. The GraphQL document `callOver` builds selects a link by its ID alone, since the service refuses more.

Each run starts one embedded PostgreSQL cluster (data in `.pgdata`, removed at the end) and gives each scenario its own database. Reports go to `reports/` (`<area>-summary.txt`, `<area>.json`); `node scripts/report.ts reports/all.json` writes per-area totals and every failed, pending and skipped scenario to `reports/all-failures.md`.

## Run

Node 22.15 or later. If Node is not on PATH, prepend `$env:LOCALAPPDATA\Programs\nodejs`.

```powershell
npm install
npm run refresh-packages                      # after a framework package was rebuilt: see below
npm run test:dry                              # parse every feature, match steps, run nothing
npm test                                      # run everything
$env:AREA = 'auth'; npm test                  # one area (a folder under the requirements dir)
npm test -- ../spec/requirements/auth/valid-token.feature                                     # one file
$env:REQUIREMENTS_DIR = 'D:/other/requirements'; npm test                                     # another requirements folder
```

The framework packages are `file:` dependencies installed as copies (`install-links=true` in `.npmrc`), and npm doesn't refresh a copy when only the package's files change. `npm run refresh-packages` (`scripts/refresh-packages.ts`) removes the copies and runs `npm install`, then fails if any copy's `dist` still differs from its package's; `node scripts/refresh-packages.ts check` only compares. It copies each package's `dist` as built: build the package first.

`AREA` and `REQUIREMENTS_DIR` are environment variables; clear them with `Remove-Item Env:AREA`. When a single file (or files from one area) is named on the command line, only `steps/shared/` and that area's steps are loaded.

Starting a run stops whatever an earlier one left in its data folder, so two runs at once each need their own: `$env:ACCEPTANCE_DATA_ROOT = '.pgdata/second'`.

## The admin page and the deployment setup

- `admin` drives the real page in a headless browser, using the Chrome installed on this PC (`support/admin/browser.ts`). Every host name the browser looks up is this process's own loopback listener, and any that no scenario serves is refused. `support/admin/issuer-pages.ts` stands in for Auth0's sign-in, token and sign-out pages; access tokens are the local issuer's.
- `deploy` tests a snapshot of service-deployment-setup's last commit (`support/deploy/snapshot.ts`), never its working tree. Auth0, Google, Neon and the registries are that package's own fakes, so a pass says what the setup asks for and does, not how a vendor answers. The service, Postgres, the membership Actions and OpenTofu's plan are real; nothing is applied. A scenario only a real account can settle ends pending, after the parts that can be checked, and says what is left. It needs the providers in the package's `.data\tofu`.

## One library by itself

`TARGET` runs the cases one library has a part in against that library alone, with no service:

```powershell
$env:TARGET = 'pg-tenant-guard'; npm test
```

It loads `library/<target>/` in place of `steps/` and `support/` (only `support/cluster.ts` is shared), and runs the requirement files listed for the target in `cucumber.mjs`. For `pg-tenant-guard`, "the service starts" is `assertTenantWall` on the login's own pool, a handler is work in `tenantTransaction`, and a call that "fails as an internal error" is a tenant transaction that rejects. A scenario that needs a surface ends skipped. A pass here covers the library's part of a requirement, not the runner's or the host's. The report is `reports/<target>.json`. Check the installed copy matches the built package first (see `refresh-packages` above).

## Where steps go

- `steps/shared/`: steps used by more than one area.
- `steps/<area>/`: steps used by one area, in a folder named after the requirements folder (`steps/auth/`, `steps/tenancy/`, ...).
- `support/`: the World class and other helpers.

Some step texts mean different things in different areas but cucumber allows one definition per text. `Then it gets ...` is one shared step that asks each handler registered with `registerItGets` (`support/it-gets.ts`) in turn; `the caller gets ...` reads the surface's own answer through `assertAnswer` (`support/surface-outcomes.ts`). The plan's `publicBaseUrl` sets the service's public address and so the tokens' audience (`plan.audience`); `schemaDescription` and an operation's `description` go into the schema.

Step files are TypeScript and are loaded as is by Node, so use only erasable syntax (no enums, no parameter properties).

## Step vocabulary

`step-vocabulary.md` lists every distinct step pattern with its count and areas, to decide what goes in `steps/shared/`. Regenerate it after the feature files change:

```powershell
npm run vocabulary
```

The script is `scripts/step-vocabulary.ts`.
