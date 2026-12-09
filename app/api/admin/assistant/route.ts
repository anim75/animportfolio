import { readSession, unauthorized } from "@/lib/auth";
import { gatewayToken } from "@/lib/analyze";
import { loadCvs, loadIdeas, loadViews } from "@/lib/admindata";
import { pendingViews } from "@/lib/traffic";
import { claudeStream, hasClaudeKey } from "@/lib/claude";

// Imi, the AI assistant for the admin panel: answers questions about CVs, ideas and traffic. Streams plain text.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const STATUS: Record<string, string> = { new: "To review", shortlist: "Shortlisted", maybe: "Waiting", interview: "Interview", hired: "Hired", rejected: "Rejected" };
const day = (ts: number) => new Date(ts + 6 * 3600000).toISOString().slice(0, 10);

function tally(xs: string[]) {
  const m = new Map<string, number>();
  xs.forEach((x) => m.set(x, (m.get(x) || 0) + 1));
  return Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15));
}

async function context() {
  const [cvs, ideas, views] = await Promise.all([loadCvs(), loadIdeas(), loadViews(30)]);
  const allViews = views.concat(pendingViews());
  const lines = cvs
    .sort((a, b) => b.ts - a.ts)
    .map((c) => {
      const a = (c.ai || {}) as Record<string, unknown>;
      const r = (c.review || {}) as Record<string, unknown>;
      const ov = (r.ov || {}) as Record<string, unknown>;
      const v = (k: string) => (ov[k] !== undefined && ov[k] !== "" ? ov[k] : a[k]);
      return JSON.stringify({
        id: c.id, name: c.name, appliedRole: c.role || "Product", received: day(c.ts), phone: c.phone,
        status: STATUS[String(r.status || "new")] || "To review", myRating: r.star || undefined, myNote: r.note || undefined,
        ...(c.ai
          ? {
              targetPosition: v("targetPosition"), currentTitle: a.currentTitle, company: a.currentCompany,
              experienceYears: v("experienceYears"), digitalProduct: v("digitalProduct"), digitalProductYears: a.digitalProductYears,
              degree: a.degree, university: a.university, bsc: v("bsc"), location: v("location"), gender: v("gender"), age: v("age"),
              ux: v("ux"), technical: v("technical"), business: v("business"), productFit: v("productFit"),
              skills: a.skills, industries: a.industries, summary: a.summary, strengths: a.strengths, gaps: a.gaps,
            }
          : { analysed: false }),
      });
    });
  const traffic = {
    last30DaysViews: allViews.length,
    perDay: tally(allViews.map((x) => day(x[0]))),
    pages: tally(allViews.map((x) => x[1])),
    sources: tally(allViews.map((x) => x[2])),
    countries: tally(allViews.map((x) => x[3])),
    devices: tally(allViews.map((x) => x[4])),
  };
  const ideaLines = ideas.map((i) => JSON.stringify({ date: day(Number(i.ts)), name: i.nm, product: i.pd, industry: i.ind, problem: i.pt }));
  return { text: `TODAY (Asia/Dhaka): ${day(Date.now())}\n\n## CVs (${cvs.length}, newest first)\n${lines.join("\n")}\n\n## Innovator Board ideas (${ideas.length})\n${ideaLines.join("\n")}\n\n## Website traffic, last 30 days\n${JSON.stringify(traffic)}`, analysed: cvs.filter((c) => c.ai).length, total: cvs.length };
}

const SYSTEM = `You are Imi, the AI hiring and analytics assistant inside Tanjim Imtial's private admin panel. Introduce yourself as Imi if asked who you are. Tanjim is a Product Manager at Edison Group (MoMagic / Edison Communication) in Dhaka, hiring for two tracks: "Product" and "DCB & VAS Business" (direct carrier billing and telecom value-added services).

You get the full data below: every CV (with AI-extracted fields when analysed, plus Tanjim's own status/rating/notes), Innovator Board ideas, and website traffic.

How to answer:
- Be direct and practical, like a sharp recruiting partner. Short paragraphs, bullet lists and small markdown tables. Use **bold** for key points. No long preambles.
- Ground every claim in the data. If CVs are not analysed yet, say so and suggest pressing "Analyse now". Never invent experience, scores or facts.
- Whenever you mention a candidate, write them as [[cv:ID|Full Name]] using their exact id so the panel can link to their CV.
- When ranking, explain the reasons in a few words each (experience, digital product / VAS background, skill scores, fit).
- Do not use gender, age, religion or other personal characteristics to rank or reject candidates; focus on skills and experience. You may report counts by those fields if asked.
- Numbers: give exact counts from the data.`;

export async function POST(req: Request) {
  if (!readSession(req)) return unauthorized();
  const body = await req.json().catch(() => null);
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  const chat = msgs
    .filter((m: { role?: string; content?: unknown }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-12)
    .map((m: { role: string; content: string }) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!chat.length || chat[chat.length - 1].role !== "user") return Response.json({ error: "Ask a question first." }, { status: 400 });

  const ctx = await context();
  const system = `${SYSTEM}\n\n# DATA\n${ctx.text}`;
  const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-cv-analysed": `${ctx.analysed}/${ctx.total}` };

  // 1) Your own Claude API key, when set
  if (hasClaudeKey()) {
    try {
      const stream = await claudeStream(process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5", system, chat);
      return new Response(stream, { headers: { ...headers, "x-ai-source": "anthropic" } });
    } catch (e) {
      return Response.json({ error: `Claude API: ${e instanceof Error ? e.message : String(e)}` }, { status: 502 });
    }
  }

  // 2) Otherwise Vercel AI Gateway
  const token = gatewayToken(req);
  if (!token) return Response.json({ error: "No AI key is set up yet. Add ANTHROPIC_API_KEY in Vercel." }, { status: 503 });
  const models = [process.env.ASSISTANT_MODEL || "anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5"];

  let upstream: Response | null = null;
  let lastErr = "";
  for (const model of models) {
    try {
      const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          stream: true,
          max_tokens: 2500,
          messages: [{ role: "system", content: system }, ...chat],
        }),
      });
      if (r.ok && r.body) {
        upstream = r;
        break;
      }
      const j = await r.json().catch(() => null);
      lastErr = j?.error?.message || `AI Gateway error ${r.status}`;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  if (!upstream || !upstream.body) return Response.json({ error: lastErr || "The assistant is unavailable right now." }, { status: 502 });

  const reader = upstream.body.getReader();
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  let buf = "";
  const stream = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      const { done, value } = await reader.read();
      if (done) return ctrl.close();
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const data = t.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const j = JSON.parse(data);
          const piece = j?.choices?.[0]?.delta?.content;
          if (typeof piece === "string" && piece) ctrl.enqueue(enc.encode(piece));
        } catch {
          /* ignore keep-alives */
        }
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });
  return new Response(stream, { headers });
}
