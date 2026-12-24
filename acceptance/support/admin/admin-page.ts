// The admin page as a person has it: the scenario's own service at its public https address, in a fresh browser
// that has never been there, with the issuer it signs in at. Only the transport is stood in for (browser.ts).
import http from 'node:http';
import assert from 'node:assert/strict';
import type { BrowserContext, Locator, Page } from 'playwright';
import { advanceMonotonicClock } from '../clock.ts';
import { countedFetch } from '../issuer.ts';
import { HTTPS_ISSUER, type FrameworkWorld } from '../world.ts';
import { serveSite, sharedBrowser, strayRequests, type Site } from './browser.ts';
import { issuerPages, type IssuerPages } from './issuer-pages.ts';

/** One call the page made to the service's GraphQL endpoint, as it was on the wire. */
export interface PageCall {
  operation: string;
  variables: Record<string, any>;
}

/** What becomes of the next answers to an operation: the service still gets the call and runs it. */
export interface LostAnswers {
  operation: string;
  /** `held`: the connection stays open and silent. `dropped`: it breaks. */
  how: 'held' | 'dropped';
  times: number;
}

export interface AdminPage {
  context: BrowserContext;
  page: Page;
  issuer: IssuerPages;
  origin: string;
  calls: PageCall[];
  lose: LostAnswers | undefined;
  /** What the page wrote to the console, and each dialog it opened. */
  console: string[];
  dialogs: string[];
  /** Every address any tab asked for. */
  requested: string[];
  /** The operation each document ID stands for, from every description the service gave the page. */
  documents: Map<string, string>;
  /** The bodies sent to GraphQL that name no document of a description. A scenario with one fails (steps/admin/known-calls.steps.ts). */
  unknownCalls: string[];
}

/** The local issuer under its https name, which the page can sign in at in every mode. */
async function trustHttpsIssuer(world: FrameworkWorld): Promise<void> {
  if (world.plan.trustedIssuers) return;
  const local = await world.issuer();
  const keysUrl = `${HTTPS_ISSUER}.well-known/jwks.json`;
  world.plan.trustedIssuers = [{ issuer: HTTPS_ISSUER, keysUrl, claims: local.trustedIssuer.claims }];
  world.plan.tokenFetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return countedFetch(url === keysUrl ? local.keysUrl : input, init);
  };
}

/** The call a request makes: its document's ID, looked up in the descriptions the service gave the page. */
function readCall(admin: AdminPage, body: string): PageCall {
  let sent: any;
  try {
    sent = JSON.parse(body);
  } catch {
    sent = {};
  }
  const operation = admin.documents.get(sent.extensions?.persistedQuery?.sha256Hash);
  if (operation === undefined) admin.unknownCalls.push(body);
  return { operation: operation ?? '', variables: sent.variables ?? {} };
}

/** Passes each request on to the service's own port and its answer back, noting the page's calls. */
function serviceSite(admin: AdminPage, port: () => number): Site {
  return async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    let call: PageCall | undefined;
    if (req.method === 'POST' && req.url === '/graphql') {
      call = readCall(admin, body.toString());
      admin.calls.push(call);
    }
    const onward = http.request({ host: '127.0.0.1', port: port(), method: req.method, path: req.url, headers: req.headers }, (answer) => {
      const lose = admin.lose;
      if (call && lose && lose.operation === call.operation && lose.times > 0) {
        lose.times--;
        // The service has run the call and answered: only the way back is lost.
        answer.resume();
        answer.on('end', () => void (lose.how === 'dropped' && res.destroy()));
        return;
      }
      if (req.url!.split('?')[0] === '/admin/description.json' && answer.statusCode === 200) {
        const parts: Buffer[] = [];
        answer.on('data', (part: Buffer) => void parts.push(part));
        answer.on('end', () => {
          for (const o of JSON.parse(Buffer.concat(parts).toString()).operations) admin.documents.set(o.documentId, o.name);
          res.writeHead(answer.statusCode!, answer.headers).end(Buffer.concat(parts));
        });
        return;
      }
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res);
    });
    onward.on('error', () => res.destroy());
    onward.end(body);
  };
}

/** The scenario's browser, with nothing opened in it yet. Starts the service. */
export async function adminPage(world: FrameworkWorld): Promise<AdminPage> {
  if (world.data.admin) return world.data.admin;
  await trustHttpsIssuer(world);
  // One process sends at most 64 MiB of page files in each 10 minutes, and this one runs every scenario's service.
  advanceMonotonicClock(10 * 60_000);
  const browser = await sharedBrowser();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: 'en-CA', timezoneId: 'America/Vancouver', viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(10_000);
  const issuer = issuerPages(world);
  if (world.data.person) issuer.person = world.data.person;
  const origin = new URL(world.plan.publicBaseUrl).origin;
  const admin: AdminPage = { context, page: await context.newPage(), issuer, origin, calls: [], lose: undefined, console: [], dialogs: [], requested: [], documents: new Map(), unknownCalls: [] };
  world.data.admin = admin;
  strayRequests.length = 0;
  // Asked for each time, so that a service started again in the scenario is the one that answers.
  const undo = [serveSite(HTTPS_ISSUER, issuer.site), serveSite(origin, serviceSite(admin, () => world.data.servicePort))];
  world.cleanups.push(async () => {
    await context.close();
    for (const f of undo) f();
  });
  context.on('console', (m) => void admin.console.push(m.text()));
  context.on('request', (r) => void admin.requested.push(r.url()));
  context.on('dialog', (d) => {
    admin.dialogs.push(`${d.type()}: ${d.message()}`);
    void d.accept();
  });
  world.data.servicePort = (await world.service()).port;
  return admin;
}

/** Opens an address of the page in the scenario's tab, and signs in at the issuer when that is asked for. */
export async function signIn(world: FrameworkWorld, path = '/admin/'): Promise<Page> {
  const admin = await adminPage(world);
  const { page } = admin;
  await page.goto(admin.origin + path, { waitUntil: 'commit' });
  await finishSignIn(page);
  return page;
}

const signedIn = (page: Page) => page.getByRole('button', { name: 'Sign out', exact: true });
export const signInButton = (page: Page) => page.getByRole('button', { name: 'Sign in', exact: true });
export const issuerButton = (page: Page) => page.getByRole('button', { name: 'Continue', exact: true });

/** From wherever the page has the person sign in, through the issuer, to being signed in on the page. */
export async function finishSignIn(page: Page): Promise<void> {
  await signedIn(page).or(signInButton(page)).or(issuerButton(page)).first().waitFor();
  if (await signInButton(page).isVisible()) {
    await signInButton(page).click();
    await signedIn(page).or(issuerButton(page)).first().waitFor();
  }
  if (await issuerButton(page).isVisible()) await issuerButton(page).click();
  await signedIn(page).waitFor();
}

/** What the page shows of the screen a person is on, as text. */
export const screen = (page: Page): Locator => page.getByRole('main');

export const callsTo = (admin: AdminPage, operation: string): PageCall[] => admin.calls.filter((c) => c.operation === operation);

/** Waits until `check` stops throwing, for what the page or the database gets to a moment later. */
export async function eventually(check: () => Promise<void> | void, ms = 5_000): Promise<void> {
  const end = performance.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (performance.now() > end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

/** Waits until the browser has asked for nothing new for half a second, before a check that something did not happen. */
export async function settled(admin: AdminPage): Promise<void> {
  const asked = () => admin.calls.length + admin.requested.length;
  let before = asked();
  let since = performance.now();
  while (performance.now() - since < 500) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (asked() === before) continue;
    before = asked();
    since = performance.now();
  }
}

/** What the browser asked of hosts no scenario serves; none of it left the machine. */
export function assertNothingLeftTheMachine(): void {
  assert.deepEqual(strayRequests, [], 'the browser asked for hosts no scenario serves');
}
