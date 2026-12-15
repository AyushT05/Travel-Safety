// supabase/functions/verify-document/index.ts   (v2: text extraction only)
//
// Deploy with JWT verification ON:   supabase functions deploy verify-document
//
// WHAT CHANGED AND WHY
//   v1 sent every upload to a vision model, and the app re-ran it whenever the typed name / ID number changed, so one
//   form could burn the whole token budget and the next upload failed. Now:
//     1. PDF text layer or OCR on the Render service (/document/text)      free, ~1-3 s, no AI
//     2. ONLY if that finds no text: ONE vision-model transcription      small image, capped output, rate limited
//   This function returns the document's TEXT. Matching of name / mobile / ID number happens in the app
//   (LocationShare/lib/docVerify.js), so editing a field never calls this function again.
//
// SECRETS:  PDF_RENDER_URL, PDF_RENDER_SECRET  (already set for v1; the Render service must have docs_text.py)
//           GROQ_API_KEY   optional: without it the AI fallback is simply off
//           VISION_MODEL   optional: override the vision model slug (defaults to the one v1 used)
//
// Input : { fileBase64: string, mimeType: string }
// Output: { text: string, source: "pdf_text" | "ocr" | "ai" | "none", reason?: string }
// The text is never stored or logged here: it can contain an Aadhaar number.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const MODEL = Deno.env.get("VISION_MODEL") ?? "qwen/qwen3.8-27b";
const MAX_BASE64_CHARS = 8_000_000;          // ~6 MB file
const MIN_TEXT_CHARS = 30;

// Best-effort per-user limit (resets when the function instance recycles). Stops a retry loop or a script from
// draining the vision quota. The JWT was already verified by the platform; we only read `sub` from it.
const hits = new Map<string, number[]>();
const LIMIT = 8, WINDOW_MS = 60 * 60 * 1000;
function userOf(req: Request): string {
  try {
    const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    return JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub ?? "anon";
  } catch { return "anon"; }
}
function allowed(user: string): boolean {
  const now = Date.now();
  const list = (hits.get(user) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= LIMIT) { hits.set(user, list); return false; }
  list.push(now); hits.set(user, list);
  return true;
}

// If the provider rate-limits us, stop calling it for a while instead of failing every request.
let aiPausedUntil = 0;

async function renderCall(path: string, body: unknown, ms: number): Promise<Response> {
  const base = Deno.env.get("PDF_RENDER_URL");
  if (!base) throw new Error("PDF_RENDER_URL not configured");
  const secret = Deno.env.get("PDF_RENDER_SECRET");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(`${base}${path}`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(secret ? { "X-Webhook-Secret": secret } : {}) },
      body: JSON.stringify(body),
    });
  } finally { clearTimeout(t); }
}

async function aiTranscribe(imageBase64: string, mime: string): Promise<string> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) throw new Error("ai_not_configured");
  if (Date.now() < aiPausedUntil) throw new Error("ai_busy");
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL, temperature: 0, max_tokens: 600,        // transcription only: small output, small bill
      messages: [{ role: "user", content: [
        { type: "text", text: "Transcribe ALL text visible on this identity document exactly as printed, one line per text line. Output only the text. If it is not a document or has no legible text, output NOTHING." },
        { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
      ] }],
    }),
  });
  if (r.status === 429 || r.status === 413) { aiPausedUntil = Date.now() + 10 * 60 * 1000; throw new Error("ai_busy"); }
  if (!r.ok) throw new Error(`ai_http_${r.status}`);
  const d = await r.json();
  return String(d.choices?.[0]?.message?.content ?? "").trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { fileBase64, mimeType } = await req.json();
    if (!fileBase64 || typeof fileBase64 !== "string") return json({ error: "fileBase64 is required" }, 400);
    if (fileBase64.length > MAX_BASE64_CHARS) return json({ error: "File is too large (max about 6 MB)" }, 413);
    if (!allowed(userOf(req))) return json({ text: "", source: "none", reason: "rate_limited" });

    // Tier 1 + 2: no AI.
    let text = "", source: "pdf_text" | "ocr" | "ai" | "none" = "none", reason: string | undefined;
    try {
      const r = await renderCall("/document/text", { fileBase64, mimeType }, 40_000);   // allows a cold Render start
      if (r.ok) {
        const d = await r.json();
        text = String(d.text ?? ""); source = d.source ?? "none";
        if (d.password_protected) reason = "password_protected_pdf";
      } else reason = `extract_http_${r.status}`;
    } catch (e) { reason = e instanceof Error ? e.message : "extract_failed"; }

    if (text.replace(/\s/g, "").length >= MIN_TEXT_CHARS) return json({ text, source });

    // Tier 3: one capped AI transcription. A scanned PDF is rendered to one small JPEG first.
    if (reason === "password_protected_pdf") return json({ text: "", source: "none", reason });
    try {
      let img = fileBase64, mime = mimeType;
      if (mimeType === "application/pdf") {
        const r = await renderCall("/pdf-to-image", { pdfBase64: fileBase64, max_dimension: 1100, quality: 60 }, 40_000);
        if (!r.ok) throw new Error(`pdf_render_${r.status}`);
        const d = await r.json(); img = d.imageBase64; mime = d.mimeType;
      }
      text = await aiTranscribe(img, mime);
      return json({ text, source: text ? "ai" : "none", ...(text ? {} : { reason: "no_text_found" }) });
    } catch (e) {
      return json({ text: "", source: "none", reason: e instanceof Error ? e.message : "ai_failed" });
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
