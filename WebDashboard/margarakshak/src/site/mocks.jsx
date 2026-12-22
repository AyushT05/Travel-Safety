// Live HTML stand-ins for the product's own screens. Decorative: every one is aria-hidden and the
// information it shows is also written in the surrounding text.
import { useEffect, useRef } from "react";
import { AlertTriangle, BatteryLow, Check, Hospital, Lock, MessageSquareText, Phone, PersonStanding, Shield, Siren, WifiOff } from "lucide-react";
import { useMotion } from "./motion";
import { reducedMotion, useInView, useTilt } from "./hooks";

export function Pill({ tone = "live", children, ...rest }) {
  return <span className={`pill pill-${tone}`} {...rest}>{children}</span>;
}

const CONTOURS = [
  "M-10 70C90 20 170 100 270 60S440 0 560 50S700 30 740 60",
  "M-10 130C100 80 180 160 280 120S450 60 570 110S710 90 740 120",
  "M-10 190C110 140 190 220 290 180S460 120 580 170S720 150 740 180",
  "M-10 250C120 200 200 280 300 240S470 180 590 230S730 210 740 240",
  "M-10 310C130 260 210 340 310 300S480 240 600 290S735 270 740 300",
  "M-10 370C140 320 220 400 320 360S490 300 610 350S735 330 740 360",
  "M-10 430C150 380 230 460 330 420S500 360 620 410S735 390 740 420",
];

export function MapField({ children, className = "" }) {
  return (
    <svg className={`mk-map ${className}`} viewBox="0 0 720 470" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="720" height="470" fill="#E6EFE8" />
      <g fill="none" stroke="#D2E2D7" strokeWidth="1.2">{CONTOURS.map((d) => <path key={d} d={d} />)}</g>
      <path d="M-10 330C120 300 210 380 330 340S520 290 740 360" fill="none" stroke="#D3E6EC" strokeWidth="10" strokeLinecap="round" opacity=".9" />
      {children}
    </svg>
  );
}

/* ───────── Hero: one trip, simulated live ───────── */
const ROUTE = "M40 410C140 390 170 305 260 315S400 385 470 295C520 245 610 165 680 95";

export function HeroFrame() {
  const { paused } = useMotion();
  const tilt = useTilt(3.2);
  const body = useRef(null);
  const visible = useInView(body);
  const root = useRef(null);

  useEffect(() => {
    const host = root.current;
    const bodyEl = body.current;
    if (!host) return;
    const q = (k) => host.querySelector(`[data-r="${k}"]`);
    const path = q("path"), live = q("live"), pin = q("pin"), alert = q("alert"), fix = q("fix"), spd = q("spd"), acc = q("acc"), pill = q("pill"), stopA = q("stopA"), stopB = q("stopB");
    if (!path) return;
    const L = path.getTotalLength();
    const apply = (p, now) => {
      const pt = path.getPointAtLength(p * L);
      pin.setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
      live.style.strokeDasharray = `${p} 1`;
      stopA.style.opacity = p > 0.02 ? 1 : 0;
      stopB.style.opacity = p > 0.38 ? 1 : 0;
      const inZone = p > 0.66 && p < 0.94;
      alert.classList.toggle("is-on", inZone);
      const caution = p > 0.66;
      pill.textContent = caution ? "Caution" : "Safe";
      pill.className = `pill pill-${caution ? "caution" : "safe"}`;
      fix.textContent = `${Math.floor((now / 1000) % 4) + 1} s ago`;
      spd.textContent = `${p >= 1 ? 0 : Math.round(31 + 5 * Math.sin(now / 1300))} km/h`;
      acc.textContent = `${6 + Math.round(3 * Math.sin(now / 2100) ** 2)} m`;
    };
    if (paused || reducedMotion() || !visible) { apply(0.72, 2000); return; }
    const D = 24000, HOLD = 2600, FADE = 700;
    let raf = 0, t0 = performance.now(), faded = false;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const el = (now - t0) % (D + HOLD);
      const p = Math.min(1, el / D);
      const fading = el > D + HOLD - FADE;
      if (fading !== faded) { faded = fading; bodyEl?.classList.toggle("is-fading", fading); }
      apply(p, now);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); bodyEl?.classList.remove("is-fading"); };
  }, [paused, visible]);

  return (
    <div className="tilt" ref={tilt} aria-hidden="true">
      <div className="frame hero-frame" ref={root}>
        <div className="frame-bar">
          <img src="/logo-mark-light.png" alt="" className="frame-mark" />
          <span className="chip chip-live"><i className="dot" />Live</span>
          <span className="chip">1 traveller</span>
          <span className="chip chip-alert"><AlertTriangle size={12} />Alerts 1</span>
        </div>
        <div className="frame-body" ref={body}>
          <MapField>
            <ellipse className="hz-zone amb" cx="560" cy="205" rx="96" ry="64" transform="rotate(-24 560 205)" />
            <ellipse className="hz-zone hz-zone-core amb" cx="565" cy="200" rx="52" ry="34" transform="rotate(-24 565 200)" />
            <path data-r="path" className="rt-plan" d={ROUTE} />
            <path data-r="live" className="rt-live" pathLength="1" d={ROUTE} />
            <circle data-r="stopA" className="rt-stop" cx="40" cy="410" r="5" />
            <circle data-r="stopB" className="rt-stop" cx="260" cy="315" r="5" />
            <g data-r="pin" className="rt-me">
              <circle className="rt-ring amb" r="10" />
              <circle r="8" />
            </g>
          </MapField>
          <div className="mk-card hf-card">
            <div className="mk-avatar">AR</div>
            <div>
              <b>Asha Rao</b>
              <small>Active trip · 3 to 6 Jan</small>
              <div className="mk-chips"><i>Udupi</i><i>Agumbe</i><i>Sringeri</i></div>
            </div>
          </div>
          <div className="mk-alert hf-alert" data-r="alert">
            <AlertTriangle size={16} />
            <div><b>Heading into a hazard zone</b><small>Cyclone wind field, medium, on the planned route</small></div>
          </div>
          <div className="mk-dock hf-dock">
            <Pill tone="live">Live</Pill>
            <span><small>Last fix</small><b data-r="fix">4 s ago</b></span>
            <span><small>Speed</small><b data-r="spd">34 km/h</b></span>
            <span><small>Accuracy</small><b data-r="acc">8 m</b></span>
            <span className="pill pill-caution" data-r="pill">Caution</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────── Pinned chapters: five panels ───────── */
function PanelShell({ title, right, children }) {
  return (
    <div className="pn" aria-hidden="true">
      <div className="pn-head"><b>{title}</b>{right}</div>
      {children}
    </div>
  );
}

export function PanelCard() {
  const rows = [
    ["Full name", "Asha Rao"],
    ["Mobile number", "Matches the ID"],
    ["ID document", "Text agrees with what was typed"],
    ["Trip dates", "3 to 6 Jan"],
    ["Planned places", "Udupi, Agumbe, Sringeri"],
    ["Place check", "Rain forecast noted for Agumbe"],
    ["Emergency contacts", "3 added, 3 required"],
  ];
  return (
    <PanelShell title="New travel card" right={<Pill tone="safe">Ready</Pill>}>
      <ul className="pn-list">
        {rows.map(([k, v], i) => (
          <li key={k} style={{ "--i": i }}><span className="pn-tick"><Check size={13} strokeWidth={3} /></span><span>{k}</span><em>{v}</em></li>
        ))}
      </ul>
    </PanelShell>
  );
}

export function PanelTrack() {
  return (
    <PanelShell title="Trail and freshness" right={<Pill tone="delayed">Delayed</Pill>}>
      <div className="pn-map">
        <MapField>
          <path className="tr-solid tr-draw" pathLength="1" d="M60 380C120 340 160 330 230 300S320 250 360 230" style={{ "--s": 0 }} />
          <path className="tr-gap tr-draw" pathLength="1" d="M360 230C400 215 440 205 470 190" style={{ "--s": 1 }} />
          <path className="tr-solid tr-draw" pathLength="1" d="M470 190C520 170 580 150 640 110" style={{ "--s": 2 }} />
          <circle cx="360" cy="230" r="7" className="tr-dot" /><circle cx="470" cy="190" r="7" className="tr-dot" />
          <circle cx="640" cy="110" r="8" className="tr-me" />
        </MapField>
        <span className="pn-tag" style={{ left: "47%", top: "35%" }}>No signal</span>
        <span className="pn-tag pn-tag-ok" style={{ left: "64%", top: "27%" }}>Synced with real times</span>
      </div>
      <div className="pn-fresh">
        <span><Pill tone="live">Live</Pill><small>fix under 20 s old</small></span>
        <span><Pill tone="delayed">Delayed</Pill><small>up to 90 s</small></span>
        <span><Pill tone="stale">Stale</Pill><small>older than 90 s</small></span>
      </div>
    </PanelShell>
  );
}

export function PanelScore() {
  const rows = [
    ["Activity", "Walking", 22],
    ["Route", "On planned route", 12],
    ["Hazard zones", "Near, medium", 58],
    ["Isolation", "Moderate", 40],
    ["Time of day", "Daytime", 10],
    ["Fix quality", "Good", 8],
  ];
  return (
    <PanelShell title="Safety reading" right={<Pill tone="caution">Caution</Pill>}>
      <ul className="pn-bars">
        {rows.map(([k, v, w], i) => (
          <li key={k} style={{ "--i": i }}><span>{k}</span><em>{v}</em><i><b style={{ "--w": `${w}%`, background: w >= 50 ? "#d97706" : "#16a34a" }} /></i></li>
        ))}
      </ul>
    </PanelShell>
  );
}

export function PanelIncident() {
  return (
    <PanelShell title="Incident" right={<Pill tone="medium">Medium</Pill>}>
      <h4 className="pn-h">Long stop away from the planned route</h4>
      <ol className="pn-evid">
        <li style={{ "--i": 0 }}>Stationary for 52 minutes. That is longer than 9 in 10 comparable rests.</li>
        <li style={{ "--i": 1 }}>The last fixes sit off the planned route.</li>
        <li style={{ "--i": 2 }}>The area is marked isolated and it is after 21:00.</li>
      </ol>
      <p className="pn-brief">Asha has been still for 52 minutes in an isolated area after dark, off her planned route. No SOS has been sent. Suggested next step: ask her to confirm she is OK.</p>
      <div className="pn-actions"><span className="pn-btn pn-btn-fill">Acknowledge</span><span className="pn-btn">Dismiss with reason</span></div>
    </PanelShell>
  );
}

export function PanelRespond() {
  return (
    <PanelShell title="Respond" right={<Pill tone="stale">Needs approval</Pill>}>
      <ul className="pn-svc">
        <li style={{ "--i": 0 }}><Shield size={16} /><span>Police station</span><em>1.4 km</em></li>
        <li style={{ "--i": 1 }}><Hospital size={16} /><span>Hospital</span><em>2.1 km</em></li>
        <li style={{ "--i": 2 }}><Siren size={16} /><span>Fire station</span><em>3.0 km</em></li>
      </ul>
      <div className="pn-efir">
        <b>E-FIR draft</b>
        <p>Missing-person report prepared from the incident brief and the travel card. Review, then send to the station.</p>
        <div className="pn-actions"><span className="pn-btn pn-btn-fill"><Phone size={13} />Send to station</span><span className="pn-btn">Edit draft</span></div>
      </div>
      <small className="pn-note"><Lock size={12} /> Every action is saved with the reason you give.</small>
    </PanelShell>
  );
}

/* ───────── Traveller phone: four screens, one per way to ask for help ───────── */
function ScreenTop({ label = "Active trip" }) {
  return <div className="phone-top"><small>{label}</small><b>Asha&rsquo;s trip</b></div>;
}

function ScreenPanic() {
  return (
    <div className="ps">
      <ScreenTop />
      <div className="ps-big">
        <span className="ps-halo amb" /><span className="ps-halo ps-halo-2 amb" />
        <strong>SOS</strong>
      </div>
      <ul className="ps-steps">
        <li style={{ "--i": 0 }}><Check size={14} strokeWidth={3} />Position taken</li>
        <li style={{ "--i": 1 }}><Check size={14} strokeWidth={3} />Sent to the dashboard</li>
        <li style={{ "--i": 2 }}><Check size={14} strokeWidth={3} />Control room alerted</li>
      </ul>
    </div>
  );
}

function ScreenVoice() {
  return (
    <div className="ps">
      <ScreenTop />
      <div className="phone-sos">
        <div className="sos-ring"><span className="sos-pulse amb" /><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" className="sos-track" /><circle cx="60" cy="60" r="52" className="sos-arc" /></svg><strong>7</strong></div>
        <b>Voice SOS heard twice</b>
        <small>Sending an SOS in 7 seconds</small>
        <span className="sos-cancel">Cancel</span>
      </div>
      <ul className="phone-list">
        <li><BatteryLow size={15} />Battery and network shared with each fix</li>
      </ul>
    </div>
  );
}

function ScreenFall() {
  return (
    <div className="ps">
      <ScreenTop />
      <div className="ps-fall">
        <span className="ps-fall-ico"><PersonStanding size={30} /></span>
        <b>Hard fall, then no movement</b>
        <small>Checking that you are OK</small>
        <div className="ps-fall-btns"><span className="pn-btn pn-btn-fill">I&rsquo;m OK</span><span className="pn-btn">I need help</span></div>
      </div>
      <ul className="phone-list"><li><Shield size={15} />No answer sends an SOS</li></ul>
    </div>
  );
}

function ScreenSms() {
  return (
    <div className="ps">
      <ScreenTop label="No data connection" />
      <div className="ps-sms">
        <span className="ps-sms-from"><MessageSquareText size={14} />Message to 3 contacts</span>
        <p className="ps-bubble">SOS from Asha Rao. I need help. My location: <u>map link</u></p>
        <span className="ps-sms-ok"><Check size={13} strokeWidth={3} />Sent by SMS</span>
      </div>
      <ul className="phone-list"><li><WifiOff size={15} />Also sent to the dashboard&rsquo;s SMS gateway</li></ul>
    </div>
  );
}

const SCREENS = [ScreenPanic, ScreenVoice, ScreenFall, ScreenSms];

export function PhoneStage({ active = 0, single = false }) {
  return (
    <div className="phone" aria-hidden="true">
      <div className="phone-notch" />
      {SCREENS.map((S, i) => (
        <div key={i} className={`phone-screen${(single ? i === 1 : active === i) ? " is-active" : ""}`}><S /></div>
      ))}
    </div>
  );
}

/* ───────── Responder dashboard, alive ───────── */
export function ResponderFrame() {
  const { paused } = useMotion();
  const tilt = useTilt(2.2);
  const svg = useRef(null);
  const visible = useInView(svg);
  useEffect(() => {
    const el = svg.current?.querySelector("svg");
    if (!el?.pauseAnimations) return;
    if (paused || reducedMotion() || !visible) { el.setCurrentTime?.(9); el.pauseAnimations(); } else el.unpauseAnimations();
  }, [paused, visible]);

  const cards = [
    ["AR", "Asha Rao", "Caution", "caution"],
    ["KS", "Karthik S.", "Safe", "safe"],
    ["MN", "Meera N.", "Safe", "safe"],
    ["RV", "Ravi V.", "Unsafe", "unsafe"],
  ];
  const feed = [
    ["Hazard zone entered", "Asha Rao", "caution"],
    ["SOS received", "Ravi V.", "unsafe"],
    ["Check-in answered: I\u2019m OK", "Meera N.", "safe"],
  ];
  const P1 = "M60 400C150 360 210 300 290 290S420 300 480 210S600 120 660 90";
  const P2 = "M40 120C140 150 220 110 320 160S470 140 560 90";
  const P3 = "M120 440C220 420 330 430 440 400S600 380 690 330";
  return (
    <div className="tilt" ref={tilt} aria-hidden="true">
      <div className="frame resp-frame">
        <div className="frame-bar">
          <img src="/logo-mark-light.png" alt="" className="frame-mark" />
          <span className="chip chip-live"><i className="dot" />4 live</span>
          <span className="chip chip-alert"><AlertTriangle size={12} />Alerts 2</span>
          <span className="chip">Incidents 1</span>
        </div>
        <div className="resp-body">
          <div className="resp-side">
            <b>Travellers</b>
            {cards.map(([a, n, s, t]) => (
              <div key={n} className={`resp-row${n === "Asha Rao" ? " is-sel" : ""}`}><span className="mk-avatar sm">{a}</span><span>{n}</span><Pill tone={t}>{s}</Pill></div>
            ))}
            <div className="resp-feed">
              <b>Latest</b>
              <div className="feed-stack">
                {feed.map(([t, who, tone], i) => (
                  <div key={t} className="feed-item amb" style={{ "--k": i }}><Pill tone={tone}>{who}</Pill><span>{t}</span></div>
                ))}
              </div>
            </div>
          </div>
          <div className="resp-map" ref={svg}>
            <MapField>
              <defs>
                <radialGradient id="heatA"><stop offset="0" stopColor="#dc2626" stopOpacity=".5" /><stop offset="1" stopColor="#dc2626" stopOpacity="0" /></radialGradient>
                <radialGradient id="heatB"><stop offset="0" stopColor="#f59e0b" stopOpacity=".5" /><stop offset="1" stopColor="#f59e0b" stopOpacity="0" /></radialGradient>
              </defs>
              <circle className="heat heat-a amb" cx="470" cy="190" r="110" fill="url(#heatA)" />
              <circle className="heat heat-b amb" cx="250" cy="330" r="90" fill="url(#heatB)" />
              <path d="M420 120L520 110L560 190L500 260L420 230Z" className="hz-zone" />
              {[P1, P2, P3].map((d) => <path key={d} className="rt-plan" d={d} />)}
              {[[170, 190, 3], [610, 330, 2]].map(([x, y, n]) => (<g key={x}><circle cx={x} cy={y} r="20" className="cl-dot" /><text x={x} y={y + 5} textAnchor="middle" className="cl-n">{n}</text></g>))}
              <g className="mover mover-main"><circle r="9" className="rt-ring-s" /><circle r="8" /><animateMotion dur="26s" repeatCount="indefinite" path={P1} /></g>
              <g className="mover"><circle r="7" /><animateMotion dur="20s" repeatCount="indefinite" path={P2} /></g>
              <g className="mover"><circle r="7" /><animateMotion dur="32s" repeatCount="indefinite" path={P3} /></g>
            </MapField>
            <div className="resp-layers">
              <b>Map layers</b>
              {["Hazard heat", "Zone outlines", "Tourist clusters", "Alert heat, last 7 days"].map((l, i) => (
                <label key={l} className="sw"><span>{l}</span><i className={i === 3 ? "" : "on"} /></label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
