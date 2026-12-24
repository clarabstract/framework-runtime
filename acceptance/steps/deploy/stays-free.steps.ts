// What a month costs, and what a vendor stops, only the vendors can show. Those scenarios end pending, after
// checking that the setup asks for what the plan says keeps them free.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FrameworkWorld } from '../../support/world.ts';
import { asked } from '../../support/deploy/asked.ts';
import { needsRealAccounts, newDeployment, secondDeployment, setUpDeployment, type Deployment } from '../../support/deploy/deployment.ts';
import { snapshot } from '../../support/deploy/snapshot.ts';

const long = { timeout: 180_000 };
/** Secret Manager's free active versions, and Artifact Registry's free storage in bytes. */
const FREE_SECRET_VERSIONS = 6;
const FREE_IMAGE_BYTES = 500_000_000;

/** One monthly cap on all of Cloud Run in this project, of $1 at list price, that Google is to enforce. */
function assertIsTheCap({ path: call, body }: { path: string; body: any }, project: string): void {
  assert.match(call, /^POST \/v1\/billingAccounts\/[^/]+\/budgets$/);
  const { budgetFilter, amount, spendCap } = body;
  assert.deepEqual(budgetFilter, {
    // The second is Cloud Run's own ID in Google's price list.
    projects: [`projects/${project}`], services: ['services/152E-C115-5142'], calendarPeriod: 'MONTH', creditTypesTreatment: 'EXCLUDE_ALL_CREDITS',
  });
  assert.equal(Number(amount.specifiedAmount.units) + Number(amount.specifiedAmount.nanos ?? 0) / 1e9, 1);
  assert.equal(spendCap.inputState, 'CONFIGURED');
}

/** Goes by what the setup sent: the fake Google puts its own project and currency in what it keeps. */
function assertOneCap(d: Deployment): void {
  const { project } = JSON.parse(fs.readFileSync(d.configFile, 'utf8')).google;
  assert.equal(d.capsSent.length, 1);
  const [sent] = d.capsSent;
  assertIsTheCap(sent!, project);
  const wrong: ((body: any) => void)[] = [
    (b) => (b.budgetFilter.projects = ['projects/another']), (b) => delete b.budgetFilter.projects, (b) => (b.budgetFilter.services = []),
    (b) => (b.budgetFilter.calendarPeriod = 'YEAR'), (b) => (b.amount.specifiedAmount.units = '2'), (b) => (b.spendCap.inputState = 'DISABLED'),
  ];
  for (const change of wrong) {
    const body = structuredClone(sent!.body);
    change(body);
    assert.throws(() => assertIsTheCap({ path: sent!.path, body }, project), `the check takes a cap changed by ${change}`);
  }
}

/** What one service can use at most until Google acts: one small instance, 80 requests at a time, a minute each. */
async function assertUseIsBounded(d: Deployment): Promise<void> {
  const [template] = (await asked(d, 'cloud-run')).resource('google_cloud_run_v2_service.service').template;
  assert.equal(template.scaling[0].max_instance_count, 1);
  assert.equal(template.max_instance_request_concurrency, 80);
  assert.equal(template.timeout, '60s');
  assert.deepEqual(template.containers[0].resources[0].limits, { cpu: '1', memory: '512Mi' });
}

/** Nothing runs, and so nothing is paid for, between requests. */
async function assertIdlesAtZero(d: Deployment): Promise<void> {
  const service = (await asked(d, 'cloud-run')).resource('google_cloud_run_v2_service.service');
  assert.equal(service.scaling[0].min_instance_count, 0);
  assert.ok(!service.template[0].scaling?.[0]?.min_instance_count);
  assert.equal(service.template[0].containers[0].resources[0].cpu_idle, true);
}

const activeVersions = (d: Deployment): number => [...d.w.google.secrets.values()].flat().filter((v: any) => v.state === 'ENABLED').length;

Given('a service set up and left with no callers for a month', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

Then("the month's bill for it is zero", long, async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  await assertIdlesAtZero(d);
  assert.ok(activeVersions(d) <= FREE_SECRET_VERSIONS);
  return needsRealAccounts(this, "only a month's real bill shows it; the service was asked to idle at zero, with its credentials within the free number");
});

Given('a stranger sends requests to a service without pause', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

When("the month's Cloud Run use reaches $1 at list price", function (this: FrameworkWorld) {
  assertOneCap(this.data.deploy);
  return needsRealAccounts(this, 'Google counts the use and acts on the cap; the setup asked for one enforced cap of $1 a month on Cloud Run for the whole project');
});

Then('every hosted service stops answering until the next month', function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'Google does the stopping');
});

Then("the month's bill is only for what was used before the stop", function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'only a real bill shows it');
});

Given('a stranger sends 3 million requests that each end at once', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  assertOneCap(d);
  await assertUseIsBounded(d);
  return needsRealAccounts(this, 'whether the $1 cap stops the service before 2 million requests depends on what Google counts and how soon it acts; until then the service is held to one instance of 1 vCPU and 512 MiB, 80 requests at a time and 60 seconds each');
});

Then('no more than the free 2 million are ever served in the month', function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'Google does the stopping');
});

Given("a service whose database has used its month's compute", long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  // What makes Neon stop rather than charge is its free plan: the setup refuses an organisation on another.
  d.w.neon.plan = 'launch';
  const before = await d.everything();
  const paid = await d.setup();
  assert.notEqual(paid.code, 0, 'the setup took an organisation that pays for use');
  assert.match(paid.err, /plan "launch", and not on the free/i);
  assert.deepEqual(await d.everything(), before);
  return needsRealAccounts(this, 'Neon does the stopping; the setup refuses an organisation that is on a paid plan');
});

Then("the service's calls fail until the next month", function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'Neon does the stopping');
});

Then('nothing is billed', function (this: FrameworkWorld) {
  return needsRealAccounts(this, 'only a real bill shows it');
});

Given('one service already set up', long, async function (this: FrameworkWorld) {
  await setUpDeployment(this);
});

When('the owner sets up a second', long, async function (this: FrameworkWorld) {
  await (await secondDeployment(this)).setUp();
});

const assertSecretsAreFree = (d: Deployment): void => {
  assert.equal(d.w.google.services.length, 2);
  // Each has its own three.
  assert.equal(activeVersions(d), 6);
  assert.ok(activeVersions(d) <= FREE_SECRET_VERSIONS);
};

Then('a flood sent to either one stops both', function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  assert.equal(new Set(d.w.google.services.map((s: any) => s.name)).size, 2);
  assertOneCap(d);
  // The step after a pending one never runs, so what it checks is checked here too.
  assertSecretsAreFree(d);
  return needsRealAccounts(this, 'Google does the stopping; the two services share one cap on the project, and hold 6 credentials of the 6 free ones');
});

Then("the two services' credentials stay within the free secrets", function (this: FrameworkWorld) {
  assertSecretsAreFree(this.data.deploy);
});

Given('ten runs of the setup, each with a new image', { timeout: 600_000 }, async function (this: FrameworkWorld) {
  const d = await newDeployment(this);
  const manifest = path.join(d.serviceFolder, 'package.json');
  const images = new Set<string>();
  for (let run = 1; run <= 10; run++) {
    await d.writeService(`version ${run}`);
    // 50 MB that don't compress, new in each version: ten such images don't fit in the free storage together.
    fs.writeFileSync(path.join(d.serviceFolder, 'data.bin'), crypto.randomBytes(50_000_000));
    const json = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    fs.writeFileSync(manifest, JSON.stringify({ ...json, files: [...json.files, 'data.bin'] }));
    await d.setUp();
    images.add(d.cloudRun.image);
  }
  assert.equal(images.size, 10, 'the runs shared an image');
});

Then('the stored images stay within the free storage', async function (this: FrameworkWorld) {
  const d: Deployment = this.data.deploy;
  const { FAKE_BASE } = await snapshot().load('test/support/fake-registry.ts');
  const { readBaseImage } = await snapshot().load('src/service-image/base-image.ts');
  const size = (base: any): number => base.manifest.layers.reduce((sum: number, layer: any) => sum + layer.size, 0);
  const stored = d.w.google.registry.bytes(`us-west1/${d.w.name}-images`);
  assert.ok(stored > 50_000_000, 'the running image is stored');
  // The fake Docker Hub's base image is a few bytes, so the real one's layers are counted in its place.
  const real = stored - size(FAKE_BASE) + size(readBaseImage());
  this.log(`${(real / 1e6).toFixed(0)} MB stored after ten runs`);
  assert.ok(real <= FREE_IMAGE_BYTES, `${real} bytes are stored`);
});

Given('the Auth0 tenant already has its free number of Actions', long, async function (this: FrameworkWorld) {
  const d = await setUpDeployment(this);
  // Auth0's free plan has 5. The first service has two, and the rest are the owner's own.
  const { actions } = d.w.auth0;
  while (actions.length < 5) actions.push({ id: `act_own_${actions.length}`, name: `own-${actions.length}`, code: '', supported_triggers: [{ id: 'post-login', version: 'v3' }] });
});

When('the owner sets up another service', long, async function (this: FrameworkWorld) {
  const second = await secondDeployment(this);
  this.data.before = await second.everything();
  this.data.run = await second.setup();
});

Then('the run stops before creating anything, saying which limit', async function (this: FrameworkWorld) {
  const { second, run, before } = this.data;
  assert.notEqual(run.code, 0, 'the run went on');
  assert.match(run.err, /\bActions\b.*\b5\b/);
  assert.deepEqual(await second.everything(), before);
  assert.equal(second.w.tofu.runs.length, 0);
});
