import type { Exercise } from '../db';
import catalog from './demo-catalog.json';

/** A 3D exercise demo. The catalog and its files are made by scripts/build-demos.mjs. */
export interface Demo {
  id: string;
  /** The library's own name, which can differ a little from the user's exercise. */
  name: string;
  /** Names of our exercises this demo fits. */
  names: string[];
  muscles: Array<{ name: string; share: number }>;
  mistakes: Array<{ id: string; label: string; region: string }>;
  /** Files needed to play it, relative to DEMO_PATH. Many are shared between demos. */
  files: string[];
}

/** Files under this path are kept in DEMO_CACHE the first time they are used (see runtimeCaching in vite.config.ts). */
export const DEMO_PATH = 'demos/v1';
const DEMO_CACHE = 'exercise-demos';
const PARALLEL_DOWNLOADS = 4;

const sizes: Record<string, number> = catalog.files;
const fileUrl = (file: string) => new URL(`${DEMO_PATH}/${file}`, document.baseURI).href;
export const totalBytes = (files: Iterable<string>) => [...files].reduce((sum, f) => sum + (sizes[f] ?? 0), 0);

const SHORT: Record<string, string> = { db: 'dumbbell', bb: 'barbell' };

/** Ignores case, punctuation, plurals and word order, so "Incline DB Press" and "dumbbell incline press" are the same. */
function nameKey(name: string): string {
  return name.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => SHORT[w] ?? (/[^s]s$/.test(w) ? w.slice(0, -1) : w))
    .sort().join(' ');
}

const byName = new Map((catalog.demos as Demo[]).flatMap((d) => [d.name, ...d.names].map((n) => [nameKey(n), d] as const)));

export function demoFor(exercise: Pick<Exercise, 'name'> | undefined): Demo | undefined {
  return exercise && byName.get(nameKey(exercise.name));
}

const filesFor = (exercises: Exercise[]) => new Set(exercises.flatMap((e) => demoFor(e)?.files ?? []));

/** Cache Storage only exists over HTTPS or on localhost. */
export const canStoreDemos = () => 'caches' in globalThis;

/** Files needed for the demos of `exercises` that aren't on this phone yet. */
export async function missingFiles(exercises: Exercise[]): Promise<string[]> {
  const cache = await caches.open(DEMO_CACHE);
  const stored = new Set((await cache.keys()).map((r) => r.url));
  return [...filesFor(exercises)].filter((f) => !stored.has(fileUrl(f)));
}

/** Removes stored files that no demo of `exercises` uses, e.g. after an exercise was deleted. */
export async function pruneDemos(exercises: Exercise[]): Promise<void> {
  const cache = await caches.open(DEMO_CACHE);
  const needed = new Set([...filesFor(exercises)].map(fileUrl));
  await Promise.all((await cache.keys()).filter((r) => !needed.has(r.url)).map((r) => cache.delete(r)));
}

export async function removeDemos(): Promise<void> {
  await caches.delete(DEMO_CACHE);
}

/** Downloads and stores `files`. Files that finished stay stored when it fails, so trying again continues from there. */
export async function downloadFiles(files: string[], onProgress: (doneBytes: number) => void): Promise<void> {
  const cache = await caches.open(DEMO_CACHE);
  const queue = [...files];
  let done = 0;
  const worker = async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const res = await fetch(fileUrl(file));
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      await cache.put(fileUrl(file), res);
      done += sizes[file] ?? 0;
      onProgress(done);
    }
  };
  try {
    await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker));
  } finally {
    queue.length = 0; // after a failure, stop the other workers too
  }
}
