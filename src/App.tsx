import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MapController, type Cat, type Picked, type SaltData } from "./map/controller";
import { badgeSvg, swatchSvg } from "./map/badges";
import { Icon, Plate, Svg } from "./components/parts";
import { CAT_NAME, fmtDate, fmtDist, fmtLenParts, fmtTemp } from "./lib/format";
import { getWeather, verdict, type Weather } from "./lib/weather";
import { searchStreets, type Hit } from "./lib/search";
import { SaltGraph, toGpx, type Loop } from "./lib/route";
import type { Position } from "geojson";

const isPhone = () => window.innerWidth <= 720;
const DISTANCES = [5, 8, 10, 15, 21];
type Plan = { start: Position; name: string; km: number; loops: Loop[]; idx: number };
const KEY: { cat: Cat; long: string; short: string }[] = [
  { cat: "both", long: "Gång- och cykelbana", short: "Gång + cykel" },
  { cat: "walk", long: "Gångbana", short: "Gång" },
  { cat: "bike", long: "Cykelbana", short: "Cykel" },
];

export default function App() {
  const mapEl = useRef<HTMLDivElement>(null);
  const ctl = useRef<MapController | null>(null);
  const [data, setData] = useState<SaltData | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [lock, setLock] = useState<Cat | null>(null);
  const [hover, setHover] = useState<Cat | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [about, setAbout] = useState(false);
  const [zoom, setZoom] = useState(13);
  const [toast, setToast] = useState<string | null>(null);
  const [locHelp, setLocHelp] = useState(false);
  const [here, setHere] = useState<Position | null>(null);
  const [whole, setWhole] = useState(true); // street card: whole street or just the tapped part
  const street = picked?.kind === "salt" ? picked.street ?? null : null;
  useEffect(() => { setWhole(true); }, [picked?.kind === "salt" ? picked.feature.id : null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { ctl.current?.setStreet(street && whole ? street : null); }, [street, whole]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const planRef = useRef<Plan | null>(null); planRef.current = plan;
  const graph = useRef<SaltGraph | null>(null);
  const [locating, setLocating] = useState(false);

  // Map
  useEffect(() => {
    const c = new MapController(mapEl.current!, { center: [18.066, 59.325], zoom: isPhone() ? 13 : 12.6 });
    ctl.current = c;
    if (new URLSearchParams(location.search).has("debug")) (window as unknown as { __map: unknown }).__map = c.map;
    c.onPick = (p) => { if (planRef.current) return; setPicked(p); setHere(null); if (p) setAbout(false); };
    c.cardPadding = () => (isPhone() ? { top: 80, bottom: 260, left: 30, right: 70 } : { top: 90, bottom: 90, left: 380, right: 90 });
    c.onZoom = setZoom;
    c.load("/data/salt.geojson").then(setData).catch(() => setLoadError(true));
    return () => { c.destroy(); ctl.current = null; };
  }, []);

  // Weather
  useEffect(() => {
    let alive = true;
    const run = () => getWeather().then((w) => alive && setWeather(w));
    run();
    const id = setInterval(run, 15 * 60_000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  const v = weather ? verdict(weather.t) : null;
  useEffect(() => { ctl.current?.setCold(!!v?.cold); }, [v?.cold, data]);
  useEffect(() => { ctl.current?.setFocus(hover || lock); }, [hover, lock, data]);

  const totalMil = useMemo(() => {
    const km = data?.metadata?.km; if (!km) return null;
    return Math.round((km.both + km.walk + km.bike) / 10);
  }, [data]);

  const flash = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3500); }, []);
  // The key's one line: the cold-day warning wins, then the filter state, then what the lines are
  const hint = v?.cold
    ? "För kallt för salt i dag. Även saltade stråk kan vara hala."
    : lock ? `Visar bara ${({ both: "gång- och cykelbanor", walk: "gångbanor", bike: "cykelbanor" } as const)[lock]}. Tryck igen för alla.`
    : isPhone() ? "Sopsaltade stråk. Tryck på skylten för mer." : "Sopsaltade stråk. Tryck på en typ för att visa bara den.";
  const closeCard = () => { setPicked(null); setLocHelp(false); setHere(null); ctl.current?.highlight(null); ctl.current?.setPin(null); };

  // Loop planning
  const routePadding = () => (isPhone() ? { top: 80, bottom: 300, left: 30, right: 70 } : { top: 90, bottom: 60, left: 380, right: 90 });
  const planLoops = (start: Position, name: string, km: number) => {
    if (!data) return;
    graph.current ??= new SaltGraph(data);
    const loops = graph.current.loops(start, km * 1000);
    setPicked(null); setHere(null); setLocHelp(false); setAbout(false);
    ctl.current?.highlight(null);
    ctl.current?.setPin(start as [number, number]);
    setPlan({ start, name, km, loops, idx: 0 });
  };
  const closePlan = () => { setPlan(null); ctl.current?.setRoute(null); ctl.current?.setPin(null); };
  const loop = plan?.loops[plan.idx] ?? null;
  useEffect(() => { if (plan) ctl.current?.setRoute(loop ? loop.segments : null, routePadding()); }, [loop]); // eslint-disable-line react-hooks/exhaustive-deps
  const openAbout = (open: boolean) => { setAbout(open); if (open) closeCard(); setPopOpen(false); };

  // Location: when it's blocked, explain how to turn it on for this phone or browser
  const blocked = () => { setPicked(null); setAbout(false); ctl.current?.highlight(null); setLocHelp(true); };
  const locate = async () => {
    if (!("geolocation" in navigator)) { flash("Din webbläsare kan inte visa din position."); return; }
    try {
      const st = await navigator.permissions?.query({ name: "geolocation" });
      if (st?.state === "denied") { blocked(); return; }
    } catch { /* not supported: just ask */ }
    setLocating(true); setToast("Söker din position…");
    const done = () => { setLocating(false); setToast(null); };
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        done();
        const at: Position = [pos.coords.longitude, pos.coords.latitude];
        setLocHelp(false); ctl.current?.setMe(at[0], at[1]); ctl.current?.flyTo(at[0], at[1], 15.5);
        if (!planRef.current) { setPicked(null); setAbout(false); ctl.current?.highlight(null); setHere(at); }
      },
      (err) => { done(); if (err.code === err.PERMISSION_DENIED) blocked(); else flash("Hittade inte din position just nu. Försök igen."); },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  // Escape closes the top-most thing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (popOpen) setPopOpen(false); else if (about) setAbout(false); else if (plan) closePlan(); else if (picked || locHelp || here) closeCard();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // On phones, keep the zoom buttons just above whatever sheet is at the bottom
  const ctrlRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const ctr = ctrlRef.current; if (!ctr) return;
      if (!isPhone()) { ctr.style.bottom = ""; return; }
      const sheet = document.querySelector<HTMLElement>(about ? "#about" : picked || locHelp || here || plan ? "#card" : "#key");
      if (!sheet) return;
      ctr.style.bottom = `${window.innerHeight - sheet.getBoundingClientRect().top + (about || picked || locHelp || here || plan ? 12 : 30)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });

  const showNearest = (p: Extract<Picked, { kind: "street" }>) => {
    if (!p.nearest) return;
    const f = p.nearest.feature;
    ctl.current?.showFeature(f, isPhone() ? { top: 80, bottom: 220, left: 30, right: 70 } : { top: 80, bottom: 90, left: 370, right: 90 });
    setPicked({ kind: "salt", name: null, props: f.properties, feature: f });
  };

  return (
    <div className={`app${picked || locHelp || here || plan ? " card-open" : ""}${about ? " about-open" : ""}`}>
      <div id="map" ref={mapEl} aria-label="Karta över saltade gång- och cykelbanor i Stockholm" />
      {!data && <p className="loading">{loadError ? "Kunde inte ladda de saltade stråken. Ladda om sidan." : "Laddar saltade stråk…"}</p>}

      <SearchBar
        onBrand={() => { closePlan(); openAbout(!about); }} about={about}
        weather={weather} popOpen={popOpen} setPopOpen={setPopOpen}
        onChoose={async (h) => {
          setPopOpen(false); closePlan();
          const c = ctl.current; if (!c) return;
          c.setPin(null);
          await c.flyTo(h.lng, h.lat, h.housenumber ? 17 : 16.5);
          if (!h.housenumber) { c.pickCenter(h.name); return; }
          // An address: show its sign with the house number, and the salted path nearest the door
          c.setPin([h.lng, h.lat]);
          const nearest = c.index?.nearest(h.lng, h.lat) ?? null;
          c.highlight(nearest && nearest.d < 400 ? nearest.feature.geometry : null);
          setAbout(false);
          setPicked({ kind: "street", name: h.street, no: h.housenumber, nearest, geometry: { type: "Point", coordinates: [h.lng, h.lat] } });
        }}
        nearestOf={(lng, lat) => { const n = ctl.current?.index?.nearest(lng, lat); return n ? { d: n.d, cat: n.feature.properties.cat } : null; }}
      />

      <nav className={`sheet key${lock ? " locked" : ""}`} id="key" aria-label="Saltade stråk">
        <div className="krow">
          {KEY.map((k) => (
            <button key={k.cat} className="kbtn" type="button" aria-pressed={lock === k.cat}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHover(k.cat)} onPointerLeave={() => setHover(null)}
              onClick={() => { setHover(null); setLock(lock === k.cat ? null : k.cat); }}>
              <Svg html={swatchSvg(k.cat)} /><span className="long">{k.long}</span><span className="short">{k.short}</span>
            </button>
          ))}
        </div>
        <p className={`khint${v?.cold ? " warn" : ""}`} aria-live="polite">{hint}</p>
      </nav>

      {picked && !plan && <StreetCard p={picked} cold={!!v?.cold} onClose={closeCard} onNearest={showNearest} whole={whole} onWhole={setWhole}
        onLoop={picked.kind === "street" && picked.no && picked.geometry.type === "Point" ? () => planLoops((picked.geometry as { coordinates: Position }).coordinates, `${picked.name} ${picked.no}`, 10) : undefined} />}
      {here && !picked && !plan && <HereCard at={here} nearest={ctl.current?.index?.nearest(here[0], here[1]) ?? null} onLoop={() => planLoops(here, "Din plats", 10)} onClose={closeCard} />}
      {plan && <RouteCard plan={plan} cold={!!v?.cold}
        onKm={(km) => planLoops(plan.start, plan.name, km)}
        onStep={(d) => setPlan({ ...plan, idx: (plan.idx + d + plan.loops.length) % plan.loops.length })}
        onClose={closePlan} />}
      {locHelp && !picked && <LocationHelp onRetry={() => { setLocHelp(false); locate(); }} onClose={closeCard} />}
      {about && <About data={data} totalMil={totalMil} onClose={() => openAbout(false)} />}

      <div className="controls" id="controls" ref={ctrlRef}>
        <div className="grp">
          <button className="icon-btn zoom" type="button" aria-label="Zooma in" onClick={() => ctl.current?.zoomBy(1)}>{Icon.plus}</button>
          <button className="icon-btn zoom" type="button" aria-label="Zooma ut" onClick={() => ctl.current?.zoomBy(-1)}>{Icon.minus}</button>
          <button className={`icon-btn${locating ? " busy" : ""}`} type="button" aria-label="Visa var jag är" aria-busy={locating} onClick={locate}>{Icon.locate}</button>
        </div>
      </div>

      {totalMil && <p className={`sheet zoomnote${zoom < 10.8 ? " on" : ""}`} aria-hidden={zoom >= 10.8}>Stockholm saltar <b>{totalMil} mil</b> gång- och cykelbanor i vinter.</p>}
      <p className="credit" id="credit">
        © <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>
      </p>
      {toast && <p className="sheet toast" role="status">{toast}</p>}
    </div>
  );
}

function SearchBar(props: {
  onBrand: () => void; about: boolean; weather: Weather | null; popOpen: boolean; setPopOpen: (o: boolean) => void;
  onChoose: (h: Hit) => void; nearestOf: (lng: number, lat: number) => { d: number; cat: Cat } | null;
}) {
  const { weather, popOpen, setPopOpen } = props;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [err, setErr] = useState(false);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const v = weather ? verdict(weather.t) : null;
  const [recent, setRecent] = useState<Hit[]>(loadRecent);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits(null); return; }
    const ac = new AbortController();
    const id = setTimeout(() => {
      searchStreets(term, ac.signal).then((h) => { setHits(h); setErr(false); setActive(0); }).catch((e) => { if (e.name !== "AbortError") { setErr(true); setHits([]); } });
    }, 250);
    return () => { clearTimeout(id); ac.abort(); };
  }, [q]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) { setPopOpen(false); setOpen(false); } };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [setPopOpen]);

  const choose = (h: Hit) => {
    setQ(h.name); setOpen(false); (document.activeElement as HTMLElement)?.blur();
    const next = [h, ...recent.filter((r) => r.name !== h.name)].slice(0, 3);
    setRecent(next); saveRecent(next);
    props.onChoose(h);
  };
  // With an empty box, offer the last few places searched (a runner usually starts from the same door)
  const showRecent = open && q.trim().length < 2 && recent.length > 0;
  const list = showRecent ? recent : hits;
  const showList = open && list !== null;

  return (
    <div className="sheet search" role="search" ref={wrap}>
      <button className="brand" type="button" aria-expanded={props.about} aria-controls="about" aria-label="Saltgatan. Om tjänsten" onClick={props.onBrand}>Saltgatan</button>
      {Icon.search}
      <input id="q" type="text" placeholder={isPhone() ? "Sök adress" : "Sök gata eller adress"} autoComplete="off" spellCheck={false} role="combobox"
        aria-expanded={showList} aria-controls="results" aria-autocomplete="list" aria-label="Sök gata eller adress"
        aria-activedescendant={showList && list?.length ? `opt-${active}` : undefined}
        value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!list?.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((active + 1) % list.length); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((active - 1 + list.length) % list.length); }
          else if (e.key === "Enter") { e.preventDefault(); choose(list[Math.min(active, list.length - 1)]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {weather && v && (
        <button className={`tchip${v.cold ? " cold" : ""}`} type="button" aria-expanded={popOpen} aria-controls="tpop"
          aria-label={`${fmtTemp(weather.t)}C, ${v.short}. Visa förklaring.`} onClick={() => setPopOpen(!popOpen)}>
          <span>{fmtTemp(weather.t)}</span><span className="v">{v.short}</span><span className="vs">{v.cold ? "För kallt" : weather.t >= 3 ? "Ingen is" : "Saltet verkar"}</span>
        </button>
      )}
      {showList && (
        <ul id="results" role="listbox">
          {list!.length ? list!.map((h, i) => {
            // An address is one point, so its distance to salt means something. A street is long and can be
            // partly salted, so it gets no verdict here; its card judges it along its length.
            const n = h.housenumber ? props.nearestOf(h.lng, h.lat) : null, d = n ? n.d : null;
            const salted = !!n && n.d < 25;
            return (
              <li key={h.name + h.area + i} id={`opt-${i}`} role="option" aria-selected={i === active}
                onPointerDown={(e) => { e.preventDefault(); choose(h); }}>
                {salted ? <Svg html={badgeSvg(n!.cat, 20)} /> : showRecent ? Icon.recent : <svg width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="4" fill="var(--line-2)" /></svg>}
                <span className="r-name">{h.name}{!salted && d !== null && <small>Närmaste saltade stråk {fmtDist(d)} bort</small>}</span>
                <span className="r-tag">{salted ? "Saltad" : h.area}</span>
              </li>
            );
          }) : (
            <li className="empty" role="option" aria-disabled="true" aria-selected={false}>
              {err ? "Sökningen svarar inte just nu. Prova igen om en stund." : `Ingen gata heter ”${q.trim()}” i Stockholm. Prova en del av namnet.`}
            </li>
          )}
        </ul>
      )}
      {popOpen && weather && v && (
        <div className="sheet tpop" id="tpop">
          <div className="big"><span style={{ font: "inherit" }}>{fmtTemp(weather.t)}</span><span>{v.short}</span></div>
          <p>{v.long}</p>
          {!v.cold && weather.minNext6h <= -8 && <p>Det blir kallare än −8 °C inom sex timmar, då kan saltet sluta verka.</p>}
          <p className="ex" style={{ fontSize: 12, color: "var(--ink-3)" }}>
            Från SMHI, prognos för kl. {new Date(weather.validTime).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" })}.
          </p>
        </div>
      )}
    </div>
  );
}

// The last few searched places, kept only in this browser
const RECENT_KEY = "saltgatan:recent";
function loadRecent(): Hit[] { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(v) ? v.slice(0, 3) : []; } catch { return []; } }
function saveRecent(h: Hit[]) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(h)); } catch { /* storage blocked: fine */ } }

// How to allow location, for the browser this is running in
function locationSteps(): string[] {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios && /CriOS/.test(ua)) return [
    "Öppna Inställningar → Chrome → Plats och välj När appen används.",
    "Kontrollera att Platstjänster är på under Inställningar → Integritet och säkerhet.",
  ];
  if (ios) return [
    "Tryck på ikonen till vänster i adressfältet (eller aA), välj Webbplatsinställningar och sätt Plats till Tillåt.",
    "Hjälper inte det: öppna Inställningar → Integritet och säkerhet → Platstjänster, slå på Platstjänster och välj När appen används under Safari-webbplatser.",
  ];
  if (/Android/.test(ua)) return [
    "Tryck på ikonen till vänster i adressfältet, välj Behörigheter och sätt Plats till Tillåt.",
    "Kontrollera att Plats är på i telefonens snabbinställningar.",
  ];
  return [
    "Klicka på ikonen till vänster i adressfältet och tillåt Plats för den här sidan.",
    "Ladda om sidan om det inte fungerar direkt.",
  ];
}

function LocationHelp({ onRetry, onClose }: { onRetry: () => void; onClose: () => void }) {
  return (
    <section className="sheet card lochelp" id="card" aria-live="polite" aria-labelledby="locTitle">
      <div className="card-head">
        <h2 id="locTitle">Platsen är avstängd</h2>
        <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
      </div>
      <p className="cstatus">Saltgatan behöver din plats för att visa var du är. Den används bara på kartan och sparas inte.</p>
      <ol className="steps">{locationSteps().map((t) => <li key={t}>{t}</li>)}</ol>
      <p className="cstatus"><button className="link" type="button" onClick={onRetry}>Försök igen</button></p>
    </section>
  );
}

function HereCard({ at: _at, nearest, onLoop, onClose }: { at: Position; nearest: { d: number } | null; onLoop: () => void; onClose: () => void }) {
  return (
    <section className="sheet card plates" id="card" aria-live="polite" aria-labelledby="cardName">
      <div className="card-head">
        <Plate id="cardName" name="Här är du" kv={<span>{nearest ? (nearest.d < 35 ? "Saltat här" : `Saltat ${fmtDist(nearest.d)} bort`) : "Långt till saltat"}</span>} />
        <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
      </div>
      <p className="cstatus"><button className="link" type="button" onClick={onLoop}>Spring en slinga härifrån</button></p>
    </section>
  );
}

function RouteCard({ plan, cold, onKm, onStep, onClose }: { plan: Plan; cold: boolean; onKm: (km: number) => void; onStep: (d: number) => void; onClose: () => void }) {
  const loop = plan.loops[plan.idx];
  const [n, u] = loop ? fmtLenParts(loop.len) : ["", ""];
  const gpx = () => {
    if (!loop) return;
    const name = `Saltgatan ${plan.km} km från ${plan.name}`;
    const url = URL.createObjectURL(new Blob([toGpx(loop, name)], { type: "application/gpx+xml" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `saltgatan-${plan.km}km.gpx` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="sheet card plates routecard" id="card" aria-live="polite" aria-labelledby="cardName">
      <div className="card-head">
        <Plate id="cardName" name={plan.name} kv={<span>{loop ? `${Math.round(loop.salted * 100)} % saltat` : "Ingen slinga"}</span>} no={loop ? <>{n}<small> {u}</small></> : undefined} />
        <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
      </div>
      <div className="kms" role="group" aria-label="Längd">
        {DISTANCES.map((km) => (
          <button key={km} type="button" className="km" aria-pressed={km === plan.km} onClick={() => onKm(km)}>{km}<small> km</small></button>
        ))}
      </div>
      {loop ? (
        <>
          <p className={`cstatus${cold ? " warn" : ""}`}>
            {loop.links >= 50 ? `${fmtDist(loop.links)} går utanför det saltade (streckat).` : "Hela slingan går på saltade stråk."}
            {loop.repeat > 0.15 ? " En del springs fram och tillbaka." : ""}
            {cold ? " Men det är för kallt för att saltet ska verka just nu." : ""}
          </p>
          <div className="rnav">
            {plan.loops.length > 1 && (
              <span className="rstep">
                <button className="icon-btn" type="button" aria-label="Föregående förslag" onClick={() => onStep(-1)}>{Icon.prev}</button>
                <span className="num">{plan.idx + 1} av {plan.loops.length}</span>
                <button className="icon-btn" type="button" aria-label="Nästa förslag" onClick={() => onStep(1)}>{Icon.next}</button>
              </span>
            )}
            <button className="link" type="button" onClick={gpx}>Ladda ner GPX</button>
          </div>
        </>
      ) : (
        <p className="cstatus">Hittade ingen bra slinga på {plan.km} km här. Prova en annan längd.</p>
      )}
    </section>
  );
}

// A thin bar showing the street's mix of path types, in the key's colours
function MixBar({ byCat }: { byCat: Record<Cat, number> }) {
  const total = byCat.both + byCat.walk + byCat.bike;
  return (
    <span className="mixbar" aria-hidden="true">
      {(["both", "walk", "bike"] as const).filter((c) => byCat[c] > 0).map((c) => <i key={c} className={c} style={{ flexGrow: byCat[c] / total }} />)}
    </span>
  );
}

function mixText(byCat: Record<Cat, number>) {
  const parts = (["both", "walk", "bike"] as const).filter((c) => byCat[c] >= 10).sort((a, b) => byCat[b] - byCat[a])
    .map((c) => `${fmtDist(byCat[c])} ${CAT_NAME[c].toLowerCase()}`);
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " och " + parts[parts.length - 1] : parts[0];
}

function StreetCard({ p, cold, onClose, onNearest, onLoop, whole, onWhole }: { p: Picked; cold: boolean; onClose: () => void; onNearest: (p: Extract<Picked, { kind: "street" }>) => void; onLoop?: () => void; whole: boolean; onWhole: (w: boolean) => void }) {
  if (p.kind === "salt" && p.street && whole) {
    const s = p.street;
    const [n, u] = fmtLenParts(s.total);
    return (
      <section className="sheet card plates" id="card" aria-live="polite" aria-labelledby="cardName">
        <div className="card-head">
          <Plate id="cardName" name={s.name || p.name || "Saltat stråk"} kv={<><MixBar byCat={s.byCat} /><span>Hela stråket</span></>} no={<>{n}<small> {u}</small></>} />
          <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
        </div>
        <p className={`cstatus${cold ? " warn" : ""}`}>
          {mixText(s.byCat)} saltas längs stråket.
          {cold ? " Men det är för kallt för att saltet ska verka just nu." : ""}{" "}
          <button className="link" type="button" onClick={() => onWhole(false)}>Visa bara den här delen</button>
        </p>
      </section>
    );
  }
  if (p.kind === "salt") {
    const [n, u] = fmtLenParts(p.props.len);
    return (
      <section className="sheet card plates" id="card" aria-live="polite" aria-labelledby="cardName">
        <div className="card-head">
          <Plate id="cardName" name={p.name || "Saltat stråk"} kv={<><Svg html={badgeSvg(p.props.cat, 22)} /><span>{CAT_NAME[p.props.cat]}</span></>} no={<>{n}<small> {u}</small></>} />
          <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
        </div>
        <p className={`cstatus${cold ? " warn" : ""}`}>
          {cold ? "Saltas av staden, men det är för kallt för att saltet ska verka just nu." : "Saltas av staden."}
          {p.props.prio ? " Del av det prioriterade cykelnätet." : ""}
          {p.street ? <>{" "}<button className="link" type="button" onClick={() => onWhole(true)}>Visa hela stråket</button></> : null}
        </p>
        {/* What a runner may do here (Transportstyrelsen: walkway first; a cycle path only where there is none) */}
        {p.props.cat !== "walk" && (
          <p className="cstatus">
            {p.props.cat === "bike"
              ? "Som löpare håller du dig på gångbanan bredvid om det finns en. Annars får du använda cykelbanan."
              : "Som löpare håller du till vänster i din riktning."}
          </p>
        )}
      </section>
    );
  }
  // A whole street, judged along its length on the loaded map
  if (!p.no && p.share != null && p.share >= 0.15) {
    const all = p.share >= 0.85;
    return (
      <section className="sheet card plates" id="card" aria-live="polite" aria-labelledby="cardName">
        <div className="card-head">
          <Plate id="cardName" name={p.name} kv={<span>{all ? "Saltad" : "Delvis saltad"}</span>} />
          <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
        </div>
        <p className={`cstatus${cold ? " warn" : ""}`}>
          {all ? "Det går ett saltat stråk längs gatan här." : `Ungefär ${Math.round(p.share * 10) * 10} % av gatan här har ett saltat stråk. Resten kan vara isigt.`}
          {cold ? " Men det är för kallt för att saltet ska verka just nu." : ""}
        </p>
      </section>
    );
  }
  // An address counts as salted outside when a salted path passes within a building's depth of it
  const salted = !!p.no && !!p.nearest && p.nearest.d < 35;
  return (
    <section className="sheet card plates" id="card" aria-live="polite" aria-labelledby="cardName">
      <div className="card-head">
        <Plate id="cardName" name={p.name} kv={<span>{p.no ? (salted ? "Saltat utanför" : "Inte saltat utanför") : "Inte saltad"}</span>} no={p.no} />
        <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
      </div>
      {salted ? (
        <p className={`cstatus${cold ? " warn" : ""}`}>
          En saltad {CAT_NAME[p.nearest!.feature.properties.cat].toLowerCase()} går förbi, {fmtDist(p.nearest!.d)} från adressen.
          {cold ? " Men det är för kallt för att saltet ska verka just nu." : ""}{" "}
          <button className="link" type="button" onClick={() => onNearest(p)}>Visa stråket</button>
        </p>
      ) : (
        <p className="cstatus">
          {p.no ? "Gatan utanför saltas inte och kan vara isig." : "Saltas inte och kan vara isig."}{" "}
          {p.nearest && (<>Närmaste saltade stråk ligger {fmtDist(p.nearest.d)} bort. <button className="link" type="button" onClick={() => onNearest(p)}>Visa det</button></>)}
        </p>
      )}
      {onLoop && <p className="cstatus"><button className="link" type="button" onClick={onLoop}>Spring en slinga härifrån</button></p>}
    </section>
  );
}

function About({ data, totalMil, onClose }: { data: SaltData | null; totalMil: number | null; onClose: () => void }) {
  const head = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => { sheet.current?.querySelector<HTMLButtonElement>(".icon-btn")?.focus(); }, []);
  // On phones the sheet can be swiped down by its sign
  useEffect(() => {
    const h = head.current, s = sheet.current; if (!h || !s) return;
    let y0: number | null = null;
    const down = (e: PointerEvent) => { if (isPhone() && !(e.target as HTMLElement).closest("button")) { y0 = e.clientY; h.setPointerCapture(e.pointerId); } };
    const move = (e: PointerEvent) => { if (y0 !== null) s.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; };
    const up = (e: PointerEvent) => { if (y0 === null) return; const dy = e.clientY - y0; y0 = null; s.style.transform = ""; if (dy > 70) onClose(); };
    h.addEventListener("pointerdown", down); h.addEventListener("pointermove", move); h.addEventListener("pointerup", up); h.addEventListener("pointercancel", up);
    return () => { h.removeEventListener("pointerdown", down); h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up); };
  }, [onClose]);
  const km = data?.metadata?.km;
  return (
    <section className="sheet about plates" id="about" role="region" aria-labelledby="aboutTitle" ref={sheet}>
      <div className="about-head" ref={head}>
        <Plate id="aboutTitle" name="Saltgatan" kv={<span>kv. Om tjänsten</span>} no={new Date().getFullYear()} />
        <button className="icon-btn" type="button" aria-label="Stäng" onClick={onClose}>{Icon.close}</button>
      </div>
      <h3>Vad är det här?</h3>
      <p>En karta över gång- och cykelbanorna som Stockholms stad sopsaltar i vinter, så att du ser var det bör vara isfritt innan du går ut.{totalMil ? ` I vinter är det ${totalMil} mil${km ? `: ${km.both} km delade gång- och cykelbanor, ${km.walk} km gångbanor och ${km.bike} km cykelbanor` : ""}.` : ""}</p>
      <h3>Data</h3>
      <ul>
        <li><b>Saltade stråk</b>Stockholms stad, öppna geodata: Sopsaltningsstråk. {data?.metadata?.fetchedAt ? `Hämtad ${fmtDate(data.metadata.fetchedAt)}.` : ""} <a href="https://openstreetgs.stockholm.se/" target="_blank" rel="noopener">openstreetgs.stockholm.se</a></li>
        <li><b>Karta</b><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-bidragsgivare</a></li>
        <li><b>Temperatur</b>SMHI, öppna data (CC BY 4.0). Bearbetad till en enkel bedömning av om saltet verkar. <a href="https://www.smhi.se/data" target="_blank" rel="noopener">smhi.se/data</a></li>
        <li><b>Gatusök</b><a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon</a> av komoot, med data från OpenStreetMap.</li>
      </ul>
      <h3>Bra att veta</h3>
      <p>Staden når inte varje hörn och hoppar över sträckor med vägarbete. Under −8 °C plogar staden i stället för att salta, så även saltade stråk kan vara hala.</p>
      <h3>Om Saltgatan</h3>
      <p>Ett fristående projekt av Kristoffer Avci Nåmark, inte kopplat till Stockholms stad.</p>
    </section>
  );
}
