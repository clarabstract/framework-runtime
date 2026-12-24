// The pages Auth0 has and the suite's local issuer lacks: signing in with an authorization code and PKCE, and
// signing out, at the addresses `SignInDetails` in admin-ui-surface's contract names. Access tokens come from
// the local issuer, so the service checks them against its published keys as it would any other's.
import { createHash, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { SignJWT } from 'jose';
import { HTTPS_ISSUER, type FrameworkWorld, type TokenOptions } from '../world.ts';
import { ADMIN_CLIENT_ID } from '../service.ts';
import type { Site } from './browser.ts';

/** Who signs in at the issuer, and what it lets the page have for them. */
export interface Person extends Pick<TokenOptions, 'tenants' | 'user'> {
  /** The scopes the issuer grants, whatever the page asks for. Default: all it asks for. */
  scopes?: string[];
}

export interface IssuerPages {
  site: Site;
  person: Person;
  /** Every access token given out. */
  tokens: string[];
  /** Every code given out. */
  codes: string[];
  /** A good answer to a sign-in that someone else began elsewhere, as the query of the return address. */
  answerToAnother(): string;
}

const COOKIE = 'issuer_session';

async function bodyOf(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

export function issuerPages(world: FrameworkWorld): IssuerPages {
  let idTokenKey: KeyObject | undefined;
  const sessions = new Set<string>();
  const held = new Map<string, URLSearchParams>();
  const pages: IssuerPages = { site, person: {}, tokens: [], codes: [], answerToAnother };
  const returnAddress = () => `${new URL(world.plan.publicBaseUrl).origin}/admin/`;

  const html = (res: ServerResponse, status: number, body: string) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(`<!doctype html><title>Issuer</title>${body}`);
  };
  /** What is wrong with the page's request to sign in, or undefined. */
  const problem = (q: URLSearchParams): string | undefined => {
    if (q.get('client_id') !== ADMIN_CLIENT_ID) return 'client_id';
    if (q.get('redirect_uri') !== returnAddress()) return 'redirect_uri';
    if (q.get('response_type') !== 'code') return 'response_type';
    if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) return 'code_challenge';
    if (!q.get('state')) return 'state';
    if (q.get('audience') !== world.plan.audience) return 'audience';
    return undefined;
  };
  const newCode = (q: URLSearchParams): string => {
    const code = randomBytes(16).toString('hex');
    held.set(code, q);
    pages.codes.push(code);
    return code;
  };
  function answerToAnother(): string {
    const challenge = createHash('sha256').update('their own verifier').digest('base64url');
    const code = newCode(new URLSearchParams({ code_challenge: challenge, scope: 'openid', nonce: 'theirs' }));
    return new URLSearchParams({ code, state: randomBytes(16).toString('hex') }).toString();
  }
  const sendBack = (res: ServerResponse, q: URLSearchParams, headers: Record<string, string> = {}) => {
    const back = new URL(returnAddress());
    back.searchParams.set('code', newCode(q));
    back.searchParams.set('state', q.get('state')!);
    res.writeHead(302, { location: back.href, ...headers }).end();
  };

  async function token(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const form = new URLSearchParams(await bodyOf(req));
    const answer = (status: number, body: unknown) =>
      void res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': new URL(returnAddress()).origin }).end(JSON.stringify(body));
    const q = held.get(form.get('code') ?? '');
    held.delete(form.get('code') ?? '');
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    if (!q || form.get('grant_type') !== 'authorization_code' || form.get('client_id') !== ADMIN_CLIENT_ID || form.get('redirect_uri') !== returnAddress() || challenge !== q.get('code_challenge')) {
      return answer(400, { error: 'invalid_grant' });
    }
    const asked = (q.get('scope') ?? '').split(' ');
    const { scopes, ...who } = pages.person;
    const granted = scopes ? asked.filter((s) => s === 'openid' || scopes.includes(s)) : asked;
    const access = await world.tokenFor({ ...who, scopes: granted, claims: { iss: HTTPS_ISSUER } });
    pages.tokens.push(access);
    const { sub } = JSON.parse(Buffer.from(access.split('.')[1]!, 'base64url').toString()) as { sub: string };
    // As Auth0 signs an ID token. The page doesn't check the signature, so its key is published nowhere.
    idTokenKey ??= generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const id = await new SignJWT({ nonce: q.get('nonce') ?? undefined })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: 'id-token' })
      .setIssuer(HTTPS_ISSUER)
      .setSubject(sub)
      .setAudience(ADMIN_CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(idTokenKey);
    return answer(200, { access_token: access, id_token: id, token_type: 'Bearer', expires_in: 3600, scope: granted.join(' ') });
  }

  async function site(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url!, HTTPS_ISSUER);
    const session = new RegExp(`${COOKIE}=(\\w+)`).exec(req.headers.cookie ?? '')?.[1];
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': new URL(returnAddress()).origin, 'access-control-allow-headers': '*, auth0-client, content-type', 'access-control-allow-methods': 'POST' }).end();
      return;
    }
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /authorize': {
        const wrong = problem(url.searchParams);
        if (wrong) return html(res, 400, `<h1>Bad request to sign in: ${wrong}</h1>`);
        if (session && sessions.has(session) && url.searchParams.get('prompt') !== 'login') return sendBack(res, url.searchParams);
        return html(res, 200, `<h1>Sign in at the issuer</h1><form method="post" action="/login${url.search.replaceAll('&', '&amp;')}"><button>Continue</button></form>`);
      }
      case 'POST /login': {
        const id = randomBytes(16).toString('hex');
        sessions.add(id);
        return sendBack(res, url.searchParams, { 'set-cookie': `${COOKIE}=${id}; Path=/; HttpOnly; Secure; SameSite=Lax` });
      }
      case 'POST /oauth/token':
        return token(req, res);
      case 'GET /v2/logout': {
        if (session) sessions.delete(session);
        const back = url.searchParams.get('returnTo') ?? '';
        // As Auth0 does, the address is compared without its query.
        if (url.searchParams.get('client_id') !== ADMIN_CLIENT_ID || back.split('?')[0] !== returnAddress()) return html(res, 400, '<h1>Unknown return address</h1>');
        res.writeHead(302, { location: back, 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0` }).end();
        return;
      }
      default:
        return html(res, 404, '<h1>Not found</h1>');
    }
  }
  return pages;
}
