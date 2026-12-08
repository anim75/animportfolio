import { B, readBlob } from "../blob";

// Private list of every CV dropped:  /api/cv/export?key=ADMIN_KEY  (add &format=csv for a CSV)
export const dynamic = "force-dynamic";

type Cv = { id: string; ts: number; name: string; phone: string; file: string; size: number };

const esc = (s: string) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
const csvCell = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
const dhaka = (ts: number) =>
  new Date(ts).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = process.env.ADMIN_KEY;
  if (!key || url.searchParams.get("key") !== key) return new Response("Not found", { status: 404 });

  const cvs: Cv[] = [];
  let cursor: string | undefined;
  do {
    const res = await B.list({ prefix: "cvmeta/", cursor, limit: 1000 });
    const batch = await Promise.all(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      res.blobs.map(async (b: any) => {
        try {
          const r = await readBlob(b.pathname);
          return r ? ((await r.json()) as Cv) : null;
        } catch {
          return null;
        }
      }),
    );
    for (const c of batch) if (c) cvs.push(c);
    cursor = res.hasMore ? res.cursor : undefined;
  } while (cursor);
  cvs.sort((a, b) => b.ts - a.ts);

  const link = (c: Cv) => `${url.origin}/api/cv/file?id=${c.id}&key=${encodeURIComponent(key)}`;
  if (url.searchParams.get("format") === "csv") {
    const rows = [["Date (Dhaka)", "Name", "Phone", "File", "CV link"]].concat(cvs.map((c) => [dhaka(c.ts), c.name, c.phone, c.file, link(c)]));
    return new Response("﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="cvs-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
    });
  }
  const body = cvs
    .map((c, n) => `<tr><td>${n + 1}</td><td>${esc(dhaka(c.ts))}</td><td>${esc(c.name)}</td><td><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></td><td><a href="${esc(link(c))}" target="_blank">📄 ${esc(c.file)}</a></td></tr>`)
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Dropped CVs</title>
<style>body{font-family:system-ui,sans-serif;background:#0d0c14;color:#eee;margin:0;padding:24px}h1{font-size:22px;margin:0 0 4px}p{color:#aaa;margin:0 0 18px}a{color:#9cc4ff}a.b{display:inline-block;background:#fff;color:#111;padding:10px 16px;border-radius:999px;text-decoration:none;font-weight:600;margin-bottom:18px}
.w{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:640px;font-size:14px}th,td{border-bottom:1px solid #2a2838;padding:10px 12px;text-align:left}th{color:#bbb;font-weight:600;background:#17151f}</style></head>
<body><h1>Dropped CVs</h1><p>${cvs.length} CV${cvs.length === 1 ? "" : "s"} · private view, don't share this link</p>
<a class="b" href="?key=${encodeURIComponent(key)}&format=csv">⬇ Download CSV</a>
<div class="w"><table><thead><tr><th>#</th><th>Date (Dhaka)</th><th>Name</th><th>Phone</th><th>CV</th></tr></thead><tbody>${body || '<tr><td colspan="5">No CVs yet.</td></tr>'}</tbody></table></div></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
