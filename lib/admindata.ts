import { listAll, mapLimit, newestPerId, readJson, readJsonStable } from "./store";
import type { View } from "./traffic";

export type CvMeta = { id: string; ts: number; name: string; phone: string; role?: string; file: string; size: number };
export type CvItem = CvMeta & { ai: Record<string, unknown> | null; review: Record<string, unknown> | null };

export async function loadCvs(): Promise<CvItem[]> {
  const { loadIndex } = await import("./cvindex");
  return (await loadIndex()).cvs;
}

/** CVs with AI + review. `failed` lists CV ids whose saved decision could not be read this time. */
export async function loadCvsChecked(): Promise<{ cvs: CvItem[]; failed: string[]; unreadable: number }> {
  const failed: string[] = [];
  let unreadable = 0;
  const [metaB, aiB, revB] = await Promise.all([listAll("cvmeta/"), listAll("cvai/"), listAll("cvreview/")]);
  const ai = newestPerId(aiB, "cvai/");
  const rev = newestPerId(revB, "cvreview/");
  const out = await mapLimit(metaB, 10, async (b) => {
    let m = await readJsonStable<CvMeta>(b.pathname, b);
    if (!m) {
      // details couldn't be read right now: still list the CV so it never disappears from the panel
      const id = (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1];
      if (!id) return null;
      unreadable++;
      m = { id, ts: Number(id.split("-")[0]) || 0, name: "", phone: "", file: "", size: 0 };
    }
    const a = ai.get(m.id);
    const r = rev.get(m.id);
    const [aj, rj] = await Promise.all([a ? readJsonStable<Record<string, unknown>>(a.pathname, a) : null, r ? readJsonStable<Record<string, unknown>>(r.pathname, r) : null]);
    if (r && rj === undefined) failed.push(m.id);
    return { ...m, ai: aj ?? null, review: rj ?? null };
  });
  return { cvs: out.filter((x): x is CvItem => !!x), failed, unreadable };
}

export async function loadIdeas() {
  const b = await listAll("ideas/");
  return (await mapLimit(b, 16, (x) => readJson<Record<string, unknown>>(x.pathname, x))).filter(Boolean) as Record<string, unknown>[];
}

export async function loadViews(days: number): Promise<View[]> {
  const since = Date.now() - days * 86400000;
  const blobs = (await listAll("traffic/")).filter((b) => {
    const m = b.pathname.match(/^traffic\/(\d+)-/);
    return m && Number(m[1]) >= since - 86400000;
  });
  const parts = await mapLimit(blobs, 16, (b) => readJson<View[]>(b.pathname, b));
  return parts.flatMap((p) => p || []).filter((v) => v[0] >= since);
}
