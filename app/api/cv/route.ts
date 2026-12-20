import { put } from "@vercel/blob";
import { after } from "next/server";
import { analysePdf, gatewayToken } from "@/lib/analyze";
import { listAll, putJson } from "@/lib/store";
import { markHash, sha256 } from "@/lib/cvhash";
import { addDelta } from "@/lib/cvindex";

// Drop CV: stores the PDF + details in the private Blob store and mirrors a row to Google Sheets.
//   cvs/<id>.pdf        the CV file (private)
//   cvmeta/<id>.json    { id, ts, name, phone, file, size }
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// GET: public count of CVs received (cached for 5 minutes per instance)
let counted: { n: number; at: number } | null = null;
export async function GET() {
  if (!counted || Date.now() - counted.at > 5 * 60_000) {
    try {
      counted = { n: (await listAll("cvmeta/")).length, at: Date.now() };
    } catch {
      if (!counted) return Response.json({ count: null }, { status: 503 });
    }
  }
  return Response.json({ count: counted.n }, { headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } });
}

const MAX = 4 * 1024 * 1024;
const ROLES = ["Product", "DCB & VAS Business"]; // Vercel functions accept bodies up to 4.5 MB
const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "bad_request" }, { status: 400 });
  if (clean(form.get("website"), 50)) return Response.json({ ok: true }); // honeypot

  const name = clean(form.get("name"), 60);
  const phone = clean(form.get("phone"), 24);
  const role = clean(form.get("role"), 40);
  const file = form.get("cv");
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2) return Response.json({ error: "Please enter your name." }, { status: 400 });
  if (!/^[+\d][\d\s()-]*$/.test(phone) || digits.length < 8 || digits.length > 15)
    return Response.json({ error: "Please enter a valid phone number." }, { status: 400 });
  if (!ROLES.includes(role)) return Response.json({ error: "Please select the role you are applying for." }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Please attach your CV as a PDF." }, { status: 400 });
  if (file.size > MAX) return Response.json({ error: "PDF must be 4 MB or smaller." }, { status: 400 });

  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") return Response.json({ error: "Only PDF files are accepted." }, { status: 400 });

  const ts = Date.now();
  const id = `${ts}-${Math.random().toString(36).slice(2, 8)}`;
  const fname = (file.name || "cv.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 80);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts: any = { access: "private", addRandomSuffix: false };
    await put(`cvs/${id}.pdf`, buf, { ...opts, contentType: "application/pdf" });
    await put(`cvmeta/${id}.json`, JSON.stringify({ id, ts, name, phone, role, file: fname, size: file.size }), { ...opts, contentType: "application/json" });
    const h = sha256(buf);
    await markHash(h, id);
    await putJson(`cvhashed/${id}.json`, { h });
    await addDelta({ id, meta: { id, ts, name, phone, role, file: fname, size: file.size }, hash: h }).catch(() => {});
  } catch {
    return Response.json({ error: "Upload failed, please try again." }, { status: 500 });
  }

  // Read the CV with AI in the background so it shows up analysed in the admin panel.
  const token = gatewayToken(req);
  after(async () => {
    try {
      const a = await analysePdf(buf, fname, token);
      await putJson(`cvai/${id}/${a.ts}.json`, a);
      await addDelta({ id, ai: a as unknown as Record<string, unknown> });
    } catch {
      /* the admin panel can retry analysis later */
    }
  });

  // Mirror to Google Sheets (same Apps Script web app as the Idea Lab), if configured.
  const hook = process.env.SHEET_WEBHOOK_URL;
  if (hook) {
    const origin = new URL(req.url).origin;
    const link = `${origin}/api/cv/file?id=${id}&key=${encodeURIComponent(process.env.ADMIN_KEY || "")}`;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000);
      await fetch(hook, {
        method: "POST",
        headers: { "content-type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ type: "cv", secret: process.env.SHEET_WEBHOOK_SECRET || "", date: new Date(ts).toISOString(), name, phone, role, file: fname, link, key: id }),
        redirect: "follow",
        signal: ctrl.signal,
      });
      clearTimeout(t);
    } catch {
      /* the CV is already saved; the sheet copy is best-effort */
    }
  }
  return Response.json({ ok: true });
}
