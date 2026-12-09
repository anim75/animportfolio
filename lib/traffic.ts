import { createHash } from "node:crypto";
import { B } from "./store";

// Lightweight page-view tracking (temporary until Vercel Web Analytics is on).
// Views are buffered in memory per server instance and written to Blob in small batches
// (traffic/<ts>-<rand>.json) to keep storage operations low.

export type View = [ts: number, path: string, ref: string, country: string, device: string, visitor: string];

const MAX_BATCH = 100;
const MAX_AGE = 30 * 60 * 1000;

const g = globalThis as unknown as { __tiViews?: View[]; __tiFirst?: number };
g.__tiViews ||= [];

export function pendingViews(): View[] {
  return g.__tiViews || [];
}

export function recordView(v: View): boolean {
  const buf = g.__tiViews!;
  if (!buf.length) g.__tiFirst = v[0];
  buf.push(v);
  return buf.length >= MAX_BATCH || v[0] - (g.__tiFirst || v[0]) >= MAX_AGE;
}

export async function flushViews() {
  const buf = g.__tiViews!;
  if (!buf.length) return;
  const batch = buf.splice(0, buf.length);
  g.__tiFirst = undefined;
  try {
    await B.put(`traffic/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`, JSON.stringify(batch), {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
    });
  } catch {
    buf.unshift(...batch); // keep for the next flush
  }
}

export function visitorId(ip: string, ua: string, ts: number) {
  const day = new Date(ts).toISOString().slice(0, 10);
  return createHash("sha256").update(`${ip}|${ua}|${day}|ti-traffic`).digest("base64url").slice(0, 12);
}

export function deviceOf(ua: string) {
  if (/ipad|tablet/i.test(ua)) return "Tablet";
  if (/mobi|android|iphone/i.test(ua)) return "Mobile";
  return "Desktop";
}

export function refHost(ref: string, self: string) {
  try {
    const h = new URL(ref).hostname.replace(/^www\./, "");
    if (!h || h === self.replace(/^www\./, "")) return "";
    if (/(^|\.)linkedin\.com$|lnkd\.in$/.test(h)) return "LinkedIn";
    if (/(^|\.)facebook\.com$|fb\.me$|m\.facebook\.com$/.test(h)) return "Facebook";
    if (/(^|\.)google\./.test(h)) return "Google";
    if (/(^|\.)whatsapp\.com$|wa\.me$/.test(h)) return "WhatsApp";
    if (/(^|\.)t\.co$|(^|\.)x\.com$|twitter\.com$/.test(h)) return "X / Twitter";
    if (/(^|\.)instagram\.com$/.test(h)) return "Instagram";
    return h;
  } catch {
    return "";
  }
}
