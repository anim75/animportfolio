import { put } from "@vercel/blob";
import { after } from "next/server";
import { readSession, unauthorized } from "@/lib/auth";
import { analysePdf, gatewayToken } from "@/lib/analyze";
import { deleteCvs, duplicateGroups, knownHashes, markHash, sha256 } from "@/lib/cvhash";
import { putJson } from "@/lib/store";
import { addDelta } from "@/lib/cvindex";

// Admin CV import: one PDF per request. Skips exact duplicates (same file content).
// GET  -> { hashes: [...] } so the panel can skip duplicates before uploading
// POST -> multipart { cv: File, role } -> { status: "added" | "duplicate", item? }
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX = 4 * 1024 * 1024;
const ROLES = ["Product", "DCB & VAS Business"];

function nameFromFile(f: string) {
  let n = f.replace(/\.pdf$/i, "").replace(/[_\-.]+/g, " ").replace(/\(\d+\)|\b\d+\b/g, " ");
  n = n.replace(/\b(cv|resume|résumé|curriculum vitae|updated|final|new|latest|copy|of|pm|ba|kam|bizops|product|manager|designer|executive|growth|ui|ux)\b/gi, " ");
  n = n.replace(/\s+/g, " ").trim();
  return n ? n.split(" ").map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ").slice(0, 60) : "Imported CV";
}

export async function GET(req: Request) {
  if (!readSession(req)) return unauthorized();
  if (new URL(req.url).searchParams.get("dups")) return Response.json({ groups: await duplicateGroups() }, { headers: { "cache-control": "no-store" } });
  const map = await knownHashes();
  return Response.json({ hashes: [...map.keys()] }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const s = readSession(req);
  if (!s) return unauthorized();
  // { action: "dedupe" }: remove duplicate copies of stored CVs, keeping one of each
  if ((req.headers.get("content-type") || "").includes("application/json")) {
    const b = await req.json().catch(() => null);
    if (b?.action !== "dedupe") return Response.json({ error: "Unknown action" }, { status: 400 });
    const groups = await duplicateGroups();
    const remove = groups.flatMap((g) => g.remove);
    await deleteCvs(remove);
    await Promise.all(groups.map((g) => markHash(g.hash, g.keep)));
    return Response.json({ removed: remove, groups: groups.length });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("cv");
  const role = String(form?.get("role") || "Product");
  if (!(file instanceof File) || !file.size) return Response.json({ error: "No file" }, { status: 400 });
  if (file.size > MAX) return Response.json({ error: "PDF must be 4 MB or smaller" }, { status: 400 });
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") return Response.json({ error: "Not a PDF file" }, { status: 400 });

  const hash = sha256(buf);
  const known = await knownHashes();
  if (known.has(hash)) return Response.json({ status: "duplicate" });

  const ts = Date.now();
  const id = `${ts}-${Math.random().toString(36).slice(2, 8)}`;
  const fname = (file.name || "cv.pdf").replace(/[^\w.\- ]+/g, "_").slice(0, 80);
  const meta = { id, ts, name: nameFromFile(file.name || ""), phone: "", role: ROLES.includes(role) ? role : "Product", file: fname, size: file.size, imported: true, importedBy: s.n || s.e };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const opts: any = { access: "private", addRandomSuffix: false };
  await put(`cvs/${id}.pdf`, buf, { ...opts, contentType: "application/pdf" });
  await put(`cvmeta/${id}.json`, JSON.stringify(meta), { ...opts, contentType: "application/json" });
  await markHash(hash, id);
  await putJson(`cvhashed/${id}.json`, { h: hash });
  await addDelta({ id, meta, hash }).catch(() => {});

  const token = gatewayToken(req);
  after(async () => {
    try {
      const a = await analysePdf(buf, fname, token);
      await putJson(`cvai/${id}/${a.ts}.json`, a);
      await addDelta({ id, ai: a as unknown as Record<string, unknown> });
    } catch {
      /* can be analysed later from the panel */
    }
  });
  return Response.json({ status: "added", item: { ...meta, ai: null, review: null } });
}
