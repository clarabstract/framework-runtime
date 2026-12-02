# Spikes: the open items in surfaces.md

Phase 2 of the overnight run. Each item under "Open" in
`C:\agents\ideas\framework\how-it-works\surfaces.md` gets an answer
here, with how it was verified. The throwaway code was in
`C:\agents\packages\runtime-spikes\`, one folder per spike. That folder
was deleted on 2026-12-02, with its probes, results and per-spike
`FINDINGS.md` files, so the paths into it below no longer open. This file
is what remains.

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
| **Enum values aren't locked*** | Inserting, reordering or removing a GraphQL enum value renumbers the proto enum (`experiments/lock-stability/s7-enum-reorder`: `OBTAINED` became 1). Binary clients silently read the wrong value | `connect-surface`: lock enum numbers itself |
| **No `reserved` in the `.proto`*** | Removed numbers are kept only in the lock file, and names never are | `connect-surface`: write `reserved` from the lock |
| A multi-line description makes an invalid `.proto` | Only the first line is commented; `buf build` fails. The wishlist schema has multi-line descriptions | `connect-surface`: collapse comments, or none |
| Nested lists generate an invalid `.proto` | References to types that don't exist (`repeated Int items`) | The runner: refuse lists of lists |
| `[String]!` drops the items' nullability | A null item becomes `""` | The runner: refuse nullable list items in responses |
| Mapping a scalar to `Timestamp` adds no import | `buf` fails | Map the framework's scalars to `string` (the default) |
| Queries get `NO_SIDE_EFFECTS` only if `queryIdempotency` is passed | `GET` silently missing | `connect-surface`: pass it |
| Response fields carry no GraphQL name | Connect JSON names come from lodash `snakeCase` then protoc's camel-casing, which differs from GraphQL for names like `URLValue` | The converter has to reproduce protographic's naming exactly |
| One operation per call | A multi-document build needs the loop the `wgc` CLI has | `connect-surface`: about 40 lines, in the spike |
| Labelled alpha, and pulls in **React 19, react-dom and TanStack Query** (61 MB) through `@wundergraph/cosmo-connect` | Fine at build time, not in a small image | `connect-surface`: build-time only, never a run-time dependency |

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

**Recommendation:** `connect-surface` hoists the root field, so a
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

# The two HTTP/2 spikes of 2 December

Both write-ups are copied here whole from the deleted spikes folder. The
probe scripts and result files they name went with it.

**Read these for the measurements, not the recommendations.** What was
built differs from both:

- The first recommends dropping native gRPC, or else one shared port. The
  owner chose a second listener on its own port, in the same process, and
  native gRPC is served there.
- Both recommend closing the whole HTTP/2 session on a refusal. That was
  overturned the same day: a refusal answers and then resets only its own
  stream, and the session stays open, as the plan had said on 1 December.
  Flow control bounds an honest client, Node discards what a dishonest one
  keeps sending without our code seeing it, and closing wouldn't stop a
  reconnect.
- The server limits in the first one's point 5 are the ones in the host.

## HTTP/2 refusal: findings

A throwaway spike, run on 2026-12-02 on Windows 10 with Node v26.13.0, @connectrpc/connect and connect-node 2.3.0, and @bufbuild/protobuf 2.17.0 (pinned in `package.json`). Everything ran over loopback. Nothing here was reviewed by the owner.

It asks how a service refuses a caller without a valid token, from the headers alone, once it also speaks HTTP/2 (needed for native gRPC). The HTTP/1.1 rule it extends is in `graphql-surface/src/connection.ts` and `service-surfaces-host/src/router.ts`.

Run any probe with `node <probe>.mjs`. Results are in `results/` (`.json`, plus a `.log` of the console).

### Recommendation

**Drop native gRPC for now and stay on HTTP/1.1.** Connect, gRPC-Web and GET all work over HTTP/1.1, and the existing refusal covers them once Connect's gate also destroys the socket (Q4). If native gRPC is kept, this is the design:

1. One port. `http.Server` listens and reads the first 24 bytes of each connection. The HTTP/2 preface goes to an `http2.Server` inside a Duplex that replays those bytes (`lib/one-port.mjs`). Anything else goes back to the http server's own connection listener. A connection that sends nothing is dropped after 10 s.
2. Refusing on HTTP/1.1, unchanged: 401 with `Connection: close`, and destroy the socket on `finish`. Connect needs the destroy too, not only the header (Q4).
3. Refusing on HTTP/2: answer 401 with END_STREAM, and let Node reset the stream with NO_ERROR. Don't call `stream.close()` yourself. Then call `session.close()`, which sends GOAWAY: no new streams start, and streams already in flight finish.
4. In Connect, `requestGate` does the check. `contextValues(req)` stashes the Node request so the gate can branch on `req.httpVersionMajor`. The route wrapper keeps `res` in a WeakMap for the HTTP/1.1 destroy.
5. Set these on `http2.createServer`: `settings.maxConcurrentStreams: 100`, `settings.maxHeaderListSize: 16384` (to match HTTP/1.1's 16 KiB), and `server.setTimeout(30_000)` to drop idle sessions (Node's default is none). Also `stream.setTimeout(requestTimeout)`, since HTTP/2 has no `requestTimeout`. Keep Node's defaults for `maxSessionMemory` (10 MB), `maxHeaderListPairs` (128), `streamResetBurst`/`streamResetRate` (1000/33), `maxSessionInvalidFrames` (1000) and `maxSessionRejectedStreams` (100).
6. Every surface's refusal has to branch on the HTTP version, not only Connect's. Behind Cloud Run with end-to-end HTTP/2, GraphQL and MCP requests also arrive as HTTP/2.

**This conflicts with a decision recorded in the plan.** `STATUS.md` (2026-12-01) says "Over HTTP/2 a refusal ends its stream, not the connection". Q2 shows that ending only the stream leaves a misbehaving client free to make the server read and discard an unbounded body. I haven't touched the plan. If the owner agrees, it needs a finding.

### Q1. HTTP/1.1 and h2c on one port, without TLS

What I ran: `probe-1-one-port.mjs` (results in `results/probe-1-one-port.*`).

| Option | h2c (prior knowledge) | HTTP/1.1 | Notes |
|---|---|---|---|
| A. `http2.createServer` alone | Works | Fails: the server answers with SETTINGS and GOAWAY, and the client gets `HPE_INVALID_CONSTANT` | h2c only |
| B. `http2.createServer({ allowHTTP1: true })` | Works | Fails, as in A | `allowHTTP1` applies only to `createSecureServer`, where it works through ALPN ([Node http2 docs](https://nodejs.org/api/http2.html)). The option is silently ignored here |
| C0. A `net` server sniffs the preface, `unshift()`s the bytes and `emit('connection')`s | **Fails**: `Received bad client magic byte string` | Works | An Http2Session reads straight from the socket's native handle, so the bytes unshifted in JavaScript never reach it. The http server's `headersTimeout` also never fired: a stalled request stayed open past 3.5 s, because Node starts its timeout checks on `'listening'` and the http server never listened |
| D. `http2.performServerHandshake(socket)` after sniffing | **Fails**, as in C0 | n/a | Same cause |
| **C. `http.Server` listens; its `'connection'` listener is swapped for a sniffer; h2c goes to `http2.Server` in a replaying Duplex** | Works: GET, a 1 MiB POST, and a preface trickled 1 byte every 10 ms | Works: GET, a 1 MiB POST, keep-alive and `Upgrade: h2c` (served as plain HTTP/1.1) | `headersTimeout` works: a stalled request got 408 at 1.16 s with the limit set to 1 s. Garbage gets 400, and a silent connection is dropped by the sniff timeout at 1.0 s |

What option C costs and relies on:

- **Speed.** Node runs an HTTP/2 session over a JS stream wrapper instead of the handle. 2000 small sequential requests took 307–343 ms wrapped against 238–301 ms direct, about 15–25% slower.
- **Undocumented behaviour.** It assumes the http server has exactly one `'connection'` listener, and the sniffer checks for that. The docs say only that `'connection'` "can also be explicitly emitted by users to inject connections".
- **Flood behaviour changes.** Behind the wrapper, a client ignoring flow control gets `FLOW_CONTROL_ERROR` after about 2.9 MB. A direct server keeps reading (Q2). Don't rely on that difference.
- **No h2c Upgrade.** Node has no h2c Upgrade (`Upgrade: h2c`) support, so only prior knowledge works. gRPC clients and Cloud Run use prior knowledge.

**Cloud Run** ([Use HTTP/2 for services](https://docs.cloud.google.com/run/docs/configuring/http2), [gRPC on Cloud Run](https://docs.cloud.google.com/run/docs/triggering/grpc)):

- **Default mode:** "Cloud Run downgrades those requests from HTTP/2 to HTTP/1 with the exception of native gRPC traffic, which requires HTTP/2 to function correctly." Read literally, gRPC calls still reach the container as h2c, and everything else as HTTP/1.1. So keeping gRPC needs the same-port setup even in default mode. That's my reading of the doc; it wasn't tested.
- **End-to-end HTTP/2** (`--use-http2`, or naming the port `h2c`): "Your Cloud Run service must handle requests in HTTP/2 cleartext (h2c) format". The page doesn't say what happens to HTTP/1.1 clients. Presumably Google's front end converts them, so every surface would get HTTP/2 (unverified).
- **Request size:** the [quotas page](https://docs.cloud.google.com/run/quotas), as recorded in SPIKES.md, gives 32 MiB per request on HTTP/1 and no limit with end-to-end HTTP/2.
- **On your own Docker host** with no proxy, callers connect directly. Both protocols then arrive on one port, unless h2c gets a second port.

### Q2. The HTTP/2 equivalent of refuse-and-close

What I ran: `probe-2-refusal.mjs`, `probe-2b-data-after-reset.mjs` and `probe-2c-shared-session.mjs`. In each, a token-less client sends 8 MiB (64–128 MiB for the floods), and the server never reads the stream.

**With a well-behaved client (Node's http2 client),** the server reads about 64 KiB in every variant: 65,641–65,726 bytes. That's the default 65,535-byte stream window, because the server never reads, so it never grants more. The client gets its answer in 2–9 ms. What the client sees in each variant:

| Server action | Client sees | Session |
|---|---|---|
| `respond(401, endStream)` only | 401, then `rstCode 0`. Node itself resets the stream with NO_ERROR once the answer has ended, and the raw client saw the HEADERS frame then `RST_STREAM NO_ERROR` | Kept. A second call with a token on it succeeded |
| `respond`, then an explicit `stream.close(NO_ERROR)` | One-port: 401, `rstCode 0`. **Direct server: no 401 at all**, only `rstCode 0`. The reset went out before the HEADERS frame and the answer was lost | Kept |
| `respond`, then `close(CANCEL)` | 401, `rstCode 8` | Kept |
| `close(REFUSED_STREAM)` without an answer | `ERR_HTTP2_STREAM_ERROR`, `rstCode 7`. That code invites a retry, so it's the wrong one | Kept |
| `respond`, then `goaway` and `destroy` on `setImmediate` | No 401 (`rstCode 8`): destroyed before the answer was written | Gone |
| `respond`, then `goaway` and `destroy` once the stream has closed | 401, `rstCode 0` | Gone |
| **`respond(401, endStream)`, then `session.close()`** | 401, `rstCode 0`, then GOAWAY NO_ERROR | Closed gracefully |

The RST code is **NO_ERROR**, sent after the complete answer. That's RFC 9113 §8.1, and it's also what connect-node does (`node-universal-handler.js:106-133`).

**A client that ignores the reset and keeps sending DATA** (raw frames, `lib/h2-raw.mjs`):

| Mode | What the server read | Detail |
|---|---|---|
| Direct server, end the stream only (`respond` only, or `respond` plus `close(NO_ERROR)`) | **134,291,567 bytes, all of 128 MiB** in about 0.65 s | The server sent 3,628 WINDOW_UPDATEs and no GOAWAY. Setting `maxSessionInvalidFrames` to 100 changed nothing: DATA on a stream the server has reset doesn't count as an invalid frame. Discarded, not buffered, but it's the HTTP/1.1 keep-alive drain the owner rejected, without any limit |
| One-port server, end the stream only | About 2.9 MB | Then GOAWAY `FLOW_CONTROL_ERROR`. An artefact of the wrapper's large reads; don't rely on it |
| **`session.close()` after the 401** | **111 bytes** | The connection closes before the flood starts |
| `goaway` and `destroy` after the stream closes | 111 bytes | Same |

**One session shared by an authenticated caller and a token-less one** (as behind a proxy that puts many callers on one connection), in `probe-2c`:

| Mode | Authenticated call in flight (answer takes 300 ms) | A new call on the same session |
|---|---|---|
| End the stream only | 200 | 200 |
| **`session.close()`** | **200** | Session closed, so the client reconnects |
| `goaway` and `destroy` | **Killed (`rstCode 8`, no answer)** | Session closed |

So a hard destroy is the true equivalent of HTTP/1.1's destroy, but behind a proxy it would kill other callers' requests. That proxy can be Cloud Run's front end, if it pools callers onto one h2c connection; that's untested. A graceful `session.close()` bounds what a token-less caller can send, and leaves requests in flight alone.

### Q3. Exhaustion by a token-less caller over HTTP/2

What I ran: `probe-3-exhaustion.mjs`, against `lib/refuse-all-server.mjs` in a child process, which refuses every stream at the headers. CPU and memory are the server's own.

Node 26's documented defaults ([Node http2 docs](https://nodejs.org/api/http2.html)):

- `maxSessionMemory` 10 MB
- `maxHeaderListPairs` 128
- `maxSettings` 32
- `maxOutstandingPings` 10
- `maxSessionInvalidFrames` 1000
- `maxSessionRejectedStreams` 100
- `streamResetBurst` / `streamResetRate` 1000 / 33 (both must be set to change either)
- `settings.maxConcurrentStreams` **4294967295, unbounded**
- `settings.maxHeaderListSize` 65535
- `initialWindowSize` 65535
- Server idle timeout **0, none**

| Attack (one connection) | Refuse the stream only (Node defaults) | Refuse, then `session.close()` |
|---|---|---|
| Many streams: 20k HEADERS without END_STREAM | **14,258 streams open at once**. Then GOAWAY `INTERNAL_ERROR` (the session-memory limit, by the look of it). Server RSS 131 MiB, 547 ms CPU | 1 stream, then GOAWAY. 93 ms CPU (spent reading 1.38 MB) |
| Many streams, token check taking 200 ms (async) | 14,335 open, 118 MiB RSS | n/a |
| Same, with `maxConcurrentStreams: 100` | **100 open**, then GOAWAY `PROTOCOL_ERROR` ("max concurrent streams exceeded"). 50 MiB RSS | n/a |
| Rapid reset: 20k HEADERS, each followed by `RST_STREAM CANCEL` | Bounded by Node: GOAWAY at stream 2001, after 1,741 streams reached JS. 141 ms CPU | 1 stream, then GOAWAY. 0 ms |
| CONTINUATION flood: 100k frames, never END_HEADERS | Connection closed after reading 6 KB | Closed after 25 KB |
| 1000 header pairs | `RST_STREAM ENHANCE_YOUR_CALM`. The stream never reached JS, and the session was kept | Same |
| 1 MiB of headers | GOAWAY `INTERNAL_ERROR`. The stream never reached JS | Same |
| SETTINGS flood, client never reads | 20k frames: no reaction (31 ms CPU). 200k frames: session destroyed (`ERR_HTTP2_ERROR`) | Same |
| PING flood, client never reads | 20k frames: no reaction. 200k frames: session destroyed | Same |
| 20k zero-length DATA frames on an open stream | 401, then the stream reset. The session survived, 31 ms CPU | Closed |
| Idle session (preface and SETTINGS, then nothing) | **Still open after 3 s, with no timeout.** With `server.setTimeout(1000)`: GOAWAY, then closed at 1 s | Same |

What this shows:

- **What Node already bounds:** rapid reset, CONTINUATION floods, oversized headers, and SETTINGS and PING floods.
- **What it doesn't:** concurrent streams, which only the 10 MB `maxSessionMemory` stops after about 14k streams and over 100 MiB of RSS, and idle sessions.
- **Recommended settings:** as in point 5 of the recommendation. `session.close()` on refusal turns every stream-level attack into one stream per connection, the same as HTTP/1.1.
- **Where the files are:** the 20k SETTINGS and PING rows are in `probe-3-exhaustion.log`/`.json`. The 200k reruns are in `probe-3-exhaustion-settings.*` and `-ping.*`, because the script now sends 200k.

### Q4. A hook in connect-node that runs before the body

What I ran: `probe-4-connect.mjs` and `probe-4b-h1-refusal-on-h2.mjs`.

**What's already known** from `../body-and-auth/FINDINGS.md`: interceptors run after the body for unary calls, and `contextValues(req)` can't reject (a throw there is an uncaught exception). `requestGate` runs after the headers and before any message is read, and it may be async.

**`requestGate` works on both protocols, through the one-port server.** On refusal it gives `Unauthenticated` with `www-authenticate: Bearer` on every protocol:

| Protocol, no token | Server read | Client sees |
|---|---|---|
| gRPC over h2c, 4 MiB message | 65,773 bytes | `Unauthenticated` in 6–11 ms |
| Connect over h2c, 4 MiB message | 65,767 bytes | `Unauthenticated` |
| Connect JSON via a plain http2 client, 4 MiB body | 65,705 bytes | 401 `{"code":"unauthenticated"}`, then the stream reset with NO_ERROR, then GOAWAY 0 |
| gRPC client-stream and gRPC-Web over h2c | 256 bytes | `Unauthenticated` |
| Connect GET over HTTP/1.1 | 196 bytes | `Unauthenticated` |

With a valid token, gRPC over h2c, Connect over HTTP/1.1, GET and gRPC-Web all returned the echo.

**`connection: close` on HTTP/1.1 isn't enough when the client sends its body straight away.**

- With only the header, the server read the whole body before closing: **4,194,304 bytes** for Connect and 2,620,090 for gRPC-Web. The client still got `Unauthenticated`.
  - Node keeps reading until the socket closes. The earlier spike's 124 bytes came from a client that was holding its body back.
- With `res.once('finish', () => req.socket.destroy())` added (graphql-surface's `closeConnectionAfterAnswer`), the server read **65,536 bytes**. The client sees `Aborted: read ECONNRESET` instead of the 401, which the owner has accepted.

**`connection: close` on HTTP/2:** Node drops the header with an `UnsupportedWarning`, so nothing crashes. The stream is still reset by connect-node, but the session stays open. So the gate has to branch on the HTTP version.

**Running the HTTP/1.1 refusal code unchanged on HTTP/2** (`probe-4b`, the compat API):

- The `connection` header is dropped with a warning.
- `req.socket.destroy()` ends only that stream. Another caller's stream on the same session still got its 200.
- So it's harmless, but it doesn't bound the session.

**Wrapping the Node handler ourselves** would also run before the body. But then we'd have to write the Connect, gRPC and gRPC-Web error formats ourselves, which `requestGate` already does. The wrapper only carries `res` to the gate.

### Q5. Should native gRPC be dropped?

**What you lose:**

- **Standard gRPC clients:** grpc-go, grpc-java, grpcio, @grpc/grpc-js, `grpcurl`, gRPC health checks, and gRPC proxies and meshes in front of the service. They only speak gRPC over HTTP/2. Connect clients (connect-go, connect-es, and others) and gRPC-Web clients keep working.
- **Client and bidirectional streaming:** these need HTTP/2 on Connect too. The framework's handlers don't use them; unary and server-streaming work over HTTP/1.1.
- **One multiplexed connection** per client, and no 32 MiB request cap on Cloud Run. That cap doesn't matter with a 1 MiB body limit.

**What you avoid:**

- **The one-port server:** about 70 lines, resting on an undocumented listener swap and a JS stream wrapper that's about 15–25% slower. Or a second port, but Cloud Run sends traffic to only one container port (from memory, not checked here).
- **A second refusal path** in every surface (GOAWAY instead of `Connection: close`), plus its tests.
- **A second set of server limits** to keep (point 5 of the recommendation), and attacks you'd have to keep re-checking with each Node release (rapid reset, CONTINUATION, stream floods).
- **Yoga, MCP and the router running on Node's http2 compat API** under Cloud Run's end-to-end HTTP/2. None of that was tested here.
- **A finding against the plan's "ends its stream, not the connection" rule.**

**My recommendation:** drop native gRPC from `connect-surface` for the first service, and keep Connect, gRPC-Web and GET over HTTP/1.1. It can come back later as its own piece of work, using this spike's design, when a real caller needs a stock gRPC client. That's the owner's call. Against dropping it: the plan lists gRPC by name (`solution-spec.components.connect-surface.owns`: "calling each method over gRPC, gRPC-Web, Connect and GET"), and the design above does work.

### What's not verified

- **Cloud Run itself:** nothing was deployed. Three things rest on reading the docs:
  - that gRPC requests reach the container as h2c in default mode,
  - that HTTP/1.1 clients get converted to HTTP/2 in end-to-end mode,
  - whether the front end puts several callers on one h2c connection, which is what makes a hard destroy harmful.
- **Clients:** only Node's own ran (http2, and connect-node's gRPC, Connect and gRPC-Web transports). grpc-go, grpc-java, grpcurl and browsers were not tested, nor how they react to a GOAWAY after a 401, beyond the HTTP/2 spec's rule that a GOAWAY is retry-safe for streams the server never processed.
- **Yoga and MCP over Node's http2 compat API.**
- **The recommended `maxHeaderListSize` of 16384** was not run. Neither was `stream.setTimeout` as a stand-in for `requestTimeout`.
- **Memory** while discarding a 128 MiB flood was not measured; it looked like plain reading and discarding.
- **The test conditions:** loopback only, so the timing and read sizes are not those of a real network, and one machine.

## HTTP/2 (h2c) for all five surfaces: findings

A throwaway spike, run on 2026-12-02 on Windows 10 with Node v26.13.0, over loopback. Nothing here was reviewed by the owner.

It asks whether the service's five surfaces can be served over cleartext HTTP/2 (h2c, prior knowledge) from a second listener, and what that takes. It builds on [`../http2-refusal`](../http2-refusal/README.md), which settled the HTTP/2 refusal (answer, let the stream end with NO_ERROR, `session.close()`) and led the owner to choose a separate h2c port over sharing one.

**What was run.** The host's own fixture service (media-wishlist, all five surfaces) was started by the host's `createService()`, using the host's test helpers and fixture by import. That gives an `http.Server`. Its `'request'` listener (the router) was then also handed to `http2.createServer()`, through Node's compatibility API, on a second port. Both listeners served at once. Postgres was an embedded PostgreSQL 18 cluster, kept in this folder and stopped with `pg_ctl` after each run.

**Nothing outside this folder was edited or installed.** `lib/hooks.mjs` resolves `host:` and `mcp:` imports from the host's and mcp-tools-surface's `node_modules`. With `H2_REFUSAL=variant`, it sends every import of `node-http-refusal` (the host's router and all five surfaces) to this folder's variant instead (`lib/node-http-refusal-h2/`).

```
node --import ./lib/hooks.mjs probe-1-calls.mjs                       # helpers as they are
H2_REFUSAL=variant node --import ./lib/hooks.mjs probe-1-calls.mjs    # with the variant
node --import ./lib/hooks.mjs probe-3-refusal.mjs [tokenless limits stall streams reset idle]
node --import ./lib/hooks.mjs probe-3b-flood-linger.mjs
node --import ./lib/hooks.mjs probe-4-grpc.mjs
```

Results are in `results/`, as `.json` and the console `.log`, one set as-is and one with the variant. `results/variant.diff` is the variant against `node-http-refusal/src`.

### Recommendation

**Verdict: workable with caveats.** No surface needs a code change. All the work goes into node-http-refusal and the host.

1. **The setting.** `http2: { port?: number; only?: boolean }`:
   - With `port`, the host also starts an `http2.createServer` on that port.
   - With `only: true`, the service's one port speaks h2c and nothing else (Cloud Run end-to-end HTTP/2).
   - Either way, `request` and `checkContinue` both go to the same router function.
2. **node-http-refusal: the variant here, +24 lines, 3 changed** (about 16 of them code).
   - `closeConnectionAfterAnswer` on HTTP/2 does this once the stream's own writable side finishes: end the stream (RST NO_ERROR), `session.close()`, then `session.destroy()` after a 5 s grace period.
   - `answerAndClose` leaves out `Connection: close` on HTTP/2.
   - `takeRequestInTurn` doesn't queue on HTTP/2.
   - `sendContinueIfAsked` also answers HTTP/2.
3. **Host, about 40–60 lines plus tests.** It builds the HTTP/2 server with:
   - `settings.maxConcurrentStreams: 100` and `maxHeaderListSize: 16384`;
   - `server.setTimeout(...)` to drop idle sessions;
   - a per-stream total request timeout (`guardRequestTimeout` in `lib/service.mjs`, 8 lines), because HTTP/2 has no `requestTimeout`;
   - a return shape change: `createService` returns one `http.Server` today.
4. **Cloud Run "h2c only":** use the default TCP startup probe. The docs say HTTP probes use HTTP/1, so an HTTP probe wouldn't work (Q5).

### Q1. Does an ordinary authenticated call work unchanged over h2c?

`probe-1-calls.mjs`. **Yes, every one, as-is and with the variant.** In both runs, 13 items were added over h2c, and the HTTP/1.1 listener served at the same time.

| Surface / client | Result |
|---|---|
| GraphQL (Yoga), registered addItem and items, via Node's http2 client | 200, correct data |
| REST: POST /api/addItem, GET /api/items, GET /api/openapi.json | 200 |
| JSON-RPC: addItem and items | 200 |
| MCP, raw `tools/call` (2026-07-28) | 200 |
| MCP **client SDK**, legacy era (initialize) and modern era (pinned 2026-07-28), through an h2c `fetch` built on `node:http2` (`lib/h2-client.mjs`) | listTools gives 6 tools, and callTool addItem works, in both eras |
| connect-node **Connect** transport (POST), **Connect GET**, **gRPC-Web** and **native gRPC** (`createGrpcTransport`), all with `httpVersion: '2'` | all OK |
| Login discovery document, no token | 200 |
| Unknown path, with a token / without one | 404 / 401 |

What happened to each HTTP/1.1 assumption under the compat API:

- **`Connection` headers.**
  - These come from `answerAndClose`, from Yoga's 401/413 responses via graphql-surface's `send()`, and from the MCP SDK Node adapter's 413 (`@modelcontextprotocol/node/dist/index.mjs:324-335`).
  - Node drops them, with one `UnsupportedWarning` per process (`node:internal/http2/compat:129`). Nothing fails.
- **`req.socket` / `res.socket`.**
  - These are per-stream proxies. `res.socket` is truthy, so `takeRequestInTurn` runs the handler at once and never waits for `'socket'`.
  - `req.socket.destroy()` doesn't touch the session.
- **`checkContinue`.**
  - The HTTP/2 server emits `checkContinue` too, so the host must route it to the router, or Node sends 100 before the token check.
  - As-is, `sendContinueIfAsked` only answers `httpVersion === '1.1'`, so a caller sending `expect: 100-continue` over h2c got nothing. Node's client waited until our 2 s fallback (2001–2012 ms) and then got its 200.
  - With the variant: 100 Continue in 1 ms, after the token check.
- **`writeHead` with forbidden headers:** only `connection`, dropped as above.
- **gRPC trailers:** work through the compat API. See Q4.

### Q2. node-http-refusal's helpers under HTTP/2

`probe-3-refusal.mjs tokenless` was run as-is and with the variant.

**As-is, each helper is harmless but doesn't bound anything.**

- `answerAndClose`:
  - The answer arrives: 401, and Node's own reset of the stream with NO_ERROR, since nothing was read.
  - The `connection` header is dropped.
  - The `req.socket.destroy()` on `finish` acts on the stream proxy, and it fires only when the stream closes, because the compat response's `finish` waits for that.
  - The session is never closed. An authenticated call in flight on the same session, and a new stream after the refusal, both got 200.
- **GraphQL reads the whole body.** whatwg-node `resume()`s an unread request body after answering (`@whatwg-node/server/cjs/utils.js:346`). On HTTP/1.1 the socket destroy cuts that off. On HTTP/2 nothing does: **104,915,328 bytes read for a token-less 100 MiB upload** from Node's well-behaved client, and no RST.
- **A client that ignores the reset** sent 100 MiB on every surface after the 401. **Every surface read all of it**: 104.9 MB, 2,832–5,664 WINDOW_UPDATEs, no GOAWAY.

**The variant** (`lib/node-http-refusal-h2/connection.ts`, `request.ts`; diff in `results/variant.diff`):

| Function | HTTP/2 branch |
|---|---|
| `closeConnectionAfterAnswer` | On the **stream's** `finish`, not the response's (that one comes only when the stream closes): `stream.close()` (RST NO_ERROR) if still open, `session.close()` (GOAWAY), then `session.destroy()` after `SESSION_CLOSE_GRACE_MS` (5 s). The session is captured up front, because `stream.session` is undefined once the stream closes. That was the first bug found. |
| `answerAndClose` | No `connection: close` header |
| `takeRequestInTurn` | No queueing |
| `sendContinueIfAsked` | Also answers `httpVersionMajor === 2` |

- **Size:** +24 lines, 3 changed, about 16 of them code.
- **No surface changes.** They all import the helpers, and the hook swapped those under them (`variantUsedBy` in the JSON lists all 8 surface modules and the router).
- **The grace destroy is needed** (`probe-3b-flood-linger.mjs`). With only `session.close()`, a client that floods DATA at once got GOAWAY `FLOW_CONTROL_ERROR` after 131,072 bytes. The server socket then stayed open and unread for over 10 s: `session.closed: true`, `destroyed: false`, no error event. `server.setTimeout(3000)` did not end it. With the 5 s destroy it closed at 5,013–5,025 ms.

### Q3. Measurements, with the variant

#### Without a token (8 targets: GraphQL, REST, JSON-RPC, MCP, Connect, gRPC, gRPC-Web, and a path no surface serves)

| Client | What the server read | What the client saw |
|---|---|---|
| Node's, 100 MiB, content-length stated | 49,349–65,781 bytes | 401 (gRPC: grpc-status 16) in 1–10 ms, RST NO_ERROR, GOAWAY 0, session closed |
| Node's, 100 MiB, no length | 32,943–65,771 bytes | same |
| Raw, ignores the reset, starts DATA 100 ms after its headers | 148–262 bytes (it never got to send) | 401, RST NO_ERROR, GOAWAY, closed |
| Raw, sends DATA at once with its headers | GraphQL: 2,754,197 (closed at once). Others: **5,590,161–5,590,275** | GOAWAY `FLOW_CONTROL_ERROR`; socket destroyed by the grace timer after about 5.5 s |
| As-is, for comparison: raw, ignores the reset | **104.9 MB on every surface** | — |

- **Operations run:** 0 rows titled `Tokenless %`, on every surface, in both modes.
- **Another caller's stream on the same session:**
  - An authenticated REST call in flight (body sent 600 ms later) **finished with 200** on all 8.
  - A new stream after the refusal got `ERR_HTTP2_GOAWAY_SESSION`, so the client has to reconnect.
  - In probe 1, a stream opened just as the GOAWAY was crossing got `REFUSED_STREAM` (rst 7), which is retry-safe. Node's client does not retry it.

#### With a token

**Body over the limit** (2 MiB against 1 MiB):

| Surface | Length stated | No length |
|---|---|---|
| GraphQL | 413, 82,656 read, session closed | 413, 1,099,193 read, closed |
| REST / JSON-RPC | 413, about 66,240 read, closed | 413, about 1,115,395 read, closed |
| MCP | 413, 66,319 read, closed | 413 (the SDK adapter's), 1,099,260 read, closed |
| Connect | 429 `resource_exhausted`, 66,289 read, closed | 429 from connect-node itself, 1,115,588 read, **session kept** |
| gRPC / gRPC-Web | grpc-status 8, about 66,277 read, closed | grpc-status 8, about 66,235 read (the envelope declares the size), session kept |

**A body that stalls** (100 of 1,000 bytes, then nothing). **Node's http `requestTimeout` has no HTTP/2 counterpart.**

| Setting | Stalled body | Trickle (1 byte every 500 ms) |
|---|---|---|
| Node's defaults | Still open at 7 s on every surface; nothing bounds it | Still open at 7 s |
| `server.setTimeout(3000)` (session idle) | Closed at 3,010 ms, but by killing the whole session | **Not closed** |
| Per-stream total-time guard of 2 s (`guardRequestTimeout`) | RST CANCEL at 2,014 ms; session kept | RST CANCEL at 2,013 ms |

- For gRPC and gRPC-Web, the 100 `a` bytes read as an envelope declaring 1.6 GB, so they were refused at once (status 8). That's not a stall test for them.

**1000 concurrent calls on one session** (JSON-RPC items):

| Setting | Node's client | Raw client: 1000 HEADERS with a token, no body |
|---|---|---|
| Node's default (unbounded) | All 1000 got 200 in 732 ms; **1000 streams open at once**; RSS +49 MiB | 1000 streams held open |
| `maxConcurrentStreams: 100` | All 1000 got 200 in 741 ms; at most 100 open; RSS +3 MiB | 100 open, 900 `REFUSED_STREAM`, session kept |

**Rapid open-and-reset with a token:** 5000 × (HEADERS, DATA addItem with END_STREAM, RST CANCEL).

- 672 streams reached JS, and **0 operations ran**.
- Node closed the connection itself, with no errors logged, using 171 ms of CPU.
- A normal call afterwards got 200.

**Idle session** (preface and SETTINGS, then nothing):

- With Node's defaults it was still open at 6 s.
- With `server.setTimeout(2000)`: GOAWAY, then closed at 2,009 ms.

### Q4. Native gRPC (`probe-4-grpc.mjs`)

| Outcome | grpc-status | Where it comes | Notes |
|---|---|---|---|
| ok | 0 | trailers after the message | |
| declared error (TitleTaken) | 9 | trailers | `grpc-status-details-bin` carries `TitleTaken`; connect-node's client decodes it |
| not found | 5 | trailers | `NotFound` detail |
| bad input (malformed id) | 3 | trailers | |
| bad input (kind UNSPECIFIED) | 3 | trailers | message "Variable "$kind" of required type "ItemKind!" was not provided.": GraphQL wording leaks through, as on HTTP/1.1 |
| bytes that aren't protobuf | **13** | trailers | connect-node's own `parse binary: premature EOF`, internal rather than invalid_argument; the same over HTTP/1.1 |
| unauthenticated (no token, or a bad one) | 16 | **trailers-only**, with `www-authenticate: Bearer` | then GOAWAY with the variant |
| permission denied (read-only token, a mutation) | 7 | trailers | |
| internal (handler throws) | 13 | trailers | "Unexpected error."; the cause goes to the log only |
| over the limit, length stated | 8 | trailers-only | session closed |
| over the limit, via the client | 8 | trailers | connect-node's readMaxBytes |
| unknown method | 12 | trailers-only | |

connect-node's gRPC client mapped every one of these to the right `Code`.

- **Unauthenticated before any message is read:** a 4 MiB message with no token got status 16 at 1 ms after the server had read 49,339 bytes (65,697 as-is), so less than one window.
- **`grpc-timeout`:**
  - `1m` and `1n` **were not enforced**: status 0 in 3 ms, and the row was written.
  - `abc` and `999999999H` (9 digits; the spec allows 8) got 3 `invalid grpc timeout`.
  - So a deadline doesn't stop a mutation. connect-node sets the handler's signal, but the runner doesn't read it. The same is true over HTTP/1.1 gRPC-Web.
- **Compression:**
  - A gzip message with `grpc-encoding: gzip` got 12 "unknown compression "gzip": supported encodings are " (an empty list).
  - The compressed flag without `grpc-encoding` got 13.
  - `grpc-accept-encoding: gzip` got an uncompressed answer (flag 0).
  - Nothing was written in the refused cases.
  - No `grpc-accept-encoding` header came back on the 12. The gRPC spec says it should.

### Q5. Cloud Run "h2c only"

From the docs only; nothing was deployed.

- **What the container must do.** "Your Cloud Run service must handle requests in HTTP/2 cleartext (h2c) format" once end-to-end HTTP/2 is on (port named `h2c`) ([Use HTTP/2](https://docs.cloud.google.com/run/docs/configuring/http2)).
  - The page doesn't say what happens to HTTP/1.1 clients. Presumably the front end converts them (unverified).
  - That matters for MCP clients and `curl`, which reach the front end, not the container.
- **Health checks: the one hard incompatibility.**
  - [Health checks](https://docs.cloud.google.com/run/docs/configuring/healthchecks): HTTP probes need "an HTTP/1 endpoint (the Cloud Run default, not HTTP/2)".
  - The default startup probe is TCP ("Cloud Run automatically configures a TCP startup probe"), which works.
  - Liveness probes are HTTP or gRPC only. gRPC needs the gRPC Health Checking protocol, which the service doesn't implement.
  - So in h2c-only mode: a TCP startup probe, and **no liveness probe**, unless the service adds `grpc.health.v1`.
  - Readiness probes take a port that defaults to the ingress port. The page doesn't confirm that a second HTTP/1 port would work.
- **Limits.** The [quotas page](https://docs.cloud.google.com/run/quotas) says:
  - "No limit if using HTTP/2 server" for request size (32 MiB on HTTP/1). The service's own 1 MiB limit then matters more.
  - At most 100 concurrent streams per HTTP/2 client connection, which matches `maxConcurrentStreams: 100`.
- **The discovery document and MCP** worked over h2c here (Q1). A browser is irrelevant.

### What is ugly or risky

- **Every refusal GOAWAYs the session.** That includes 404, 403 and 413 for authenticated callers, as `Connection: close` does on HTTP/1.1.
  - Behind Cloud Run's front end, the front end has to reconnect after each one.
  - If it pools several callers on one connection, the 5 s grace `destroy()` cuts off any of their calls that last longer than 5 s.
  - The grace period is a guess. Tying it to `requestTimeoutSeconds` is an option.
- **The variant leans on Node internals' behaviour, not documented contracts:**
  - the compat `finish` arriving only at stream close;
  - `stream.session` going undefined;
  - a graceful close stalling after FLOW_CONTROL_ERROR.
- **A raw client that floods at once makes the server read about 5.6 MB** (socket buffers) before the destroy. That's bounded, but it's 85× a well-behaved client.
- **Host timeouts become three mechanisms:** session idle, per-stream total time, and the grace period. HTTP/1.1 needs one `requestTimeout`.
- **Cosmetic:** one `UnsupportedWarning` per process from the `connection` headers that graphql-surface and the MCP SDK adapter set.
- **The connect-surface `refusal.ts` comment** ("Over HTTP/2 … only this function changes") is now wrong: nothing there changes.

### Not verified

- Cloud Run itself: the probe behaviour, how HTTP/1.1 clients are handled, and whether the front end pools callers on one h2c connection.
- Clients other than Node's: grpc-go/java, grpcurl, curl `--http2-prior-knowledge`, and how they treat GOAWAY after a 401 or `REFUSED_STREAM`.
- Long-running load, memory while discarding floods, and `maxHeaderListSize: 16384` (not run).
- The h2c-only mode was not run as a single port. The second listener stood in for it, with the same handler.
- Server streaming and SSE over h2c beyond the MCP SDK's own calls.
