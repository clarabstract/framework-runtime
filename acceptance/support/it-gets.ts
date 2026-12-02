// "Then it gets ..." means something different in each area (a raw exchange's answer, an item list, a
// discovery document), and cucumber allows one definition per text. So the one step
// (steps/shared/it-gets.steps.ts) asks each handler an area's step file registered here, in turn; a
// handler returns 'pending' for a phrase that isn't its own.
import type { FrameworkWorld } from './world.ts';

export type ItGetsHandler = (this: FrameworkWorld, what: string) => unknown;

export const IT_GETS: ItGetsHandler[] = [];

export function registerItGets(handler: ItGetsHandler): void {
  IT_GETS.push(handler);
}
