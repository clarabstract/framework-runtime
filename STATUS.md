# Framework runtime: overnight run status

Started 2026-11-26. Unattended run: where the planner or I would have
asked you, I picked my recommendation and logged it below. Nothing
was committed, pushed or published, and nothing was installed
globally. The vault and the skills are untouched.

**Start with the review page.** It replaced `PLAN-SUMMARY.md` on
2026-11-27, and later mentions of that file below mean the page. The
solution planner starts it: `node review-server.mjs <this folder>` in
the skill's `scripts` folder. It walks through the plan top down, and
you record your decisions and ask questions in it. This file remains
the log of the overnight run: what I decided for you, the
contradictions between vault notes, and the planner problems.

**One next action:** go through the items the page marks high,
starting with whether to keep protographic (see SPIKES.md). That
choice changes `connect-surface`, the next package to build.

## 2026-12-01: revision two, from the build's findings, approved

Reviewed on the page late that evening; every note accepted. It dealt
with all four findings, which are deleted, and with two security
reviews run the same day.

- Threat model, as the owner put it: handlers and the service's own
  database are trusted. The wall stops their mistakes. Now a no-go.
- The service's login is read-only by default, so a write after a
  handler's own commit fails. Not built yet.
- The startup check names every route the reviews proved. The cases
  in all four tenancy files changed and are not yet re-read.
- A document runs one operation (new requirement).
- A handler can refuse its arguments as bad input.
- A link is a bare ID, except over Connect, where it is a message.
- Token check, settled without the owner at her request: an unknown
  key inside the refetch limit is an internal error; keys come from
  the issuer's own address; roles not given as a list count as none.

## 2026-12-01: auth revision, approved and committed

Reviewed on the page that evening: every note accepted, every auth
case marked reviewed. Applied with it, from the review comments and
three answers given in chat:

- A token with no user is unauthenticated, checked first; a user with
  no household is not allowed.
- A refused request's body is never parsed or kept. The service may
  throw away up to 1 MiB of it for up to a second, so the refusal
  arrives, then ends the request. `100 Continue` waits for the token
  check, which the host holds back.
- Plain-http keys from the service's own machine, and the local
  issuer, only in development or test mode. Any other mode, or none,
  is production.
- Over MCP the tenant argument names the tenant as well as the header
  does, and the statement now says so.
- Outlines whose rows were different scenarios are plain cases now.
- Over HTTP/2 a refusal ends its stream, not the connection. The
  spike before the Connect step is still owed.

Cases added or changed after the review, not yet read by the owner, in
`auth/caller-from-token`, `auth/refused-before-body`,
`auth/valid-token`, `idempotency/retry-returns-first-result` and
`mcp/tool-per-operation`. Three new provisional notes are on the page.

What follows is the revision as first proposed.

From a security review of the auth cases (three reviewers, then one
over their output). Uncommitted, for review as a diff. Auth only: the
three files in `findings/` wait for one later revision.

- A request names its tenant in a `Tenant-Id` header on every surface.
  Over MCP the argument stays, and a call whose argument and header
  disagree is refused. The built code reads `X-Tenant-Id` and lets the
  MCP argument ignore the header; the implementer changes both on
  approval (`findings/tenant-header-built-outside-mcp.md`).
- Provisional, each a note on the page: the stub puts nothing in a
  stranger's token; the one audience is the MCP endpoint's address;
  nothing but the discovery document is answered without a token; keys
  are refetched every 10 minutes and last an hour if the issuer is
  down; an expiry over a day ahead is refused; odd role names are
  dropped; over MCP a missing scope is the 403 challenge.
- Statements changed in 12 requirements, so their cases are drafts
  again. `auth`, the stub and idempotency are now rated high.
- The new cases run against code that already exists
  (`jwt-tenant-auth`, `graphql-surface`, `service-surfaces-host`).
- Staying as built, with no requirement: zero clock tolerance, no
  `typ` check, and GraphQL taking only a JSON POST. The stub has to
  emit the claim names `jwt-tenant-auth` documents.
- Unresolved: the refusal before the body relies on `Connection:
  close`, which HTTP/2 forbids, and real gRPC needs HTTP/2. Spike it
  before the Connect step. gRPC rows were left out until then.

## 2026-11-28: plan revised from the first review

- GraphQL is now its own surface package, `graphql-surface`. The
  host only starts the process and routes, and it is renamed
  `service-surfaces-host`. The slice's `graphql-service-host` still
  has GraphQL inside it.
- Idempotency keys are in the first build, as a step right after
  the core: `requirements.idempotency.retry-returns-first-result`.
  The first service's hand-written SQL needs the runtime's key table.
- A caller in several tenants passes an optional `tenant` argument
  over MCP, and the token marks a default tenant (stub included).
- Connect keeps null apart from zero for nullable scalars.
- `idempotencyKey` and `tenant` are reserved argument names.
- 2026-11-28: every surface package now ends in `-surface`:
  `graphql-connect-surface`, `graphql-mcp-surface`,
  `graphql-rest-surface` and `graphql-jsonrpc-surface` replace
  `graphql-to-connect`, `graphql-mcp-tools`, `graphql-to-rest` and
  `graphql-to-jsonrpc`. All four, and each without hyphens, were
  free on npm that day. Earlier entries below keep the old names.
- 2026-11-28, later: the `graphql-` prefix is dropped from the four
  other surface packages: `connect-surface`, `mcp-tools-surface`,
  `rest-surface` and `jsonrpc-surface`. `mcp-surface` is taken on
  npm (an unrelated MCP tool-surface checker), so MCP's adds
  `server`. All four, and each without hyphens, were free that day.
- Accepted inferred and provisional notes are removed from the
  presentation. Outcomes for every comment and answer are in
  `review/answers.yaml`.

## Where things stand

- **Phase 1 (plan): done, draft.** `spec/solution-spec.yaml`
  plus 30 requirement files with draft cases. The summary the planner
  would have shown you for approval is in `PLAN-SUMMARY.md`: read it
  before the spec. Every mechanical check in the format passes (see
  "Checks run" below).
- **Phase 2 (spikes): done**, written up in `SPIKES.md`. Each
  spike has a folder under `C:\agents\packages\runtime-spikes\` with
  its code and a `FINDINGS.md`. The subagents weren't allowed to
  write report files, so I saved their reports and re-checked the
  load-bearing claims on disk. Headlines:
  - **protographic runs.** The `.proto` and lock file are kept in
    `runtime-spikes\protographic\out\`. It **doesn't lock enum
    values** (reordering a GraphQL enum renumbers the proto enum,
    which I verified), never writes `reserved`, breaks on multi-line
    descriptions and nested lists, wraps every response in the root
    field (which breaks the media-wishlist baseline), and pulls in
    React 19 at build time. Connect serving works end to end with one
    generic converter.
  - **Reject before parsing works with the decided design:** each
    library's own pre-body hook (Yoga `onRequest`, Connect
    `requestGate`, MCP's route wrapper) calls `authenticate` and
    refuses with `Connection: close`. I added that experiment after
    the subagent's run. Without `Connection: close`, Connect waits for
    the body and Yoga and MCP read all of it.
  - **Connect's default `readMaxBytes` is about 4 GiB**, and it
    allocates a buffer of the stated `Content-Length` before reading.
  - **Connect evaluation:** keep it behind our adapter. connect-es is
    one active Buf engineer, and its npm 2.3.0 has a client-side
    streaming leak whose fix failed to publish.
  - **Cloud Run:** 32 MiB per request on HTTP/1, no cap on end-to-end
    HTTP/2.
  - **A Postgres for tests:** `embedded-postgres` runs a real
    PostgreSQL 18.7 from `node_modules` with no admin rights and
    passed every tenant-wall check. PGlite doesn't qualify: every
    connection is the superuser, and connections share one session.
    The checks also found two gaps the startup check must catch (a
    restrictive `WITH CHECK (true)`, and a login with a default
    tenant). Both are now draft cases.
- **Phase 3 (first slice): done.** A fresh subagent built
  `pg-tenant-guard`, `graphql-command-runner` and
  `graphql-service-host` in `C:\agents\packages\`. They serve
  media-wishlist-service's `addItem` end to end: real HTTP, Yoga, the
  runner, and one tenant-scoped transaction on a real PostgreSQL 18.7
  (embedded-postgres).
  - **I re-ran every suite myself:** `pg-tenant-guard` 66 passed,
    `graphql-command-runner` 71 passed, `graphql-service-host` 37
    passed, none failing. No Postgres process was left afterwards.
  - **The builder says it never opened any `spec\requirements` folder
    and saw no case,** and that it didn't read this file or
    PLAN-SUMMARY.md. I can't verify that from outside the subagent;
    its brief forbade both.
  - **I read the security-critical code:** the pre-body auth plugin,
    `tenantTransaction` and the runner's per-operation wrapper. It
    matches the design. Everything else is unreviewed.
  - **Not deployable:** production mode (registered documents only)
    isn't built, so the host runs any document, introspection
    included.
  - Each package has a README with the unreviewed-status badge and an
    AI-DECLARATION.md, in the form of your other vibecoded packages.

## Environment checked at start

- Obsidian was running on the PC (since 2026-11-13), so the vault copy
  should be current.
- Node v26.13.0, npm 11.20.0. Python 3.13.
- No Docker, no Postgres (no `psql`, no service), no `protoc`, no `buf`.

## Decisions made for you

Phase 1:

1. **Schema generation from entity specs is out of the first build.**
   It's recorded as `no-gos.schema-generation`, together with drafting
   and linting migrations (pgschema, Squawk). The first service has
   one entity, which is a weak test of a generator. The runtime
   doesn't depend on generation, and the tenant guard's startup check
   catches the dangerous mistake (a tenant table not walled off) in
   hand-written SQL too. Recommended as the next plan after this
   build, once job-o-matic gives it a second, bigger schema.
2. **No monorepo.** One folder per package directly under
   `C:\agents\packages`, linked with `file:` while unpublished. The
   reasons and the closest alternative are in `PLAN-SUMMARY.md`.
3. **Package names.** The vault's `graphql-to-mcp` and the obvious
   `graphql-to-json-schema` are taken on npm, by unrelated packages.
   So the MCP adapter is `graphql-mcp-tools` and the converter is
   `graphql-input-json-schema`. The vault's "command runner" became
   `graphql-command-runner`. All twelve names were free on npm on
   2026-11-26. I checked a few no-punctuation variants, not all.
4. **Requirement files are written under their final names (`.feature`)
   while the spec was still a draft.** The planner only
   writes them after approval. A `.draft.feature` would have been
   skipped by the statement script, leaving the phase 3 builder no
   way to get statements without opening the files. The cases are
   drafts until you review them either way.
5. **Idempotency keys are out of this build** (`no-gos.idempotency-keys`).
   How a key travels on each surface isn't designed. The first
   service's add is already safe to retry: a repeat gets `TitleTaken`
   and makes no duplicate.
6. **Also out:** `?expand=` (no link between entities in the first
   service, and the Connect and JSON-RPC forms aren't designed), MCP
   tool overrides, sensitive-field handling, finer access rules, the
   cross-tenant path and the service template. All are listed as
   no-gos.
7. **The membership stub is a component** (`auth0-membership-stub`,
   kind `script`, since Auth0 runs it per token and it exits).
8. **Roles in the token are the service's own `Role` values**, one
   map per audience: your login gets `CHAT`, the script's credential
   gets `SCRIPT`. The open-questions note lists "roles to credentials"
   as a format gap, and this is the narrowest answer that runs the
   first service. Roles the schema doesn't declare are dropped.
9. **Codes the table leaves open:** JSON-RPC -32004 (NotFound), -32009
   (other declared errors) and -32003 (role not allowed), mirroring
   the HTTP codes. GraphQL keeps declared errors in the payload and
   answers a role not allowed with a top-level `PERMISSION_DENIED`
   error. This adds a GraphQL column to the table; nothing in it
   changes.
10. **Smaller rules in the cases:** declared errors roll back; a
    destructive mutation needs the write scope; neither scope implies
    the other; production mode unless the service says otherwise; the
    OpenAPI document needs a token; a query route also answers
    `POST`; Crockford's lenient letters are refused. The full list,
    with citations, is in `PLAN-SUMMARY.md` under "What I inferred".
11. **`budget` and `stakes`**: my wording, at
    `spec/solution-spec.yaml:14` and `:15`.

Phase 2, revisions to the draft plan from the spikes:

12. **`requirements.auth.refused-before-body` moved onto every
    surface's component**, since each one refuses in its own hook.
    The host no longer owns a pre-body check for the other surfaces.
13. **`requirements.connect.stable-numbers` now covers enum values**
    and requires `reserved` in the contract itself, which protographic
    doesn't do. `graphql-to-connect` owns both.
14. **A Connect response message is the operation's result, not a
    wrapper around it** (`requirements.connect.served-three-ways`).
    `graphql-to-connect` hoists the root field. That restores the
    media-wishlist baseline's response shapes on the wire, apart from
    `first` and presence.
15. **`requirements.responses.unsupported-shapes-refused`** also
    refuses lists of lists and lists with nullable items, which
    protographic gets wrong.
16. **`graphql-to-connect` must not carry the generator into the
    running service** (a `does-not`), because protographic pulls in
    React 19 and 61 MB.
17. **Expansion, recommended for later:** one `@include` Boolean
    variable per expandable link. Checked to compile with protographic.
18. **MCP and sensitive properties, recommended:** no default
    omission, per `model-providers.md:59` (in SPIKES.md, with the
    alternative).
19. I **edited the body-and-auth spike's code** to add the
    `-close` variants (marked in the files). That's within the
    spike folder.
20. **The startup check also refuses** a restrictive policy with
    `WITH CHECK (true)`, which lets cross-tenant inserts through,
    and a login with a default tenant setting. Both are in the
    statements and draft cases of the two `tenancy` requirements.

Phase 3:

21. **The slice's tests use `embedded-postgres`.** You said that if
    no Postgres is available locally or through Docker, I should
    build what can be tested without one and say so. There's no
    Postgres server and no Docker here. I counted a package-local
    PostgreSQL 18.7 from npm (in `node_modules`, a devDependency, no
    admin rights, no service, nothing global) as available locally:
    the tenant wall can only be tested against a real server, and
    PGlite can't represent logins. If you'd rather not have it, the
    database tests are in files of their own and the rest still run.
22. **postgres.js is the SQL client** (the vault left "postgres.js or
    Slonik" open, `pieces-and-names.md:44`). It uses tagged templates
    by default, has no dependencies, pipelines inside transactions,
    and is the client the local-postgres spike verified the wall
    with.
23. **The one operation is `addItem`.** It exercises the write
    transaction, `@allow`, the scope check, a declared error and
    rollback, which are the riskiest parts of the runner. A query
    would only exercise the read path.
24. **`jwt-tenant-auth` isn't in the slice.** You listed the host,
    Yoga, the command runner and one tenant transaction. The host
    takes `authenticate` as an injected function, as the
    one-authenticate constraint has it, and the tests inject their
    own.

The builder's own decisions (from its report; details in each
package's README):

25. **TypeScript 6.0.3 compiles to `dist`,** exposed through
    `exports`. The tests run the `.ts` sources with Node's type
    stripping. The tests need Node 24 or later (for
    `--test-global-setup`); the packages need 22.15.
26. **The host installs its siblings as copies** (`install-links=true`
    in its `.npmrc`), not symlinks. With `file:` symlinks, each
    package gets its own copy of `graphql`, and Yoga answers 500 with
    "Cannot use GraphQLSchema from another module or realm" (the
    builder reproduced it). npm doesn't refresh a copy when only its
    files change, so the host's `npm test` refuses stale copies, and
    `npm run refresh-siblings` updates them. **This counts against
    decision 2 (no monorepo):** npm workspaces would hoist one
    `graphql` and need none of this.
27. **The host's own body-limit plugin replaces Yoga's limiter.**
    Yoga's limiter destroys the socket on a chunked over-limit body;
    the plugin answers 413 with `Connection: close`.
28. **The other wishlist operations are `notBuilt()` stand-ins.** They
    answer `NOT_IMPLEMENTED` after the role and scope checks, and are
    named in a startup warning. That keeps the one-to-one check
    strict, with no way to serve a subset.
29. **The caller rides on Yoga's per-request `serverContext`**, set in
    `onRequest`. The builder checked in Yoga's source that the object
    is fresh for each request, and a test runs 100 concurrent
    requests with different callers.
30. **GraphQL codes:** `BAD_USER_INPUT`, `PERMISSION_DENIED`,
    `NOT_IMPLEMENTED`, `INTERNAL_SERVER_ERROR` (message "Unexpected
    error."), `UNAUTHENTICATED` with 401, and
    `REQUEST_ENTITY_TOO_LARGE` with 413.
31. **Handler results are checked against the schema inside the
    transaction,** so a result that can't be sent rolls back rather
    than committing.
32. CORS, GraphiQL, the landing page and batching are off. Masking
    stays on in development too.
33. **`tenant_id` defaults to the transaction's tenant**
    (`DEFAULT current_setting('app.tenant_id')::uuid` in the
    hand-written `item.sql`), so handler SQL never names the tenant,
    even on insert. I recommend `entity-spec-postgres` generate the
    same default when it's built.
34. **The startup wall check goes beyond the spike's query:** a global
    table referencing a tenant table (the spike's query missed it),
    exclusion constraints without the tenant, and `app.*` settings
    already on the session.

Plan revision from phase 3:

35. **`requirements.auth.caller-from-token` is now shared with the
    runner,** which drops roles the schema doesn't declare.
    `jwt-tenant-auth` never sees the schema, which the builder pointed
    out.

## Open questions

- How a multi-tenant user names a tenant over MCP, since claude.ai
  connectors send no custom headers.
- How idempotency keys travel on each surface.
- Where the canonical `framework.graphql` lives: spec-service's repo,
  or the runtime that implements it. Today each service carries a
  copy.
- Standard page sizes for lists (the media-wishlist-service AGENTS.md
  leaves the default open too).
- **Whether protographic is still the right generator.** It's decided
  and I haven't reopened it, but the post-pass the framework now
  needs (lock enums, write `reserved`, hoist the root field, collapse
  comments, loop over documents) is a good part of what "our own
  generator" would have been. The details are in SPIKES.md.
- **The media-wishlist baseline promised to the script author** will
  still differ after hoisting. `first` becomes an `Int32Value`
  wrapper (breaking on binary only), and `after` and `next` lose
  presence. Either the framework maps nullable scalars to `optional`
  in its post-pass, or the baseline changes, and the service's
  AGENTS.md says to warn before that.
- **Yoga drops the connection** on a chunked body that crosses
  `maxRequestBodySize` while streaming, instead of answering 413.
  The cause isn't known.
- **Handler SQL can call `set_config('app.tenant_id', …)` itself,**
  and Postgres can't forbid that for custom settings. So "however its
  SQL is written" holds against mistakes, not against a malicious
  handler. A lint rule (with the service template) could ban it.
- **Round trips per operation:** the slice's transaction costs at
  least four (BEGIN, the settings, the work, COMMIT). The
  local-postgres spike shows how to get three, or one for a
  single-statement read, which matters on Neon. Not optimised yet.
- connect-es **2.3.1 isn't on npm** (its publish failed on
  2026-11-25). 2.3.0 has a client-side streaming leak. The server
  side doesn't stream, so the runtime stays on 2.3.0 for now.

## For your review of the cases

Kept out of SPIKES.md so the phase 3 builder, who reads it, never
sees case content:

- `limits.request-body`: the "no stated length" case only tries REST.
  Add a GraphQL one, which fails today because Yoga drops the
  connection instead of answering 413.
- `limits.request-body`: Connect's too-large answer is
  `resource_exhausted`, which is HTTP 429, not 413. The case already
  says `resource_exhausted`.

## Not verified

- npm names against the punctuation rule: I checked only a few
  variants.
- Everything the vault already marks as not checked (Auth0 Actions on
  refresh, per-API lifetimes, Cloud Run's request cap).

## Contradictions between vault notes

1. **The generated-response rule, read literally, returns an
   operation's own entity as an ID.** `how-it-works/surfaces.md:59`
   says a field linking to an entity is its ID only, and so is a list
   of linked records. `AddItemPayload.item` and `ItemPage.items` are
   both such fields, so `items` would return only IDs. That
   contradicts the baseline in `media-wishlist-service/AGENTS.md`
   (full `Item` messages) and the Stripe-like expansion example at
   `surfaces.md:63`. I read the rule as: entities reached from the
   root through non-entity types (payloads, pages, errors) come in
   full, and links from them to other entities are IDs. This is
   `requirements.responses.same-everywhere`.
2. **One role or several.** `how-it-works/tenancy-and-access.md:84`
   uses `current_setting('app.role')`, a single role.
   `how-it-works/auth.md:56` puts a list of roles per tenant in the
   token. The requirement says "roles", and the slice is told to set
   all of them.
3. **Stale fact:** `how-it-works/surfaces.md:96` says Yoga 6 needs
   GraphQL 16. Yoga 6.1.1 accepts `^16 || ^17` (npm, 2026-11-26).
   protographic depends on `graphql ^16.9` itself, so the runtime
   stays on 16.
4. **Front-matter status lags the text:**
   `how-it-works/tenancy-and-access.md` and
   `how-it-works/schema-and-migrations.md` say `status: draft`, while
   their bodies and open-questions.md say decided on Nov 9.
5. **Where the caller enters GraphQL:** `how-it-works/auth.md:39`
   says Yoga's context function puts the caller in the context. The
   body-and-auth spike showed that function runs after the body is
   parsed, so the check has to be in a plugin's `onRequest`, which is
   what the slice does. The note needs a one-line fix.
6. **Connect's token check:** `how-it-works/auth.md:40` and
   `surfaces.md:187` put it in an interceptor. Interceptors run after
   the body is read, and connect-es's own docs now say not to
   authenticate in them. It belongs in `requestGate` (see SPIKES.md).

## Planner problems

Not edited in `C:\agents\skills`; logged here.

1. **No way to hand an unapproved plan to a builder.** Requirement
   files are written only after approval (SKILL.md step 10), and the
   statement scripts skip `.draft.feature`. See decision 4.
2. **No build-order field.** The format derives order from
   connections, which can't express "Connect before MCP" between two
   independent adapters. I put the order in
   `constraints.build-order`.
3. **Libraries have no next stage.** spec-service only takes
   services, so a `library` component goes straight from plan to
   build. Implementation choices (SQL client, header names, defaults)
   have nowhere to live but the plan summary and the builder's brief.
4. **Solution-neutral cases are awkward for a framework.** A
   framework's inputs are schemas, operations and tables, so the cases
   use fixture operations and tables (a notes table, an operation
   that allows only CHAT) rather than the solution's own.
5. **Cross-cutting rules fan out.** "Every surface does X" lands on
   five or six components, and the shared-requirement check means
   repeating the part in each `owns`. With dependencies injected by
   the host, "from depends on to" gives 20 connections for 12
   components.
6. **No separate package name.** The format has a component key but
   no package name, so the keys double as npm names.

## Checks run

- A script in the session scratchpad
  (`C:\Users\ruyas\AppData\Local\Temp\claude\077477033a3ff0f9\c79c9b60-8c65-4c6a-83b2-543995d3860c\scratchpad\plan-check\check.mjs`,
  not durable). It ran the v0.3 JSON Schema check (ajv), parsed every
  `.feature` with `@cucumber/gherkin`, and checked titles, statements,
  outline parameters, Backgrounds, references, ownership, integrations,
  contract owners, external use and cycles. Result: no problems.
- Every line is within 70 columns.
- `scripts/list-requirement-statements.ps1` prints all 30 statements
  and exits 0.
- Checked by hand: grouping, and each shared requirement's part in
  each `owns`.

## Where the files are

- This file: `C:\agents\solutions\framework-runtime\STATUS.md`
- Review page hints: `C:\agents\solutions\framework-runtime\review\presentation.yaml`
- Spec: `C:\agents\solutions\framework-runtime\spec\solution-spec.yaml`
- Requirements: `C:\agents\solutions\framework-runtime\spec\requirements\`
- Planner assets copied in: `AGENTS.md`, `.ignore`, `.gitignore`,
  `scripts\`, `spec\requirements\AGENTS.md`
- Spike results: `C:\agents\solutions\framework-runtime\SPIKES.md`
- Spike code, one folder each with its `FINDINGS.md`:
  `C:\agents\packages\runtime-spikes\protographic\`,
  `...\body-and-auth\`, `...\connect-evaluation\` and
  `...\local-postgres\`. The protographic `.proto` and lock file are
  in `protographic\out\`. `local-postgres\.data` (57 MB) can be
  deleted.
- First slice: `C:\agents\packages\pg-tenant-guard\`,
  `C:\agents\packages\graphql-command-runner\` and
  `C:\agents\packages\graphql-service-host\`. Run `npm test` in each.
  None of them is a git repo yet.
