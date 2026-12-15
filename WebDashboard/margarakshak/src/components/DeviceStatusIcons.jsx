import "./agent.css";

// Phone-style battery and signal indicators for a traveller's device. The numbers come from the traveller's app with
// every location fix, so they are "as of the last update": when that update is old the icons are dimmed and say so.
// Signal bars show the NETWORK TYPE (5G/4G/3G/2G/Wi-Fi) the phone reported, adjusted by Wi-Fi strength where the phone
// gives one; Android does not expose real cellular signal strength to apps.

export function batteryColor(pct, charging) {
  if (charging) return "#16a34a";
  if (pct <= 15) return "#dc2626";
  if (pct <= 30) return "#ca8a04";
  return "#16a34a";
}

export function networkLabel(device) {
  const { networkType, generation } = device || {};
  if (networkType === "none") return "No network";
  if (networkType === "wifi") return "Wi-Fi";
  if (networkType === "cellular") return generation ? generation.toUpperCase() : "Mobile";
  return networkType ? "Network" : null;
}

function ageText(seconds) {
  if (seconds == null) return "";
  if (seconds < 90) return `${Math.round(seconds)}s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  return `${(seconds / 3600).toFixed(1)} h ago`;
}

function Battery({ pct, charging, saver }) {
  const w = Math.max(1, Math.round((Math.min(100, pct) / 100) * 16));
  const c = batteryColor(pct, charging);
  return (
    <svg width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
      <rect x="0.75" y="0.75" width="21" height="12.5" rx="3" fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth="1.5" />
      <rect x="23" y="4.5" width="2" height="5" rx="1" fill="currentColor" fillOpacity=".55" />
      <rect x="3" y="3" width={w} height="8" rx="1.5" fill={c} />
      {charging && <path d="M12.5 2.5 8.5 7.5h3l-1 4 4-5h-3z" fill="#fff" stroke="#14532d" strokeWidth=".5" />}
      {saver && !charging && <circle cx="19" cy="3" r="1.6" fill="#ca8a04" />}
    </svg>
  );
}

function Bars({ count, color }) {
  const heights = [4, 7, 10, 13];
  return (
    <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
      {heights.map((h, i) => (
        <rect key={i} x={i * 4.6} y={14 - h} width="3" height={h} rx="1" fill={i < count ? color : "currentColor"} fillOpacity={i < count ? 1 : 0.22} />
      ))}
    </svg>
  );
}

export default function DeviceStatusIcons({ device, compact = false }) {
  const hasBattery = device?.battery != null;
  const hasNet = device?.networkType != null || device?.signalBars != null;
  if (!hasBattery && !hasNet) {
    return compact ? null : <span className="dsi-empty" title="This traveller's app version does not report battery or network">—</span>;
  }
  const stale = device.freshnessStatus === "STALE";
  const bars = device.networkType === "none" ? 0 : (device.signalBars ?? 0);
  const barColor = bars <= 1 ? "#dc2626" : bars === 2 ? "#ca8a04" : "#16a34a";
  const label = networkLabel(device);
  const title = [
    hasBattery ? `Battery ${device.battery}%${device.charging ? " (charging)" : ""}${device.batterySaver ? ", battery saver on" : ""}` : null,
    label ? `Network: ${label}${device.signalBars != null ? `, ${device.signalBars}/4 bars` : ""}` : null,
    stale ? `Reported ${ageText(device.locationAgeSeconds)}: may have changed since` : null,
  ].filter(Boolean).join(" · ");

  return (
    <span className={`dsi${compact ? " dsi-compact" : ""}${stale ? " dsi-stale" : ""}`} title={title}>
      {hasBattery && (
        <span className="dsi-item">
          <Battery pct={device.battery} charging={device.charging} saver={device.batterySaver} />
          <span className="dsi-text" style={device.battery <= 15 && !device.charging ? { color: "#dc2626", fontWeight: 700 } : undefined}>{device.battery}%</span>
        </span>
      )}
      {hasNet && (
        <span className="dsi-item">
          <Bars count={bars} color={barColor} />
          {label && <span className="dsi-text">{label}</span>}
        </span>
      )}
    </span>
  );
}
