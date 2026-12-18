import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { pickActiveOutages, pickActiveSilence } from "../utils/silence";

const POLL_MS = 20000;

// Live "why did the data stop / where could they be" per traveller (keyed by travel_card_id, same key as devices)
// and the corridor outages (several travellers dark together in one area). Both tables are admin-read via RLS.
export default function useSilence() {
  const [silences, setSilences] = useState({});
  const [outages, setOutages] = useState([]);
  const rows = useRef({ s: [], o: [] });

  useEffect(() => {
    let cancelled = false;
    let channel;
    const publish = () => {
      setSilences(pickActiveSilence(rows.current.s));
      setOutages(pickActiveOutages(rows.current.o));
    };
    const upsertRow = (kind, row) => {
      const list = rows.current[kind].filter((r) => r.id !== row.id);
      rows.current[kind] = [row, ...list];
      publish();
    };

    async function refresh() {
      const sinceS = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const sinceO = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
      const [s, o] = await Promise.all([
        supabase.from("silence_events").select("*").is("ended_at", null).gte("started_at", sinceS).order("started_at", { ascending: false }).limit(200),
        supabase.from("corridor_outages").select("*").is("recovered_at", null).gte("created_at", sinceO).order("created_at", { ascending: false }).limit(100),
      ]);
      if (cancelled) return;
      if (s.error) console.warn("silence_events unavailable (run 20261218/20261220 migrations):", s.error.message);
      else rows.current.s = s.data || [];
      if (o.error) console.warn("corridor_outages unavailable (run 20261219/20261220 migrations):", o.error.message);
      else rows.current.o = o.data || [];
      publish();
    }

    refresh().then(() => {
      if (cancelled) return;
      channel = supabase.channel("silence-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "silence_events" }, (p) => p.new?.id && upsertRow("s", p.new))
        .on("postgres_changes", { event: "*", schema: "public", table: "corridor_outages" }, (p) => p.new?.id && upsertRow("o", p.new))
        .subscribe();
    });
    const poll = setInterval(refresh, POLL_MS);
    return () => { cancelled = true; clearInterval(poll); if (channel) supabase.removeChannel(channel); };
  }, []);

  return { silences, outages };
}
