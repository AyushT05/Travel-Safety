import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

// The scorer keeps ONE row per traveller and tags it with the trip it last assessed. Right after a new trip starts the
// row still carries the previous trip's id until the first assessment of the new trip is written, which used to leave
// "Safety details" disabled. Pick the exact-trip row when there is one, otherwise the newest row for that traveller.
export function pickAssessment(assessments, key, device) {
  if (!assessments) return null;
  if (key && assessments[key]) return assessments[key];
  const uid = device?.userId;
  if (!uid) return null;
  let best = null;
  for (const row of Object.values(assessments)) {
    if (row.user_id !== uid) continue;
    if (!best || new Date(row.assessed_at || 0) > new Date(best.assessed_at || 0)) best = row;
  }
  return best;
}

const REFRESH_MS = 30000;

export default function useSafetyAssessments() {
  const [assessments, setAssessments] = useState({});
  const assessmentsRef = useRef({});

  useEffect(() => {
    let channel;
    let cancelled = false;

    function publish(next) {
      assessmentsRef.current = next;
      setAssessments(next);
    }

    // Keyed the same way as useDevices (travel_card_id, else user_id) so the
    // lookup assessments[deviceKey] lines up with the per-trip device entries.
    const keyOf = (row) => row.travel_card_id || row.user_id;

    function applyRow(row) {
      if (!row?.user_id) return;
      publish({ ...assessmentsRef.current, [keyOf(row)]: row });
    }

    async function bootstrap() {
      const { data, error } = await supabase
        .from("safety_assessments")
        .select("*");

      if (!cancelled && !error && data) {
        const initial = {};
        for (const row of data) {
          initial[keyOf(row)] = row;
        }
        publish(initial);
      } else if (error) {
        console.error("Failed to load safety_assessments:", error);
      }

      if (cancelled) return;
      channel = supabase
        .channel("safety-live")
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "safety_assessments",
        }, (payload) => applyRow(payload.new))
        .on("postgres_changes", {
          event: "UPDATE", schema: "public", table: "safety_assessments",
        }, (payload) => applyRow(payload.new))
        .subscribe();
    }

    bootstrap();

    // Realtime is the fast path; this poll is the safety net for a dropped socket or a missed UPDATE.
    const poll = setInterval(async () => {
      const { data, error } = await supabase.from("safety_assessments").select("*");
      if (cancelled || error || !data) return;
      const next = { ...assessmentsRef.current };
      for (const row of data) next[keyOf(row)] = row;
      publish(next);
    }, REFRESH_MS);

    return () => {
      cancelled = true;
      clearInterval(poll);
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  return { assessments };
}
