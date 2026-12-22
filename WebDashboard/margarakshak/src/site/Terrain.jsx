import { useEffect, useRef } from "react";
import { useMotion } from "./motion";
import { reducedMotion, useInView } from "./hooks";

/* A living topographic map. Slow 3D noise is sliced into contour lines with marching squares, so the hills
   drift and swell. A wandering hill (and the cursor, when there is one) bends the lines. Optional routes carry
   small travellers. It stops when off screen, when the tab is hidden and when the visitor pauses motion. */

function makeNoise(seed) {
  const p = new Uint8Array(512);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + t * (b - a);
  const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y; const v = h < 4 ? y : h === 12 || h === 14 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
  return (x, y, z) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u), lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u), lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w
    );
  };
}

// Marching squares: corner bits tl=8 tr=4 br=2 bl=1; edges 0 top, 1 right, 2 bottom, 3 left.
const SEGS = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[0, 1], [3, 2]], [[0, 2]], [[0, 3]], [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], []];

// Routes in 0..1 space (x across, y down). Each carries one traveller.
const ROUTES = [
  { pts: [[0.04, 0.82], [0.22, 0.7], [0.34, 0.78], [0.5, 0.58], [0.64, 0.5], [0.8, 0.26], [0.96, 0.18]], speed: 0.012, off: 0.1 },
  { pts: [[0.02, 0.3], [0.18, 0.4], [0.3, 0.3], [0.46, 0.36], [0.58, 0.2], [0.74, 0.14]], speed: 0.009, off: 0.55 },
  { pts: [[0.5, 1.02], [0.56, 0.84], [0.7, 0.78], [0.82, 0.62], [0.93, 0.6]], speed: 0.01, off: 0.8 },
];

function sampleRoute(pts, n = 90) {
  // Catmull-Rom through the points, sampled into a polyline with cumulative t
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const steps = Math.ceil(n / (pts.length - 1));
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export default function Terrain({ interactive = false, routes = false, seed = 7, speed = 1, tone = "dark", className = "" }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const { paused } = useMotion();
  const visible = useInView(wrap);
  const state = useRef({ run: false, draw: null });

  // Build once
  useEffect(() => {
    const cv = canvas.current, host = wrap.current;
    if (!cv || !host) return;
    const ctx = cv.getContext("2d");
    const noise = makeNoise(seed);
    const polylines = ROUTES.map((r) => sampleRoute(r.pts));
    const colors = tone === "dark"
      ? { line: "159,207,176", index: "159,207,176", a: 0.1, ai: 0.22, route: "187,216,197", dot: "74,222,128" }
      : { line: "14,59,36", index: "14,59,36", a: 0.06, ai: 0.12, route: "14,59,36", dot: "6,127,56" };
    const LEVELS = 13;
    let W = 0, H = 0, dpr = 1, cell = 14, nx = 0, ny = 0, vals = new Float32Array(0);
    const ptr = { x: 0, y: 0, tx: 0, ty: 0, amp: 0, tAmp: 0 };
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;

    const size = () => {
      const r = host.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      cv.style.width = `${W}px`; cv.style.height = `${H}px`;
      cell = W < 700 ? 20 : W < 1200 ? 15 : 13;
      nx = Math.ceil(W / cell) + 1; ny = Math.ceil(H / cell) + 1;
      vals = new Float32Array((nx + 1) * (ny + 1));
    };

    const draw = (t) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const z = t * 0.035 * speed;
      // wandering hill + cursor hill
      const wx = W * (0.5 + 0.3 * Math.sin(t * 0.11 * speed)), wy = H * (0.5 + 0.28 * Math.cos(t * 0.083 * speed));
      ptr.x += (ptr.tx - ptr.x) * 0.12; ptr.y += (ptr.ty - ptr.y) * 0.12; ptr.amp += (ptr.tAmp - ptr.amp) * 0.08;
      const s1 = 220, s2 = 150, i1 = 1 / (2 * s1 * s1), i2 = 1 / (2 * s2 * s2);
      for (let j = 0; j <= ny; j++) {
        for (let i = 0; i <= nx; i++) {
          const x = i * cell, y = j * cell;
          let v = noise(x * 0.0026 + 3, y * 0.0026 + 5, z) * 0.62 + noise(x * 0.0058 + 11, y * 0.0058 + 2, z * 1.4 + 9) * 0.3;
          const dx = x - wx, dy = y - wy;
          v += 0.26 * Math.exp(-(dx * dx + dy * dy) * i1);
          if (ptr.amp > 0.01) { const ex = x - ptr.x, ey = y - ptr.y; v += ptr.amp * Math.exp(-(ex * ex + ey * ey) * i2); }
          vals[j * (nx + 1) + i] = v;
        }
      }
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      for (let l = 0; l < LEVELS; l++) {
        const L = -0.54 + l * 0.09;
        const isIndex = l % 4 === 0;
        ctx.beginPath();
        for (let j = 0; j < ny; j++) {
          for (let i = 0; i < nx; i++) {
            const k = j * (nx + 1) + i;
            const tl = vals[k], tr = vals[k + 1], bl = vals[k + nx + 1], br = vals[k + nx + 2];
            const c = (tl >= L ? 8 : 0) | (tr >= L ? 4 : 0) | (br >= L ? 2 : 0) | (bl >= L ? 1 : 0);
            const sg = SEGS[c];
            if (!sg.length) continue;
            for (let q = 0; q < sg.length; q++) {
              const pt = [0, 0, 0, 0];
              for (let e = 0; e < 2; e++) {
                const ed = sg[q][e];
                let px, py;
                if (ed === 0) { px = i + (L - tl) / (tr - tl); py = j; }
                else if (ed === 1) { px = i + 1; py = j + (L - tr) / (br - tr); }
                else if (ed === 2) { px = i + (L - bl) / (br - bl); py = j + 1; }
                else { px = i; py = j + (L - tl) / (bl - tl); }
                pt[e * 2] = px * cell; pt[e * 2 + 1] = py * cell;
              }
              ctx.moveTo(pt[0], pt[1]); ctx.lineTo(pt[2], pt[3]);
            }
          }
        }
        ctx.lineWidth = isIndex ? 1.3 : 0.8;
        ctx.strokeStyle = `rgba(${isIndex ? colors.index : colors.line},${isIndex ? colors.ai : colors.a})`;
        ctx.stroke();
      }

      if (routes) {
        ROUTES.forEach((r, ri) => {
          const pl = polylines[ri];
          ctx.beginPath();
          pl.forEach(([px, py], n) => (n ? ctx.lineTo(px * W, py * H) : ctx.moveTo(px * W, py * H)));
          ctx.setLineDash([2, 9]); ctx.lineWidth = 1.4; ctx.strokeStyle = `rgba(${colors.route},0.26)`; ctx.stroke(); ctx.setLineDash([]);
          const prog = ((t * r.speed + r.off) % 1);
          const idx = prog * (pl.length - 1);
          // trail
          for (let tr = 0; tr < 26; tr++) {
            const ti = Math.max(0, idx - tr * 0.55), a = Math.floor(ti), f = ti - a;
            const p1 = pl[a], p2 = pl[Math.min(pl.length - 1, a + 1)];
            const x = (p1[0] + (p2[0] - p1[0]) * f) * W, y = (p1[1] + (p2[1] - p1[1]) * f) * H;
            ctx.beginPath(); ctx.arc(x, y, Math.max(0.6, 3 - tr * 0.1), 0, 6.283);
            ctx.fillStyle = `rgba(${colors.dot},${Math.max(0, 0.5 - tr * 0.02)})`; ctx.fill();
          }
          const a = Math.floor(idx), f = idx - a, p1 = pl[a], p2 = pl[Math.min(pl.length - 1, a + 1)];
          const hx = (p1[0] + (p2[0] - p1[0]) * f) * W, hy = (p1[1] + (p2[1] - p1[1]) * f) * H;
          const ring = (t * 0.5 + ri * 0.37) % 1;
          ctx.beginPath(); ctx.arc(hx, hy, 4 + ring * 16, 0, 6.283); ctx.strokeStyle = `rgba(${colors.dot},${(1 - ring) * 0.35})`; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.beginPath(); ctx.arc(hx, hy, 3.4, 0, 6.283); ctx.fillStyle = `rgb(${colors.dot})`; ctx.fill();
        });
      }
    };

    let ro;
    const redraw = () => { size(); draw(state.current.t || 0.001); };
    ro = new ResizeObserver(redraw);
    ro.observe(host);
    size();
    state.current.draw = draw;
    state.current.t = 6;
    draw(6);

    let move, leave;
    const parent = host.parentElement;
    if (interactive && !coarse && parent) {
      move = (e) => { const r = host.getBoundingClientRect(); ptr.tx = e.clientX - r.left; ptr.ty = e.clientY - r.top; ptr.tAmp = 0.42; if (!ptr.x && !ptr.y) { ptr.x = ptr.tx; ptr.y = ptr.ty; } };
      leave = () => { ptr.tAmp = 0; };
      parent.addEventListener("pointermove", move, { passive: true });
      parent.addEventListener("pointerleave", leave);
    }
    return () => {
      ro.disconnect();
      if (move) { parent.removeEventListener("pointermove", move); parent.removeEventListener("pointerleave", leave); }
    };
  }, [interactive, routes, seed, speed, tone]);

  // Run / stop
  useEffect(() => {
    const s = state.current;
    const go = visible && !paused && !reducedMotion() && !document.hidden;
    let raf = 0, last = 0, t0 = performance.now() - (s.t || 6) * 1000;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 1000 / 30) return;
      last = now;
      s.t = (now - t0) / 1000;
      s.draw?.(s.t);
    };
    if (go) raf = requestAnimationFrame(frame);
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && go) { t0 = performance.now() - (s.t || 6) * 1000; raf = requestAnimationFrame(frame); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onVis); };
  }, [visible, paused]);

  return (
    <div ref={wrap} className={`terrain terrain-${tone} ${className}`} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
