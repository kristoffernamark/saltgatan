import { useLayoutEffect, useRef, type ReactNode } from "react";

export const Icon = {
  search: <svg className="mag" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  close: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>,
  plus: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
  minus: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>,
  prev: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>,
  next: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>,
  recent: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: "var(--ink-3)", flex: "none" }}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2" /></svg>,
  locate: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="7.5" /></svg>,
};

// Raw SVG strings from our own code (badges), never user input
export function Svg({ html }: { html: string }) {
  return <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

// A Stockholm street sign: name right-aligned, a black rule, then "block" left and number right.
// Long names shrink to fit, as on real signs.
export function Plate({ name, kv, no, id }: { name: string; kv: ReactNode; no?: ReactNode; id?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    el.style.fontSize = "";
    let f = parseFloat(getComputedStyle(el).fontSize) || 31;
    while (el.scrollWidth > el.clientWidth && f > 18) { f -= 1; el.style.fontSize = f + "px"; }
  }, [name]);
  return (
    <div className="plate">
      <h2 className="plate-name" id={id} ref={ref}>{name}</h2>
      <div className="plate-row"><span className="plate-kv">{kv}</span>{no !== undefined && <span className="plate-no">{no}</span>}</div>
    </div>
  );
}
