import { readSession, unauthorized } from "@/lib/auth";
import { loadCvsChecked, loadIdeas } from "@/lib/admindata";

// Everything the admin panel shows: CVs (+ AI analysis + review) and Innovator Board ideas.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const [{ cvs, failed }, ideas] = await Promise.all([loadCvsChecked(), loadIdeas()]);
  return Response.json({ cvs, ideas, failed, at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
