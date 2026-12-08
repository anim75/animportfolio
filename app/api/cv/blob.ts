import * as blob from "@vercel/blob";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const B: any = blob;

// Read a private blob as a Response (works with both newer get() and older list()+fetch).
export async function readBlob(pathname: string): Promise<Response | null> {
  if (typeof B.get === "function") {
    try {
      const r = await B.get(pathname, { access: "private" });
      const body = r?.stream ?? r?.body;
      if (body) return new Response(body);
      if (r && typeof r.arrayBuffer === "function") return new Response(await r.arrayBuffer());
    } catch {
      /* fall through */
    }
  }
  const res = await B.list({ prefix: pathname, limit: 1 });
  const b = res.blobs?.[0];
  if (!b) return null;
  const f = await fetch(b.downloadUrl || b.url, { headers: { authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` }, cache: "no-store" });
  return f.ok ? f : null;
}
