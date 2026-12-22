import { useEffect, useRef, useState } from "react";

const FINE = () => typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Which of several elements crosses the middle of the viewport. Drives the pinned chapters. */
export function useActiveChapter(count) {
  const refs = useRef([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const els = refs.current.filter(Boolean);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number(e.target.dataset.index));
        }
      },
      { rootMargin: "-45% 0px -45% 0px", threshold: 0 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [count]);
  return { active, setRef: (i) => (el) => { refs.current[i] = el; } };
}

/** 0..1 while an element travels up through the viewport. Used by the one type moment. */
export function useScrollProgress() {
  const ref = useRef(null);
  const [p, setP] = useState(reducedMotion() ? 1 : 0);
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the block's top reaches 85% of the viewport, 1 when its bottom reaches 40%.
      setP(Math.min(1, Math.max(0, (vh * 0.85 - r.top) / (vh * 0.45 + r.height))));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return [ref, p];
}

/** Reads /downloads/latest.json (written by scripts/publish-apk.mjs). */
export function useApkManifest(url) {
  const [state, setState] = useState({ status: "loading", data: null });
  useEffect(() => {
    let alive = true;
    fetch(url, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => alive && setState({ status: data?.available ? "ready" : "pending", data }))
      .catch(() => alive && setState({ status: "pending", data: null }));
    return () => { alive = false; };
  }, [url]);
  return state;
}

/** Sets document.title for the current page. */
export function usePageTitle(title) {
  useEffect(() => { document.title = title; }, [title]);
}

/** True while the element is on screen. Used to stop canvases and loops that nobody can see. */
export function useInView(ref, margin = "120px") {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return seen;
}

/** Which of several section ids is crossing the upper-middle of the viewport. */
export function useActiveSection(ids, enabled = true) {
  const [active, setActive] = useState(null);
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const els = ids.map((id) => document.getElementById(id)).filter(Boolean);
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { rootMargin: "-35% 0px -55% 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids.join("|"), enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return enabled ? active : null;
}

/** Pointer-driven tilt. Writes two CSS variables; the stylesheet decides what they do. */
export function useTilt(max = 4) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !FINE() || reducedMotion()) return;
    let raf = 0;
    const move = (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--ry", `${(x * max * 2).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${(-y * max * 2).toFixed(2)}deg`);
      });
    };
    const leave = () => { cancelAnimationFrame(raf); el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(raf); el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); };
  }, [max]);
  return ref;
}

/** One delegated listener for the cursor spotlight on [data-spot] and the magnetic pull on [data-magnet]. */
export function usePointerEffects() {
  useEffect(() => {
    if (!FINE() || reducedMotion()) return;
    let raf = 0;
    const onMove = (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const spot = t.closest("[data-spot]");
      const mag = t.closest("[data-magnet]");
      if (!spot && !mag) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (spot) {
          const r = spot.getBoundingClientRect();
          spot.style.setProperty("--mx", `${e.clientX - r.left}px`);
          spot.style.setProperty("--my", `${e.clientY - r.top}px`);
        }
        if (mag) {
          const r = mag.getBoundingClientRect();
          const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
          const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
          mag.style.setProperty("--tx", `${(dx * 5).toFixed(1)}px`);
          mag.style.setProperty("--ty", `${(dy * 4).toFixed(1)}px`);
        }
      });
    };
    const onOut = (e) => {
      const mag = e.target instanceof Element ? e.target.closest("[data-magnet]") : null;
      if (mag && !mag.contains(e.relatedTarget)) { mag.style.setProperty("--tx", "0px"); mag.style.setProperty("--ty", "0px"); }
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerout", onOut); };
  }, []);
}

/** Thin progress bar under the nav. Writes one transform, no React state. */
export function useScrollProgress2(barRef) {
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0})`;
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, [barRef]);
}

/** Hero scroll depth: 0 at the top, 1 once the hero has scrolled away. Written to one element. */
export function useHeroDepth(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    let raf = 0;
    const calc = () => {
      raf = 0;
      const h = el.offsetHeight || 1;
      el.style.setProperty("--hp", Math.min(1, Math.max(0, window.scrollY / h)).toFixed(3));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(calc); };
    calc();
    window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [ref]);
}
