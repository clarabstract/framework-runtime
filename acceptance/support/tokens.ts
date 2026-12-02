// Tokens a case describes in words, built against the scenario's local issuer.
import crypto from 'node:crypto';
import { CompactSign, exportJWK, generateKeyPair } from 'jose';
import type { FrameworkWorld } from './world.ts';

const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/** A payload the token check accepts, for signing by hand: household A with every declared role. */
export async function validPayload(world: FrameworkWorld, overrides: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const issuer = await world.issuer();
  const now = Math.floor(world.now() / 1000);
  const payload: Record<string, unknown> = {
    iss: world.tokenIssuerName() ?? issuer.issuer,
    sub: 'local|someone',
    aud: world.plan.audience,
    iat: now,
    exp: now + 300,
    scope: `${world.plan.serviceName}:read ${world.plan.serviceName}:write`,
    [`${issuer.namespace}user_id`]: world.user('U'),
    [`${issuer.namespace}tenants`]: { [world.household('A')]: world.plan.roles },
    [`${issuer.namespace}default_tenant`]: world.household('A'),
  };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete payload[k];
    else payload[k] = v;
  }
  return payload;
}

/** Flips one character in the middle of the signature. */
export function alterSignature(token: string): string {
  const [h, p, s = ''] = token.split('.');
  const i = Math.floor(s.length / 2);
  const flipped = s[i] === 'A' ? 'B' : 'A';
  return `${h}.${p}.${s.slice(0, i)}${flipped}${s.slice(i + 1)}`;
}

export interface Credentials {
  /** Extra request headers carrying the credentials, if any. */
  headers: Record<string, string>;
  /** Appended to the request path, for a token in the query string. */
  query?: string;
  /** The token itself, when there is one, for checking the log. */
  token?: string;
}

const bearer = (token: string): Credentials => ({ headers: { authorization: `Bearer ${token}` }, token });

/** The credentials a case's words describe. Returns undefined for words it doesn't know. */
export async function credentialsFor(world: FrameworkWorld, words: string): Promise<Credentials | undefined> {
  const issuer = await world.issuer();
  const ns = issuer.namespace;
  switch (words) {
    case 'no token':
    case 'no Authorization header':
      return { headers: {} };
    case 'a valid token':
      return bearer(await world.tokenFor());
    case 'a token from an issuer that isn\'t on the list':
      return bearer(await world.tokenFor({ issuer: await world.issuer('untrusted') }));
    case 'a token for another service\'s audience':
      return bearer(await world.tokenFor({ audience: 'https://other.example.test/mcp' }));
    case 'a token with no audience':
      return bearer(await world.tokenFor({ claims: { aud: undefined } }));
    case 'a token that expired a minute ago':
    case 'an expired token':
      return bearer(await world.tokenFor({ expiresIn: -60 }));
    case 'a token that becomes valid in an hour':
      return bearer(await world.tokenFor({ claims: { nbf: Math.floor(world.now() / 1000) + 3600 } }));
    case 'a token with no expiry':
      return bearer(await world.tokenFor({ claims: { exp: undefined } }));
    case 'a token that expires in 25 hours':
      return bearer(await world.tokenFor({ expiresIn: 25 * 3600 }));
    case 'a token whose expiry is given in milliseconds':
      return bearer(await world.tokenFor({ claims: { exp: world.now() + 300_000 } }));
    case 'a token whose alg is none': {
      const header = { alg: 'none', typ: 'at+jwt', kid: issuer.currentKeyId };
      return bearer(`${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(await validPayload(world)))}.`);
    }
    case 'a token signed HS256 with the issuer\'s public key': {
      const jwks = (await (await fetch(issuer.keysUrl)).json()) as { keys: crypto.JsonWebKey[] };
      const jwk = jwks.keys.find((k) => (k as { kid?: string }).kid === issuer.currentKeyId)!;
      const pem = crypto.createPublicKey({ key: jwk, format: 'jwk' }).export({ type: 'spki', format: 'pem' });
      const header = { alg: 'HS256', typ: 'at+jwt', kid: issuer.currentKeyId };
      const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(await validPayload(world)))}`;
      const signature = crypto.createHmac('sha256', pem).update(input).digest('base64url');
      return bearer(`${input}.${signature}`);
    }
    case 'a token whose signature was altered':
      return bearer(alterSignature(await world.tokenFor()));
    case 'a token signed with a key carried in its own header': {
      const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
      const jwk = await exportJWK(publicKey);
      const token = await new CompactSign(new TextEncoder().encode(JSON.stringify(await validPayload(world))))
        .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid: issuer.currentKeyId, jwk })
        .sign(privateKey);
      return bearer(token);
    }
    case 'a Bearer value that isn\'t a token at all':
      return { headers: { authorization: 'Bearer not-a-token-at-all' } };
    case 'Basic credentials':
      return { headers: { authorization: `Basic ${Buffer.from('someone:secret').toString('base64')}` } };
    case 'a valid token sent only as a cookie': {
      const token = await world.tokenFor();
      return { headers: { cookie: `access_token=${token}; token=${token}; authorization=Bearer%20${token}` }, token };
    }
    case 'a valid token sent only in the query string': {
      const token = await world.tokenFor();
      return { headers: {}, query: `?access_token=${token}&token=${token}`, token };
    }
    case 'a signed token with no user claim':
      return bearer(await world.tokenFor({ claims: { [`${ns}user_id`]: undefined } }));
    case 'a signed token listing no household':
      return bearer(await world.tokenFor({ tenants: {}, claims: { [`${ns}tenants`]: undefined } }));
    default:
      return undefined;
  }
}
