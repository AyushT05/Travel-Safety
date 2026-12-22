import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUp, ArrowUpRight, Menu, Pause, Phone, Play, X } from "lucide-react";
import { site } from "./siteConfig";
import { MotionProvider, useMotion } from "./motion";
import { useActiveSection, usePointerEffects, useScrollProgress2 } from "./hooks";
import "./site.css";
import "./site-plus.css";

/** The dashboard's stylesheet pins html/body to the viewport. Public pages need the page to scroll. */
function usePublicScroll() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("public-site");
    return () => root.classList.remove("public-site");
  }, []);
}

function useHashScroll() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); return; }
    const id = decodeURIComponent(hash.slice(1));
    const t = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(t);
  }, [pathname, hash]);
}

/** Supabase email links and Google sign-in return to "/". Send those straight on to the dashboard. */
function useAuthReturn() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (pathname !== "/") return;
    const fromAuth = /access_token=|refresh_token=|error_description=|type=(signup|recovery|magiclink|invite)/.test(hash)
      || /[?&]code=/.test(search);
    if (fromAuth) navigate(`/dashboard${search}${hash}`, { replace: true });
  }, [pathname, search, hash, navigate]);
}

export function Logo({ className = "", height = 40 }) {
  return <img className={`lp-logo ${className}`} src="/logo-full-light.png" alt="Margarakshak" height={height} width={Math.round(height * 3.55)} />;
}

// Which nav link owns which landing section
const SECTION_NAV = { who: null, how: "how", travellers: "travellers", engine: "engine", silence: "engine", responders: "responders", oversight: "responders", privacy: "privacy", faq: "privacy" };
const SECTION_IDS = Object.keys(SECTION_NAV);

function MotionToggle() {
  const { paused, toggle } = useMotion();
  return (
    <button type="button" className="lp-icon-btn" aria-pressed={paused} onClick={toggle} title={paused ? "Play background animation" : "Pause background animation"}>
      {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
      <span className="lp-sr">{paused ? "Play background animation" : "Pause background animation"}</span>
    </button>
  );
}

function SiteNav() {
  const { pathname, hash } = useLocation();
  const [openAt, setOpenAt] = useState(null);            // menu is open only for the page it was opened on
  const open = openAt === pathname + hash;
  const setOpen = (v) => setOpenAt((cur) => ((typeof v === "function" ? v(cur === pathname + hash) : v) ? pathname + hash : null));
  const bar = useRef(null);
  useScrollProgress2(bar);
  const sec = useActiveSection(SECTION_IDS, pathname === "/");
  const activeKey = sec ? SECTION_NAV[sec] : null;

  useEffect(() => {
    document.body.classList.toggle("lp-menu-open", open);
    const onKey = (e) => e.key === "Escape" && setOpenAt(null);
    window.addEventListener("keydown", onKey);
    return () => { document.body.classList.remove("lp-menu-open"); window.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="lp-nav" role="banner">
      <div className="lp-nav-in">
        <Link to="/" className="lp-nav-brand" aria-label="Margarakshak home"><Logo /></Link>
        <nav className="lp-nav-links" aria-label="Main">
          {site.nav.map((n) => {
            const key = n.to.split("#")[1];
            return <Link key={n.to} to={n.to} className={`lp-link-dark${activeKey === key ? " is-active" : ""}`} aria-current={activeKey === key ? "location" : undefined}>{n.label}</Link>;
          })}
          <NavLink to="/about" className={({ isActive }) => `lp-link-dark${isActive ? " is-active" : ""}`}>About</NavLink>
        </nav>
        <div className="lp-nav-actions">
          <MotionToggle />
          <NavLink to="/download" className="lp-btn lp-btn-ghost lp-hide-sm">Get the app</NavLink>
          <Link to="/dashboard" className="lp-btn lp-btn-light">Open dashboard <ArrowRight size={16} aria-hidden="true" /></Link>
          <button type="button" className="lp-menu-btn" aria-expanded={open} aria-controls="lp-menu" onClick={() => setOpen((o) => !o)}>
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            <span className="lp-sr">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </div>
      <div className="lp-progress" aria-hidden="true"><i ref={bar} /></div>
      <div id="lp-menu" className={`lp-menu${open ? " is-open" : ""}`} hidden={!open}>
        {site.nav.map((n) => <Link key={n.to} to={n.to}>{n.label}</Link>)}
        <Link to="/about">About</Link>
        <Link to="/download">Get the Android app</Link>
        <Link to="/dashboard" className="lp-btn lp-btn-light">Open dashboard <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
    </div>
  );
}

function SiteFooter() {
  return (
    <footer className="lp-footer">
      <div className="ft-glow" aria-hidden="true" />
      <div className="lp-wrap ft-top">
        <div className="ft-brand">
          <Logo height={46} />
          <p className="ft-name"><b>Margarakshak</b> joins <i>marga</i>, the path, with <i>rakshak</i>, the one who protects it. It is a live safety net for travellers, the teams responsible for them and the families waiting at home.</p>
          <Link to="/download" className="ft-app" data-spot>
            <img src="/app-icon.png" alt="" width="46" height="46" />
            <span><b>Margarakshak for Android</b><small>Direct APK download</small></span>
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <nav className="ft-cols" aria-label="Footer">
          <div>
            <h2 className="ft-h">Product</h2>
            <Link to="/#how">How it works</Link>
            <Link to="/#travellers">Traveller app</Link>
            <Link to="/#engine">Safety engine</Link>
            <Link to="/#silence">Silence forensics</Link>
            <Link to="/#responders">Responders</Link>
          </div>
          <div>
            <h2 className="ft-h">Get started</h2>
            <Link to="/dashboard">Open dashboard</Link>
            <Link to="/download">Download for Android</Link>
            <Link to="/#faq">Common questions</Link>
          </div>
          <div>
            <h2 className="ft-h">Trust</h2>
            <Link to="/privacy">Privacy policy</Link>
            <Link to="/privacy#keep">How long we keep data</Link>
            <Link to="/privacy#security">How we protect it</Link>
            <Link to="/terms">Terms of use</Link>
          </div>
          <div>
            <h2 className="ft-h">Project</h2>
            <Link to="/about">About Margarakshak</Link>
            <a href={site.github} target="_blank" rel="noopener noreferrer">GitHub <ArrowUpRight size={13} aria-hidden="true" /></a>
            {site.contactEmail && <a href={`mailto:${site.contactEmail}`}>Contact</a>}
          </div>
        </nav>
      </div>
      <div className="lp-wrap">
        <div className="ft-sos">
          <h2 className="ft-sos-h"><Phone size={16} aria-hidden="true" />In an emergency in India, call</h2>
          <ul>
            {site.emergency.map((e) => (
              <li key={e.n}><a href={`tel:${e.n}`} aria-label={`Call ${e.n}, ${e.label}`}><b>{e.n}</b><span>{e.label}</span></a></li>
            ))}
          </ul>
        </div>
      </div>
      <div className="ft-mark" aria-hidden="true"><img src="/logo-full-light.png" alt="" /></div>
      <div className="lp-wrap ft-base">
        <span>© {new Date().getFullYear()} Margarakshak. Made for safer travel across India.</span>
        <span className="ft-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span>
        <button type="button" className="ft-top-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Back to top <ArrowUp size={15} aria-hidden="true" /></button>
      </div>
    </footer>
  );
}

function Shell() {
  const { paused } = useMotion();
  usePublicScroll();
  useHashScroll();
  useAuthReturn();
  usePointerEffects();
  return (
    <div className="lp" data-motion={paused ? "off" : "on"}>
      <a className="lp-skip" href="#main">Skip to content</a>
      <SiteNav />
      <main id="main"><Outlet /></main>
      <SiteFooter />
    </div>
  );
}

export default function SiteLayout() {
  return <MotionProvider><Shell /></MotionProvider>;
}
