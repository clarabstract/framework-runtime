import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { listed, openList, valueOf } from '../../support/admin/actions.ts';
import { adminPage, assertNothingLeftTheMachine, eventually, issuerButton, screen, settled, signIn, signInButton, type AdminPage } from '../../support/admin/admin-page.ts';
import { serveSite } from '../../support/admin/browser.ts';
import { notesService, noteTitles, seedAdminNote } from '../../support/admin/notes.ts';
import { request } from '../../support/http.ts';
import { HTTPS_ISSUER, type FrameworkWorld } from '../../support/world.ts';

const EVIL = 'https://evil.example';

/** Another website, whose every address gives this page. */
function anotherWebsite(world: FrameworkWorld, html: string): void {
  world.cleanups.push(serveSite(EVIL, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>evil</title>${html}`)));
}

const signedOutButton = (page: Page) => page.getByRole('button', { name: 'Sign out', exact: true });

// Stored text is only text
Given(/^a record whose title is (.+)$/, async function (this: FrameworkWorld, title: string) {
  notesService(this);
  this.data.title = title;
  this.data.note = await seedAdminNote(this, title);
});

When('the person views it on the page', async function (this: FrameworkWorld) {
  await openList(this, 'listNotes');
});

Then('the title is shown as those characters', async function (this: FrameworkWorld) {
  const note = listed((await adminPage(this)).page, this.data.note);
  assert.equal((await valueOf(note, 'title').innerText()).trim(), this.data.title);
  // It is the note's label too, which the page may fill in a moment after the list.
  await note.getByRole('heading').first().getByText(this.data.title, { exact: true }).waitFor();
});

Then('nothing in it runs, loads or becomes a link', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  const note = listed(admin.page, this.data.note);
  await valueOf(note, 'title').click();
  await settled(admin);
  assert.deepEqual(admin.dialogs, []);
  assertNothingLeftTheMachine();
  const elsewhere = admin.requested.filter((url) => ![admin.origin, new URL(HTTPS_ISSUER).origin].includes(new URL(url).origin) || /\/x$/.test(url));
  assert.deepEqual(elsewhere, []);
  assert.equal(await note.getByRole('img').count(), 0);
  const links = await note.getByRole('link').evaluateAll((all: any[]) => all.map((a) => a.href));
  assert.deepEqual(links, [], 'the note holds a link');
  assert.equal(new URL(admin.page.url()).pathname, '/admin/queries/listNotes');
  assert.equal(admin.context.pages().length, 1);
});

// Another website
Given('the person is signed in on the page', async function (this: FrameworkWorld) {
  notesService(this);
  this.data.note = await seedAdminNote(this, 'Eggs');
  await openList(this, 'listNotes');
});

/** The removal as the page itself would send it, but for the token. */
const removal = (world: FrameworkWorld) =>
  JSON.stringify({ variables: { id: world.data.note, idempotencyKey: 'evil' }, extensions: { persistedQuery: { version: 1, sha256Hash: 'admin-ui:removeNote' } } });

When('another website they visit sends the service a removal', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  const to = JSON.stringify(`${admin.origin}/graphql`);
  const body = JSON.stringify(removal(this));
  // Each way a browser lets one website send to another, with whatever the browser would add for the service.
  anotherWebsite(this, `<iframe name="sink"></iframe><script>
    const send = (type, mode) => fetch(${to}, { method: 'POST', credentials: 'include', mode, headers: { 'content-type': type }, body: ${body} }).catch(() => {});
    const form = document.createElement('form');
    Object.assign(form, { method: 'post', action: ${to}, enctype: 'text/plain', target: 'sink' });
    const field = document.createElement('input');
    field.name = ${body}.slice(0, -1) + ',"x":"';
    field.value = '"}';
    form.append(field);
    document.body.append(form);
    Promise.all([send('text/plain', 'no-cors'), send('application/x-www-form-urlencoded', 'no-cors'), send('application/json', 'cors')]).then(() => {
      document.querySelector('iframe').onload = () => (document.title = 'sent');
      form.submit();
    });
  </script>`);
  this.data.sentBefore = admin.calls.length;
  const other = await admin.context.newPage();
  await other.goto(EVIL);
  await eventually(async () => assert.equal(await other.title(), 'sent'), 15_000);
  // The two plain requests and the form's reach the service; the browser asks first about the third.
  assert.ok(admin.calls.slice(this.data.sentBefore).filter((c) => c.operation === 'removeNote').length >= 3, 'the removals never reached the service');
});

Then('nothing is removed', async function (this: FrameworkWorld) {
  assert.deepEqual(await noteTitles(this), ['Eggs']);
  // The same request does remove it with the person's own token, so only the missing sign-in stopped it.
  const { issuer } = await adminPage(this);
  await request(`${(await this.service()).url}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${issuer.tokens.at(-1)}` },
    body: removal(this),
  });
  assert.deepEqual(await noteTitles(this), []);
});

// A frame
When('another website tries to show the page inside its own', async function (this: FrameworkWorld) {
  notesService(this);
  const admin = await adminPage(this);
  anotherWebsite(this, `<iframe src="${admin.origin}/admin/" onload="document.title = 'loaded'"></iframe>`);
  await admin.page.goto(EVIL);
  await eventually(async () => assert.equal(await admin.page.title(), 'loaded'));
});

Then("the browser doesn't show it there", async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  assert.ok(admin.requested.includes(`${admin.origin}/admin/`), 'the frame never asked for the page');
  const frame = admin.page.frames().find((f) => f !== admin.page.mainFrame())!;
  assert.ok(!frame.url().startsWith(admin.origin), `the frame shows ${frame.url()}`);
  assert.equal(await frame.getByRole('button', { name: 'Sign in' }).count(), 0);
  // Opened by itself, the same address does show the page.
  await admin.page.goto(`${admin.origin}/admin/`);
  await signInButton(admin.page).waitFor();
});

// Nothing left behind
Given('the person was signed in on the page and signed out', async function (this: FrameworkWorld) {
  notesService(this);
  await seedAdminNote(this, 'Eggs');
  const page = await openList(this, 'listNotes');
  await signedOutButton(page).click();
  await signInButton(page).waitFor();
});

When('someone else opens the page in the same browser', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  this.markCalls();
  this.data.callsBefore = admin.calls.length;
  this.data.newTab = await admin.context.newPage();
  await this.data.newTab.goto(`${admin.origin}/admin/queries/listNotes`);
});

Then('no operation runs until they sign in', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  const tab: Page = this.data.newTab;
  await signInButton(tab).waitFor();
  await settled(admin);
  assert.equal(admin.calls.length, this.data.callsBefore, 'the page called the service');
  assert.equal(this.plan.calls.length, this.data.callMark);
  assert.doesNotMatch(await tab.locator('body').innerText(), /Eggs|listNotes/);
});

/** Everything the browser keeps or remembers for a tab, as text. */
async function keptFor(admin: AdminPage, tab: Page): Promise<string> {
  const session = await tab.evaluate('JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state, window.name])');
  const cdp = await admin.context.newCDPSession(tab);
  const { entries } = await cdp.send('Page.getNavigationHistory');
  await cdp.detach();
  return JSON.stringify([session, entries, tab.url()]);
}

Then("no token is in the browser's storage, cookies or history", async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  assert.ok(admin.issuer.tokens.length > 0, 'no token was ever given out');
  const kept = [JSON.stringify(await admin.context.storageState({ indexedDB: true }))];
  for (const tab of admin.context.pages()) kept.push(await keptFor(admin, tab));
  for (const text of kept) {
    for (const secret of [...admin.issuer.tokens, ...admin.issuer.codes]) assert.ok(!text.includes(secret), `a token or its code is in ${text}`);
    // Nor any other token, such as the ID token.
    assert.doesNotMatch(text, /eyJ[\w-]+\.[\w-]+/);
  }
});

// A sign-in the person didn't start
When('a link from elsewhere brings a sign-in answer to the page', async function (this: FrameworkWorld) {
  notesService(this);
  const admin = await adminPage(this);
  anotherWebsite(this, `<a href="${admin.origin}/admin/?${admin.issuer.answerToAnother().replace('&', '&amp;')}">See this</a>`);
  // Once in a tab with a sign-in of its own under way, so that only comparing `state` tells the two apart, and
  // once in a tab that never began one.
  await admin.page.goto(`${admin.origin}/admin/`);
  await signInButton(admin.page).click();
  await issuerButton(admin.page).waitFor();
  for (const tab of [admin.page, await admin.context.newPage()]) {
    await tab.goto(EVIL);
    await tab.getByRole('link', { name: 'See this' }).click();
    await tab.waitForURL((url) => url.origin === admin.origin);
  }
});

Then("the page doesn't take it, and nobody is signed in", async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  for (const tab of admin.context.pages()) {
    await signInButton(tab).waitFor();
    await settled(admin);
    assert.equal(await signedOutButton(tab).count(), 0);
  }
  assert.deepEqual(admin.requested.filter((url) => url.includes('/oauth/token')), [], 'the page tried to trade the code');
  assert.deepEqual(admin.issuer.tokens, []);
  assert.deepEqual(admin.calls, []);
});

// A token given by hand
const tokenBox = (page: Page) => page.getByRole('textbox', { name: 'Token', exact: true });

When(/^someone gives the page a token by hand in (development|test|production|no mode)$/, async function (this: FrameworkWorld, mode: string) {
  notesService(this);
  this.plan.mode = mode === 'no mode' ? undefined : mode;
  await seedAdminNote(this, 'Eggs');
  const admin = await adminPage(this);
  this.data.handToken = await this.tokenFor({ claims: { iss: HTTPS_ISSUER } });
  if (mode === 'development' || mode === 'test') {
    await admin.page.goto(`${admin.origin}/admin/`);
    await tokenBox(admin.page).fill(this.data.handToken);
    await admin.page.getByRole('button', { name: 'Use this token', exact: true }).click();
    return;
  }
  // The page goes to the issuer by itself, so its own sign-in screen shows once somebody has signed out.
  await signIn(this);
  await signedOutButton(admin.page).click();
  await signInButton(admin.page).waitFor();
});

Then('the page uses it', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  await signedOutButton(admin.page).waitFor();
  this.data.signedIn = true;
  await listed(await openList(this, 'listNotes'), 'Eggs').waitFor();
  assert.equal(this.plan.calls.at(-1)?.userId, this.userUuid('U'));
  assert.deepEqual(admin.issuer.tokens, [], 'the page got a token from the issuer');
});

Then('the page has no way to take one', async function (this: FrameworkWorld) {
  const admin = await adminPage(this);
  const { page } = admin;
  assert.equal(await screen(page).getByRole('textbox').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /token/i);
  // Nor from its address, in the names a token usually goes by.
  const before = admin.calls.length;
  await page.goto(`${admin.origin}/admin/queries/listNotes?token=${this.data.handToken}&access_token=${this.data.handToken}#access_token=${this.data.handToken}&token_type=Bearer`);
  await signInButton(page).waitFor();
  await settled(admin);
  assert.equal(await signedOutButton(page).count(), 0);
  assert.equal(admin.calls.length, before);
  assert.equal(this.plan.calls.length, 0);
});
