import { Fragment, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, ArrowDown, ArrowRight, Check, CloudLightning, Download, FileText, Hospital, MapPinned, MessageSquareText, Mic, Minus, Plus,
  Radar, Route as RouteIcon, ScrollText, Search, ShieldAlert, SignalZero, Smartphone, Users, WifiOff,
} from "lucide-react";
import { HeroFrame, PanelCard, PanelIncident, PanelRespond, PanelScore, PanelTrack, PhoneStage, Pill, ResponderFrame } from "../mocks";
import Terrain from "../Terrain";
import { Reveal } from "../Reveal";
import { useActiveChapter, useHeroDepth, usePageTitle, useScrollProgress } from "../hooks";
import { site } from "../siteConfig";

/* ───────────────────────── Hero ───────────────────────── */
function Words({ text, start = 0 }) {
  return text.split(" ").map((w, n) => (
    <Fragment key={`${w}-${n}`}><span className="w"><span style={{ "--i": start + n }}>{w}</span></span>{" "}</Fragment>
  ));
}

function Hero() {
  const ref = useRef(null);
  useHeroDepth(ref);
  return (
    <section className="lp-hero" ref={ref}>
      <Terrain interactive routes seed={11} />
      <div className="hero-glow" aria-hidden="true" />
      <div className="lp-wrap lp-hero-grid">
        <div className="lp-hero-copy">
          <h1 className="lp-h1">
            <Words text="Know where every traveller is, and when something" />
            <span className="hl"><Words text="goes wrong." start={8} />
              <svg className="hl-line" viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true"><path d="M2 9C60 3 120 12 180 6S260 5 298 8" pathLength="1" /></svg>
            </span>
          </h1>
          <p className="lp-lede enter e2">
            Margarakshak connects a traveller&rsquo;s phone to a live dashboard for tourism teams, police and family. It follows the trip,
            judges risk as it unfolds, and still raises an SOS when there is no internet.
          </p>
          <div className="lp-actions enter e3">
            <Link to="/dashboard" className="lp-btn lp-btn-light lp-btn-lg" data-magnet>Open dashboard <ArrowRight size={18} aria-hidden="true" /></Link>
            <Link to="/download" className="lp-btn lp-btn-outline lp-btn-lg" data-magnet><Smartphone size={18} aria-hidden="true" />Get the Android app</Link>
          </div>
        </div>
        <div className="lp-hero-visual enter e4"><div className="hero-par"><HeroFrame /></div></div>
      </div>
      <a className="hero-cue" href="#how" aria-label="Scroll to how it works"><ArrowDown size={16} aria-hidden="true" /></a>
    </section>
  );
}

/* ───────────────────────── Marquee ───────────────────────── */
const MARQUEE = [
  [ShieldAlert, "Panic button"], [Mic, "Secret-phrase SOS"], [Activity, "Fall detection"], [MessageSquareText, "SMS fallback"],
  [WifiOff, "Offline help pack"], [SignalZero, "Coverage ahead"], [Radar, "Place checks"], [CloudLightning, "Live hazard zones"],
  [RouteIcon, "Route deviation"], [Search, "Silence forensics"], [ScrollText, "Incident briefs"], [FileText, "E-FIR drafts"],
  [Hospital, "Nearby services"], [Users, "Family tracking by Card ID"],
];

function Marquee() {
  const row = (hidden) => (
    <ul className="mq-row" aria-hidden={hidden || undefined}>
      {MARQUEE.map(([Icon, label]) => <li key={label}><Icon size={16} aria-hidden="true" />{label}</li>)}
    </ul>
  );
  return (
    <section className="lp-marquee" aria-label="What Margarakshak covers">
      <div className="mq-track amb">{row(false)}{row(true)}</div>
    </section>
  );
}

/* ───────────────────────── Three audiences ───────────────────────── */
const AUDIENCES = [
  {
    key: "traveller", name: "The traveller",
    body: "Fill in one card, start the trip and carry on. The app tracks in the background, keeps working without data and gives you four ways to call for help.",
    chips: ["Background tracking", "Offline help pack", "Four SOS triggers"],
    art: (<div className="au-art au-rings"><i /><i /><i /><b>SOS</b></div>),
  },
  {
    key: "room", name: "The control room",
    body: "Every active trip on one map, with the reason behind each warning. Acknowledge an alert, work an incident and draft an E-FIR without leaving the screen.",
    chips: ["Live map and trails", "Incident briefs", "E-FIR drafts"],
    art: (<div className="au-art au-pins"><span /><span /><span /><span /><span /><u /></div>),
  },
  {
    key: "family", name: "The family",
    body: "Paste the Card ID you were given and follow the trip. You see where they are and how the trip is going, and nothing more private than that.",
    chips: ["Access by Card ID", "Ends with the trip"],
    art: (<div className="au-art au-id"><small>Card ID</small><b>7F3A · K29</b><span><i className="dot" />Live</span></div>),
  },
];

function Audiences() {
  const [act, setAct] = useState(0);
  return (
    <section className="lp-sec lp-light lp-topo" id="who">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">Built for three people on the same trip</h2>
          <p className="lp-sub">A trip is watched from three places at once. Each one sees what it needs and nothing more.</p>
        </Reveal>
        <div className="au-row">
          {AUDIENCES.map((a, i) => (
            <article key={a.key} className={`au${act === i ? " is-on" : ""}`} tabIndex={0} aria-label={a.name}
              onPointerEnter={(e) => e.pointerType === "mouse" && setAct(i)} onFocus={() => setAct(i)} onClick={() => setAct(i)} data-spot>
              <div className="au-in">
                {a.art}
                <h3 className="lp-h3">{a.name}</h3>
                <p>{a.body}</p>
                <ul>{a.chips.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── How it works: pinned chapters ───────────────────────── */
const CHAPTERS = [
  {
    title: "A travel card replaces the paperwork",
    body: "Before a trip, the traveller fills in a card on their phone: name, mobile number, an ID document, dates, the places they plan to visit, companions and at least three emergency contacts. The app reads the uploaded ID and checks that its text agrees with what was typed. Each planned place is checked against official alerts and forecasts.",
    Panel: PanelCard,
  },
  {
    title: "The phone reports, even when the network doesn\u2019t",
    body: "Once the trip is active, the app shares a GPS fix every few seconds, including with the screen off. Fixes taken without signal wait in a database on the phone and are sent, with their real timestamps, when it reconnects. On the dashboard every traveller is marked Live, Delayed or Stale by the age of their last fix.",
    Panel: PanelTrack,
  },
  {
    title: "The engine judges the trip, not just a dot on a map",
    body: "Behind each location is a safety reading. It combines what the traveller is doing, whether they are on the planned route, hazard zones nearby, how isolated the area is, the hour of the day and how good the GPS fix is.",
    Panel: PanelScore,
  },
  {
    title: "Signals become one incident, with a brief",
    body: "Related signals merge into a single incident ranked Low, Medium or High. A plain-language brief lists the evidence it rests on. Only a traveller pressing panic can make an incident Critical.",
    Panel: PanelIncident,
  },
  {
    title: "A person decides what happens next",
    body: "An administrator sees the incident, finds the nearest police station, hospital and fire station, drafts an E-FIR and sends it to a station. Anything that contacts someone or escalates waits for an authorised person, and every action is logged with a reason.",
    Panel: PanelRespond,
  },
];

function Journey() {
  const { active, setRef } = useActiveChapter(CHAPTERS.length);
  return (
    <section className="lp-sec lp-white lp-journey" id="how">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">From a travel card to a response, in five steps</h2>
          <p className="lp-sub">The same trip, followed from the phone in the traveller&rsquo;s pocket to the person who has to act.</p>
        </Reveal>
        <div className="jr-grid">
          <ol className="jr-steps">
            {CHAPTERS.map((c, i) => (
              <li key={c.title} ref={setRef(i)} data-index={i} className={`jr-step${active === i ? " is-active" : ""}${active > i ? " is-past" : ""}`}>
                <h3 className="lp-h3">{c.title}</h3>
                <p>{c.body}</p>
                <div className="jr-inline"><c.Panel /></div>
              </li>
            ))}
          </ol>
          <div className="jr-stage" aria-hidden="true">
            <div className="jr-stage-in">
              {CHAPTERS.map((c, i) => (
                <div key={c.title} className={`jr-panel${active === i ? " is-active" : ""}`}><c.Panel /></div>
              ))}
              <div className="jr-dots">{CHAPTERS.map((c, i) => <i key={c.title} className={active === i ? "on" : ""} />)}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── Traveller app ───────────────────────── */
const TRIGGERS = [
  { Icon: ShieldAlert, title: "Panic button", body: "One press sends an SOS with the current GPS position to the dashboard." },
  { Icon: Mic, title: "Secret phrase", body: "Say a phrase you chose, twice, and a ten-second countdown starts. Cancel it if it was a mistake. Recognition runs on the phone where supported, nothing is recorded and the phrase never leaves the device. It listens only while the app is open and you have armed it for 15, 30 or 60 minutes." },
  { Icon: Activity, title: "Fall detection", body: "A fall looks like free-fall, a hard impact, then no movement. All three have to happen, so setting the phone on a table, or dropping it and picking it up, triggers nothing." },
  { Icon: MessageSquareText, title: "SMS fallback", body: "With no data but some cell signal, the app texts each emergency contact a message with a map link and sends a structured SOS to the project\u2019s SMS gateway when one is configured. If the phone cannot send silently, it opens the message composer for one contact at a time." },
];

const BETWEEN = [
  { Icon: Radar, title: "A place check at planning time", body: "When a traveller picks a place, the app asks five independent sources: official NDMA alerts, rain forecasts, NASA EONET events, protected areas from OpenStreetMap and a curated seasonal-rule table. A source that could not be reached shows as \u201Ccould not check\u201D, never as \u201Cno risk\u201D." },
  { Icon: WifiOff, title: "Help that works offline", body: "The phone keeps a pack of India\u2019s emergency numbers (112, 100, 108, 101, 1091 and the 1363 tourist helpline) and the nearest police, hospitals and fire stations, with distance and compass direction." },
  { Icon: SignalZero, title: "Coverage ahead", body: "The app flags stretches of the route where mobile coverage is expected to drop, before the traveller gets there." },
];

function Travellers() {
  const { active, setRef } = useActiveChapter(TRIGGERS.length);
  return (
    <section className="lp-sec lp-light lp-topo" id="travellers">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">Four ways to ask for help. One of them needs no internet.</h2>
          <p className="lp-sub">Nobody should have to find the app, unlock it and hunt for a button in the worst minute of a trip. Every trigger below ends in the same alert on the dashboard.</p>
        </Reveal>
        <div className="tv-grid">
          <div className="tv-stage">
            <div className="tv-phone"><span className="tv-phone-bg" aria-hidden="true" /><PhoneStage active={active} /></div>
          </div>
          <ol className="tv-list">
            {TRIGGERS.map(({ Icon, title, body }, i) => (
              <li key={title} ref={setRef(i)} data-index={i} className={`tv-row${active === i ? " is-active" : ""}`}>
                <h3><span className="ico"><Icon size={18} aria-hidden="true" /></span>{title}</h3>
                <p>{body}</p>
                <div className="tv-inline"><PhoneStage single /></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="tv-between">
          {BETWEEN.map(({ Icon, title, body }, i) => (
            <Reveal key={title} className="tv-b" delay={i} data-spot>
              <h3 className="lp-h4"><Icon size={18} aria-hidden="true" />{title}</h3>
              <p>{body}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── Safety engine ───────────────────────── */
const SCENARIOS = [
  {
    id: "viewpoint", tab: "Resting at a viewpoint", state: "Resting", marker: 38,
    verdict: { tone: "safe", label: "Normal" },
    outcome: "No alert. Forty minutes of rest at a viewpoint is an ordinary stop, so nothing is raised.",
    evidence: [["ok", "Activity", "Resting, not moving"], ["ok", "Stop length", "Inside the usual range for a rest"], ["ok", "Place", "Not in a hazard zone"], ["ok", "Time", "Daytime"]],
  },
  {
    id: "highway", tab: "Still on a highway shoulder at night", state: "Stationary, not resting", marker: 90,
    verdict: { tone: "caution", label: "Watch" },
    outcome: "Raises a Watch and opens an incident. The same forty minutes is now far outside what is normal for this situation.",
    evidence: [["warn", "Activity", "Stationary away from any rest spot"], ["warn", "Stop length", "In the unusual tail for this activity"], ["warn", "Area", "Marked isolated"], ["warn", "Time", "After 21:00"]],
  },
  {
    id: "route", tab: "Walking, drifting off the route", state: "Walking", marker: 55,
    verdict: { tone: "caution", label: "Watch" },
    outcome: "Raises a Watch for route deviation once the drift is sustained, and shows whether it is getting worse.",
    evidence: [["ok", "Activity", "Walking at a normal pace"], ["warn", "Route", "Drift from the plan is building"], ["ok", "Place", "Not in a hazard zone"], ["ok", "Time", "Daytime"]],
  },
];

function Engine() {
  const [i, setI] = useState(1);
  const s = SCENARIOS[i];
  return (
    <section className="lp-sec lp-dark" id="engine">
      <Terrain seed={23} speed={0.7} />
      <div className="lp-wrap lp-above">
        <Reveal className="lp-head">
          <h2 className="lp-h2">Risk comes from behaviour over time, not one fixed timer</h2>
          <p className="lp-sub">A traveller who has not moved for 40 minutes is fine at a viewpoint and worrying on a highway shoulder at night. A fixed inactivity timer cannot tell the two apart. Margarakshak works out what the traveller is doing, then asks how unusual the length of that stop is for that activity.</p>
        </Reveal>
        <div className="en-grid">
          <div className="en-demo">
            <div className="en-tabs" role="tablist" aria-label="Example situations">
              {SCENARIOS.map((sc, n) => (
                <button key={sc.id} role="tab" type="button" id={`tab-${sc.id}`} aria-selected={i === n} aria-controls="en-panel" className={`en-tab${i === n ? " is-on" : ""}`} onClick={() => setI(n)}>{sc.tab}</button>
              ))}
            </div>
            <div className="en-panel" id="en-panel" role="tabpanel" aria-labelledby={`tab-${s.id}`}>
              <div className="en-state"><span>Activity</span><b>{s.state}</b><Pill tone={s.verdict.tone}>{s.verdict.label}</Pill></div>
              <div className="en-scale" aria-hidden="true">
                <div className="en-usual" />
                <div className="en-mark" style={{ left: `${s.marker}%` }} />
                <span className="en-l0">Short</span><span className="en-l1">Usual range</span><span className="en-l2">Unusually long</span>
              </div>
              <ul className="en-evid" key={s.id}>
                {s.evidence.map(([k, a, b], n) => (
                  <li key={a} className={k} style={{ "--i": n }}><span className="en-ic">{k === "ok" ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <Minus size={13} strokeWidth={3} aria-hidden="true" />}</span><b>{a}</b><span>{b}</span></li>
                ))}
              </ul>
              <p className="en-out" key={`o-${s.id}`}>{s.outcome}</p>
            </div>
          </div>
          <div className="en-how">
            {[
              ["Activity and duration", "A hidden semi-Markov model, built by state expansion on hmmlearn, labels each minute as walking, resting or in a vehicle. A Gamma distribution fitted to stop lengths gives the probability that a stop this long is normal."],
              ["Route and zones", "CUSUM change detection watches for sustained drift from the planned route. Hazard zones come from live GDACS feeds, including cyclone wind-field polygons, floods, earthquakes and wildfires, plus curated seasonal rules."],
              ["One score to act on", "Each source adds log-odds evidence to a single score. Because the evidence adds up, the dashboard can show what pushed a trip up."],
            ].map(([t, b], n) => (
              <Reveal key={t} delay={n}><h3 className="lp-h4">{t}</h3><p>{b}</p></Reveal>
            ))}
          </div>
        </div>
        <Reveal as="p" className="en-caveat">On simulated trips the duration-aware detector reached 0.55 precision against 0.23 for a fixed 35-minute timer, and it flagged real stops later (median 64 minutes against 35). That is a trade-off, not a free win, and no real distress dataset exists yet to test it on.</Reveal>
      </div>
    </section>
  );
}

/* ───────────────────────── Silence forensics ───────────────────────── */
const MODES = ["Battery died", "Coverage hole", "App closed by the phone", "Abrupt cut", "Fall-like", "Stopped on purpose"];
const CASES = [
  { tab: "Battery at 4%, then nothing", w: [86, 24, 14, 6, 4, 6], ev: ["Battery fell below 5% and was not charging", "Signal had been normal until then"], next: "Wait for the phone to come back. No alert, no SOS." },
  { tab: "Last fix at the edge of a dead zone", w: [8, 88, 16, 6, 3, 4], ev: ["The crowd-sourced coverage map shows no signal ahead on this road", "Battery and motion looked normal"], next: "Wait. Tell nobody yet, and show the coverage gap on the map." },
  { tab: "Healthy phone, then the stream stops", w: [6, 12, 20, 82, 42, 4], ev: ["Battery 78%, good signal, steady movement", "Then a sudden stop, and silence"], next: "Check in sooner, and start drawing a search region on the dashboard." },
];

function Silence() {
  const [i, setI] = useState(2);
  const c = CASES[i];
  return (
    <section className="lp-sec lp-white lp-topo" id="silence">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">When a phone goes quiet, find out why before raising alarms</h2>
          <p className="lp-sub">Most silences are harmless: a flat battery, a valley with no signal, an app the phone&rsquo;s battery manager closed. Some are not. Silence forensics scores six explanations from the app&rsquo;s own readings, then decides how long to wait and how to ask.</p>
        </Reveal>
        <div className="sl-grid">
          <div className="sl-cases" role="tablist" aria-label="Example silences">
            {CASES.map((k, n) => (
              <button key={k.tab} role="tab" type="button" aria-selected={i === n} className={`sl-case${i === n ? " is-on" : ""}`} onClick={() => setI(n)}>{k.tab}</button>
            ))}
          </div>
          <div className="sl-board" role="tabpanel">
            <ul className="sl-bars">
              {MODES.map((m, n) => (
                <li key={m} className={c.w[n] >= 60 ? "top" : ""}><span>{m}</span><i><b style={{ width: `${c.w[n]}%` }} /></i></li>
              ))}
            </ul>
            <div className="sl-why" key={i}>
              <h3 className="lp-h4">What the app knew</h3>
              <ul>{c.ev.map((e) => <li key={e}>{e}</li>)}</ul>
              <h3 className="lp-h4">What happens next</h3>
              <p>{c.next}</p>
            </div>
          </div>
        </div>
        <Reveal as="p" className="sl-foot">Silence alone never triggers an automatic SOS. It only changes how long Margarakshak waits and how it asks. Once a silence has lasted ten minutes the dashboard starts drawing a search region from the last fixes and the coverage map.</Reveal>
      </div>
    </section>
  );
}

/* ───────────────────────── Responders ───────────────────────── */
function Responders() {
  return (
    <section className="lp-sec lp-light" id="responders">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">One map for the people watching over a trip</h2>
          <p className="lp-sub">The dashboard is built for tourism control rooms and police. It also gives a family a narrow view of one trip.</p>
        </Reveal>
        <Reveal><ResponderFrame /></Reveal>
        <div className="rs-cols">
          {[
            [MapPinned, "See", "Live pins and trails for every active trip, with travel card lookup and search. Layers show hazard heat, zone outlines, clusters of tourists, density, and where alerts happened over a time window you choose."],
            [FileText, "Respond", "Acknowledge and resolve alerts, work incidents with their evidence and brief, and open the safety panel to see what pushed a trip up. Find police, hospitals and fire stations within 5 km. Draft an E-FIR and send it to a station."],
            [Users, "Share", "A family follows a trip by pasting its Card ID. They see the name, dates, places and status, not the mobile number, ID document, companions or emergency contacts. Their access ends when the trip does."],
          ].map(([Icon, t, b], n) => (
            <Reveal key={t} delay={n} className="rs-col" data-spot>
              <h3 className="lp-h4"><Icon size={18} aria-hidden="true" />{t}</h3>
              <p>{b}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── Oversight: the type moment ───────────────────────── */
const STATEMENT = "The software proposes. A person decides.";
const GUARANTEES = [
  "Automatic detection never reaches Critical. Only a traveller\u2019s own panic does.",
  "Steps that contact someone or escalate are flagged for an authorised person, and the model cannot waive that.",
  "The language model only rewords. It never receives phone numbers or names, and its output is thrown away if it claims harm, cites evidence that does not exist or suggests an unknown action.",
  "A template brief and the SOS incident exist before any model is called, so an outage at the model provider cannot delay an alert.",
  "Every administrator action is stored with a reason, and dismissals are the labels used to tune thresholds.",
];

function Oversight() {
  const [ref, p] = useScrollProgress();
  const words = STATEMENT.split(" ");
  const lit = Math.round(p * words.length * 1.25);
  return (
    <section className="lp-sec lp-deep" id="oversight">
      <Terrain seed={41} speed={0.5} />
      <div className="lp-wrap lp-above">
        <p className="ov-statement" ref={ref} aria-label={STATEMENT}>
          {words.map((w, n) => <span key={n} aria-hidden="true" className={n < lit ? "lit" : ""}>{w} </span>)}
        </p>
        <ul className="ov-list">
          {GUARANTEES.map((g, n) => <Reveal as="li" key={g} delay={n % 2}>{g}</Reveal>)}
        </ul>
      </div>
    </section>
  );
}

/* ───────────────────────── Privacy ───────────────────────── */
const MATRIX = [
  ["Live location during a trip", true, true, true],
  ["Name, dates, places and status", true, true, true],
  ["Mobile number", true, false, true],
  ["ID document and number", true, false, true],
  ["Companions and emergency contacts", true, false, true],
];

function PrivacyGlance() {
  const d = site.retentionDays;
  return (
    <section className="lp-sec lp-white" id="privacy">
      <div className="lp-wrap">
        <Reveal className="lp-head">
          <h2 className="lp-h2">Private by default, and temporary</h2>
          <p className="lp-sub">The ID a traveller uploads is the most sensitive thing in the system. It sits in a private storage bucket, in the traveller&rsquo;s own folder, and the tracking views never include it. Trip data is deleted {d} days after the trip ends.</p>
        </Reveal>
        <div className="pv-grid">
          <Reveal className="pv-table-wrap">
            <table className="pv-table">
              <caption className="lp-sr">Who can see what</caption>
              <thead><tr><th scope="col">What</th><th scope="col">The traveller</th><th scope="col">A family tracker</th><th scope="col">An administrator</th></tr></thead>
              <tbody>
                {MATRIX.map(([k, ...v]) => (
                  <tr key={k}><th scope="row">{k}</th>{v.map((y, n) => <td key={n}>{y ? <><Check size={16} strokeWidth={3} aria-hidden="true" /><span className="lp-sr">Yes</span></> : <><Minus size={16} aria-hidden="true" /><span className="lp-sr">No</span></>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </Reveal>
          <ol className="pv-time">
            {[
              ["Trip ends", "The card is complete and family access stops."],
              [`${d} days later`, "The ID file is removed from storage first, then the card, its locations and its safety readings are deleted."],
              ["What remains", "Alerts and incidents stay as records, no longer linked to the card."],
            ].map(([t, b], n) => <Reveal as="li" key={t} delay={n}><b>{t}</b><span>{b}</span></Reveal>)}
          </ol>
        </div>
        <p className="pv-more"><Link to="/privacy" className="lp-textlink">Read the full privacy policy <ArrowRight size={16} aria-hidden="true" /></Link></p>
      </div>
    </section>
  );
}

/* ───────────────────────── FAQ ───────────────────────── */
const FAQ = [
  ["Does it work without internet?", "Largely, yes. The phone keeps tracking and stores every fix, then sends them with their real times when signal returns. An SOS can go out by SMS with no data, and the offline pack keeps emergency numbers and nearby services on the phone. The dashboard itself needs a connection."],
  ["Who can see my location?", "You, the family members you give your Card ID to, and authorised administrators. A family member sees only your name, dates, places and status."],
  ["Is my voice recorded?", "No. Voice SOS listens only for your phrase, only while you have armed it and the app is open. Nothing is recorded or uploaded, and the phrase stays on your phone."],
  ["What happens when my trip ends?", `Family access stops straight away. ${site.retentionDays} days later the ID file is removed and the card, its locations and its safety readings are deleted. Alerts and incidents stay as records that no longer point to you.`],
  ["Can my family follow me without the app?", "Yes. They open the dashboard in a browser, sign in and paste your Card ID. They do not need to install anything."],
  ["Does Margarakshak replace emergency services?", "No. In an emergency in India, dial 112. Margarakshak adds a layer on top: it shows where you are and brings your SOS to a person who can act on it."],
  ["How do I get the app?", "Download the Android APK from the download page and follow the four install steps. There is no iPhone version yet."],
];

function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section className="lp-sec lp-light" id="faq">
      <div className="lp-wrap faq-grid">
        <Reveal className="faq-head">
          <h2 className="lp-h2">Questions people ask first</h2>
          <p className="lp-sub">The short answers. The privacy policy has the long ones.</p>
          <Link to="/privacy" className="lp-textlink faq-link">Read the privacy policy <ArrowRight size={16} aria-hidden="true" /></Link>
        </Reveal>
        <div className="faq-list">
          {FAQ.map(([q, a], i) => (
            <Reveal key={q} delay={Math.min(i, 3)} className={`faq-item${open === i ? " is-open" : ""}`}>
              <h3><button type="button" id={`faq-q-${i}`} aria-expanded={open === i} aria-controls={`faq-a-${i}`} onClick={() => setOpen(open === i ? -1 : i)}>
                <span>{q}</span><span className="faq-ico" aria-hidden="true"><Plus size={18} /></span>
              </button></h3>
              <div className="faq-a" id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`}><div><p>{a}</p></div></div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── Close ───────────────────────── */
function Close() {
  return (
    <section className="lp-sec lp-close">
      <Terrain routes seed={5} speed={0.8} />
      <div className="lp-wrap lp-above">
        <Reveal>
          <h2 className="lp-h2">Install the app, then open the dashboard</h2>
          <p className="lp-sub">The traveller app is a direct download for Android. The dashboard runs in any modern browser.</p>
          <div className="lp-actions">
            <Link to="/download" className="lp-btn lp-btn-light lp-btn-lg" data-magnet><Download size={18} aria-hidden="true" />Download for Android</Link>
            <Link to="/dashboard" className="lp-btn lp-btn-outline lp-btn-lg" data-magnet>Open dashboard <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export default function Landing() {
  usePageTitle("Margarakshak \u00B7 Guardian of the path for every trip");
  return (
    <>
      <Hero />
      <Marquee />
      <Audiences />
      <Journey />
      <Travellers />
      <Engine />
      <Silence />
      <Responders />
      <Oversight />
      <PrivacyGlance />
      <Faq />
      <Close />
    </>
  );
}
