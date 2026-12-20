import { readSession, unauthorized } from "@/lib/auth";
import { loadCvsChecked, loadIdeas } from "@/lib/admindata";
import { readDiag } from "@/lib/store";

// Everything the admin panel shows: CVs (+ AI analysis + review) and Innovator Board ideas.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  readDiag.error = "";
  const [{ cvs, failed, unreadable }, ideas] = await Promise.all([loadCvsChecked(), loadIdeas().catch(() => [])]);
  return Response.json({ cvs, ideas, failed, unreadable, readError: unreadable || failed.length ? readDiag.error : "", at: Date.now() }, { headers: { "cache-control": "no-store" } });
}
