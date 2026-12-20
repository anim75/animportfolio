import { readSession, unauthorized } from "@/lib/auth";
import { loadIdeas } from "@/lib/admindata";
import { loadIndex } from "@/lib/cvindex";
import { readDiag } from "@/lib/store";

// Everything the admin panel shows: CVs (+ AI analysis + review) and Innovator Board ideas.
// CVs come from the one-file index (lib/cvindex.ts): ~2 storage reads instead of one per file.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  readDiag.error = "";
  const [{ cvs, partial }, ideas] = await Promise.all([loadIndex(), loadIdeas().catch(() => [])]);
  return Response.json(
    { cvs, ideas, failed: [], unreadable: partial ? 1 : 0, readError: partial ? readDiag.error || "some details could not be read" : "", at: Date.now() },
    { headers: { "cache-control": "no-store" } },
  );
}
