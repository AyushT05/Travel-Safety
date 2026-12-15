import { useState } from "react";
import "./agent.css";

const STAGE = {
  watching: ["Watching", ""], checkin: ["Checking in with traveller", "warn"], contacting: ["Contacting emergency contacts", "warn"],
  sos_pending: ["SOS ready: needs your decision", "sos"], sos_triggered: ["SOS raised", "sos"],
  resolved: ["Resolved", "ok"], dismissed: ["Dismissed", ""],
};
const GATES = {
  danger_evidence: "Independent evidence of danger",
  no_benign_explanation: "No innocent explanation (battery, coverage, sleeping)",
  checkin_unanswered: "In-app check-in unanswered",
  traveller_sms_unanswered: "SMS to the traveller unanswered",
  contacts_not_reassured: "Contacts could not confirm they are safe",
  case_old_enough: "Case open for at least 30 min",
  within_rate_limits: "Within automatic-SOS rate limits",
  not_a_fleet_outage: "Not a platform-wide outage",
};
const ACTION_TEXT = {
  case_opened: "Case opened", checkin_push: "In-app check-in sent", sms_traveller: "SMS to traveller", sms_contact: "SMS to contact",
  call_contact: "Call to contact", reply_received: "Reply received", sos_auto: "Automatic SOS raised", sos_pending: "SOS prepared for you",
  sos_shadow: "Would have raised an SOS", efir_drafted: "E-FIR draft prepared", efir_sent: "E-FIR sent", case_resolved: "Case resolved",
  followup_sms: "Follow-up: all clear", admin_confirmed_sos: "You confirmed the SOS", admin_resolved: "You closed the case",
};
const isMobile = (p) => /^(\+?91)?0?[6-9]\d{9}$/.test(String(p || "").replace(/[\s-]/g, ""));
const when = (iso) => new Date(iso).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" });

function CaseCard({ c, name, actions = [], onLocate, agent }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [open, setOpen] = useState(c.stage === "sos_pending");
  const [stageLabel, tone] = STAGE[c.stage] || [c.stage, ""];
  const ev = c.evidence || {};
  const gates = ev.gates || {};
  const live = !["resolved", "dismissed"].includes(c.stage);
  const run = async (fn, okText) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    setMsg(r?.error ? { err: true, t: r.error } : { t: okText });
  };
  return (
    <div className={`ag-card${c.stage === "sos_pending" && c.mode !== "shadow" ? " urgent" : ""}`}>
      <div className="ag-row">
        <div className="ag-name">{name || "Traveller"}</div>
        <div style={{ display: "flex", gap: 6 }}>
          <span className="ag-chip mode">{c.mode}</span>
          <span className={`ag-chip ${tone}`}>{stageLabel}</span>
        </div>
      </div>
      {c.mode === "shadow" && live && (
        <div className="ag-note shadow" style={{ marginTop: 8 }}>
          Shadow mode: the agent is only recording what it <b>would</b> do. Nothing was sent to anyone.
        </div>
      )}
      <div className="ag-summary">{c.summary || "Concern raised; gathering evidence."}</div>
      {(ev.categories || []).length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {ev.categories.map((x) => <span key={x} className="ag-chip warn">{x}</span>)}
          {(ev.vetoes || []).map((v) => <span key={v.code} className="ag-chip" title={v.text}>possible reason: {v.code}</span>)}
        </div>
      )}
      <div className="ag-btns">
        {c.stage === "sos_pending" && c.mode !== "shadow" && (
          <button className="ag-btn danger" disabled={busy} onClick={() => window.confirm("Raise the SOS now? This creates a critical panic alert and incident for this traveller.") && run(() => agent.confirmSos(c.id), "SOS raised")}>
            Confirm SOS now
          </button>
        )}
        {ev.last_known && <button className="ag-btn" onClick={() => onLocate?.(c.travel_card_id)}>Show on map</button>}
        {live && c.stage !== "sos_triggered" && (
          <button className="ag-btn" disabled={busy} onClick={() => run(() => agent.resolveCase(c.id, "traveller_ok"), "Closed")}>Traveller is OK: close</button>
        )}
        <button className="ag-btn" onClick={() => setOpen((v) => !v)}>{open ? "Hide details" : "Details"}</button>
      </div>
      {msg && <div className={`ag-msg${msg.err ? " err" : ""}`} style={{ marginTop: 8 }}>{msg.t}</div>}
      {open && (
        <>
          {Object.keys(GATES).some((g) => g in gates) && (
            <>
              <div className="ag-sub" style={{ marginTop: 10 }}>Checks required before an automatic SOS</div>
              <div className="ag-gates">
                {Object.entries(GATES).map(([k, label]) => (k in gates) && <div key={k} className={`ag-gate${gates[k] ? " pass" : ""}`}>{label}</div>)}
              </div>
            </>
          )}
          <div className="ag-sub" style={{ marginTop: 6 }}>What the agent did</div>
          <div className="ag-timeline">
            {actions.length === 0 && <div>Nothing yet.</div>}
            {actions.map((a) => (
              <div key={a.id}>
                <span className="ag-tl-time">{when(a.at)}</span>
                {ACTION_TEXT[a.kind] || a.kind}{a.target && a.target !== "agent" ? ` · ${a.target}` : ""}
                {a.status === "failed" && " (failed)"}{a.status === "shadow" && " (not sent: shadow)"}{a.status === "skipped" && " (skipped)"}
                {a.kind === "reply_received" && a.detail?.class ? ` · ${a.detail.class}` : ""}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DraftCard({ d, name, agent }) {
  const [text, setText] = useState(d.narrative || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const locked = d.status === "sent" || d.status === "dismissed";
  const run = async (fn, okText) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    setMsg(r?.error ? { err: true, t: r.error } : { t: okText });
  };
  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<pre style="font:13px/1.5 monospace;white-space:pre-wrap">${text.replace(/[&<]/g, (c) => ({ "&": "&amp;", "<": "&lt;" }[c]))}</pre>`);
    w.document.close();
    w.print();
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = `E-FIR-draft-${(name || "traveller").replace(/\W+/g, "-")}.txt`;
    a.click();
  };
  const police = Array.isArray(d.police) ? d.police : [];
  return (
    <div className="ag-card">
      <div className="ag-row">
        <div className="ag-name">{name || "Traveller"}</div>
        <div style={{ display: "flex", gap: 6 }}>
          <span className="ag-chip warn">{d.reason === "auto_sos" ? "SOS" : "No contact"}</span>
          <span className={`ag-chip ${d.status === "sent" ? "ok" : ""}`}>{d.status}</span>
        </div>
      </div>
      <div className="ag-note" style={{ margin: "8px 0" }}>
        A prepared report for you to verify. It is <b>not</b> a registered FIR: the police register that. Edit anything that is wrong, then send it to the nearest station.
      </div>
      <textarea className="ag-narr" value={text} onChange={(e) => setText(e.target.value)} disabled={locked} />
      <div className="ag-sub" style={{ marginTop: 10 }}>Nearest police stations to the last known position</div>
      <div className="ag-police">
        {police.length === 0 && <div className="ag-sub">None found. Dial 112 (national emergency) or 100 (police).</div>}
        {police.map((p, i) => (
          <div key={i} className="ag-station">
            <div>
              <b>{p.name || "Police station"}</b>
              <div className="ag-sub">{p.distance_km != null ? `${p.distance_km} km` : ""}{p.address ? ` · ${p.address}` : ""}{p.phone ? ` · ${p.phone}` : " · no number listed"}</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {p.phone && <a className="ag-btn" href={`tel:${p.phone}`}>Call</a>}
              {p.phone && isMobile(p.phone) && !locked && (
                <button className="ag-btn primary" disabled={busy} onClick={() => window.confirm(`Send the E-FIR summary by SMS to ${p.name || "this station"}?`) && run(() => agent.sendEfirSms(d.id, p.phone, p.name || ""), "SMS sent to the station")}>Send SMS</button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="ag-btns">
        <button className="ag-btn" onClick={() => navigator.clipboard?.writeText(text)}>Copy</button>
        <button className="ag-btn" onClick={download}>Download</button>
        <button className="ag-btn" onClick={print}>Print / PDF</button>
        <a className="ag-btn" href={`mailto:?subject=${encodeURIComponent("Police request: tourist not reachable")}&body=${encodeURIComponent(text.slice(0, 1800))}`}>E-mail draft</a>
        {!locked && <button className="ag-btn" disabled={busy} onClick={() => run(() => agent.refreshPolice(d.id), "Stations refreshed")}>Refresh stations</button>}
        {!locked && <button className="ag-btn" disabled={busy} onClick={() => run(() => agent.updateEfir(d.id, text, "reviewed"), "Saved as reviewed")}>Save &amp; mark reviewed</button>}
        {!locked && <button className="ag-btn" disabled={busy} onClick={() => run(() => agent.updateEfir(d.id, text, "dismissed"), "Dismissed")}>Dismiss</button>}
      </div>
      {d.status === "sent" && d.sent_to && <div className="ag-msg" style={{ marginTop: 8 }}>Sent to {d.sent_to.station || "a police station"} by {d.sent_to.channel} at {when(d.sent_at)}.</div>}
      {msg && <div className={`ag-msg${msg.err ? " err" : ""}`} style={{ marginTop: 8 }}>{msg.t}</div>}
    </div>
  );
}

export default function AgentPanel({ agent, travelCards = [], onLocate, onClose }) {
  const [tab, setTab] = useState("cases");
  const nameOf = (id) => travelCards.find((c) => c.id === id)?.full_name;
  const openCases = agent.cases.filter((c) => !["resolved", "dismissed"].includes(c.stage));
  const closed = agent.cases.filter((c) => ["resolved", "dismissed"].includes(c.stage));
  const liveDrafts = agent.drafts.filter((d) => d.status === "draft" || d.status === "reviewed");
  const doneDrafts = agent.drafts.filter((d) => d.status === "sent" || d.status === "dismissed");
  return (
    <div className="ag-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ag-panel">
        <div className="ag-head">
          <div className="ag-title">Safety agent</div>
          <button className="ag-x" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="ag-tabs">
          <button className={`ag-tab${tab === "cases" ? " on" : ""}`} onClick={() => setTab("cases")}>Cases ({openCases.length})</button>
          <button className={`ag-tab${tab === "efir" ? " on" : ""}`} onClick={() => setTab("efir")}>E-FIR drafts ({liveDrafts.length})</button>
        </div>
        <div className="ag-body">
          {!agent.available && <div className="ag-note">The agent tables are not in the database yet. Run <b>20261109_autonomy_device_status.sql</b>.</div>}
          {tab === "cases" && (
            <>
              <div className="ag-note">
                The agent checks on travellers, asks them and their emergency contacts, and prepares an SOS only when several independent signs of danger agree and every verification step has failed. Silence alone never raises an SOS.
              </div>
              {openCases.length === 0 && <div className="ag-empty">No open cases. Every traveller looks fine.</div>}
              {openCases.map((c) => <CaseCard key={c.id} c={c} name={nameOf(c.travel_card_id)} actions={agent.actions[c.id]} onLocate={(id) => { onLocate?.(id); onClose(); }} agent={agent} />)}
              {closed.length > 0 && <div className="ag-sub">Recently closed</div>}
              {closed.slice(0, 8).map((c) => <CaseCard key={c.id} c={c} name={nameOf(c.travel_card_id)} actions={agent.actions[c.id]} agent={agent} />)}
            </>
          )}
          {tab === "efir" && (
            <>
              {liveDrafts.length === 0 && <div className="ag-empty">No drafts waiting. One is prepared automatically when a traveller has been unreachable for hours, or an SOS is raised.</div>}
              {liveDrafts.map((d) => <DraftCard key={d.id} d={d} name={nameOf(d.travel_card_id)} agent={agent} />)}
              {doneDrafts.length > 0 && <div className="ag-sub">Sent or dismissed</div>}
              {doneDrafts.slice(0, 6).map((d) => <DraftCard key={d.id} d={d} name={nameOf(d.travel_card_id)} agent={agent} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
