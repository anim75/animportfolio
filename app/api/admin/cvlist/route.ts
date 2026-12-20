import { readSession, unauthorized } from "@/lib/auth";
import { listAll, mapLimit, newestPerId, readBlob, readDiag } from "@/lib/store";

// GET /api/admin/cvlist -> a plain page listing every stored CV with open / download links.
// Works straight from the storage listing, so CVs show even if their details can't be read.
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const STATUS: Record<string, string> = { maybe: "Waiting", shortlist: "Shortlisted", interview: "Shortlisted", hired: "Shortlisted", rejected: "Rejected" };

async function quickJson<T>(pathname: string, info: { pathname: string }): Promise<T | null> {
  try {
    const r = await Promise.race([readBlob(pathname, info), new Promise<null>((res) => setTimeout(() => res(null), 6000))]);
    return r ? ((await r.json()) as T) : null;
  } catch (e) {
    readDiag.error = String((e as Error)?.message || e).slice(0, 240);
    return null;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (!readSession(req)) {
    if ((req.headers.get("accept") || "").includes("text/html")) return Response.redirect(new URL("/admin", url), 302);
    return unauthorized();
  }
  readDiag.error = "";
  const want = (url.searchParams.get("status") || "").toLowerCase();
  const [metaB, revB, aiB] = await Promise.all([listAll("cvmeta/"), listAll("cvreview/"), listAll("cvai/")]);
  const rev = newestPerId(revB, "cvreview/");
  const ai = newestPerId(aiB, "cvai/");
  let unread = 0;
  const rows = await mapLimit(metaB, 16, async (b) => {
    const id = (b.pathname.match(/^cvmeta\/(.+)\.json$/) || [])[1] || "";
    const r = rev.get(id), a = ai.get(id);
    const [m, rv, aj] = await Promise.all([
      quickJson<{ name?: string; phone?: string; role?: string; imported?: boolean }>(b.pathname, b),
      r ? quickJson<{ status?: string; ov?: { role?: string } }>(r.pathname, r) : null,
      a ? quickJson<{ name?: string; phone?: string; currentCompany?: string; currentTitle?: string }>(a.pathname, a) : null,
    ]);
    if (!m) unread++;
    return {
      id, ts: Number(id.split("-")[0]) || 0,
      name: (m?.imported && aj?.name) || m?.name || aj?.name || "",
      phone: m?.phone || aj?.phone || "",
      role: rv?.ov?.role || m?.role || "Product",
      status: STATUS[rv?.status || ""] || (r && !rv ? "?" : "To review"),
      job: [aj?.currentTitle, aj?.currentCompany].filter(Boolean).join(" @ "),
    };
  });
  rows.sort((x, y) => y.ts - x.ts);
  const shown = want ? rows.filter((r) => r.status.toLowerCase().startsWith(want)) : rows;
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const tabs = ["", "To review", "Shortlisted", "Waiting", "Rejected"].map((s) => `<a class="${(s.toLowerCase().split(" ")[0] || "") === (want.split(" ")[0] || "") ? "on" : ""}" href="?status=${encodeURIComponent(s.toLowerCase().split(" ")[0])}">${s || "All"} <b>${s ? count(s) : rows.length}</b></a>`).join("");
  const zipBucket = { waiting: "waiting", shortlisted: "shortlisted", rejected: "rejected", to: "new" }[want.split(" ")[0]] || "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>All CVs (${rows.length})</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:0;background:#0f0d1a;color:#ece9f7}main{max-width:1100px;margin:auto;padding:20px}h1{font-size:22px;margin:0 0 6px}.warn{background:#3b2a08;border:1px solid #a16207;color:#fde68a;padding:10px 14px;border-radius:10px;margin:12px 0}.tabs{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.tabs a{padding:7px 14px;border-radius:999px;border:1px solid #3a3550;color:#ece9f7;text-decoration:none}.tabs a.on{background:#7c5cff;border-color:#7c5cff}.tabs b{opacity:.75;margin-left:4px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #2a2640;vertical-align:top}th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#a59fc0}a{color:#b9a6ff}small{color:#a59fc0}.st{font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid #3a3550;white-space:nowrap}.Waiting{color:#eab308}.Shortlisted{color:#22c55e}.Rejected{color:#ef4444}.btn{display:inline-block;margin:6px 0;padding:8px 14px;background:#7c5cff;color:#fff;border-radius:10px;text-decoration:none}</style></head><body><main>
<h1>All CVs in storage: ${rows.length}</h1><small>Listed straight from Vercel Blob · <a href="/admin">back to admin</a></small>
${unread ? `<div class="warn">${unread} CV details couldn't be read right now${readDiag.error ? ` — storage said: <code>${esc(readDiag.error)}</code>` : ""}. Their PDFs may still open.</div>` : ""}
<div class="tabs">${tabs}</div>
${zipBucket ? `<a class="btn" href="/api/admin/cv?zip=1&bucket=${zipBucket}">⬇ Download these ${shown.length} as zip</a>` : `<a class="btn" href="/api/admin/cv?zip=1">⬇ Download all ${rows.length} as zip</a>`}
<table><thead><tr><th>#</th><th>Name</th><th>Phone</th><th>Current job</th><th>Role</th><th>Status</th><th>Received</th><th>CV</th></tr></thead><tbody>
${shown.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name) || "<small>(name not read)</small>"}</td><td>${r.phone ? `<a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>` : ""}</td><td><small>${esc(r.job)}</small></td><td>${esc(r.role)}</td><td><span class="st ${esc(r.status)}">${esc(r.status)}</span></td><td><small>${r.ts ? new Date(r.ts).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" }) : ""}</small></td><td><a href="/api/admin/cv?id=${esc(r.id)}" target="_blank">Open</a> · <a href="/api/admin/cv?id=${esc(r.id)}&download=1">Download</a></td></tr>`).join("")}
</tbody></table></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}
