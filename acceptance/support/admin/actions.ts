// What a person does on the admin page and reads off it. Everything is found by role, label or visible text.
import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright';
import type { FrameworkWorld } from '../world.ts';
import { adminPage, screen, settled, signIn } from './admin-page.ts';

/** Goes to an operation from the menu, signing in first if nobody is. Returns the tab. */
export async function openOperation(world: FrameworkWorld, name: string): Promise<Page> {
  if (!world.data.signedIn) {
    await signIn(world);
    world.data.signedIn = true;
  }
  const { page } = await adminPage(world);
  const link = page.getByRole('navigation').getByRole('link', { name: new RegExp(`^${name}\\b`) });
  await press(link);
  await operationHeading(page, name).waitFor();
  return page;
}

const lastPress = new WeakMap<Page, number>();

/**
 * Presses once, at a person's pace: the page takes a press within 0.7 seconds of the last one, near it and on
 * another screen, as part of a double click, and drops it.
 */
export async function press(target: Locator): Promise<void> {
  const page = target.page();
  const wait = (lastPress.get(page) ?? -Infinity) + 750 - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  await target.click();
  lastPress.set(page, performance.now());
}

export const operationHeading = (page: Page, name: string): Locator => screen(page).getByRole('heading', { level: 1, name, exact: true });

/** Opens a query that takes nothing, which runs by itself, and waits for its answer. */
export async function openList(world: FrameworkWorld, query: string): Promise<Page> {
  const page = await openOperation(world, query);
  await screen(page).getByRole('region', { name: 'What came back' }).getByRole('listitem').first().waitFor();
  return page;
}

/** The listed record whose heading holds `text`: its label or its ID. */
export const listed = (page: Page, text: string): Locator =>
  screen(page).getByRole('listitem').filter({ has: page.getByRole('heading').filter({ hasText: text }) });

/** The value shown under a field's name. */
export const valueOf = (within: Locator, field: string): Locator =>
  within.getByRole('term').filter({ hasText: new RegExp(`^${field}`) }).first().locator('xpath=following::dd[1]');

/** What a listed record offers on itself, not on what it links to, by operation name. Leaves the menu open. */
export async function offersOn(world: FrameworkWorld, record: Locator, entity: string): Promise<string[]> {
  await record.waitFor();
  const opener = record.getByRole('button', { name: new RegExp(`^Operations on ${entity} `) });
  if ((await opener.count()) === 0) {
    await settled(await adminPage(world));
    if ((await opener.count()) === 0) return [];
  }
  await press(opener);
  const items = record.page().getByRole('menu').getByRole('menuitem');
  await items.first().waitFor();
  return (await items.allInnerTexts()).map((t) => t.trim().split(/\s/)[0]!);
}

/** Picks an operation on a listed record. */
export async function choose(world: FrameworkWorld, record: Locator, entity: string, operation: string): Promise<void> {
  const offered = await offersOn(world, record, entity);
  if (!offered.includes(operation)) assert.fail(`expected ${operation} to be offered on the ${entity}; offered: ${offered.join(', ') || 'nothing'}`);
  await press(record.page().getByRole('menu').getByRole('menuitem', { name: new RegExp(`^${operation}\\b`) }));
}

export const confirmButton = (page: Page): Locator => screen(page).getByRole('button', { name: 'Confirm', exact: true });
export async function confirm(page: Page): Promise<void> {
  await press(confirmButton(page));
  await confirmButton(page).waitFor({ state: 'detached' });
}
export const submitButton = (page: Page): Locator => screen(page).getByRole('button', { name: 'Send', exact: true });
export const box = (page: Page, name: string): Locator => screen(page).getByRole('textbox', { name, exact: true });
/** Where the page says what came of a submission. */
export const said = (page: Page, words: RegExp): Locator => screen(page).getByRole('status').filter({ hasText: words });

export const WORKED = /It worked/;
export const NOT_KNOWN = /isn[’']t known whether/;

export async function worked(page: Page): Promise<void> {
  await said(page, WORKED).waitFor();
}

/** What a person reads from an argument's name to the next one's, or to the button that sends. */
export async function readAbout(page: Page, name: string, next?: string): Promise<string> {
  const text = await screen(page).innerText();
  const start = text.search(new RegExp(`\\b${name}\\b`));
  assert.ok(start >= 0, `${name} isn't on the screen:\n${text}`);
  const rest = text.slice(start);
  const end = rest.search(new RegExp(`\\b${next ?? 'Send'}\\b`));
  assert.ok(end > 0, `${next ?? 'Send'} doesn't come after ${name}:\n${text}`);
  return rest.slice(0, end);
}
