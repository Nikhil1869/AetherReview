import { URL } from "node:url";
import process from "node:process";
import { appendFileSync, writeFileSync } from "node:fs";
// The synthetic-only harness records locations before validation to count rejected anchors.
const fetchRequest = globalThis.fetch;
globalThis.fetch = async (...args) => {
  const response = await fetchRequest(...args);
  if (response.ok && new URL(response.url).pathname.endsWith("/chat/completions")) {
    const data = await response.clone().json();
    if (process.env.AETHER_EVAL_ATTEMPTS)
      appendFileSync(
        process.env.AETHER_EVAL_ATTEMPTS,
        JSON.stringify({
          finish: data.choices?.[0]?.finish_reason,
          refused: !!data.choices?.[0]?.message?.refusal,
          promptTokens: data.usage?.prompt_tokens,
          completionTokens: data.usage?.completion_tokens,
        }) + "\n",
      );
    const text = data.choices?.[0]?.message?.content ?? "";
    try {
      const { findings } = JSON.parse(
        text.replace(/^\s*\x60\x60\x60(?:json)?|\x60\x60\x60\s*$/g, ""),
      );
      if (Array.isArray(findings))
        writeFileSync(process.env.AETHER_EVAL_CAPTURE, JSON.stringify(findings));
    } catch {
      /* The engine reports malformed output. */
    }
  }
  return response;
};
