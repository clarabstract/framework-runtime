// "it refuses to start, naming X and Y": each name is checked against the
// refusal. A name is looked up in the scenario's own aliases, then in the
// aliases areas register here, and otherwise must appear in the refusal's
// message as a whole word.
import assert from 'node:assert/strict';
import { deepText } from './outcomes.ts';
import type { FrameworkWorld } from './world.ts';

export type NameCheck = string | ((error: any, world: FrameworkWorld) => void);

/** Aliases an area registers when its step file loads. */
export const NAME_ALIASES = new Map<string, NameCheck>();

/** The text a refusal shows: its message, and its listed problems or gaps if it has them. */
export function refusalText(error: any): string {
  const parts = [String(error?.message ?? error)];
  if (Array.isArray(error?.problems)) parts.push(...error.problems.map((p: any) => String(p?.message ?? p)));
  if (Array.isArray(error?.gaps)) parts.push(deepText(error.gaps));
  return parts.join('\n');
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function assertNamed(world: FrameworkWorld, error: any, phrase: string): void {
  const names = phrase.split(/ and (?![^(]*\))/).map((s) => s.trim());
  const text = refusalText(error);
  for (const name of names) {
    const check: NameCheck = world.data.names?.[name] ?? NAME_ALIASES.get(name) ?? name;
    if (typeof check === 'function') {
      check(error, world);
      continue;
    }
    assert.ok(
      new RegExp(`(^|[^A-Za-z0-9_])${escape(check)}($|[^A-Za-z0-9_])`).test(text),
      `expected the refusal to name ${JSON.stringify(check)} (for "${name}"); it said:\n${text}`,
    );
  }
}
