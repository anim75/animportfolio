import { readSession, unauthorized } from "@/lib/auth";
import { listAll, readBlob, readBuffer } from "@/lib/store";
import { zipStream } from "@/lib/zip";
import { loadCvs } from "@/lib/admindata";

// GET ?id=<id>            -> the CV PDF (inline)
// GET ?zip=1&ids=a,b,c    -> a .zip with those CVs (all CVs when ids is empty)
// GET ?zip=1&bucket=waiting|shortlisted|rejected|new[&role=Product]  -> a .zip of that pipeline bucket
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ID = /^\d+-[a-z0-9]+$/;
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "CV";

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!readSession(req)) {
    // opened as a plain link while signed out: go to the admin sign-in instead of showing an error
    if ((req.headers.get("accept") || "").includes("text/html")) return Response.redirect(new URL("/admin", url), 302);
    return unauthorized();
  }

  if (url.searchParams.get("zip")) {
    let ids = (url.searchParams.get("ids") || "").split(",").filter((x) => ID.test(x));
    const bucket = (url.searchParams.get("bucket") || "").toLowerCase();
    const BK: Record<string, string[]> = { waiting: ["maybe"], hold: ["maybe"], shortlisted: ["shortlist", "interview", "hired"], shortlist: ["shortlist", "interview", "hired"], rejected: ["rejected"], reject: ["rejected"], new: ["new", ""] };
    if (!ids.length && BK[bucket]) {
      const role = url.searchParams.get("role") || "";
      ids = (await loadCvs())
        .filter((c) => {
          const rv = (c.review || {}) as { status?: string; ov?: { role?: string } };
          const r = rv.ov?.role || (c as { role?: string }).role || "Product";
          return BK[bucket].includes(rv.status || "") && (!role || r === role);
        })
        .sort((a, b) => b.ts - a.ts)
        .map((c) => c.id);
      if (!url.searchParams.get("name")) url.searchParams.set("name", bucket === "hold" ? "Waiting" : bucket[0].toUpperCase() + bucket.slice(1));
      if (!ids.length) return new Response(`No CVs in "${bucket}" right now.`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    } else if (!ids.length) ids = (await listAll("cvmeta/")).map((b) => (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1]).filter(Boolean);
    const used = new Set<string>();
    const names = new Map((await loadCvs().catch(() => [])).map((c) => [c.id, c.name] as const));
    async function* files() {
      for (const id of ids) {
        const meta = { name: names.get(id) || "" };
        const pdf = await readBuffer(`cvs/${id}.pdf`);
        if (!pdf) continue;
        let n = safe(meta?.name || id);
        for (let k = 2; used.has(n.toLowerCase()); k++) n = `${safe(meta?.name || id)} (${k})`;
        used.add(n.toLowerCase());
        yield { name: `${n}.pdf`, data: new Uint8Array(pdf) };
      }
    }
    const day = new Date().toISOString().slice(0, 10);
    const tag = (url.searchParams.get("name") || "").replace(/[^A-Za-z0-9 &-]/g, "").trim().replace(/\s+/g, "-").slice(0, 40);
    return new Response(zipStream(files()), {
      headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="CVs-${tag ? tag + "-" : ""}${day}.zip"`, "cache-control": "no-store" },
    });
  }

  const id = url.searchParams.get("id") || "";
  if (!ID.test(id)) return new Response("Not found", { status: 404 });
  const r = await readBlob(`cvs/${id}.pdf`);
  if (!r || !r.body) return new Response("Not found", { status: 404 });
  const dl = url.searchParams.get("download") ? "attachment" : "inline";
  return new Response(r.body, {
    headers: { "content-type": "application/pdf", "content-disposition": `${dl}; filename="cv-${id}.pdf"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
