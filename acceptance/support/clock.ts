// The clock the whole process sees. A service takes no clock of its own, so a case that needs time to pass
// moves this one: `Date.now` and `performance.now` run ahead by the same offset. Timers still run in real time.
const realNow = Date.now.bind(Date);
const realPerformanceNow = performance.now.bind(performance);
let offsetMs = 0;

Date.now = () => realNow() + offsetMs;
Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => realPerformanceNow() + offsetMs });

export function advanceClock(ms: number): void {
  offsetMs += ms;
}

/** Back to the real time, after a scenario. */
export function resetClock(): void {
  offsetMs = 0;
}
