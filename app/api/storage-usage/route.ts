import { listAll } from "@/lib/store";

// TEMPORARY diagnostic: total files and bytes per top-level folder in the Blob store.
// Returns only aggregate numbers (no names, no file contents).
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const all = await listAll("");
    const by: Record<string, { files: number; mb: number }> = {};
    let total = 0;
    for (const b of all) {
      const k = b.pathname.split("/")[0] || "(root)";
      by[k] ||= { files: 0, mb: 0 };
      by[k].files++;
      by[k].mb += (b.size || 0) / 1048576;
      total += b.size || 0;
    }
    for (const k of Object.keys(by)) by[k].mb = Math.round(by[k].mb * 10) / 10;
    return Response.json({ files: all.length, totalMB: Math.round((total / 1048576) * 10) / 10, by }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message || e).slice(0, 300) }, { status: 500 });
  }
}
