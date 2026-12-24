// Keeps a process off every host but this computer. It is put in place where it is asked for, never on import.
import net from 'node:net';

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|::1|\[::1\])$/i;

/** Makes every connection to another host fail, and notes it in `tried`. Gives what undoes it. */
export function loopbackOnly(tried: string[] = []): () => void {
  const real = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
    // net.connect hands over its arguments in one list; other callers give them plainly.
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const isPath = typeof first === 'object' ? Boolean(first.path && first.port === undefined) : typeof first === 'string' && Number.isNaN(Number(first));
    const host = String((typeof first === 'object' ? first.host : typeof second === 'string' ? second : undefined) ?? 'localhost');
    if (!isPath && !LOOPBACK.test(host)) {
      tried.push(host);
      throw new Error(`This test may only reach this computer, and something tried to reach ${host}.`);
    }
    return (real as Function).apply(this, args);
  } as typeof real;
  return () => {
    net.Socket.prototype.connect = real;
  };
}
