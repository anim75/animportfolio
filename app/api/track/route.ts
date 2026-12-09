import { after } from "next/server";
import { deviceOf, flushViews, recordView, refHost, visitorId } from "@/lib/traffic";

// Page-view beacon: { p: path, r: referrer }
export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|vercel/i;

export async function POST(req: Request) {
  const ua = req.headers.get("user-agent") || "";
  if (BOT.test(ua)) return new Response(null, { status: 204 });
  const body = await req.json().catch(() => null);
  const path = typeof body?.p === "string" ? body.p.split("?")[0].slice(0, 120) || "/" : "/";
  if (path.startsWith("/admin") || path.startsWith("/api")) return new Response(null, { status: 204 });
  const ts = Date.now();
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const host = new URL(req.url).hostname;
  const ref = refHost(typeof body?.r === "string" ? body.r : "", host) || "Direct";
  const country = req.headers.get("x-vercel-ip-country") || "??";
  if (recordView([ts, path, ref, country, deviceOf(ua), visitorId(ip, ua, ts)])) after(flushViews);
  return new Response(null, { status: 204 });
}
