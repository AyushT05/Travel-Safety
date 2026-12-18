import { useState } from "react";
import { areaBounds } from "../utils/silence";
import "./silence.css";

// One consolidated advisory when several trips go offline together in the same area (likely a tower or road outage),
// instead of several competing missing-person alarms.
export default function CorridorBanner({ outages }) {
  const [hidden, setHidden] = useState({});
  const shown = (outages || []).filter((o) => !hidden[o.id]);
  if (!shown.length) return null;
  return (
    <div className="corridor-banner" role="status">
      {shown.slice(0, 3).map((o) => {
        const [[s, w], [n, e]] = areaBounds(o.area);
        return (
          <div key={o.id}>
            <button aria-label="Dismiss" onClick={() => setHidden({ ...hidden, [o.id]: true })}>×</button>
            <b>{o.card_ids.length} trips went offline together</b> near {((s + n) / 2).toFixed(3)}, {((w + e) / 2).toFixed(3)}.
            Probably a network or road outage, not {o.card_ids.length} separate emergencies. Watch for joint recovery.
          </div>
        );
      })}
    </div>
  );
}
