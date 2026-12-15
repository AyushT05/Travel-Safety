import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

// Admin-only view of the autonomous agent: open/recent cases, their audit trail, and E-FIR drafts. Every table here is
// admin-read-only (RLS); writes go through SECURITY DEFINER functions that re-check the caller is an admin.
const OPEN = ["watching", "checkin", "contacting", "sos_pending", "sos_triggered"];

export default function useAgent(enabled) {
  const [cases, setCases] = useState([]);
  const [actions, setActions] = useState({});
  const [drafts, setDrafts] = useState([]);
  const [available, setAvailable] = useState(true);
  const timer = useRef(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    const since = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const [c, d] = await Promise.all([
      supabase.from("agent_cases").select("*").or(`stage.in.(${OPEN.join(",")}),updated_at.gte.${since}`).order("updated_at", { ascending: false }).limit(60),
      supabase.from("efir_drafts").select("*").order("created_at", { ascending: false }).limit(40),
    ]);
    if (c.error) { setAvailable(false); return; }      // migration 20261109 not applied yet
    setAvailable(true);
    setCases(c.data || []);
    setDrafts(d.data || []);
    const ids = (c.data || []).map((x) => x.id);
    if (ids.length) {
      const a = await supabase.from("agent_actions").select("id, case_id, at, kind, target, status, detail").in("case_id", ids).order("at", { ascending: true }).limit(600);
      const by = {};
      for (const row of a.data || []) (by[row.case_id] ||= []).push(row);
      setActions(by);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const kick = () => { clearTimeout(timer.current); timer.current = setTimeout(load, 600); };
    const ch = supabase.channel("agent_admin")
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_cases" }, kick)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_actions" }, kick)
      .on("postgres_changes", { event: "*", schema: "public", table: "efir_drafts" }, kick)
      .subscribe();
    const poll = setInterval(load, 60000);
    return () => { clearTimeout(timer.current); clearInterval(poll); supabase.removeChannel(ch); };
  }, [enabled, load]);

  const rpc = async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { error: error.message };
    await load();
    return { data };
  };
  const invoke = async (body) => {
    const { data, error } = await supabase.functions.invoke("agent-admin", { body });
    if (error) {
      let msg = error.message;
      try { const j = await error.context?.json?.(); if (j?.detail || j?.error) msg = j.detail || j.error; } catch { /* keep generic */ }
      return { error: msg };
    }
    await load();
    return { data };
  };

  const open = cases.filter((c) => OPEN.includes(c.stage));
  return {
    available, cases, actions, drafts,
    pendingSos: open.filter((c) => c.stage === "sos_pending" && c.mode !== "shadow").length,
    attention: open.filter((c) => c.mode !== "shadow" && c.stage !== "watching").length + drafts.filter((d) => d.status === "draft").length,
    confirmSos: (id) => rpc("agent_admin_confirm_sos", { p_case_id: id }),
    resolveCase: (id, resolution) => rpc("agent_admin_resolve_case", { p_case_id: id, p_resolution: resolution }),
    updateEfir: (id, narrative, status, notes = null) => rpc("agent_admin_update_efir", { p_id: id, p_narrative: narrative, p_status: status, p_notes: notes }),
    sendEfirSms: (draftId, phone, station) => invoke({ action: "efir_send", draft_id: draftId, phone, station_name: station }),
    refreshPolice: (draftId) => invoke({ action: "refresh_police", draft_id: draftId }),
    reload: load,
  };
}
