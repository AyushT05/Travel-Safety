import { Link } from "react-router-dom";
import { ArrowRight, Cpu, Database, Globe2, Smartphone, Satellite } from "lucide-react";
import Terrain from "../Terrain";
import { Reveal } from "../Reveal";
import { usePageTitle } from "../hooks";
import { site } from "../siteConfig";

const PRINCIPLES = [
  ["Evidence before alarms", "A pin on a map says where a phone was. It does not say whether the person is fine. Every warning in Margarakshak carries the evidence behind it, so the person reading it can judge instead of guess."],
  ["People make the calls", "The software ranks, merges and explains. Contacting someone or escalating an incident waits for an authorised person, and the reason is written down."],
  ["Data is temporary", "A trip needs your ID and your location while it lasts. A week after it ends, they are gone."],
];

const STACK = [
  [Smartphone, "Traveller app", "React Native with Expo. Background location, an on-device database for offline fixes, on-device speech recognition and motion sensing."],
  [Globe2, "Dashboard", "React and Vite, with Leaflet maps for live pins, trails, hazard zones and heat layers."],
  [Database, "Data and sign-in", "Supabase: Postgres with row-level security, edge functions, private file storage and scheduled clean-up."],
  [Cpu, "Scoring service", "A Python service on Render. A hidden semi-Markov model on hmmlearn, change detection, evidence fusion and the incident agent."],
  [Satellite, "Hazard and place feeds", "GDACS, NASA EONET, NDMA SACHET, Open-Meteo and OpenStreetMap, combined with curated seasonal rules."],
];

export default function About() {
  usePageTitle("About \u00B7 Margarakshak");
  return (
    <div className="ab">
      <section className="lp-pagehead ab-head">
        <Terrain seed={17} speed={0.7} />
        <div className="lp-wrap lp-above">
          <h1 className="lp-h1 lp-h1-sm"><span className="w"><span style={{ "--i": 0 }}>Guardian</span></span>{" "}<span className="w"><span style={{ "--i": 1 }}>of</span></span>{" "}<span className="w"><span style={{ "--i": 2 }}>the</span></span>{" "}<span className="w"><span style={{ "--i": 3 }}>path.</span></span></h1>
          <p className="lp-lede enter e2">Margarakshak joins <i>marga</i>, the path, with <i>rakshak</i>, the one who protects it. That is the whole idea: someone is watching over the way you travel, and they can see enough to act.</p>
        </div>
      </section>

      <section className="lp-sec lp-white">
        <div className="lp-wrap ab-grid">
          <Reveal className="ab-lead">
            <h2 className="lp-h2">A dot on a map is not the same as knowing someone is safe</h2>
          </Reveal>
          <Reveal delay={1} className="ab-copy">
            <p>Travel safety usually stops at location sharing. You see where a phone was a minute ago. You do not see that it has been still for an hour in an isolated place after dark, that the signal is about to disappear for a long stretch, or that a cyclone wind field has just crossed the route.</p>
            <p>Margarakshak was built to close that gap. It reads the trip, not only the point: what the traveller is doing, where they are heading, what the weather and terrain are doing to the route, and why a phone has gone quiet. Then it puts a short, evidence-backed brief in front of a person who can decide what to do.</p>
          </Reveal>
        </div>
      </section>

      <section className="lp-sec lp-light lp-topo">
        <div className="lp-wrap">
          <Reveal className="lp-head"><h2 className="lp-h2">Three rules it is built around</h2></Reveal>
          <div className="ab-rules">
            {PRINCIPLES.map(([t, b], i) => (
              <Reveal key={t} delay={i} className="ab-rule" data-spot>
                <h3 className="lp-h3">{t}</h3>
                <p>{b}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec lp-white">
        <div className="lp-wrap">
          <Reveal className="lp-head">
            <h2 className="lp-h2">What it is made of</h2>
            <p className="lp-sub">Five parts, each doing one job. The source is on GitHub.</p>
          </Reveal>
          <ul className="ab-stack">
            {STACK.map(([Icon, t, b], i) => (
              <Reveal as="li" key={t} delay={i % 3} data-spot>
                <span className="ico"><Icon size={18} aria-hidden="true" /></span>
                <div><h3>{t}</h3><p>{b}</p></div>
              </Reveal>
            ))}
          </ul>
          <p className="pv-more"><a className="lp-textlink" href={site.github} target="_blank" rel="noopener noreferrer">View the project on GitHub <ArrowRight size={16} aria-hidden="true" /></a></p>
        </div>
      </section>

      <section className="lp-sec lp-close lp-close-sm">
        <Terrain routes seed={9} speed={0.8} />
        <div className="lp-wrap lp-above">
          <Reveal>
            <h2 className="lp-h2 lp-h2-sm">See it on a real trip</h2>
            <p className="lp-sub">Open the dashboard to follow a trip, or install the app and make a travel card.</p>
            <div className="lp-actions">
              <Link to="/dashboard" className="lp-btn lp-btn-light lp-btn-lg" data-magnet>Open dashboard <ArrowRight size={18} aria-hidden="true" /></Link>
              <Link to="/download" className="lp-btn lp-btn-outline lp-btn-lg" data-magnet>Download for Android</Link>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
