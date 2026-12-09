// Direct calls to the Anthropic API with the owner's own key (ANTHROPIC_API_KEY).

export const hasClaudeKey = () => !!process.env.ANTHROPIC_API_KEY;

type Msg = { role: "user" | "assistant"; content: unknown };

async function call(body: Record<string, unknown>) {
  return fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY || "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function errorText(r: Response) {
  const j = await r.json().catch(() => null);
  return j?.error?.message || `Claude API error ${r.status}`;
}

/** Streams plain text from Claude. Throws with the API's message when the request is refused. */
export async function claudeStream(model: string, system: string, messages: Msg[], maxTokens = 2500): Promise<ReadableStream<Uint8Array>> {
  const r = await call({ model, system, messages, max_tokens: maxTokens, stream: true });
  if (!r.ok || !r.body) throw new Error(await errorText(r));
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  let buf = "";
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      const { done, value } = await reader.read();
      if (done) return ctrl.close();
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        try {
          const j = JSON.parse(line.slice(5).trim());
          if (j.type === "content_block_delta" && j.delta?.type === "text_delta" && j.delta.text) ctrl.enqueue(enc.encode(j.delta.text));
          if (j.type === "error") ctrl.enqueue(enc.encode(`\n\n⚠️ ${j.error?.message || "Claude stopped with an error."}`));
        } catch {
          /* ignore pings */
        }
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });
}

/** One-shot request; returns the text of the reply. */
export async function claudeOnce(model: string, messages: Msg[], maxTokens = 1500, system?: string): Promise<string> {
  const r = await call({ model, messages, max_tokens: maxTokens, temperature: 0, ...(system ? { system } : {}) });
  if (!r.ok) throw new Error(await errorText(r));
  const j = await r.json();
  return (j?.content || []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
}
