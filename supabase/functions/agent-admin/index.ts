// supabase/functions/agent-admin/index.ts
//
// The dashboard's door to the agent's admin actions (send an E-FIR to a police station, refresh nearby stations).
// Deploy with JWT verification ON:   supabase functions deploy agent-admin
//
// WHY AN EDGE FUNCTION: the Render agent is protected by a shared secret that must never reach a browser. This function
// checks that the caller is signed in AND is an administrator, then forwards the request with the secret.
//
// Secrets (already set for verify-document): PDF_RENDER_URL, PDF_RENDER_SECRET (= WEBHOOK_SECRET on Render).
// Input : { action: "efir_send", draft_id, phone, station_name }  |  { action: "refresh_police", draft_id }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const authHeader = req.headers.get("Authorization") ?? "";
  const { data: userData } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  }).auth.getUser();
  const user = userData?.user;
  if (!user) return json({ error: "Not signed in" }, 401);
  const { data: prof } = await service.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (prof?.role !== "admin") return json({ error: "Administrators only" }, 403);

  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const base = Deno.env.get("PDF_RENDER_URL"), secret = Deno.env.get("PDF_RENDER_SECRET");
  if (!base) return json({ error: "PDF_RENDER_URL is not configured" }, 500);
  const call = async (path: string, body: unknown) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 55_000);           // allows a cold Render start
    try {
      const r = await fetch(`${base}${path}`, {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", ...(secret ? { "X-Webhook-Secret": secret } : {}) },
        body: JSON.stringify(body),
      });
      const text = await r.text();
      let data: unknown = {}; try { data = JSON.parse(text); } catch { data = { detail: text.slice(0, 200) }; }
      return json(data, r.status);
    } finally { clearTimeout(t); }
  };

  try {
    if (b?.action === "efir_send") {
      return await call("/agent/admin/efir/send", {
        draft_id: String(b.draft_id ?? ""), phone: String(b.phone ?? ""), station_name: String(b.station_name ?? ""), admin_id: user.id,
      });
    }
    if (b?.action === "refresh_police") return await call("/agent/admin/efir/refresh-police", { draft_id: String(b.draft_id ?? "") });
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502);
  }
});
