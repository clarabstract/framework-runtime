# Handover: orchestrating the framework-runtime build

Written 2026-12-01 by the session that planned this and ran the
security review. You are taking over as orchestrator. History and
reasoning are in `STATUS.md`, `SPIKES.md`, `review/answers.yaml` and
the git log; this file is only what you need to act.

## Your role

- You plan, brief and check. Subagents build and write tests. The
  owner talks to this one thread and should never have to relay
  messages between sessions.
- This session may read `spec/requirements/` (planner and test work).
  **Implementer subagents must never read it.** They get statements
  from `scripts/list-requirement-statements.ps1` and follow
  `AGENTS.md`. Never paste case text into an implementer's brief.
- Plan changes go through the solution-planner skill
  (`C:\agents\skills\solution-planner`, "Revising a plan"). Run
  `node scripts/review-server.mjs revising <folder>` before editing
  and `revised` after. Implementers only write to `findings/`.
- The review page is served on port 8787 by a process that outlives
  sessions. How it's run is in the memory note "Running the review
  server". Don't start a second one.
- Commit locally only when the owner has approved the change. Push
  only when asked. The solution repo is private on GitHub
  (`clarabstract/framework-runtime`); the package repos have no
  remote.

## State right now

**Plan.** Approved 2026-12-01 (`29f924d`), then:

- `d3903a9`: step wording normalised across the cases. Committed,
  not pushed. Owner approved the diff.
- **Uncommitted: the auth revision** (16 files). It awaits the
  owner's review on the page or as `git diff`. It came from a
  security panel (three Opus reviewers, one Fable reviewer). Its
  contents and the nine notes it added are summarised in STATUS.md's
  newest section.

**Decided by the owner today:** a request names its tenant in a
`Tenant-Id` header on every surface; over MCP the `tenant` tool
argument also works; if both are given and differ, bad input.

**Provisional, as notes she can overrule:** a stranger's token
carries nothing; the service's audience is the MCP endpoint's URL;
nothing but the discovery document is answered without a token;
keys refetched every 10 minutes and kept an hour if the issuer is
unreachable; expiry more than a day ahead refused; undeclared role
names dropped; a missing scope over MCP is the 403 challenge.

**Code** (`C:\agents\packages\`, all local, none reviewed by a
person): `pg-tenant-guard`, `graphql-command-runner`,
`service-surfaces-host`, `graphql-surface`, `jwt-tenant-auth`. Built
by an implementer session in another tab, which the owner has asked
to pause, write its remaining findings and commit. As of this file,
`graphql-surface` had 6 uncommitted files and `pg-tenant-guard` 1.
The code predates the auth revision: it uses `X-Tenant-Id`, rejects
a whole token over an odd role name, and has no expiry ceiling.

**Findings** (`findings/`, three files, **set not yet complete**):
handler SQL can end its own transaction (three options); the tenant
header was built; three smaller gaps. The implementer said more are
coming, including several proven cross-tenant leaks the startup
check now refuses. Those matter most.

**Holdout tests.** None exist. The plan: executable Gherkin with
cucumber-js, step definitions written per requirement, in a new
package the implementers never see (proposed:
`C:\agents\packages\framework-runtime-acceptance`; the owner hasn't
confirmed the location). 60 shared step patterns cover about half
the step lines; the vocabulary is in the session scratchpad and may
be gone, so regenerate it from the files if so. Only the four
`tenancy` requirements have cases the owner has reviewed, and the
auth revision's cases are unreviewed.

## Next actions, in order

1. **Get the auth revision reviewed.** Ask the owner to review it;
   apply her answers; commit on approval.
2. **Confirm the implementer tab finished:** `findings/` complete
   and every package repo clean. If the tab is closed and a repo is
   dirty, ask her before touching it.
3. **Second revision: all findings together.** They touch
   `tenancy`, `transactions`, `errors` and `responses`. The two
   reviewed `tenancy` files will need her review again. Delete each
   finding on approval.
4. **Bring the code up to the approved plan** with implementer
   subagents: rename the header, the role handling, the expiry
   ceiling, and whatever revision two decides.
5. **Write and run the holdout tests** for the requirements whose
   components exist. Report failures to the owner with the case and
   the statement; change neither yourself.
6. **Before the Connect step:** spike HTTP/2. The refusal before the
   body relies on `Connection: close`, which HTTP/2 forbids, and real
   gRPC needs HTTP/2. Also open: whether protographic stays (the
   owner accepted keeping it; SPIKES.md lists what the framework
   must cover).

## Resume point, 2026-12-01 evening

Paused about 17:00 because credits ran low. Supersedes the state
above where they differ.

- **Auth revision:** still uncommitted, owner mid-review. Open
  questions put to her, unanswered:
  1. `auth/refused-before-body.feature:7` ("none of the body is
     read") against its case at lines 40-44. As built, a dependency
     already drains unauthenticated bodies; the 401 arrives up to
     1 MiB and is lost at 16 MiB and above; `Expect: 100-continue`
     is answered before the token check. Recommended: never parsed
     or kept, bounded discard, `100 Continue` only after the check.
  2. A token with no household is "not allowed" in
     `auth/caller-from-token.feature:11-13` and "unauthenticated" in
     `memberships/fixed-household.feature:26-28`. Say which check
     runs first.
  3. Unstated: loopback `http` key URLs accepted anywhere; the local
     issuer's guard is an exact `NODE_ENV=production` match.
     Recommended as statements in this revision.
- **Implementer tab finished.** Five package repos clean at
  `0293d35`, `ae8db1e`, `f5a7599`, `c8f645c`, `1360884`. `findings/`
  has four files, complete. Its handoff wrongly expects the tenant
  header to be removed outside MCP; the owner decided `Tenant-Id` on
  every surface.
- **Holdout tests** now live in `acceptance/` in this repo (owner
  agreed), scaffold only, uncommitted. `AGENTS.md` and `.ignore` were
  edited to bar implementers from it; also uncommitted, to be
  committed apart from the auth revision. Shared step patterns cover
  17% of steps, not half: see `acceptance/step-vocabulary.md`.
  Proposed, not yet agreed: a wording pass on the cases in revision
  two.
- **Second reviews of the hardening diffs** (Opus, read-only):
  - `graphql-command-runner`: one document can run many root fields
    (200 aliases opened 200 transactions). Plan is silent; for
    revision two, recommended refusing more than one root field.
    Build fixes: invalid `ID` defaults should refuse to start;
    compare IDs after decoding (matters for idempotency keys).
  - `graphql-surface`: malformed `Host` returns an unauthenticated
    500 with a stack trace; a write pipelined behind a refused
    request runs and its answer is dropped; the 413 discard works
    only on a connection's first request; the 64 KiB cap is loose.
    Probes are in the old session's scratchpad and may be gone.
  - `pg-tenant-guard`: was still running at the pause. If its report
    is lost, rerun it; this is the diff that closes the proven
    cross-tenant leaks.
- **Not started:** revision two, the code update, step definitions.

## Things that are easy to get wrong

- A plan with a file in `findings/` isn't usable by implementers
  until it's dealt with.
- Embedded Postgres (`embedded-postgres`, a devDependency) is how
  tests get a real server here; no Docker, no installed Postgres.
  Check `Get-Process postgres*` is empty after test runs.
- The owner's review time is the scarce thing. Rank what you show
  her, and don't restate what a file already says.

## Resume point, 2026-12-01 night (supersedes "State right now" and the evening resume point)

Owner's standing steers from tonight, all binding:
- Security, OAuth and MCP-auth design questions are the orchestrator's to settle and record; she overrules if she wants.
- Handlers and the service's own database are trusted. The wall stops mistakes. Callers are the untrusted side.
- Requirements are either contracts (exact) or problem statements (the harm, no mechanism). Weigh risk, cost and scope before building any guard. Review findings that only serve a statement's wording get written down, not fixed.
- No sudden plan changes without asking, in either direction. Propose removals; don't perform them.

Plan (solution repo, local, not pushed):
- Committed: 8b5337e auth revision; bce56b2 acceptance scaffold; d94b4d9 revision two.
- UNCOMMITTED, waiting for her approval (review page with &changes=uncommitted): revision three. Ten protective statements rewritten as problem statements (limits.request-body, auth.refused-before-body, auth.valid-token, four tenancy, two transactions, rest.parser-limits), cases unchanged; errors/codes-per-surface "a handler refuses its arguments" now uses a mutation; one spec line (no transaction-mode pooler); presentation note `statements-as-problems`. Not yet checked: whether every unchanged case still fits its shorter statement (tenancy startup files are the likeliest mismatch).
- review/answers.yaml still holds her verdicts and my outcomes. Delete only after she has seen the outcomes.
- Always run the planner scripts from C:\agents\skills\solution-planner\scripts\ (the path under ~\.claude\skills is a junction and the scripts silently do nothing through it; a skill bug to tell her).

Planner skill (C:\agents\skills\solution-planner): uncommitted edits to SKILL.md step 3 and references/solution-spec-format.md ("Two kinds of statement" plus a check). Hers to read and commit.

Packages (C:\agents\packages, local commits authored as Claude, trees clean):
- pg-tenant-guard a6c0c0b; jwt-tenant-auth b956a0b; graphql-command-runner 459d14e; graphql-surface f25f0f2; service-surfaces-host 92a86f6.
- Unreviewed by Opus: f25f0f2/134311b (pipelining fix) and 92a86f6 (requestTimeoutSeconds setting, badInput re-export).

Open decision for her (do not act without it): simplification. The rewritten statements no longer require the bounded discard and its connection machinery, the hostile-only startup refusals, the read-only-by-default login, or the pinned search path. All are still built.

Acceptance: step definitions uncommitted in acceptance/. First run 216 passed, 0 failed, 6 pending, 206 skipped (not built). A rerun against the heads above was in progress when this was written; see acceptance/reports/.

Known gaps, not being worked: idempotency keys, membership stub, MCP/REST/JSON-RPC/Connect surfaces; HTTP/2 spike owed before Connect; jwt-tenant-auth can't tell the MCP surface "tenant unchosen" apart from bad input; no package ships framework.graphql; no real Postgres 14 or Neon run; Node 22 untested (only 26.13 installed); same-origin key rule refuses providers like Google; two stuck `node --test` processes from 9:23 PM and 10:28 PM on 1 Dec (killing them was denied by the permission classifier).

A service's database now needs: `REVOKE TEMPORARY ON DATABASE <db> FROM PUBLIC; ALTER ROLE <service_login> SET default_transaction_read_only = on;` and a direct or session-pooled connection, Postgres 15+.

## Resume point, 2026-12-02 01:35 (read after the night section above)

Owner approvals given late on 1 Dec, still in force: simplify the code now (refuse-and-close in place of the bounded discard; drop the hostile-only guard checks, the read-only-by-default login and the search-path pin); commit plan revisions and planner-skill changes locally once checks pass; she won't re-read the tenancy case files. Deployment is sometimes Cloud Run, sometimes her own Docker with no proxy, so a service must bound pipelining and stalled bodies itself. Nothing is pushed.

Committed since the night section: solution repo a629fb6 (revision three); planner skill ea84cb6.

In flight when the owner stepped away (check `git log` in each package to see what landed; a dead agent leaves a dirty tree or no new commit):
1. Holdout rerun against heads a6c0c0b / b956a0b / 459d14e / f25f0f2 / 92a86f6, making the six pending cases real. Result in acceptance/reports/.
2. Opus implementer simplifying pg-tenant-guard then graphql-command-runner (removal task).
3. Opus implementer simplifying graphql-surface and service-surfaces-host to refuse-and-close; it refreshes sibling copies at the end.

Then, in order:
a. Revision four through the planner procedure: remove or rework the cases that only exercise what the simplification removed (tenancy/privileged-login-refused, tenancy/unguarded-table-refused, tenancy/caller-in-transaction, auth/refused-before-body discard cases), update spec owns lines and the `statements-as-problems` note, commit locally as Claude.
b. One Opus review of the simplified guard and surface, briefed with the trusted-handler threat model; findings that only serve wording or hostile handlers are written down, not fixed.
c. Test writer updates acceptance steps to the simplified packages and revision four, reruns the whole suite; report failures to the owner with the case as reported and the statement verbatim, changing neither.
d. Update this file; ranked morning report for the owner.

## Resume point, 2026-12-02 00:10 (latest; supersedes the 01:35 list)

Done: simplification landed and reviewed; revision four committed (6f8e036).
Package heads (local, clean): pg-tenant-guard a060b19; jwt-tenant-auth b956a0b; graphql-command-runner db11555; graphql-surface cf0c8a3; service-surfaces-host 461f612.
Holdout (acceptance/, uncommitted), run against e67578b/db11555/3292a64/c735bf9: 193 passed, 1 failed, 210 skipped (not built).

BLOCKED ON THE OWNER (do not change the case, the statement or the code until she answers):
- limits/request-body.feature:21 "too large" fails: a caller sending 1 MiB + 1 byte gets ECONNRESET, not 413, because a refusal now closes the connection at once. Options put to her: (1, recommended) drop the statement's promise that the caller is told, reword the case; (2) keep the connection open briefly after a 413 for valid-token callers.
- Same question decides: the "no stated length" case passes only because its step paces chunks; "requests queued behind a refusal" passes with zero answers received because it says "no more than one".

After her answer, as one small revision five:
- apply her choice;
- re-add the row "a role that may truncate notes" to tenancy/privileged-login-refused (the check was restored in a060b19 after the review proved TRUNCATE ignores row-level security) and name it in the statements-as-problems note;
- test writer: refresh packages, add the truncate step back, rerun the suite.

Written down, not fixed (in the guard's README as not stopped): definer functions and rules owned by a role the wall doesn't hold; foreign tables with tenant rows; tenant tables in an unlisted schema the login's search_path reaches. Also: a caller who never reads can hold a socket open (predates tonight; needs a proxy or maxConnections); the issuer-keys warning is rate-limited per process, not per issuer; stale files in graphql-surface/dist and service-surfaces-host/dist need a clean rebuild.

## Resume point, 2026-12-02 morning (latest)

- The owner chose option 1 for the oversized-body case: change the
  plan, keep the code.
- Revision five is committed locally as `7c14ae1`: the request-body
  statement no longer promises the caller is told; the two size
  outlines accept the answer or a closed connection; the row "a role
  that may truncate notes" is back in `tenancy/privileged-login-refused`.
- A test-writer agent is refreshing the packages in `acceptance/`,
  adding the steps for those cases and rerunning the holdout suite.
  Next: report its totals and any failure (case and statement, neither
  changed) to the owner.

## Resume point, 2026-12-02 00:50 (latest)

- Holdout suite against revision five (`7c14ae1`): 195 passed, 0
  failed, 210 skipped as not built. Steps uncommitted in `acceptance/`.
- Opus review of the four unreviewed package commits: nothing
  caller-facing. Three small fixes committed locally after it:
  service-surfaces-host `3a78b33` (timeout capped at 3600 s, duplicate
  default removed), graphql-surface `ee7a540` (README), pg-tenant-guard
  `1bd9c39` (README gap). The holdout run predates these three.
- Nothing is blocked. Not built: MCP, REST, JSON-RPC, Connect,
  idempotency, memberships. Starting those needs the owner's go-ahead.

## Resume point, 2026-12-02 surfaces started (latest)

Owner said on 2 Dec: start on the unbuilt surfaces. She also said:
when unattended, act on my recommendation instead of blocking.
The plan's `constraints.build-order` is: idempotency keys, Connect,
JSON Schema converter and MCP with the stub, REST, JSON-RPC. I had
told her "REST first" without checking it; no reorder is decided.

Running now (three agents, all local, nothing pushed):
- Idempotency keys in `graphql-command-runner` (Opus implementer).
  Next: independent Opus review, then holdout steps for
  `idempotency/retry-returns-first-result`.
- New package `graphql-input-json-schema` (Sonnet implementer).
  Next: Opus review.
- HTTP/2 spike in `runtime-spikes/http2-refusal` (Opus), which
  decides how Connect refuses before the body. Its question 5
  (drop native gRPC?) is the owner's call if it comes to that.
After those: the surface order. If the spike makes Connect costly,
propose a build-order revision (REST before Connect) through the
planner; otherwise follow the plan's order.

## Resume point, 2026-12-02 surfaces in flight (latest)

Done since the last section (all local, as Claude, nothing pushed):
- `graphql-input-json-schema` built, Opus-reviewed, fixed: `513e84c`.
- Idempotency keys: runner `fc6a18c`, graphql-surface `9b07269`,
  host `5de2ab9`. Opus review and holdout steps were running.
- HTTP/2 spike done: `C:\agents\packages\runtime-spikes\http2-refusal`
  (uncommitted). It recommends dropping native gRPC and keeping
  Connect, gRPC-Web and GET on HTTP/1.1. OWNER'S CALL, asked 2 Dec,
  not answered. Connect is parked until she answers; the other
  surfaces don't depend on it.
Running: Opus implementers for new packages `rest-surface` and
`mcp-tools-surface` (neither may edit the host). Then, in order:
Opus review of each; JSON-RPC surface; one agent mounts all built
surfaces in `service-surfaces-host`; holdout steps per surface;
the Auth0 membership stub script; a build-order revision through
the planner once the gRPC answer is in.

## Resume point, 2026-12-02 gRPC decided (latest)

Owner agreed on 2 Dec: native gRPC is NOT dropped. Order: (1) build
`connect-surface` on HTTP/1.1 (Connect, gRPC-Web, GET), running now;
(2) short test of every built surface under an HTTP/2 listener;
(3) if it holds, a host setting for a second listener or for which
protocol the port speaks, and native gRPC with it. If (2) is ugly,
bring it to her before building around it.
Also running: `rest-surface` build; Opus security review of
`mcp-tools-surface` (`542f2d4`; jwt-tenant-auth `35ddac5`).
Runner is at `394df39`. Holdout: 210 passed, 0 failed, 195 skipped
(run on runner `fc6a18c`).
Still to do: reviews of REST and Connect; JSON-RPC surface; mount
all in the host (refresh siblings there and in graphql-surface);
holdout steps per surface; Auth0 membership stub; plan revision
recording the changed build order and the HTTP/2 listener.

## Resume point, 2026-12-02 all five surfaces built (latest)

All local, authored as Claude, nothing pushed. New package repos:
- `graphql-input-json-schema` `513e84c` (reviewed, fixed).
- `mcp-tools-surface` `43f344f` (reviewed, fixed); jwt-tenant-auth
  `35ddac5` adds required `tenants` to an ok result: test fakes in
  graphql-surface, service-surfaces-host, rest-surface break on
  refresh-siblings; fix them in the host-mount step.
- `rest-surface` `3455f80` (reviewed, fixed).
- `jsonrpc-surface` `ac3b7ca` (Opus review running).
- `connect-surface` `34eeb84`, HTTP/1.1 only (Opus review running).
- Runner `d3da62d` (NUL strings are bad input; exports
  `isEntityType`); its implementer is adding a database-free
  describe export and checking who ships the framework SDL.
Next, in order: apply the two reviews; consolidation pass (helpers
copied across surfaces: headersOf, answer-and-close, errorDetails,
EXPECTS_CONTINUE, response-shape, test cluster; switch copies of the
entity rule to `isEntityType`; connect's stopgap import of runner
internals); mount all surfaces in the host with a per-surface
switch; holdout steps per surface; HTTP/2 listener test; Auth0
membership stub; plan revision (build order, HTTP/2 listener).
For the owner, not blocking: linked entities must be returned in
full by handlers (four options given 2 Dec; left as is);
media-wishlist's generated proto differs from its promised baseline
(`first` as Int32Value, `statuses` as a StatusesList holder).

## Resume point, 2026-12-02 consolidation running (latest)

Heads (local, as Claude, nothing pushed): runner `f0ce9d7`;
jwt-tenant-auth `35ddac5`; mcp-tools-surface `43f344f`; rest-surface
`3455f80`; jsonrpc-surface `6930ba9`; connect-surface `a519a98`
(review findings fixed; no request or response compression);
graphql-input-json-schema `513e84c`; auth0-membership-stub `38169d5`
(its implementer is switching the owner match from email to Auth0
user_id after the Opus review, and trimming).
Running: ONE Opus agent on the consolidation pass across all
packages (new package `node-http-refusal`; shared helpers to one
home; `outcomeOf` takes OperationInfo so a null non-entity result
is a success; `tenants` test fakes). Nobody else may edit packages
until it reports.
Next: mount every surface in service-surfaces-host (per-surface
switch, checkContinue routing, Connect needs the service's generated
DescService); Opus review of consolidation + mount; holdout steps for
MCP, REST, JSON-RPC, Connect, memberships, integrations; HTTP/2
listener test and native gRPC; plan revision through the planner
(build order as built, new components `node-http-refusal`, HTTP/2
listener, choices implementers made) for the owner to review.
Written down, not fixed: token-holder sending wrong content type
with a small body can get a reset instead of 415 (all surfaces);
connect-node reads ~256 KiB past the limit on chunked bodies;
default isolation above read committed breaks waiting duplicates.

## Resume point, 2026-12-02 all surfaces mounted (latest)

Heads (local, as Claude, nothing pushed): node-http-refusal
`e949768`; jwt-tenant-auth `41116bc`; runner `9a72cda`;
graphql-surface `7112532`; rest-surface `c55bee4`; jsonrpc-surface
`1d8ca5f`; mcp-tools-surface `390400d`; connect-surface `165a944`;
service-surfaces-host `d78e85b` (all five surfaces mounted, 97
tests); graphql-input-json-schema `513e84c`; auth0-membership-stub
`ed9e9c0`; pg-tenant-guard `1bd9c39`.
Running: (1) Opus holdout writer: shared helper to call an operation
over any surface, un-skipping MCP/REST/JSON-RPC/Connect rows in the
cross-surface features; it leaves areas connect/, jsonrpc/, mcp/,
rest/, memberships/, integrations/ skipped for a second writer.
(2) Opus review of the consolidation pass and the host mount.
Next: apply review findings; second holdout writer for the six
area folders; report any holdout failure to the owner with case and
statement (act on my recommendation if I have one, per her 2 Dec
instruction, and show her afterwards); HTTP/2 listener test and
native gRPC; plan revision for her review.
Known and open: host tests exercise Connect only as Connect JSON and
MCP only on the 2026-07-28 revision; Connect answers 429
(resource_exhausted) over the body limit where the others answer 413.

## Resume point, 2026-12-02 holdout on all surfaces (latest)

Heads after the second tidy pass (local, as Claude, nothing pushed):
node-http-refusal `8927521`; jwt-tenant-auth `7d425b1`; runner
`aefb4cb`; rest-surface `1cdab8c`; jsonrpc-surface `0088655`;
connect-surface `c02c90c`; mcp-tools-surface `ca003d7`;
graphql-surface `9293504`; service-surfaces-host `981cb9d`;
graphql-input-json-schema `513e84c`; auth0-membership-stub `ed9e9c0`;
pg-tenant-guard `1bd9c39`.
Holdout (acceptance/, uncommitted; NOT_BUILT_AREAS now empty): last
full run 397 passed, 1 failed, 7 pending of 405, on pre-tidy copies.
The failure, `mcp/tool-per-operation.feature:67` (tool error must say
it is not allowed), was shown to the owner with its statement; I
judged the code wrong and had the message changed in jwt-tenant-auth
(`7d425b1`). Case and statement untouched.
Running: a Sonnet runner refreshing the copies and rerunning the
whole suite. Expected pending: 2 native-gRPC rows, 5 first-service.
Waiting on the owner: go-ahead to build media-wishlist-service on
the runtime (needed for integrations/first-service).
Next without her: HTTP/2 listener test with every surface, then
native gRPC; plan revision through the planner recording what was
built (new components node-http-refusal and the HTTP/2 listener;
build order; implementers' choices: /api prefix, batch cap 20, no
Connect compression, stub matches Auth0 user_id, Node >=22.18,
recursion refused in input schemas, null non-entity result is a
success).

## Resume point, 2026-12-02 revision six drafted (latest)

- Holdout on final packages: 398 passed, 0 failed, 7 pending of 405
  (2 native-gRPC rows, 5 first-service). acceptance/ uncommitted.
- HTTP/2 spike two done (`runtime-spikes/http2-all-surfaces`,
  uncommitted): workable with caveats. Put to the owner 2 Dec:
  option 1 leave native gRPC out of this build (my recommendation),
  option 2 build the second listener for own Docker only. NOT decided.
- Revision six is UNCOMMITTED in spec/solution-spec.yaml and
  review/presentation.yaml, for her review on the page
  (`&changes=uncommitted`): new component node-http-refusal and six
  connections; owns lines on jwt-tenant-auth and the runner; Node
  22.18; build order as built; notes shared-refusal-library,
  stub-matches-user-id, surfaces-as-built, idempotency-as-built,
  empty-result-not-found, links-loaded-in-full,
  first-service-not-built, refused-with-a-reset; http2-unspiked
  rewritten. No requirement file changed. Commit on her approval.
  Edit script: scratchpad rev6-edits.py.
- Waiting on the owner: gRPC option; go-ahead to build
  media-wishlist-service; review of revision six.
- Nothing is running.

## Resume point, 2026-12-02 HTTP/2 switch being built (latest)

- Owner decided 2 Dec: no second listener. One host setting picks
  the HTTP version of the single listener (HTTP/1.1 default, or h2c
  prior knowledge); one process speaks one version; run the service
  twice for both. Native gRPC comes with HTTP/2 mode.
- An implementer agent is building it in node-http-refusal,
  service-surfaces-host and connect-surface (comment only), from the
  two spike folders. When it reports: Opus review, fixes, then make
  the two pending native-gRPC holdout rows run (acceptance side,
  never by an implementer), then rewrite the http2-unspiked note and
  add the setting to the spec in revision six (still uncommitted).
- Still waiting on the owner: go-ahead for media-wishlist-service;
  review of revision six.

## Resume point, 2026-12-02 HTTP/2 second port being built (latest)

Supersedes the "HTTP/2 switch" section above (that build was stopped
before it changed anything).
- Owner decided 2 Dec: HTTP/2 from a second listener in the SAME
  process, own port setting, either or both ports; h2c prior
  knowledge, no shared port. On HTTP/2 a refusal ends ONLY its
  stream (the 1 Dec plan decision stands; my spike conclusion that
  the session must close was wrong: Node discards the data unbuffered
  and closing doesn't stop a reconnecting flooder).
- An implementer agent is building it (node-http-refusal,
  service-surfaces-host, connect-surface comment). When it reports:
  Opus review, fixes; make the two pending native-gRPC holdout rows
  run (acceptance side only); then fold into uncommitted revision
  six: the HTTP/2 port in the spec, http2-unspiked note rewritten,
  and requirements.auth.refused-before-body's "closes the
  connection" made HTTP/1.1-only (statement and cases, via the
  planner procedure, for her review).
- Still waiting on the owner: go-ahead for media-wishlist-service;
  review of revision six.

## Resume point, 2026-12-02 HTTP/2 built and reviewed (latest)

- Built, Opus-reviewed, fixed. Heads: node-http-refusal `c0154d6`
  (33 tests), graphql-surface `8e39562` (153), connect-surface
  `2fee55c` (58), service-surfaces-host `9591ad2` (127). Others
  unchanged. Host has `startService` with `http1Port`, `http2Port`,
  `listenHost`. Review probes: C:\agents\data\http2-review-probes.
- Left open, written in READMEs: a tokenless caller who never reads
  the refusal holds a stream (<=100 per session) until the call
  timeout; gRPC deadline not enforced; Node abort if stream.close()
  runs in the same tick as end() (unreachable, worth a Node bug
  report); Cloud Run HTTP/2-only mode and non-Node clients untested.
- Revision six (uncommitted) now includes the HTTP/2 decision: host
  and refusal owns lines, http2-unspiked note rewritten as a choice,
  refused-before-body.feature: one scenario retitled "over HTTP/1.1",
  one new HTTP/2 example. Edit scripts: scratchpad rev6-edits.py,
  rev6b-edits.py.
- An acceptance-side agent is making the native-gRPC rows and the
  new HTTP/2 case run, then a full holdout run.
- Still waiting on the owner: go-ahead for media-wishlist-service;
  review of revision six.

## Resume point, 2026-12-02 holdout with HTTP/2 (latest)

- Holdout: 401 passed, 0 failed, 5 pending of 406 (pending = the 5
  integrations/first-service scenarios). Native gRPC rows and the
  new HTTP/2 refusal case pass. The suite's test service now starts
  through the host's `startService` (both listeners). New
  `npm run refresh-packages` in acceptance/ (plain `npm install`
  does not refresh the file: copies). acceptance/ still uncommitted.
- Nothing is running. Waiting on the owner: review of revision six
  (uncommitted: spec, presentation, refused-before-body.feature),
  then commit it; go-ahead to build media-wishlist-service.

## Resume point, 2026-12-02 after the end() rework (latest)

- Heads now: node-http-refusal `9d0ac50`, graphql-surface `180e459`,
  connect-surface `2fee55c`, service-surfaces-host `9591ad2`. The
  wrapped res.end is gone (wantTrailers + stream finish with a
  localClose check + a second call after end() for HEAD).
- Review page: owner objected to being re-asked. Removed as settled:
  notes http2-unspiked, statements-as-problems,
  handler-ends-transaction, idempotency-as-built,
  refused-with-a-reset (outcomes written on her earlier answers).
  Five new notes remain. Phone link works through tailscale serve
  (glorbius.laperm-harmonic.ts.net, same token).
- Holdout rerun on these heads: see the line below.
  401 passed, 0 failed, 5 pending of 406 (first-service only). Nothing running.

## Resume point, 2026-12-02 revision six committed (latest)

- Owner reviewed revision six; committed locally (see git log).
  Applied from her answers: integration requirement REMOVED (feature
  file, 7 spec references, acceptance steps; suite is now 401
  scenarios, none pending); accepted notes stub-matches-user-id,
  surfaces-as-built, empty-result-not-found, shared-refusal-library
  (outcome written: condition is already the caller's; an ordered
  wrapper function offered, not built).
- Owner said: do NOT build media-wishlist-service yet.
- OPEN, asked 2 Dec: her answer on note links-loaded-in-full ("links
  are bare IDs on every surface; handler may return ID or object;
  runtime keeps only the ID") does not say what GraphQL does when a
  document selects more than a link's id. My recommendation: refuse
  such a document at registration / as bad input in development.
  Not applied until she answers; the note is still on the page.
- review/answers.yaml kept until she has seen the outcomes.

## Resume point, 2026-12-02 links decided, refusal generic in progress (latest)

- Revision six committed `06c49de`.
- Owner decided 2 Dec: GraphQL links are IDs only for now; expansion
  wanted soon after the first service (still a no-go for this build).
  Revision seven UNCOMMITTED: new requirement
  graphql.links-are-ids (feature file with draft cases), two owns
  lines on the runner, note links-loaded-in-full removed with
  outcome. Commit after she has looked.
- RUNNING: implementer making node-http-refusal generic (one ordered
  function taking the caller's check; settings idiom out; callers
  moved onto it). After it: Opus review, holdout rerun.
- QUEUED after that (touches the same packages): implement
  links-are-ids in graphql-command-runner / graphql-surface (handler
  may return ID or object for a link; document reading past a link's
  id refused at registration and as bad input), then acceptance
  steps for the new feature file.
- Do NOT build media-wishlist-service until the owner says.

## Resume point, 2026-12-02 refusal generic + links built and reviewed (latest)

- Heads (all clean, local, as Claude): node-http-refusal `78eb525`
  (56 tests; `admitRequest`, `isBodySizeLimit`, HTTP/2 types),
  graphql-command-runner `1a40440` (214; link-positions.ts,
  links as IDs, MAX_DOCUMENT_TOKENS 10000, too-deep = bad input),
  graphql-surface `306059c` (160), rest-surface `69a2d7a` (56),
  jsonrpc-surface `c65ac09` (46), mcp-tools-surface `234d656` (58),
  connect-surface `e7df215` (58), service-surfaces-host `317c8fb`
  (131). Both changes Opus-reviewed and fixed. Probes:
  C:\agents\data\admit-review-probes, links-review-probes.
- Known, left: response-shape.ts keeps its own link rule in one
  corner (non-entity declared error holding an entity, on a result
  that is itself an entity: sent as bare ID though the generated
  document selects it in full); predates the links work, pinned in
  the baseline, ~10 lines to change. Not yet put to the owner.
- RUNNING: acceptance-side agent writing steps for
  graphql/links-are-ids.feature and running the whole suite.
- Revision seven (links requirement) still UNCOMMITTED for the
  owner's look. Document token/depth bound is not in the plan yet.
- Do NOT build media-wishlist-service until the owner says.

## Resume point, 2026-12-02 full holdout green (latest)

- Holdout on the heads listed above: 412 scenarios, 412 passed, 0
  failed, 0 pending (includes 11 links-are-ids scenarios). An
  earlier full run was killed by the harness ("low on memory" is the
  harness's own message; Windows had 20 GB commit free) and is void.
- Nothing is running. acceptance/ uncommitted as agreed.
- Waiting on the owner: look at uncommitted revision seven (links
  requirement) so it can be committed; whether to fix the
  response-shape.ts corner (changes output on four surfaces);
  whether the document token/depth bound goes into the plan; the
  go-ahead for media-wishlist-service (she said not yet).

## Resume point, 2026-12-02 revision seven committed (latest)

- Revision seven committed `5d86b1e` (links-are-ids requirement; the
  document size/depth bound added to
  graphql.one-operation-per-document with a two-row outline).
- RUNNING: implementer putting response-shape.ts on the shared
  positionOf rule (owner approved the output change in that corner).
- THEN: acceptance-side agent: steps for the new outline "a document
  too big to check" (2 scenarios), refresh-packages, full run
  (expect 414).
- Owner's direction for after: not the wishlist yet. I recommended
  planning expansion next (lift the no-go via the planner); she has
  not answered that.
- review/answers.yaml trimmed to 43 entries (backup in scratchpad);
  7 entries with 2 Dec outcomes kept until she has read them.

## Resume point, 2026-12-02 runtime build complete as planned (latest)

- graphql-command-runner `3af2cd2` (response-shape.ts on the shared
  link rule; one output change in the agreed corner). Other heads as
  listed above.
- Holdout: 414 scenarios, 414 passed. Nothing running.
  acceptance/ uncommitted as agreed.
- Plan: revision seven committed `5d86b1e`. Nothing uncommitted in
  spec/ or review/presentation.yaml.
- Next is the owner's call: I recommended planning expansion (lift
  the no-go through the planner) before building
  media-wishlist-service; she has said not the wishlist yet and has
  not answered on expansion. Also hers: reading the code (start with
  the tenant guard, the token check, node-http-refusal/src/admit.ts);
  a Node bug report for the http2 same-tick abort.

## Resume point, 2026-12-02 pushed and cleaned

- Owner asked: commit and push what there is, clean up, no npm
  publish. Done: acceptance/ and this file committed and the solution
  repo pushed to its private GitHub remote. Removed: finished review
  probe folders in C:\agents\data (kept http2-review-probes),
  acceptance/.pgdata and reports, temp files.
- NOT pushed: the twelve runtime packages have no git remote. Asked
  the owner whether to create private GitHub repos for them.
  runtime-spikes is not a git repo.
- Node crash: still aborts on 26.14.0. Reproduction posted, at the
  owner's request, as a comment on nodejs/node#41458 (closed as
  stale; same assertion).

## Resume point, 2026-12-02 packages public, spikes gone

- The owner made the twelve runtime packages public on GitHub, one
  repo each under `clarabstract`, MIT licensed, all on `main`, all
  pushed.
- Nothing is on npm and every `package.json` is still `private`. The
  packages depend on each other by local folder path.
- Pointers to local folders (the ideas vault, this plan, the spikes)
  were removed from the packages' READMEs and one source comment.
  They remain in the public git history; the owner was told and has
  not asked for a rewrite.
- `C:\agents\packages\runtime-spikes` is deleted, at the owner's
  request. The two HTTP/2 write-ups were copied whole into
  `SPIKES.md` first. STATUS.md and older sections here still name
  paths in it.
- Node crash (nodejs/node#41458): reopening failed, since only the
  issue's author or a maintainer can. Three one-time cloud runs
  check back and report, posting nothing: 2026-12-16, 2027-02-02
  and 2027-06-02, at https://claude.ai/code/routines. If nobody has
  answered, the run drafts a new issue for the owner to file.
- Still waiting on the owner: whether to plan link expansion next,
  and when to build media-wishlist-service (not yet).

## Resume point, 2026-12-03 media-wishlist-service built, unreviewed

The owner said (2 Dec evening) to build the wishlist service
"optimistically" overnight on likely answers, so the earlier "do not build
media-wishlist-service until the owner says" is lifted. What she has NOT
done: reviewed or approved the plan revision.

- Plan, `C:\agents\solutions\media-wishlist`: four findings written
  (built on the runtime; sign-in and service credentials; MCP and Connect
  only on HTTP/1.1; generated Connect contract replaces the 9 Nov baseline)
  and a planner revision made in place, UNCOMMITTED and unapproved, findings
  still present. Review page needs the review server started again (it was
  reaped for memory): `node review-server.mjs C:\agents\solutions\media-wishlist
  --port 8788 ...`, tailnet port 8443 is already proxied to 8788. One note
  is hers to overrule: GraphQL, REST and JSON-RPC switched off. Most worth
  checking: the reworded `access.separate-roles` (rated high).
- Service, `C:\agents\packages\media-wishlist-service`: built by an
  implementer that never saw a case; 90 tests passing (builder's report,
  not re-run by me); Opus code review found no isolation or access defect;
  its findings fixed. Eight commits ahead of `origin/main`, NOT pushed (the
  repo's origin is `clarabstract/media-wishlist-service`, which may not
  exist). `OPEN-QUESTIONS.md` in the package lists the choices the spec left
  open (empty `statuses` = nothing, titles at most 500 characters, page
  50/100, markItemObtained needs an idempotency key to retry).
- New Connect contract: `contract/media_wishlist.proto`. The owner updates
  the script's caller from it. The two old error behaviours still hold.
- Not done: the runtime's pending first-service holdout cases (my command
  searching `acceptance/` was blocked by the classifier; wiring them means
  seeing case text, so it is the owner's call); real Auth0 (scopes
  `media-wishlist:read` and `:write` must be granted to both clients); any
  deployment; the skill (no spec yet); the stale `pending`/`failed` statuses
  in three older requirement files (separate planner change).
- Spec-stage note: the `AddItem` comment in the proto says the existing item
  "comes back", but on Connect it comes back as a `failed_precondition`
  with a `TitleTaken` detail.
- A test of the paging fix hangs rather than fails if the cursor condition
  is broken.

## Resume point, 2026-12-03 wishlist plan revision approved

The owner reviewed and approved the media-wishlist plan revision; it is
committed and pushed (`clarabstract/media-wishlist`, 8c39acd). The four
findings are gone. What changed against the section above:

- `requirements.fetch.by-status` is removed; `manage.list` now covers the
  script reading the combined list. The built service's optional status
  filter is an extra the plan doesn't need; its `spec/schema.graphql` still
  cites the removed requirement (lines ~72 and ~27): fix when the service
  spec is next revisited. Three older requirement files still use the dead
  statuses `pending`/`failed` (separate planner change).
- New constraint `auth0-checked-first`: a real Auth0 tenant check comes
  first (sign-in from claude.ai and Claude Code, then the script credential,
  then household and role in tokens; confirm the token limit and lifetime).
- A status diagram was added to the review page. The owner said new to
  obtained is rare; the arrow is labelled so.
- Her cases for `access.separate-roles` are marked reviewed again.
- Open: the stale "its cases need your review" attention text on that
  requirement in `review/presentation.yaml`; the owner's decision on
  pushing `media-wishlist-service`; first-service holdout cases (hers to
  allow); hosting; the skill (no spec yet); Auth0 setup.
- Skill (`clarabstract/solution-planner`, branch `review-page`), pushed:
  using a proposed answer fills the answer box; map renderer fixes (crash on
  opposite arrows, `both: true` arrows, `kind: states` maps and legend);
  the planner now draws a state diagram for constrained lifecycles.
  The skill folder under `~/.claude/skills` is a junction to
  `C:\agents\skills\solution-planner`: start the review server and its
  wake command with the real `C:\agents\skills` path, or the wake script
  exits silently. Start the review server with
  `--wake-command "node C:\agents\skills\solution-planner\scripts\wake-claude-code.mjs"`
  and `--allow-host glorbius.laperm-harmonic.ts.net`, port 8788; tailnet
  port 8443 proxies it.

## Resume point, 2026-12-03 deployment setup finding written

The owner wants Auth0 setup automated generically (a new public package,
OpenTofu, local state under `C:\agents\data\<name>\`, one apply for Auth0,
Cloud Run and Neon, a manifest generated from the service). A finding is in
`findings/deployment-setup-package.md`: the framework-runtime plan is
UNUSABLE until the solution-planner revises it (new session; restart there and
run `/remote-control`). Decisions still hers: custom domain or `run.app`
(fixed into each Auth0 API), a max-instance cap (now only a cost cap),
whether Neon's beta provider is acceptable, the package name
(`service-deployment-setup` suggested). She is setting up Google Cloud.

- Pooler result: `pg-tenant-guard`'s database tests were run through a Neon
  `-pooler` endpoint (97 tests; 84 pass; the 13 failures are the
  `findWallGaps` tests, which can't run on Neon because its admin role can't
  set `app.*` role defaults). The guard works through the transaction-mode
  pooler for handlers; the startup wall-gap check and migrations should use
  the direct connection. The guard README's "Connection poolers" section and
  one test assertion were updated (`e151134`). The plan's "no pooler" line
  (`spec/solution-spec.yaml:420-421`) is the planner's to relax.
- The tests have an external-database mode (`GUARD_TEST_ADMIN_URL` direct,
  `GUARD_TEST_APP_URL` pooled); see that package's README.
- Auth0: tenant created by the owner (name kept out of repos);
  `media-wishlist-service/AUTH0-SETUP.md` and `scripts/check-auth0.mjs` are
  the checklist and checker; `jwt-tenant-auth` now allows 300 s of clock
  drift on the 24 h expiry cap. Auth0's default 24 h lifetime works.
- Hosting is decided in her vault (`ideas/framework/how-it-works/deployment.md`
  and `storage.md`): Cloud Run scale to zero, Neon, Sablier at home.
- `media-wishlist-service` is pushed and public. Commits go to `main` only.

## Resume point, 2026-12-03 deployment setup revision drafted (latest)

Cleanup the owner asked for is done: the scheduled task "Resume
framework-runtime orchestration" is deleted, and so is
`~/.config/neon/credentials.json` (only `anonymous_id` is left there).
The owner deletes the Neon `pooler-test` project herself.

The owner answered the finding's four decisions (3 Dec): run.app by
default with an optional custom domain per service; stay on the free
tiers "whatever that takes"; Neon's beta provider is fine; the package
is `service-deployment-setup`.

The planner revision is written IN PLACE, UNCOMMITTED and unapproved
(`git diff` plus the new `spec/requirements/deploy/`). The finding stays
until she approves. Review page: port 8787, `?changes=uncommitted`
(server still runs from the frozen skill copy `live-skill-3`, wake
command forks an old session; questions may get a weak answer).

- New component `service-deployment-setup` (script) and external
  `google-cloud`; five new connections; constraints `hosting`,
  `setup-with-opentofu`, `setup-is-public`; no-go `home-server-setup`;
  `problem`, `stakes`, `build-order` extended.
- New requirements `deploy.one-run-from-code`, `.audience-is-address`,
  `.only-intended-callers` (high), `.no-credential-kept` (high),
  `.stays-free`. Their cases are drafts; the two high ones need her review.
- Pooler relaxed: `postgres.relied-on-for` now allows a transaction-mode
  pooler for handlers, direct connection for migrations and the startup
  wall check. Knock-on: `service-surfaces-host` gains two owns lines (the
  wall check on its own direct connection; describing a service without
  starting it) and three requirements. That is a change to built code.
- Free tier: the plan's mechanism is a Cloud Run spend cap ($1 list
  price, chosen by the owner 3 Dec 12:02, all services in one project), concurrency 1, max 3 instances,
  1 vCPU / 512 MiB, Neon 0.25 CU, newest image only, one secret per
  service; two services per Auth0 Free tenant. Sources are in the notes
  `free-by-spend-cap` and `free-not-guaranteed` in
  `review/presentation.yaml`.
- Hers to decide: `free-not-guaranteed` (accept a possible cents-sized
  bill after a flood, or not); the other choices are overrulable notes.
- The renderer warns: 25 of 121 items high (aim one in seven). Not checked
  what it was before this revision.
- Don't build `service-deployment-setup` yet. On approval: commit, delete
  the finding, remove settled notes, mark the deploy high cases reviewed.

### Update, 2026-12-04 04:20 UTC: her review applied, still uncommitted

She accepted every note in this revision, answered `free-not-guaranteed`
"try it and see", and marked the cases of both high deploy requirements
reviewed. One overrule, applied: `memberships.fixed-household` now gives
the household to tokens for the service the stub is installed for (not
"the first service"), and the stub's purpose says the same; its cases
need her review again because the statement changed. Outcomes are
written in `review/answers.yaml`. Waiting for her go-ahead to commit;
on commit, delete the finding and remove the settled notes.

## Resume point, 2026-12-04 deployment setup revision approved and committed (latest)

She approved the revision (3 Dec, 8:16 PM Pacific), including the reworded
`memberships.fixed-household`. Committed locally, not pushed. The seven
settled notes of this revision are removed from `review/presentation.yaml`;
`image-not-built` (left-out) stays. Older accepted notes from earlier
revisions were left as they were.

- `findings/deployment-setup-package.md` is NOT yet deleted: the deletion
  was blocked by the permission classifier (the file is git-ignored, so
  deleting it can't be undone). Until it's gone, AGENTS.md says the plan
  isn't usable. Delete it once she confirms.
- Next, when she says so: the host changes (direct connection for the
  startup wall check; describing a service), then build
  `service-deployment-setup` as a public MIT package. Not started.
- Components whose own specs may now be out of date:
  `service-surfaces-host` (two new owns lines, three requirements),
  `auth0-membership-stub` (purpose and requirement reworded), and
  media-wishlist-service's deployment notes (`README.md:120` "As a
  superuser" needs a Neon variant; `AUTH0-SETUP.md` and
  `scripts/check-auth0.mjs` move into the setup).

## Resume point, 2026-12-04 05:25 UTC: PAUSED (latest)

The owner paused all runtime implementation until the project
orchestration skill is finished. Nothing is running except the review
server on 8787 (now on the current skill code, started detached; its logs
are `review/server.log*`, untracked and not ignored: don't commit them).

Done since the section above: findings/deployment-setup-package.md
deleted; b7999a3 pushed; solution-planner `eb3d55d` (stamp-ticks)
pushed, and every cases-reviewed tick here is stamped and current.

In flight, all uncommitted, leave as is until she resumes:
- Finding `findings/wall-check-runs-inside-the-runner.md` (from the
  host's implementer, who wrote no code): the startup wall check runs
  inside graphql-command-runner on the handlers' pool, so the host
  can't move it alone.
- A planner revision answering it, unapproved: in `spec/solution-spec.yaml`
  the runner gains "running the startup wall check on a connection its
  caller names, else on its own pool" and "the scope names a service's
  operations need", three more requirements, and two more uses on
  `host-runs-operations`; note `wall-check-in-runner` (high) in
  `review/presentation.yaml`. Waiting for her approve or overrule.
- Holdout baseline (before any change): 409 passed, 0 failed, 37
  undefined (32 deploy, no steps yet; 5 memberships.fixed-household,
  whose step texts changed with the reword: update those steps).

Next on resume: get the revision approved, then build runner + host
changes (implementer, Opus review, package tests, holdout), then
service-deployment-setup. OpenTofu isn't installed on this PC; the
package needs it (and `tofu test` with mock providers) to be built and
tested without a real apply.

## Resume point, 2026-12-10 runner revision committed (latest)

Supersedes the paused section above. The owner lifted the pause on 9 Dec
for moving this plan to the current skills and then resuming.

- The runner revision is committed, not pushed. The security specialist
  decided it (`review/provenance.yaml`), and the owner told us to record
  that on 10 Dec. The runner, the host and the deployment setup each
  gained owns lines for its conditions.
- Left for the runner's contract: a named connection that is undefined or
  times out also stops startup, with no retry on the pool; and what
  describing a service returns can't run an operation.
- The specialist saw no package code and didn't check whether the wall
  check can pass wrongly through a transaction-mode pooler.
- Knock-on: every service needs a new direct-connection setting,
  media-wishlist-service included.
- Every item is rated in `review/attention.json`. Review for the owner:
  six. For security: service-deployment-setup.
- Next: the slices, then a contract for each package, then the builds.

## Resume point, 2026-12-10 security second pass applied (latest)

Supersedes the section above where they differ. The security specialist,
who decides alone, approved all six items and the runner question, with
conditions; nothing came back to the owner. The decisions are in
`review/provenance.yaml`.

- The conditions are in
  `C:\agents\data\review-bundles\framework-runtime-security-2\findings.md`.
  Keep that file: it's the only full copy, and most conditions (D1, D2,
  D4 to D7, H1 to H5, A1 to A6, S3, C2 to C4, O1 to O3, R1 to R4) go in
  the packages' contracts rather than the plan. Hand each contract
  writer the ones for its package; the file has no test cases in it.
- Knock-on of R3: a login with Postgres's default `TEMPORARY` right will
  be refused at startup, so every existing database, the test fixtures
  included, needs that right revoked.
- R3 overlaps the guard's existing refusal of work that leaves a
  temporary table behind. The specialist doesn't mention that refusal.
- Open: whether Auth0's free plan includes every control in A1 to A6,
  and a test on two Neon branches for the same-database proof (R2). If a
  control is missing, the build raises a finding.
- The cases of `deploy.no-credential-kept` changed with its statement and
  nobody has reviewed the new ones.
