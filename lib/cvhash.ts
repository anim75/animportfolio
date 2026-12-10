import { createHash } from "node:crypto";
import { listAll, mapLimit, putJson, readBuffer } from "./store";

// Duplicate detection: every stored CV gets a marker cvhash/<sha256>.json -> { id }.

export const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");

export async function markHash(hash: string, id: string) {
  await putJson(`cvhash/${hash}.json`, { id, ts: Date.now() });
}

/** Returns the set of known hashes, creating markers for older CVs that don't have one yet. */
export async function knownHashes(): Promise<Map<string, string>> {
  const [marks, metas] = await Promise.all([listAll("cvhash/"), listAll("cvmeta/")]);
  const map = new Map<string, string>();
  for (const b of marks) {
    const m = b.pathname.match(/^cvhash\/([a-f0-9]{64})\.json$/);
    if (m) map.set(m[1], "");
  }
  if (map.size >= metas.length) return map;
  // backfill: hash CVs whose marker is missing (runs once, then markers exist)
  const ids = metas.map((b) => (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1]).filter(Boolean) as string[];
  const done = await listAll("cvhashed/");
  const doneIds = new Set(done.map((b) => (b.pathname.match(/^cvhashed\/(.+)\.json$/) || [])[1]));
  const todo = ids.filter((id) => !doneIds.has(id));
  await mapLimit(todo, 8, async (id) => {
    const pdf = await readBuffer(`cvs/${id}.pdf`);
    if (!pdf) return;
    const h = sha256(pdf);
    map.set(h, id);
    await markHash(h, id);
    await putJson(`cvhashed/${id}.json`, { h });
  });
  return map;
}
