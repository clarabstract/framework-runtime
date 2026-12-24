// The image a revision runs, taken apart from what is stored in the image repository.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Deployment } from './deployment.ts';
import { snapshot } from './snapshot.ts';

export interface StoredImage {
  config: any;
  /** The content of each file, by its path in the image. */
  files: Map<string, Buffer>;
}

export async function runningImage(d: Deployment): Promise<StoredImage> {
  const { image } = d.cloudRun;
  const digest = /@(sha256:[0-9a-f]{64})$/.exec(image)?.[1];
  const stored = d.w.google.registry.image('us-west1', `${d.w.name}-images`);
  const manifest = stored?.manifests.get(digest);
  assert.ok(manifest, `the revision runs ${image}, which isn't in the service's repository`);
  const { config, layers } = JSON.parse(manifest.toString());
  const { extract } = createRequire(path.join(snapshot().folder, 'package.json'))('tar-stream');
  const files = new Map<string, Buffer>();
  // The setup's own two layers are the last; the fake registry's base image isn't a real archive.
  for (const { digest: layer } of layers.slice(-2)) {
    const unpack = extract();
    unpack.end(gunzipSync(stored.blobs.get(layer)));
    for await (const entry of unpack) {
      const parts: Buffer[] = [];
      for await (const part of entry) parts.push(part);
      if (entry.header.type === 'file') files.set(entry.header.name, Buffer.concat(parts));
    }
  }
  return { config: JSON.parse(stored.blobs.get(config.digest).toString()), files };
}
