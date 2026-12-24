// jwt-tenant-auth's local issuer, with what the cases need besides: how often the service asked for its keys,
// and tokens it would never issue.
import { CompactSign, generateKeyPair } from 'jose';
import { startLocalIssuer, type LocalIssuer, type LocalTokenRequest } from 'jwt-tenant-auth/local-issuer';

export type TrustedIssuer = LocalIssuer['trustedIssuer'];

/** Requests made through `countedFetch`, by URL. */
const fetches = new Map<string, number>();

const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

const realFetch = globalThis.fetch;

/** The `fetch` a service under test gets while it starts (support/service.ts), so its key fetches are counted. */
export const countedFetch: typeof fetch = (input, init) => {
  const url = urlOf(input);
  fetches.set(url, (fetches.get(url) ?? 0) + 1);
  return realFetch(input, init);
};

export interface TestIssuer extends LocalIssuer {
  readonly issuer: string;
  readonly keysUrl: string;
  readonly namespace: string;
  /** How many times the service under test fetched its keys. */
  readonly keyFetches: number;
  /** The ID of the key it signs with now. */
  readonly currentKeyId: string;
  publishedKeyIds(): Promise<string[]>;
  /** Exactly this payload. With `kid`, signed with a key it never published, and naming that one; else with its own. */
  signToken(payload: Record<string, unknown>, options?: { kid?: string }): Promise<string>;
}

export async function startTestIssuer(): Promise<TestIssuer> {
  const local = await startLocalIssuer({ mode: 'test' });
  const { issuer, keysUrl, claims } = local.trustedIssuer;
  const namespace = (claims as { namespace: string }).namespace;
  const request: LocalTokenRequest = { audience: 'unused', userId: 'unused', tenants: {} };
  const keyIdNow = async () => JSON.parse(Buffer.from((await local.issueToken(request)).split('.')[0]!, 'base64url').toString()).kid as string;
  let currentKeyId = await keyIdNow();
  // Everything issueToken writes by itself, taken out unless the payload has it.
  const none = Object.fromEntries(['iss', 'sub', 'aud', 'iat', 'exp', 'scope', `${namespace}user_id`, `${namespace}tenants`, `${namespace}default_tenant`].map((k) => [k, undefined]));
  return {
    trustedIssuer: local.trustedIssuer,
    issueToken: (r) => local.issueToken(r),
    async rotateKey(options) {
      await local.rotateKey(options);
      currentKeyId = await keyIdNow();
    },
    close: () => local.close(),
    issuer,
    keysUrl,
    namespace,
    get keyFetches() {
      return fetches.get(keysUrl) ?? 0;
    },
    get currentKeyId() {
      return currentKeyId;
    },
    async publishedKeyIds() {
      const { keys } = (await (await realFetch(keysUrl)).json()) as { keys: { kid: string }[] };
      return keys.map((k) => k.kid);
    },
    async signToken(payload, options = {}) {
      if (options.kid === undefined) return local.issueToken({ ...request, claims: { ...none, ...payload } });
      const { privateKey } = await generateKeyPair('ES256');
      return new CompactSign(new TextEncoder().encode(JSON.stringify(payload))).setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid: options.kid }).sign(privateKey);
    },
  };
}
