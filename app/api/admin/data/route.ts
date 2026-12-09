import { readSession, unauthorized } from "@/lib/auth";
import { listAll, mapLimit, newestPerId, readJson } from "@/lib/store";

// Everything the admin panel shows: CVs (+ AI analysis + review) and Innovator Board ideas.
export const dynamic = "force-dynamic";

type Meta = { id: string; ts: number; name: string; phone: string; file: string; size: number };

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const [metaB, aiB, revB, ideaB] = await Promise.all([listAll("cvmeta/"), listAll("cvai/"), listAll("cvreview/"), listAll("ideas/")]);
  const ai = newestPerId(aiB, "cvai/");
  const rev = newestPerId(revB, "cvreview/");

  const cvs = (
    await mapLimit(metaB, 16, async (b) => {
      const m = await readJson<Meta>(b.pathname, b);
      if (!m) return null;
      const [a, r] = await Promise.all([
        ai.get(m.id) ? readJson<Record<string, unknown>>(ai.get(m.id)!.pathname, ai.get(m.id)) : Promise.resolve(null),
        rev.get(m.id) ? readJson<Record<string, unknown>>(rev.get(m.id)!.pathname, rev.get(m.id)) : Promise.resolve(null),
      ]);
      return { ...m, ai: a, review: r };
    })
  ).filter(Boolean);

  const ideas = (await mapLimit(ideaB, 16, (b) => readJson<Record<string, unknown>>(b.pathname, b))).filter(Boolean);

  return Response.json({ cvs, ideas, at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
