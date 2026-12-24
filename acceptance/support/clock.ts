// The clock the whole process sees. A service takes no clock of its own, so a case that needs time to pass
// moves this one: `Date.now` and `performance.now` run ahead by the same offset. Timers still run in real time.
const realNow = Date.now.bind(Date);
const realPerformanceNow = performance.now.bind(performance);
let offsetMs = 0;
let monotonicMs = 0;

Date.now = () => realNow() + offsetMs;
Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => realPerformanceNow() + offsetMs + monotonicMs });

export function advanceClock(ms: number): void {
  offsetMs += ms;
}

/** Moves `performance.now` alone on, for good: for what is limited per process and stretch of time, since the suite runs every service in one. */
export function advanceMonotonicClock(ms: number): void {
  monotonicMs += ms;
}

/** Back to the real time, after a scenario. `performance.now` keeps what it was moved by, since it may never go backwards. */
export function resetClock(): void {
  monotonicMs += offsetMs;
  offsetMs = 0;
}
