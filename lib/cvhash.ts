import { createHash } from "node:crypto";
import { B, listAll, mapLimit, putJson, readBuffer } from "./store";
import { addDelta, loadIndex } from "./cvindex";

// Duplicate detection: every stored CV gets a marker cvhash/<sha256>.json -> { id }.

export const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");

export async function markHash(hash: string, id: string) {
  await putJson(`cvhash/${hash}.json`, { id, ts: Date.now() });
}

/** Known PDF hashes (from the CV index), hashing older CVs that don't have one yet (one-time). */
export async function knownHashes(): Promise<Map<string, string>> {
  const { cvs } = await loadIndex();
  const map = new Map<string, string>();
  for (const c of cvs) if (c.hash) map.set(c.hash, c.id);
  const todo = cvs.filter((c) => !c.hash).slice(0, 40);
  await mapLimit(todo, 6, async (c) => {
    const pdf = await readBuffer(`cvs/${c.id}.pdf`);
    if (!pdf) return;
    const h = sha256(pdf);
    map.set(h, c.id);
    await markHash(h, c.id);
    await putJson(`cvhashed/${c.id}.json`, { h });
    await addDelta({ id: c.id, hash: h });
  });
  return map;
}

export type DupGroup = { hash: string; keep: string; remove: string[] };

/** Groups of stored CVs with byte-identical PDFs. Keeps the CV that already has a decision, else the oldest. */
export async function duplicateGroups(): Promise<DupGroup[]> {
  await knownHashes();
  const { cvs } = await loadIndex();
  const byHash = new Map<string, typeof cvs>();
  for (const c of cvs) if (c.hash) byHash.set(c.hash, [...(byHash.get(c.hash) || []), c]);
  const decided = (c: (typeof cvs)[number]) => {
    const st = (c.review as { status?: string } | null)?.status;
    return !!st && st !== "new";
  };
  return [...byHash.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([hash, list]) => {
      const sorted = [...list].sort((a, b) => Number(decided(b)) - Number(decided(a)) || a.ts - b.ts);
      return { hash, keep: sorted[0].id, remove: sorted.slice(1).map((c) => c.id) };
    });
}

/** Deletes every stored file of the given CV ids (PDF, details, AI results, decisions, markers). */
export async function deleteCvs(ids: string[]) {
  const paths: string[] = [];
  for (const id of ids) {
    paths.push(`cvs/${id}.pdf`, `cvmeta/${id}.json`, `cvhashed/${id}.json`);
    for (const p of ["cvai/", "cvreview/"]) for (const b of await listAll(`${p}${id}/`)) paths.push(b.url || b.pathname);
  }
  for (let i = 0; i < paths.length; i += 100) await B.del(paths.slice(i, i + 100));
  for (const id of ids) await addDelta({ id, deleted: true });
}
