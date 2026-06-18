/**
 * core/llm-json.ts
 * Util kecil untuk membersihkan output JSON dari LLM (mis. ```json fence).
 */

/** Buang pembungkus ```json ... ``` dari output model. */
export function stripFence(s: string): string {
  return s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()
}
