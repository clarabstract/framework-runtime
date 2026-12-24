import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { FrameworkWorld } from '../../support/world.ts';
import { newDeployment, payloadOf, setUpDeployment, type Deployment } from '../../support/deploy/deployment.ts';
import { runningImage } from '../../support/deploy/image.ts';

const long = { timeout: 180_000 };

Given('a service that has never been set up', long, async function (this: FrameworkWorld) {
  const { w } = await newDeployment(this);
  assert.ok(!fs.existsSync(w.stateDir));
  assert.deepEqual([w.google.services, w.neon.projects, w.auth0.actions], [[], [], []]);
});

Given('the one-time accounts and credentials exist', function (this: FrameworkWorld) {
  const { environment } = this.data.deploy.w;
  for (const name of ['AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'GOOGLE_OAUTH_ACCESS_TOKEN', 'NEON_API_KEY', 'GOOGLE_SIGN_IN_CLIENT_SECRET']) assert.ok(environment[name], name);
});

When('the owner runs the setup once', long, async function (this: FrameworkWorld) {
  this.data.run = await this.data.deploy.setup();
});

Then("the service answers the owner's signed-in chat", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  assert.equal(this.data.run.code, 0, this.data.run.err);
  assert.equal(d.runs.length, 1);
  this.data.chat = await d.signIn('chat', d.names.OWNER);
  assert.ok(this.data.chat.accessToken, this.data.chat.refused);
  const answer = await d.call(this.data.chat.accessToken);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(answer.userId, d.names.IDS.user);
});

Then('its scopes and roles are the ones its schema declares', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  // The scopes are the service's name with :read and :write; the roles are the schema's Role enum.
  const scopes = [`${d.plan.serviceName}:read`, `${d.plan.serviceName}:write`];
  assert.deepEqual(d.w.auth0.apis.find((a: any) => a.identifier === `${d.runAppAddress}/mcp`).scopes.map((s: any) => s.value).sort(), scopes);
  assert.deepEqual(payloadOf(this.data.chat.accessToken).scope.split(' ').sort(), scopes);
  // The owner has every role on the admin page.
  const admin = await d.call((await d.signIn('admin', d.names.OWNER)).accessToken);
  assert.deepEqual(admin.roles, ['CHAT', 'SCRIPT', 'EDITOR'], admin.text);
});

Given("the owner's computer has the service's files and no Docker", long, async function (this: FrameworkWorld) {
  const d = await newDeployment(this);
  await d.writeService('the service in these files');
  for (const folder of d.w.environment.PATH.split(path.delimiter)) {
    for (const program of ['docker', 'docker.exe', 'podman', 'podman.exe']) assert.ok(!fs.existsSync(path.join(folder, program)), `${program} is in ${folder}`);
  }
});

Given('nobody has made an image of the service', function (this: FrameworkWorld) {
  assert.equal(this.data.deploy.w.google.registry.repositories.size, 0);
});

Then('the service that answers is the one in those files', long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  assert.equal(this.data.run.code, 0, this.data.run.err);
  const { config, files } = await runningImage(d);
  const folder = config.config.WorkingDir.slice(1);
  for (const file of ['index.js', 'start.js', 'package.json', 'migrations/0001_tables.sql']) {
    assert.equal(files.get(`${folder}/${file}`)?.toString(), fs.readFileSync(path.join(d.serviceFolder, file), 'utf8'), file);
  }
  assert.match(files.get(`${folder}/index.js`)!.toString(), /the service in these files/);
  assert.deepEqual([config.config.Entrypoint, config.config.Cmd], [['node'], ['start.js']]);
  // With the settings and the database the run gave it, it answers.
  assert.equal((await d.call((await d.scriptToken()).accessToken)).status, 200);
});

Given('a service set up by an earlier run', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  this.data.before = await d.everything();
  this.data.asked = [...d.w.tofu.runs];
  this.data.chat = await d.signIn('chat', d.names.OWNER);
});

When('the owner runs the setup again', long, async function (this: FrameworkWorld) {
  this.data.run = await this.data.deploy.setup();
});

Then('nothing is created, changed or removed', async function (this: FrameworkWorld) {
  const { deploy: d, run, before, asked } = this.data;
  assert.equal(run.code, 0, run.err);
  assert.deepEqual(await d.everything(), before);
  // The fake OpenTofu compares less than the real one, so each configuration must also have been given the same values
  // again. The first run makes the service closed and opens it at the end, so that one is as the service was left.
  const last = (runs: any[]) => Object.fromEntries(runs.map((r) => [r.root, r.variables]));
  const expected = last(asked);
  expected['cloud-run'] = { ...expected['cloud-run'], ingress: 'INGRESS_TRAFFIC_ALL' };
  const again = d.w.tofu.runs.slice(asked.length);
  assert.ok(again.length > 0);
  assert.deepEqual(last(again), expected);
});

Given("a role its schema now allows that wasn't there before", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await d.startHosted();
  d.plan.roles = [...d.plan.roles, 'AUDITOR'];
  await d.writeService();
});

Then('the run stops before changing anything, saying the role', async function (this: FrameworkWorld) {
  const { deploy: d, run, before } = this.data;
  assert.notEqual(run.code, 0, `the run went on:\n${run.out}`);
  assert.match(run.err, /AUDITOR/);
  assert.deepEqual(await d.everything(), before);
});

Then('the service keeps working as before', long, async function (this: FrameworkWorld) {
  assert.deepEqual((await this.data.deploy.call(this.data.chat.accessToken)).roles, ['CHAT']);
});

When('the service set up by the run starts', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  // startService runs the wall check on the login and the tables before it opens a port, and rejects if either fails.
  this.data.started = await d.startHosted().then((service) => ({ service }), (error) => ({ error }));
});

Then('its startup wall check passes', long, async function (this: FrameworkWorld) {
  const { deploy: d, started } = this.data as { deploy: Deployment; started: any };
  assert.equal(started.error, undefined, String(started.error?.message));
  assert.equal((await d.call((await d.scriptToken()).accessToken)).status, 200);
  // The same start is refused as soon as the login can reach a table with no wall.
  await d.sql((sql) => sql.unsafe(`CREATE TABLE open_notes (tenant_id uuid NOT NULL, id uuid PRIMARY KEY); GRANT SELECT ON open_notes TO "${d.w.name}-login"`));
  await assert.rejects(d.startHosted(), /open_notes/);
});
