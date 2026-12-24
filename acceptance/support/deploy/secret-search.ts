// Looks for a credential in what the setup left behind or printed, plain or encoded, and shows each time that it
// would have found one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/** A credential by a name that may be shown when it is found. */
export type Known = Record<string, string>;

/** The value as it could be written: plain, inside JSON or an address, in base64 whatever comes before it, in hex. */
function forms(value: string): string[] {
  const bytes = Buffer.from(value);
  const inBase64 = [0, 1, 2].flatMap((before) => {
    const text = Buffer.concat([Buffer.alloc(before), bytes]).toString('base64').replace(/=+$/, '');
    // The first and last characters also hold bits of what is next to the value.
    const own = text.slice(before === 0 ? 0 : before + 1, bytes.length % 3 === (3 - before) % 3 ? undefined : -1);
    return [own, own.replaceAll('+', '-').replaceAll('/', '_')];
  });
  return [...new Set([
    value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), encodeURI(value), ...inBase64, bytes.toString('hex'), bytes.toString('hex').toUpperCase(),
  ])];
}

const holds = (content: Buffer, value: string): boolean => forms(value).some((form) => content.includes(form) || content.includes(form, 0, 'utf16le'));

export function filesIn(folder: string): string[] {
  return fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}

/** The names of the known values that one of these texts holds, each with where. */
function found(places: [string, Buffer][], known: Known): string[] {
  return places.flatMap(([where, content]) => Object.entries(known).filter(([, value]) => holds(content, value)).map(([name]) => `${name} in ${where}`));
}

function checkKnown(known: Known): void {
  assert.ok(Object.keys(known).length > 0, 'there is nothing to look for');
  for (const [name, value] of Object.entries(known)) assert.ok(value.length >= 12, `${name} is too short to look for`);
}

const ENCODINGS: ((value: string) => string)[] = [
  (v) => v, (v) => JSON.stringify({ v }), encodeURIComponent, (v) => Buffer.from(`x${v}y`).toString('base64'), (v) => Buffer.from(`xy${v}`).toString('base64url'), (v) => Buffer.from(v).toString('hex'),
];

export function assertNotInText(where: string, text: string, known: Known): void {
  checkKnown(known);
  assert.ok(text.trim() !== '', `${where} is empty, so looking there shows nothing`);
  for (const [name, value] of Object.entries(known)) {
    for (const encode of ENCODINGS) assert.deepEqual(found([[where, Buffer.from(`${text}${encode(value)}`)]], { [name]: value }), [`${name} in ${where}`], 'the search misses a planted value');
  }
  assert.deepEqual(found([[where, Buffer.from(text)]], known), []);
}

export function assertNotInFolder(folder: string, known: Known): void {
  checkKnown(known);
  const read = (): [string, Buffer][] => filesIn(folder).map((file) => [path.relative(folder, file), fs.readFileSync(file)]);
  const kept = read();
  assert.ok(kept.length > 0, `${folder} holds no file, so looking there shows nothing`);
  const planted = path.join(folder, 'planted', 'by-the-test.txt');
  fs.mkdirSync(path.dirname(planted));
  try {
    for (const [name, value] of Object.entries(known)) {
      for (const encode of ENCODINGS) {
        fs.writeFileSync(planted, encode(value));
        assert.ok(found(read(), { [name]: value }).some((hit) => hit.includes('by-the-test.txt')), 'the search misses a planted value');
      }
    }
  } finally {
    fs.rmSync(path.dirname(planted), { recursive: true });
  }
  assert.deepEqual(found(kept, known), []);
}
