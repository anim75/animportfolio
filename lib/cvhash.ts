import { createHash } from "node:crypto";
import { B, listAll, mapLimit, newestPerId, putJson, readBuffer, readJson } from "./store";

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

export type DupGroup = { hash: string; keep: string; remove: string[] };

/** Groups of stored CVs with byte-identical PDFs. Keeps the CV that already has a decision, else the oldest. */
export async function duplicateGroups(): Promise<DupGroup[]> {
  await knownHashes(); // make sure every CV has a cvhashed marker
  const marks = await listAll("cvhashed/");
  const metas = new Set((await listAll("cvmeta/")).map((b) => (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1]));
  const byHash = new Map<string, string[]>();
  await mapLimit(marks, 12, async (b) => {
    const id = (b.pathname.match(/^cvhashed\/(.+)\.json$/) || [])[1];
    if (!id || !metas.has(id)) return;
    const j = await readJson<{ h?: string }>(b.pathname, b);
    if (!j?.h) return;
    byHash.set(j.h, [...(byHash.get(j.h) || []), id]);
  });
  const multi = [...byHash.entries()].filter(([, ids]) => ids.length > 1);
  if (!multi.length) return [];
  const reviews = newestPerId(await listAll("cvreview/"), "cvreview/");
  const decided = new Set<string>();
  const ids = multi.flatMap(([, v]) => v).filter((id) => reviews.has(id));
  await mapLimit(ids, 8, async (id) => {
    const r = await readJson<{ status?: string }>(reviews.get(id)!.pathname, reviews.get(id));
    if (r?.status && r.status !== "new") decided.add(id);
  });
  const tsOf = (id: string) => Number(id.split("-")[0]) || 0;
  return multi.map(([hash, list]) => {
    const sorted = [...list].sort((a, b) => Number(decided.has(b)) - Number(decided.has(a)) || tsOf(a) - tsOf(b));
    return { hash, keep: sorted[0], remove: sorted.slice(1) };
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
}
