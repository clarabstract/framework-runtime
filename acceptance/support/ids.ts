// The wire form of an ID, written here from the requirement rather than taken from a package, so that the
// suite checks the packages' IDs against its own: a UUID's 128 bits as 26 Crockford base32 characters.
import { newId } from 'service-surfaces-host';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** A UUID's wire form, or undefined for text that isn't a UUID. */
export function encodeId(uuid: string): string | undefined {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid)) return undefined;
  let bits = BigInt(`0x${uuid.replaceAll('-', '')}`);
  let out = '';
  for (let i = 0; i < 26; i++) {
    out = ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return out;
}

/** The UUID a wire form stands for, or undefined for text that isn't one. */
export function decodeId(wire: string): string | undefined {
  if (!/^[0-7][0-9a-hjkmnp-tv-z]{25}$/i.test(wire)) return undefined;
  let bits = 0n;
  for (const c of wire.toLowerCase()) bits = (bits << 5n) | BigInt(ALPHABET.indexOf(c));
  const hex = bits.toString(16).padStart(32, '0');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export const newWireId = (): string => encodeId(newId())!;
