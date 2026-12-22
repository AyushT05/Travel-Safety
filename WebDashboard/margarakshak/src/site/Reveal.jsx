import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "./hooks";

/** Fades a block in once, when it first comes into view: 4px blur, 12px rise, 100ms per step of delay. */
export function Reveal({ as: Tag = "div", delay = 0, className = "", children, ...rest }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(() => reducedMotion() || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (seen) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <Tag ref={ref} className={`rv${seen ? " is-in" : ""} ${className}`.trim()} style={{ "--d": delay }} {...rest}>
      {children}
    </Tag>
  );
}
