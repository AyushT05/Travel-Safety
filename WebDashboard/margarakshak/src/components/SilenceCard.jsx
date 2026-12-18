import { CAUSE, URGENT, mapsLink, rankCauses, regionSummary } from "../utils/silence";
import "./silence.css";

const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

// "Why the data stopped" and "Where to look first" for the selected traveller while their stream is silent.
export default function SilenceCard({ silence }) {
  if (!silence) return null;
  const f = silence.features || {};
  const causes = rankCauses(silence.mode_probs).slice(0, 3);
  const top = f.top || causes[0]?.mode;
  const urgent = URGENT.has(top);
  const reg = regionSummary(silence.region);
  return (
    <div className={`sf-card ${urgent ? "sf-urgent" : ""}`}>
      <div className="sf-head">
        <span className="sf-pill">{urgent ? "Needs a closer look" : "Silence diagnosed"}</span>
        <span className="sf-time">silent for {ago(silence.started_at)}</span>
      </div>
      <div className="sf-title">Why the data stopped</div>
      {causes.map((c) => (
        <div key={c.mode} className="sf-row" title={CAUSE[c.mode]}>
          <span className="sf-label">{c.label}</span>
          <span className="sf-bar"><span style={{ width: `${Math.round(c.p * 100)}%` }} /></span>
          <span className="sf-pct">{Math.round(c.p * 100)}%</span>
        </div>
      ))}
      {(f.reasons || []).length > 0 && <ul className="sf-reasons">{f.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {f.triage?.text && <div className="sf-triage">{f.triage.text}</div>}

      {reg && (
        <>
          <div className="sf-title">Where to look first</div>
          <div className="sf-area">
            Within about {reg.km50} km² (50%) / {reg.km90} km² (90%) of the last fix, after {reg.elapsedMin} min.
            {reg.truncated && " The area reaches the edge of the modelled radius."}
          </div>
          <div className="sf-points">
            {reg.points.map((p, i) => (
              <a key={i} href={mapsLink(p.lat, p.lon)} target="_blank" rel="noreferrer">#{i + 1} {p.lat.toFixed(4)}, {p.lon.toFixed(4)}</a>
            ))}
          </div>
          <div className="sf-fine">{reg.label}. A search prior, not a prediction of distress.</div>
        </>
      )}
    </div>
  );
}
