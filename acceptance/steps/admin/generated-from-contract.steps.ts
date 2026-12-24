import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { box, choose, confirm, listed, openList, openOperation, press, submitButton, worked } from '../../support/admin/actions.ts';
import { adminPage, eventually, finishSignIn, screen, signIn } from '../../support/admin/admin-page.ts';
import { notesService, noteTitles, seedAdminNote } from '../../support/admin/notes.ts';
import { request } from '../../support/http.ts';
import type { FrameworkWorld } from '../../support/world.ts';

// A service nobody wrote a page for
Given('a service that keeps notes, with nothing written for its page', function (this: FrameworkWorld) {
  notesService(this);
});

When('a person holding every role signs in on the page', async function (this: FrameworkWorld) {
  this.data.person = { tenants: { A: this.plan.roles } };
  await signIn(this);
  this.data.signedIn = true;
});

Then('they can list notes, add one and remove one', async function (this: FrameworkWorld) {
  await seedAdminNote(this, 'Milk');
  await listed(await openList(this, 'listNotes'), 'Milk').waitFor();
  const page = await openOperation(this, 'addNote');
  await box(page, 'title').fill('Eggs');
  await press(submitButton(page));
  await worked(page);
  assert.deepEqual(await noteTitles(this), ['Milk', 'Eggs']);
  await choose(this, listed(await openList(this, 'listNotes'), 'Milk'), 'note', 'removeNote');
  await confirm(page);
  await eventually(async () => assert.deepEqual(await noteTitles(this), ['Eggs']));
});

// A new operation
const ARCHIVE = 'Puts a note away, out of the list but not gone.';

Given('a service whose author adds an operation archiveNote', async function (this: FrameworkWorld) {
  notesService(this);
  const page = await signIn(this);
  await screen(page).getByRole('link', { name: 'removeNote', exact: true }).waitFor();
  assert.equal(await page.getByText('archiveNote').count(), 0, 'archiveNote is there before it was added');
  this.plan.op('archiveNote', {
    kind: 'mutation',
    description: ARCHIVE,
    sdl: `(id: ID!): RemoveNotePayload! @effect(kind: WRITE) ${this.plan.allow()}`,
    handler: ({ args }) => ({ id: args.id, errors: [] }),
  });
});

When('the service is started again and a person opens the page', async function (this: FrameworkWorld) {
  const before = this.data.servicePort;
  this.started = false;
  this.data.servicePort = (await this.service()).port;
  assert.notEqual(this.data.servicePort, before);
  const { page } = await adminPage(this);
  await page.reload({ waitUntil: 'commit' });
  await finishSignIn(page);
});

Then('archiveNote is there, with its description from the schema', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  await screen(page).getByRole('listitem').filter({ has: page.getByRole('link', { name: 'archiveNote', exact: true }) }).getByText(ARCHIVE).waitFor();
});

// Only what the caller may do
Given('addNote allows only EDITOR and listNotes allows any role', function (this: FrameworkWorld) {
  this.plan.roles = ['EDITOR', 'READER'];
  notesService(this, { allow: { addNote: ['EDITOR'] } });
  this.plan.operations.delete('renameNote');
  this.plan.operations.delete('removeNote');
});

When(/^a person holding (EDITOR|READER) with the (read and write|read) scope signs in$/, async function (this: FrameworkWorld, role: string, scope: string) {
  this.data.person = { tenants: { A: [role] }, scopes: scope.split(' and ').map((s) => `${this.plan.serviceName}:${s}`) };
  await signIn(this);
});

const OFFERED: Record<string, string[]> = { 'listNotes and addNote': ['listNotes', 'addNote'], 'listNotes only': ['listNotes'] };

Then(/^the page offers (listNotes and addNote|listNotes only)$/, async function (this: FrameworkWorld, offered: string) {
  const { page } = await adminPage(this);
  await screen(page).getByRole('link', { name: 'listNotes', exact: true }).waitFor();
  assert.deepEqual(await screen(page).getByRole('link').allInnerTexts(), OFFERED[offered]);
  const text = await page.locator('body').innerText();
  for (const name of ['listNotes', 'addNote']) assert.equal(text.includes(name), OFFERED[offered]!.includes(name), `${name} on the page:\n${text}`);
});

// A service in production
Given('the service runs in production with no documents of its own', async function (this: FrameworkWorld) {
  notesService(this);
  this.plan.mode = 'production';
  assert.equal(this.plan.registeredDocuments, undefined);
  await seedAdminNote(this, 'Milk');
  await seedAdminNote(this, 'Eggs');
});

When('a person signs in on the page and lists notes', async function (this: FrameworkWorld) {
  await openList(this, 'listNotes');
});

Then('the notes are shown', async function (this: FrameworkWorld) {
  const { page } = await adminPage(this);
  for (const title of ['Milk', 'Eggs']) await listed(page, title).waitFor();
});

// Switched off
Given('a service with its page turned off', function (this: FrameworkWorld) {
  this.plan.adminUi = false;
});

Given('a service with GraphQL turned off', function (this: FrameworkWorld) {
  this.plan.surfaces = { graphql: false };
});

When("someone opens the page's address", async function (this: FrameworkWorld) {
  const { url } = await this.service();
  const token = await this.tokenFor();
  this.data.answers = [];
  for (const headers of [{ accept: 'text/html' }, { accept: 'text/html', authorization: `Bearer ${token}` }] as Record<string, string>[]) {
    const nothing = await request(`${url}/nothing-is-served-here`, { headers });
    for (const path of ['/admin', '/admin/', '/admin/sign-in.json', '/admin/description.json']) {
      this.data.answers.push({ path, nothing, answer: await request(url + path, { headers }) });
    }
  }
});

Then('they get the same answer as at any address nothing serves', function (this: FrameworkWorld) {
  const seen = (r: any) => ({ status: r.status, text: r.text, headers: [...r.headers].filter(([name]) => name !== 'date') });
  for (const { path, nothing, answer } of this.data.answers) {
    assert.ok(nothing.status >= 400, this.describe(nothing));
    assert.deepEqual(seen(answer), seen(nothing), path);
  }
});
