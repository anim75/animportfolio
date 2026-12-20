import { readSession, unauthorized } from "@/lib/auth";
import { listAll, readBlob, readBuffer, readJson } from "@/lib/store";
import { zipStream } from "@/lib/zip";

// GET ?id=<id>            -> the CV PDF (inline)
// GET ?zip=1&ids=a,b,c    -> a .zip with those CVs (all CVs when ids is empty)
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ID = /^\d+-[a-z0-9]+$/;
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "CV";

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  const url = new URL(req.url);

  if (url.searchParams.get("zip")) {
    let ids = (url.searchParams.get("ids") || "").split(",").filter((x) => ID.test(x));
    if (!ids.length) ids = (await listAll("cvmeta/")).map((b) => (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1]).filter(Boolean);
    const used = new Set<string>();
    async function* files() {
      for (const id of ids) {
        const [meta, pdf] = await Promise.all([readJson<{ name?: string }>(`cvmeta/${id}.json`), readBuffer(`cvs/${id}.pdf`)]);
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
