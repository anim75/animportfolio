import * as blob from "@vercel/blob";

// Thin helpers over the private Vercel Blob store.
// Records that change (users, reviews, AI analyses) are written as new timestamped files
// (<prefix>/<id>/<ts>.json) and the newest one wins, so nothing is ever overwritten or served stale.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const B: any = blob;

export type BlobInfo = { pathname: string; url?: string; downloadUrl?: string; size?: number; uploadedAt?: string };

export async function listAll(prefix: string): Promise<BlobInfo[]> {
  const out: BlobInfo[] = [];
  let cursor: string | undefined;
  do {
    const res = await B.list({ prefix, cursor, limit: 1000 });
    out.push(...(res.blobs as BlobInfo[]));
    cursor = res.hasMore ? res.cursor : undefined;
  } while (cursor);
  return out;
}

/** Last reason a blob read failed (shown in the admin panel to diagnose storage problems). */
export const readDiag = { error: "", failures: 0 };

export async function readBlob(pathname: string, info?: BlobInfo): Promise<Response | null> {
  if (typeof B.get === "function") {
    try {
      const r = await B.get(pathname, { access: "private" });
      const body = r?.stream ?? r?.body;
      if (body) return new Response(body);
      if (r && typeof r.arrayBuffer === "function") return new Response(await r.arrayBuffer());
    } catch (e) {
      readDiag.error = `get: ${String((e as Error)?.message || e).slice(0, 240)}`;
    }
  }
  let b = info;
  if (!b || !(b.downloadUrl || b.url)) {
    const res = await B.list({ prefix: pathname, limit: 1 });
    b = res.blobs?.[0];
  }
  if (!b) return null;
  const f = await fetch((b.downloadUrl || b.url) as string, {
    headers: { authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` },
    cache: "no-store",
  });
  if (!f.ok) {
    readDiag.error = `fetch ${f.status}: ${(await f.text().catch(() => "")).slice(0, 200)}`;
    return null;
  }
  return f;
}

export async function readJson<T>(pathname: string, info?: BlobInfo): Promise<T | null> {
  try {
    const r = await readBlob(pathname, info);
    return r ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jsonCache = new Map<string, unknown>();

/**
 * Reads a JSON blob that never changes once written (versioned records, CV details).
 * Retries a few times so a momentary read failure doesn't make a saved decision look lost,
 * and keeps the result in memory so warm instances don't re-read hundreds of files.
 * Returns undefined when the blob could not be read at all.
 */
export async function readJsonStable<T>(pathname: string, info?: BlobInfo): Promise<T | undefined> {
  const key = `${pathname}|${info?.uploadedAt || ""}`;
  if (jsonCache.has(key)) return jsonCache.get(key) as T;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await readBlob(pathname, info);
      if (r) {
        const j = (await r.json()) as T;
        if (jsonCache.size > 5000) jsonCache.clear();
        jsonCache.set(key, j);
        return j;
      }
    } catch (e) {
      readDiag.error = `read: ${String((e as Error)?.message || e).slice(0, 240)}`;
    }
    await sleep(250 * (i + 1));
  }
  readDiag.failures++;
  return undefined;
}

export async function readBuffer(pathname: string): Promise<Buffer | null> {
  const r = await readBlob(pathname);
  if (!r) return null;
  return Buffer.from(await r.arrayBuffer());
}

export async function putJson(pathname: string, data: unknown): Promise<void> {
  await B.put(pathname, JSON.stringify(data), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
}

/** For versioned records stored as <prefix><id>/<ts>.json: returns the newest blob per id. */
export function newestPerId(blobs: BlobInfo[], prefix: string): Map<string, BlobInfo> {
  const best = new Map<string, { ts: number; b: BlobInfo }>();
  for (const b of blobs) {
    const m = b.pathname.slice(prefix.length).match(/^([^/]+)\/(\d+)\.json$/);
    if (!m) continue;
    const ts = Number(m[2]);
    const cur = best.get(m[1]);
    if (!cur || ts > cur.ts) best.set(m[1], { ts, b });
  }
  const out = new Map<string, BlobInfo>();
  best.forEach((v, k) => out.set(k, v.b));
  return out;
}

/** Run async work over items with limited parallelism. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  });
  await Promise.all(workers);
  return out;
}
