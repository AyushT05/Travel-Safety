import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { reducedMotion } from "./hooks";

const Ctx = createContext({ paused: false, toggle: () => {} });

const KEY = "lp-motion";
const read = () => {
  try { return sessionStorage.getItem(KEY) === "off"; } catch { return false; }
};

/** Ambient motion (terrain, marquee, live demos) can be paused page-wide. Entrances and hover feedback are never affected. */
export function MotionProvider({ children }) {
  const [paused, setPaused] = useState(() => reducedMotion() || read());
  const toggle = useCallback(() => {
    setPaused((p) => {
      try { sessionStorage.setItem(KEY, p ? "on" : "off"); } catch { /* storage unavailable */ }
      return !p;
    });
  }, []);
  const value = useMemo(() => ({ paused, toggle }), [paused, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useMotion = () => useContext(Ctx);
