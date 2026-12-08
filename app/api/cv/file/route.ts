import { readBlob } from "../blob";

// Private CV download: /api/cv/file?id=<id>&key=ADMIN_KEY
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = process.env.ADMIN_KEY;
  const id = url.searchParams.get("id") || "";
  if (!key || url.searchParams.get("key") !== key || !/^\d+-[a-z0-9]+$/.test(id)) return new Response("Not found", { status: 404 });
  const r = await readBlob(`cvs/${id}.pdf`);
  if (!r || !r.body) return new Response("Not found", { status: 404 });
  return new Response(r.body, {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="cv-${id}.pdf"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
