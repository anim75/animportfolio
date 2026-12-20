import { B, listAll, mapLimit, newestPerId, putJson, readJsonStable, type BlobInfo } from "./store";
import type { CvItem, CvMeta } from "./admindata";

// One-file index of every CV, so the admin panel costs ~2 storage reads per visit instead of ~260.
//
//   cvindex/<ts>.json        snapshot: { at, cvs: { [id]: CvItem & { hash? } } }
//   cvdelta/<ts>-<rand>.json one change: { id, ts, meta? , ai?, review?, hash?, deleted? }
//
// Every write adds a small delta file (never a read-modify-write, so parallel writes can't lose
// each other). Loading = list snapshots + list deltas, read the newest snapshot and the few deltas.
// When deltas pile up they are folded into a new snapshot and removed.
// The original per-CV files (cvmeta/, cvreview/, cvai/, cvhashed/) are still written and are used
// to build the first snapshot.

export type IndexEntry = CvItem & { hash?: string };
type Snapshot = { at: number; cvs: Record<string, IndexEntry> };
type Delta = { id: string; ts: number; meta?: Partial<CvMeta> & Record<string, unknown>; ai?: Record<string, unknown> | null; review?: Record<string, unknown> | null; hash?: string; deleted?: boolean };

const COMPACT_AT = 25;
let memo: { snapPath: string; snap: Snapshot } | null = null;
const deltaMemo = new Map<string, Delta>();

const rand = () => Math.random().toString(36).slice(2, 8);

/** Record a change to one CV. Cheap: one small write. */
export async function addDelta(d: Omit<Delta, "ts">) {
  const ts = Date.now();
  await putJson(`cvdelta/${ts}-${rand()}.json`, { ...d, ts });
}

function apply(cvs: Record<string, IndexEntry>, d: Delta) {
  if (d.deleted) {
    delete cvs[d.id];
    return;
  }
  const cur: IndexEntry = cvs[d.id] || ({ id: d.id, ts: Number(d.id.split("-")[0]) || d.ts, name: "", phone: "", file: "", size: 0, ai: null, review: null } as IndexEntry);
  if (d.meta) Object.assign(cur, d.meta, { id: d.id });
  if (d.ai !== undefined) cur.ai = d.ai;
  if (d.review !== undefined) cur.review = d.review;
  if (d.hash) cur.hash = d.hash;
  cvs[d.id] = cur;
}

/** Builds the first snapshot from the per-CV files (one-time, reads every file once). */
async function rebuild(): Promise<{ snap: Snapshot; complete: boolean }> {
  const started = Date.now() - 60_000; // re-apply any change written while this runs
  const [metaB, aiB, revB, hashB] = await Promise.all([listAll("cvmeta/"), listAll("cvai/"), listAll("cvreview/"), listAll("cvhashed/")]);
  const ai = newestPerId(aiB, "cvai/");
  const rev = newestPerId(revB, "cvreview/");
  const hashed = new Map(hashB.map((b) => [(b.pathname.match(/^cvhashed\/(.+)\.json$/) || [])[1], b] as const));
  let complete = true;
  const cvs: Record<string, IndexEntry> = {};
  await mapLimit(metaB, 10, async (b) => {
    const id = (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1];
    if (!id) return;
    const a = ai.get(id), r = rev.get(id), h = hashed.get(id);
    const [m, aj, rj, hj] = await Promise.all([
      readJsonStable<CvMeta>(b.pathname, b),
      a ? readJsonStable<Record<string, unknown>>(a.pathname, a) : null,
      r ? readJsonStable<Record<string, unknown>>(r.pathname, r) : null,
      h ? readJsonStable<{ h?: string }>(h.pathname, h) : null,
    ]);
    if (!m || aj === undefined || rj === undefined) complete = false;
    cvs[id] = { ...(m || { id, ts: Number(id.split("-")[0]) || 0, name: "", phone: "", file: "", size: 0 }), id, ai: aj ?? null, review: rj ?? null, ...(hj?.h ? { hash: hj.h } : {}) };
  });
  return { snap: { at: started, cvs }, complete };
}

/** All CVs. `partial` is true when some details couldn't be read (storage problem). */
export async function loadIndex(): Promise<{ cvs: IndexEntry[]; partial: boolean }> {
  const [snaps, deltas] = await Promise.all([listAll("cvindex/"), listAll("cvdelta/")]);
  const newest = snaps.sort((a, b) => a.pathname.localeCompare(b.pathname)).at(-1);
  let snap: Snapshot | undefined;
  let partial = false;

  if (newest) {
    if (memo?.snapPath === newest.pathname) snap = memo.snap;
    else {
      snap = await readJsonStable<Snapshot>(newest.pathname, newest);
      if (snap) memo = { snapPath: newest.pathname, snap };
    }
    if (!snap) return { cvs: [], partial: true };
  } else {
    const built = await rebuild();
    snap = built.snap;
    partial = !built.complete;
    if (built.complete) {
      const p = `cvindex/${String(snap.at).padStart(15, "0")}.json`;
      await putJson(p, snap).catch(() => {});
      memo = { snapPath: p, snap };
    }
  }

  // deltas written after the snapshot (older ones are already folded in)
  const pending = deltas.filter((b) => Number((b.pathname.match(/^cvdelta\/(\d+)-/) || [])[1]) > snap!.at - 1).sort((a, b) => a.pathname.localeCompare(b.pathname));
  const read = await mapLimit(pending, 8, async (b: BlobInfo) => {
    if (deltaMemo.has(b.pathname)) return deltaMemo.get(b.pathname)!;
    const d = await readJsonStable<Delta>(b.pathname, b);
    if (d) deltaMemo.set(b.pathname, d);
    else partial = true;
    return d;
  });
  const cvs: Record<string, IndexEntry> = { ...snap.cvs };
  for (const id of Object.keys(cvs)) cvs[id] = { ...cvs[id] };
  for (const d of read) if (d) apply(cvs, d);

  // fold deltas into a new snapshot when there are many, then tidy up old files
  if (!partial && read.length >= COMPACT_AT) {
    const lastTs = Math.max(...read.map((d) => (d ? d.ts : 0)));
    const next: Snapshot = { at: lastTs + 1, cvs };
    const p = `cvindex/${String(next.at).padStart(15, "0")}.json`;
    try {
      await putJson(p, next);
      memo = { snapPath: p, snap: next };
      const old = [...snaps.map((b) => b.url || b.pathname), ...deltas.filter((b) => Number((b.pathname.match(/^cvdelta\/(\d+)-/) || [])[1]) <= lastTs).map((b) => b.url || b.pathname)];
      for (let i = 0; i < old.length; i += 100) await B.del(old.slice(i, i + 100));
    } catch {
      /* try again next time */
    }
  }
  return { cvs: Object.values(cvs).sort((a, b) => b.ts - a.ts), partial };
}

/** Throw away the snapshot so the next load rebuilds it from the per-CV files. */
export async function resetIndex() {
  const [snaps, deltas] = await Promise.all([listAll("cvindex/"), listAll("cvdelta/")]);
  const all = [...snaps, ...deltas].map((b) => b.url || b.pathname);
  for (let i = 0; i < all.length; i += 100) await B.del(all.slice(i, i + 100));
  memo = null;
  deltaMemo.clear();
}
