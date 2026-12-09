import { readSession, unauthorized } from "@/lib/auth";
import { loadCvs, loadIdeas } from "@/lib/admindata";

// Everything the admin panel shows: CVs (+ AI analysis + review) and Innovator Board ideas.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const [cvs, ideas] = await Promise.all([loadCvs(), loadIdeas()]);
  return Response.json({ cvs, ideas, at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
