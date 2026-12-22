import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { ArrowLeft, ArrowRight, Check, Copy, Download as DownloadIcon, Smartphone } from "lucide-react";
import { site } from "../siteConfig";
import { useApkManifest, usePageTitle } from "../hooks";
import Terrain from "../Terrain";
import { Reveal } from "../Reveal";

function formatSize(bytes) {
  if (!bytes) return null;
  return `${(bytes / 1024 / 1024).toFixed(bytes > 99 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatDate(iso) {
  if (!iso) return null;
  try { return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }); } catch { return null; }
}

function Qr({ value }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let alive = true;
    QRCode.toString(value, { type: "svg", margin: 0, color: { dark: "#0E3B24", light: "#0000" } })
      .then((s) => alive && setSvg(s)).catch(() => {});
    return () => { alive = false; };
  }, [value]);
  return <div className="dl-qr" role="img" aria-label="QR code that opens this page on your phone" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function CopyHash({ value }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="dl-copy" onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {}); }}>
      {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{done ? "Copied" : "Copy"}
    </button>
  );
}

const PERMISSIONS = [
  ["Location, all the time", "Shares your position during an active trip, including with the screen off. This is what lets the dashboard follow the trip."],
  ["Notifications", "Delivers safety warnings and \u201Care you OK?\u201D check-ins."],
  ["Microphone", "Used only for the secret-phrase SOS, only while you have armed it. Nothing is recorded or uploaded."],
  ["SMS", "Sends SOS texts to your emergency contacts when there is no data connection."],
  ["Foreground service", "Keeps tracking alive while the app is in the background."],
];

const STEPS = [
  ["Download the file on your phone", "Use the button on this page, or scan the code from a computer."],
  ["Allow the install", "Android asks whether your browser may install apps. Allow it for this one install."],
  ["Open the file and tap Install", "Play Protect may say the app is unrecognised because it did not come from the Play Store. Compare the checksum below first, then choose Install anyway."],
  ["Create a travel card and allow location all the time", "Without that setting, Android pauses tracking when the screen is off."],
];

export default function Download() {
  usePageTitle("Download the Android app \u00B7 Margarakshak");
  const { status, data } = useApkManifest(site.apk.manifestUrl);
  const ready = status === "ready" && data;
  const version = ready ? data.version : site.apk.fallbackVersion;
  const file = ready ? data.file : `Margarakshak-${version}.apk`;
  const href = ready ? (data.url || `/downloads/${data.file}`) : "#";
  const size = ready ? formatSize(data.size) : null;
  const when = ready ? formatDate(data.updatedAt) : null;
  const pageUrl = typeof window !== "undefined" ? `${window.location.origin}/download` : "/download";

  return (
    <div className="dl">
      <section className="lp-pagehead dl-head">
        <Terrain interactive routes seed={13} speed={0.8} />
        <div className="lp-wrap lp-above dl-head-in">
          <div>
            <Link to="/" className="lp-back"><ArrowLeft size={16} aria-hidden="true" />Back to home</Link>
            <h1 className="lp-h1 lp-h1-sm"><span className="w"><span style={{ "--i": 0 }}>Margarakshak</span></span>{" "}<span className="w"><span style={{ "--i": 1 }}>for</span></span>{" "}<span className="w"><span style={{ "--i": 2 }}>Android</span></span></h1>
            <p className="lp-lede enter e2">Install the traveller app straight from an APK. It is not on the Play Store yet, and there is no iPhone version.</p>
          </div>
          <div className="dl-badge enter e3" aria-hidden="true"><span className="dl-badge-ring amb" /><img src="/app-icon.png" alt="" width="132" height="132" /></div>
        </div>
      </section>

      <section className="lp-sec lp-light dl-main">
        <div className="lp-wrap dl-grid">
          <Reveal className="dl-card">
            <div className="dl-card-top">
              <img src="/app-icon.png" width="84" height="84" alt="" className="dl-icon" />
              <div>
                <h2 className="lp-h3">Margarakshak {version}</h2>
                <p className="dl-meta">{[`Android`, size, when && `Updated ${when}`].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            {ready ? (
              <a className="lp-btn lp-btn-primary lp-btn-lg dl-btn" href={href} download={file}><DownloadIcon size={18} aria-hidden="true" />Download {file}</a>
            ) : (
              <>
                <button type="button" className="lp-btn lp-btn-primary lp-btn-lg dl-btn" disabled aria-disabled="true"><DownloadIcon size={18} aria-hidden="true" />{status === "loading" ? "Checking for the latest build" : "Android build is being published"}</button>
                {status !== "loading" && <p className="dl-pending">The APK has not been uploaded yet. Check back shortly, or open the dashboard in the meantime.</p>}
              </>
            )}
            {ready && data.sha256 && (
              <div className="dl-hash">
                <span>SHA-256 checksum</span>
                <code>{data.sha256}</code>
                <CopyHash value={data.sha256} />
              </div>
            )}
          </Reveal>

          <div className="dl-side">
            <div className="dl-qrbox">
              <Qr value={pageUrl} />
              <p><b>On a computer?</b> Scan this with your phone to open the download there.</p>
            </div>
            <div className="dl-note"><Smartphone size={18} aria-hidden="true" /><p>Android phones only. Nothing else needs installing: the app talks to the same live system as the dashboard.</p></div>
          </div>
        </div>
      </section>

      <section className="lp-sec lp-white">
        <div className="lp-wrap dl-two">
          <div>
            <h2 className="lp-h2 lp-h2-sm">Install in four steps</h2>
            <ol className="dl-steps">
              {STEPS.map(([t, b], i) => <Reveal as="li" key={t} delay={i}><b>{t}</b><p>{b}</p></Reveal>)}
            </ol>
          </div>
          <div>
            <h2 className="lp-h2 lp-h2-sm">What the app asks for, and why</h2>
            <dl className="dl-perms">
              {PERMISSIONS.map(([t, b], i) => <Reveal key={t} delay={i % 3} data-spot><dt>{t}</dt><dd>{b}</dd></Reveal>)}
            </dl>
            <p className="dl-fine">You can change any of these later in Android settings. Details of what is stored are in the <Link to="/privacy" className="lp-textlink">privacy policy</Link>.</p>
          </div>
        </div>
      </section>

      <section className="lp-sec lp-light lp-topo">
        <div className="lp-wrap dl-verify">
          <Reveal>
            <h2 className="lp-h2 lp-h2-sm">Check the file before you install it</h2>
            <p className="lp-sub">Every download has a SHA-256 checksum. Compute it on the file you received and compare it with the one above. If the two differ, do not install the file.</p>
          </Reveal>
          <Reveal delay={1} className="dl-cmds">
            <div><b>Windows</b><code>certutil -hashfile {file} SHA256</code></div>
            <div><b>macOS or Linux</b><code>shasum -a 256 {file}</code></div>
            <div><b>Android</b><code>Use any file-hash app, and pick SHA-256</code></div>
          </Reveal>
        </div>
      </section>

      <section className="lp-sec lp-close lp-close-sm">
        <Terrain seed={29} speed={0.7} />
        <div className="lp-wrap lp-above">
          <Reveal>
            <h2 className="lp-h2 lp-h2-sm">Already travelling with someone?</h2>
            <p className="lp-sub">Ask them for their Card ID from the app, then paste it into the dashboard to follow their trip.</p>
            <div className="lp-actions"><Link to="/dashboard" className="lp-btn lp-btn-light lp-btn-lg" data-magnet>Open dashboard <ArrowRight size={18} aria-hidden="true" /></Link></div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
