# Spikes: the open items in surfaces.md

Phase 2 of the overnight run. Each item under "Open" in
`C:\agents\ideas\framework\how-it-works\surfaces.md` gets an answer
here, with how it was verified. The throwaway code is in
`C:\agents\packages\runtime-spikes\`, one folder per spike, each with
its own `FINDINGS.md` holding the full detail.

| Open item (surfaces.md) | Settled by | Status |
| --- | --- | --- |
| Open item (surfaces.md) | Settled by | Status |
| --- | --- | --- |
| The generator hasn't been run | `runtime-spikes/protographic` | run; works, with faults the framework has to cover |
| Unions and interfaces in responses | `runtime-spikes/protographic` | refuse them (recommendation) |
| Connect never evaluated | `runtime-spikes/connect-evaluation` | evaluated; keep it, behind our adapter |
| Reject before parsing | `runtime-spikes/body-and-auth` | each library's own pre-body hook, refusing with `Connection: close`; no host check needed |
| Expansion on Connect and JSON-RPC | design below, checked in `protographic` | `@include` works |
| The limits | below, plus `body-and-auth` | every library's default found; values recommended |
| MCP and sensitive properties | design, below | recommendation |
| Cloud Run's request size cap | `runtime-spikes/connect-evaluation` | 32 MiB on HTTP/1, none on HTTP/2 |

A fourth spike, `runtime-spikes/local-postgres`, isn't an open item
in surfaces.md. It checks whether the tenant wall can be tested on
this machine, which has no Postgres server and no Docker.

The subagents weren't allowed to write their own report files, so I
saved each report as its spike's `FINDINGS.md` and re-checked the
load-bearing claims on disk, as noted under each heading.

## The generator: protographic on the wishlist schema

**It runs, and the `.proto` and lock file are kept:**
`C:\agents\packages\runtime-spikes\protographic\out\proto\media_wishlist.proto`
and `...\out\media_wishlist.proto.lock.json`. It was served end to end
over Connect (JSON, binary, `GET` and plain `fetch`) with one generic
converter and no per-method code. But it has faults the framework has
to cover, and several of them break the vault's reasons for choosing
it. The decision isn't reopened here; the evidence is below for you
to weigh.

How it was verified: a subagent ran protographic 0.24.32 (with
graphql 16.15.0, buf 1.75.0, protoc-gen-es 2.17.0 and connect-node
2.3.0) on six hand-written documents for the wishlist schema, plus
fixture schemas for each question. Before/after files for every
experiment are in `runtime-spikes/protographic/experiments/`, with
file:line citations into the package in its FINDINGS.md. I re-checked
the starred items myself on disk.

**Faults that matter:**

| Fault | Effect | Who has to cover it |
| --- | --- | --- |
| **Enum values aren't locked*** | Inserting, reordering or removing a GraphQL enum value renumbers the proto enum (`experiments/lock-stability/s7-enum-reorder`: `OBTAINED` became 1). Binary clients silently read the wrong value | `graphql-to-connect`: lock enum numbers itself |
| **No `reserved` in the `.proto`*** | Removed numbers are kept only in the lock file, and names never are | `graphql-to-connect`: write `reserved` from the lock |
| A multi-line description makes an invalid `.proto` | Only the first line is commented; `buf build` fails. The wishlist schema has multi-line descriptions | `graphql-to-connect`: collapse comments, or none |
| Nested lists generate an invalid `.proto` | References to types that don't exist (`repeated Int items`) | The runner: refuse lists of lists |
| `[String]!` drops the items' nullability | A null item becomes `""` | The runner: refuse nullable list items in responses |
| Mapping a scalar to `Timestamp` adds no import | `buf` fails | Map the framework's scalars to `string` (the default) |
| Queries get `NO_SIDE_EFFECTS` only if `queryIdempotency` is passed | `GET` silently missing | `graphql-to-connect`: pass it |
| Response fields carry no GraphQL name | Connect JSON names come from lodash `snakeCase` then protoc's camel-casing, which differs from GraphQL for names like `URLValue` | The converter has to reproduce protographic's naming exactly |
| One operation per call | A multi-document build needs the loop the `wgc` CLI has | `graphql-to-connect`: about 40 lines, in the spike |
| Labelled alpha, and pulls in **React 19, react-dom and TanStack Query** (61 MB) through `@wundergraph/cosmo-connect` | Fine at build time, not in a small image | `graphql-to-connect`: build-time only, never a run-time dependency |

**The shape it writes differs from the baseline** promised in
`C:\agents\packages\media-wishlist-service\AGENTS.md`:

- Every response wraps the root field: `ItemsResponse { Items items }`,
  where the baseline has `ItemPage { items, next }`, and
  `MarkItemSearchingResponse { MarkItemSearching mark_item_searching }`,
  where the baseline has `{ Item item }`. This is breaking on both JSON
  and binary.
- `first` is an `Int32Value` wrapper rather than `optional int32`,
  which breaks binary only.
- `after` and `next` lose presence.
- The enums and the request messages match.

**Recommendation:** `graphql-to-connect` hoists the root field, so a
response message *is* the operation's result. That's wire-compatible
with the baseline's response shapes, and it's now in the draft as
`requirements.connect.served-three-ways`. The `first` and presence
differences stay. You told me to leave the script out, so I haven't
touched the AGENTS.md. But its rule is to warn before the contract
breaks, and the generated contract will differ from it either way.

**Unions and interfaces (non-error):** flattened into one message with
every member's fields, no `oneof` and no `__typename`. Same-named
fields with different types collide and fail to encode. An `errors`
union in a mutation becomes indistinguishable members. So declared
errors have to travel as Connect errors, as designed, and other
unions and interfaces should be **refused at startup**
(`requirements.responses.unsupported-shapes-refused`, which now also
refuses nested lists and nullable list items). The alternative is a
type-name field the framework adds. It's better once a real schema
needs a union, but it means our own messages around protographic's.

**What the faults add up to:** locking enums, writing `reserved`,
hoisting the root field, collapsing comments, looping over documents
and refusing three shapes. That's a large part of what "our own
generator" would have done. The vault rejected that option
(`surfaces.md:198`) because protographic "does the type mapping and
the field-number lock file", and on enums it doesn't. Still in
protographic's favour: the type mapping, the message lock, and
`NO_SIDE_EFFECTS` all work, it's Apache-2.0, and it's pinned.

## Connect itself

**Keep it, behind the framework's own adapter.** Nothing argues for
reversing the decision. The TypeScript implementation is thinly
maintained, so set safe defaults ourselves and stay ready to patch.

How it was verified: desk research by a subagent from the GitHub REST
API, release pages, CNCF pages and the docs, as of 2026-11-27 UTC.
Every claim has a link in
`C:\agents\packages\runtime-spikes\connect-evaluation\FINDINGS.md`.
I didn't re-check the figures.

- **Maintenance:** four connect-es releases in 12 months, with about 7
  months of none (Nov 2025 to Jun 2026). One Buf engineer made 70% of
  the human commits. Outside issues waited a median of about 40 days
  for a first maintainer reply; for connect-go it's 0.8 days.
- **The pinned version has a known bug.** 2.3.0 has a client-side
  server-streaming memory leak. The fix, v2.3.1, is tagged on GitHub,
  but its publish failed on 2026-11-25, so it isn't on npm. The
  framework's handlers don't use client streaming; service-to-service
  clients reading server streams would.
- **Funding:** Buf's last public round was its $68M Series B in Dec
  2021. In May 2026 it sold Bufstream to CoreWeave, and it says it
  continues independently (a vendor claim).
- **Governance:** a CNCF Sandbox project since 2024-04-13. connect-es
  commit rights are Buf-only. Apache-2.0, DCO, no CLA.
- **What users report:** confirmed adopters are mostly Go. There's no
  first-hand write-up of a Node server in production. The complaints:
  no client or bidi streaming in browsers, no official OpenTelemetry,
  gRPC-Web trailer bugs, HTTP/2 client bugs, and no size-based POST
  fallback for `GET`.
- **Two facts the framework has to act on:**
  - **`readMaxBytes` defaults to about 4 GiB** on the server
    (`universal-handler.ts:72-74` at v2.3.0). Set it explicitly.
  - **Interceptors run after the body is parsed.** The docs now say
    not to authenticate in them, and v2.2.0 added a `requestGate` for
    that. The `body-and-auth` spike is checking when it runs.

## Reject before parsing

**The decided design holds as written:** each surface's own pre-body
hook calls the one `authenticate`, and the host only routes. Each
refusal has to carry `Connection: close`, or the libraries read (or
wait for) the rest of the body before answering.

| Surface | Hook that runs before the body | Hooks that run after it (don't use) |
| --- | --- | --- |
| GraphQL (Yoga 6.1.1) | A plugin's `onRequest` (or `onRequestParse`), ending with `endResponse(401)` | The `context` factory: after parse and validation |
| Connect (connect-node 2.3.0) | `requestGate` (added in 2.2.0), which may be async | Interceptors (unary): after the body is read and decoded. `contextValues(req)` runs first but can't reject: a throw there is an uncaught exception |
| MCP (SDK 2.4.0) | None in the SDK. Our route handler in front of `toNodeHandler` | The SDK's `requireBearerAuth`: `toNodeHandler` buffers the whole body first |
| REST, JSON-RPC | Our own adapters, before they read anything | — |

How it was verified: a subagent read each package's source (file:line
in `runtime-spikes/body-and-auth/FINDINGS.md`), then used a raw TCP
client that sends headers without a token and holds the body open
for 3 s. It logged when each hook ran, when the response left, and
how many bytes the server read. I re-checked the main source lines,
then added the experiment that settled it.

**What `Connection: close` changes** (`node run-dispatch.mjs
own-hooks` against `own-hooks-close`, same cases):

- Without it, the hooks refuse in time, but Connect holds the 401
  until the client sends up to 256 KiB of body. That's connect-node's
  keep-alive drain, `node-universal-handler.js:135`: about 3 s for a
  held body, and never if the body never comes. Yoga and MCP answer at
  once, but Node then reads and discards the whole body to reuse the
  connection: 2,000,106 bytes for a 2 MB body.
- With it, every surface answers in 0–9 ms and the server reads only
  the headers (106–169 bytes). That covers GraphQL, MCP, Connect JSON,
  binary, gRPC, client-streaming and `GET`. Authenticated requests keep
  their connection.
- On Connect, set it with `ctx.responseHeader.set('connection',
  'close')` in `requestGate`, and *not* also in the error's metadata.
  The two merge into `close, close`, which fails connect-node's exact
  comparison and brings the drain back.

The subagent first concluded that the host had to call
`authenticate` in the dispatch and carry the result on the request
(its "delegate" variant). That works, but it's close to what
`auth.md:50` rejected, and it relies on Node's undocumented
`res.shouldKeepAlive`. The own-hooks result makes it unnecessary.

**Consequence for the plan:** `requirements.auth.refused-before-body`
is now on every surface's component, not only the host and
`jwt-tenant-auth`, since each refuses in its own hook. That's in the
draft spec.

**Library body limits, as found:**

| Library | Default | Over the limit | Checked |
| --- | --- | --- | --- |
| Yoga `maxRequestBodySize` | 25,000,000 bytes | 413 when `Content-Length` is over. A chunked body that crosses it while streaming gets **no 413**: the connection drops with headers already sent | Up front, and while streaming |
| Connect `readMaxBytes` | **4,294,967,295 bytes** (`0xffffffff`), per message; `writeMaxBytes` the same | `resource_exhausted`: HTTP **429** on Connect, `grpc-status 8` on gRPC | Up front, and while streaming. Within the limit, it **allocates a buffer of the stated `Content-Length` before reading anything**: a 256 MiB header with no body cost 256 MiB at once |
| MCP `maxRequestBodySize` | 4 MiB | 413 with `Connection: close` | Up front, and while streaming |
| Node `http.maxHeaderSize` | 16 KiB, URL included | 431 | — |

Two things follow:

- **Connect's up-front allocation makes `requestGate` auth
  essential, not just tidy.** With interceptor auth, a token-less
  caller can make the server allocate up to `readMaxBytes` from one
  header. With the gate, it allocates nothing. Even with a valid
  token, a 1 MiB `readMaxBytes` keeps the allocation small.
- **Connect answers 429 for too large, not 413:** its code for that
  is `resource_exhausted`.

**The Yoga drop on chunked over-limit bodies is now explained and
worked around,** in phase 3 by the slice's builder. Yoga's limiter
*cancels* the request stream when it crosses the limit. In the Fetch
ponyfill Yoga uses, cancelling (or even releasing the reader)
destroys the Node request and its socket before any answer goes out.
`graphql-service-host` turns Yoga's `maxRequestBodySize` off and uses
its own plugin, which stops reading instead and answers 413 with
`Connection: close`. Its tests cover a stated length and a chunked
body, and a body of exactly 1 MiB is accepted. I re-ran the suite:
37 passed, 0 failed.

## Cloud Run's request size cap

How it was verified: from Google's
[quotas page](https://docs.cloud.google.com/run/quotas), fetched
2026-11-27 by the research subagent, plus a local test on Node 26.

- **HTTP/1 (the default): 32 MiB per request.** End-to-end HTTP/2
  (opt-in, h2c): **no limit**. Responses: 32 MiB unless chunked or
  streamed.
- **No documented limit on headers or URL length.** Behind a global
  load balancer, the URL plus headers must fit in 60 KiB.
- **Node binds first:** its 16 KiB `maxHeaderSize` refused a
  17,000-character URL with 431 in a local test. That caps a binary
  Connect `GET` message at about 12 KiB after base64, and connect-es
  has no fallback to `POST`.
- **So:** with end-to-end HTTP/2, nothing but our own settings bounds
  a request. That's one more reason to set every library's limit
  explicitly.

## A Postgres for tests, on this machine

**`embedded-postgres` works.** It runs a real PostgreSQL 18.7 from the
package's own `node_modules`, with no admin rights, no service and no
global install, and it passed every check. **PGlite doesn't qualify.**

How it was verified: a subagent ran one set of checks against both
candidates through postgres.js 4.1.1
(`runtime-spikes/local-postgres/lib/checks.js`). I re-read the results
files: embedded-postgres had 56 passes, 0 failures and 21
informational rows; PGlite had exactly 2 failures.

- **embedded-postgres 18.7.0-beta.19** (every version carries a beta
  suffix). initdb takes ~2.4 s, startup to the first query ~0.25 s,
  and a database from a migrated template ~0.27 s, so a suite starts
  one server per run and gives each test file its own database.
  Quirks: `stop()` on Windows is `taskkill /f`, so stop with the
  bundled `pg_ctl stop -m fast`. `initialise()` writes a password
  file to `%TEMP%`, so point `TEMP` inside the package.
- **PGlite 0.6.0 (PostgreSQL 19) fails where it matters.** Every
  connection is the superuser whatever login it names. All
  connections share one backend session, so one connection's
  settings and rows leaked into another. A pool of 4 with prepared
  statements hung.

**What the checks established about the tenant wall** (all on
embedded-postgres):

- **Isolation holds:** reads, updates, deletes, inserts and moves
  across tenants are all blocked. The restrictive policy needs no
  `WITH CHECK`, because USING is applied as the check.
- **But a restrictive `WITH CHECK (true)` lets a cross-tenant insert
  land.** The startup check should refuse it.
  `requirements.tenancy.unguarded-table-refused`'s statement now says
  the policy must cover both reads and writes.
- **No tenant set fails, never returns rows,** on a fresh connection
  (42704) and on a reused one (22P02, since the setting reads `''`).
  This rests on the policy's `::uuid` cast. `set_config(..., false)`
  would leak into the next transaction, so the guard must always set
  `is_local = true`.
- **Set all three settings every time.** An omitted `app.roles` errors
  on a fresh connection but reads as no roles on a reused one.
- **A login with `ALTER ROLE … SET app.tenant_id`** would silently
  supply a default tenant. The check catches it, and
  `requirements.tenancy.privileged-login-refused`'s statement now
  covers it.
- **The `EXPLAIN` the vault asked for** (`tenancy-and-access.md:44`):
  `Index Scan using item_pkey`, with `Index Cond: ((tenant_id =
  (current_setting('app.tenant_id'))::uuid) AND (id = …))`. The
  policy's condition is used in the index, including with generic
  plans.
- **Round trips:** `sql.begin` costs at least 3 (BEGIN, then
  `set_config` and the query pipelined, then COMMIT). `sql.batch`
  costs 1, but its queries can't use each other's results. So a
  single-statement read can be one round trip, and anything else is
  three. That matters on Neon (`tenancy-and-access.md:47`).
- **Catalog queries** for the startup check detected every broken
  fixture with no false positives, running as the unprivileged login:
  `STARTUP_CHECK_SQL` in `lib/checks.js:545`.

## MCP and sensitive properties

**Recommendation: a generated tool returns `personal` and `sensitive`
properties like every other surface, and never returns `secret` ones.
The per-service off switch stays the control.**

How it was settled: by reading the vault, not by code.

- `packages/domain-entity-spec.md:99-102`: the sensitivity table's
  "Reads" column says `personal`, `sensitive` and `confidential` are
  "Returned" and `secret` is "Never returned: write-only". It draws no
  line by surface.
- `how-it-works/model-providers.md:59`: the caller is trusted with
  what its scopes return, and "checking it in the service would look
  like control without being it."
- Leaving fields out of MCP alone would also break the generated
  response rule (`requirements.responses.same-everywhere`): the same
  operation would return different fields on MCP than on REST.
- The switch is what `surfaces.md:46` already keeps for this case.

**Closest alternative:** leave `sensitive` out of generated tools by
default, and let an overriding operation document put it back. It's
the better choice if honest mistakes worry you more than
consistency, such as connecting a personal Claude account to a
company service. It's the parked "AI client allow-list" idea in
`model-providers.md:65` in a cruder form, and it only guards against
mistakes, since a trusted caller can read the same field over REST.

## Expansion on Connect and JSON-RPC

**Recommendation (pending one check):** expand through GraphQL's own
`@include`. The generated document for an operation carries one
Boolean variable per expandable link, defaulting to false:

```graphql
query GetBooking($id: ID!, $expandRoom: Boolean! = false) {
  booking(id: $id) {
    id
    room { id name capacity @include(if: $expandRoom) }
  }
}
```

- **One document serves every surface,** so nothing extra is
  generated per expansion. REST maps `?expand=room` to
  `expandRoom: true`, and JSON-RPC takes the same `expand` list in
  `params`. Connect gets `expand_room` as an ordinary request field
  from the generator, and typed clients see it.
- **Connect then carries a link as a message** holding `id` and,
  when expanded, the other fields. Protobuf can't change a field's
  type per request, so there's no form in which a link is a plain
  string ID when collapsed and a message when expanded. REST and
  JSON-RPC keep a collapsed link as the bare ID string, as the rule
  says, by flattening `{ id }`.
- **A name has to be reserved:** an operation argument called
  `expand` would clash on REST and JSON-RPC. The startup check would
  refuse it.

Rejected:

- **A request header** (`Expand: room`): it isn't in the `.proto`,
  so typed clients can't see it, and the response message would
  still need the expanded shape.
- **A method per expansion:** the methods multiply with the links.

Whether protographic accepts `@include` with a variable is being
checked in the protographic spike (see below).

## The limits

Recommendations. The libraries' own defaults are in the table under
"Reject before parsing" above: 25 MB for Yoga, about 4 GiB for
Connect and 4 MiB for MCP.

| Limit | Recommendation | Why |
| --- | --- | --- |
| Request body, every surface | 1 MiB, one setting for the whole service | Operation requests are small; one number is easier to reason about than five library defaults |
| JSON-RPC batch | 20 calls | A batch is a convenience, not bulk import, which isn't designed |
| REST query string | Keys 1,000; list items 1,000; brackets one level deep in a `GET` (decided) | Node already caps all headers, URL included, at 16 KiB (`http.maxHeaderSize`), so these mostly bound the work done before graphql-js validates |
| JSON body depth | 64 | Far above any real input; stops a deeply nested body before graphql-js walks it |
| Node's `requestTimeout` | 30 s, down from 300 s | See below |

**Node's own timeouts matter as much as the body limits.** Checked
on this machine (`node -e`, Node v26.13.0): `requestTimeout` 300000
ms, `headersTimeout` 60000 ms, `keepAliveTimeout` 5000 ms,
`http.maxHeaderSize` 16384. A client with a *valid* token can hold a
body open for five minutes per socket before Node gives up. Refusing
tokenless requests before the body doesn't cover that case; a 30 s
`requestTimeout` on the host does.
