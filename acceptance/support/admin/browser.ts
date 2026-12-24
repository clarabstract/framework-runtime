// One headless Chrome for the run, and the one https address all its traffic goes to. Every host name the
// browser looks up is this process's own loopback listener, which answers by the name asked for: the service's
// public address, the issuer, or another website of the scenario's. Any other name is refused and noted, so
// nothing can reach an outside host.
import https from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Browser } from 'playwright';
import { selfSigned } from './certificate.ts';

export type Site = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

interface Shared {
  browser: Browser;
  server: https.Server;
}

const sites = new Map<string, Site>();
/** Requests for a host no scenario serves. */
export const strayRequests: string[] = [];
let shared: Promise<Shared> | undefined;

/** Answers for `origin` until the returned function is called. */
export function serveSite(origin: string, site: Site): () => void {
  const { host } = new URL(origin);
  sites.set(host, site);
  return () => {
    if (sites.get(host) === site) sites.delete(host);
  };
}

async function launch(): Promise<Shared> {
  const server = https.createServer(selfSigned(), (req, res) => {
    const site = sites.get(req.headers.host ?? '');
    if (!site) {
      strayRequests.push(`${req.method} https://${req.headers.host}${req.url}`);
      res.writeHead(502).end();
      return;
    }
    Promise.resolve(site(req, res)).catch((error) => {
      console.error(error);
      res.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { chromium } = await import('playwright');
  // The Chrome installed on the machine, so that no browser has to be downloaded to match Playwright's version.
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [`--host-resolver-rules=MAP * 127.0.0.1:${(server.address() as AddressInfo).port}`],
  }).catch((error) => {
    server.close();
    throw error;
  });
  return { browser, server };
}

export async function sharedBrowser(): Promise<Browser> {
  shared ??= launch();
  return (await shared).browser;
}

export async function closeBrowser(): Promise<void> {
  if (!shared) return;
  const running = await shared.catch(() => undefined);
  if (!running) return;
  const { browser, server } = running;
  shared = undefined;
  await browser.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
