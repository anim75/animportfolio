import { addDelta } from "@/lib/cvindex";
import { readSession, unauthorized } from "@/lib/auth";
import { putJson } from "@/lib/store";

// Save the reviewer's decision for a CV: status, star rating, note and manual corrections.
export const dynamic = "force-dynamic";

const STATUS = ["new", "shortlist", "maybe", "interview", "rejected", "hired"];
const OV_KEYS = ["role", "targetPosition", "experienceYears", "digitalProduct", "bachelor", "bsc", "location", "gender", "age", "ux", "technical", "business", "productFit"];

export async function POST(req: Request) {
  const s = readSession(req);
  if (!s) return unauthorized();
  const b = await req.json().catch(() => null);
  const id = typeof b?.id === "string" ? b.id : "";
  if (!/^\d+-[a-z0-9]+$/.test(id)) return Response.json({ error: "Bad id" }, { status: 400 });
  const ov: Record<string, unknown> = {};
  if (b.ov && typeof b.ov === "object") for (const k of OV_KEYS) if (k in b.ov) ov[k] = b.ov[k];
  if ("role" in ov && !["Product", "DCB & VAS Business"].includes(ov.role as string)) delete ov.role;
  const review = {
    status: STATUS.includes(b.status) ? b.status : "new",
    star: Math.max(0, Math.min(5, Number(b.star) || 0)),
    note: typeof b.note === "string" ? b.note.slice(0, 2000) : "",
    ov,
    by: s.n || s.e,
    ts: Date.now(),
  };
  await putJson(`cvreview/${id}/${review.ts}.json`, review);
  await addDelta({ id, review }).catch(() => {});
  return Response.json({ review });
}
