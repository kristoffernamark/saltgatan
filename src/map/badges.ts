import type { Map as MLMap } from "maplibre-gl";
import { C } from "./style";

// Small badges that ride on the salted lines: footprints for walking, a bike for cycling, both for shared paths.
export const ICON_D = {
  walk: "M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0ZM20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0ZM16 17h4M4 13h4",
  bike: "M2 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M15 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 5a1 1 0 1 0 2 0a1 1 0 1 0-2 0M12 17.5V14l-3-3 4-3 2 3h2",
};
const INK = "#0b1015";

function draw(cat: "walk" | "bike" | "both", ratio: number) {
  const h = 22, wd = cat === "both" ? 40 : 22, pad = 2;
  const cv = document.createElement("canvas");
  cv.width = (wd + pad * 2) * ratio; cv.height = (h + pad * 2) * ratio;
  const ctx = cv.getContext("2d")!;
  ctx.scale(ratio, ratio); ctx.translate(pad, pad);
  const r = h / 2;
  const icon = (k: "walk" | "bike", cx: number) => {
    ctx.save(); ctx.translate(cx - 6.5, r - 6.5); ctx.scale(13 / 24, 13 / 24);
    ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(new Path2D(ICON_D[k])); ctx.restore();
  };
  ctx.lineWidth = 3; ctx.strokeStyle = INK;
  if (cat === "both") {
    ctx.beginPath(); ctx.roundRect(0, 0, wd, h, r); ctx.stroke(); ctx.fillStyle = C.walk; ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.rect(wd / 2, 0, wd / 2, h); ctx.clip(); ctx.beginPath(); ctx.roundRect(0, 0, wd, h, r); ctx.fillStyle = C.bike; ctx.fill(); ctx.restore();
    icon("walk", wd / 2 - 9); icon("bike", wd / 2 + 9);
  } else {
    ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = cat === "walk" ? C.walk : C.bike; ctx.fill(); icon(cat, r);
  }
  return ctx.getImageData(0, 0, cv.width, cv.height);
}

export function addBadgeImages(map: MLMap) {
  const ratio = Math.min(3, Math.ceil(window.devicePixelRatio || 1));
  for (const cat of ["both", "walk", "bike"] as const) {
    const id = "badge-" + cat;
    if (!map.hasImage(id)) map.addImage(id, draw(cat, ratio), { pixelRatio: ratio });
  }
}

// The same badge as inline SVG, for the key and the street card
export function badgeSvg(cat: "walk" | "bike" | "both", h = 22) {
  const r = h / 2, isz = h * 0.6;
  const icon = (k: "walk" | "bike", cx: number) => `<g transform="translate(${cx - isz / 2} ${r - isz / 2}) scale(${isz / 24})"><path d="${ICON_D[k]}" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  if (cat === "both") {
    const w = h * 1.8;
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><rect width="${w}" height="${h}" rx="${r}" fill="${C.walk}"/><path d="M${w / 2} 0H${w - r}a${r} ${r} 0 0 1 0 ${h}H${w / 2}Z" fill="${C.bike}"/>${icon("walk", w * 0.29)}${icon("bike", w * 0.71)}</svg>`;
  }
  return `<svg width="${h}" height="${h}" viewBox="0 0 ${h} ${h}" aria-hidden="true"><circle cx="${r}" cy="${r}" r="${r}" fill="${cat === "walk" ? C.walk : C.bike}"/>${icon(cat, r)}</svg>`;
}

// Legend swatch: the line as drawn on the map with its badge on top
export function swatchSvg(cat: "walk" | "bike" | "both") {
  const line = cat === "both"
    ? `<line x1="2" y1="10" x2="50" y2="10" stroke="${C.walk}" stroke-width="4.4" stroke-linecap="round"/><line x1="2" y1="14" x2="50" y2="14" stroke="${C.bike}" stroke-width="4.4" stroke-linecap="round"/>`
    : `<line x1="2" y1="12" x2="50" y2="12" stroke="${cat === "walk" ? C.walk : C.bike}" stroke-width="7" stroke-linecap="round"/>`;
  return `<svg width="46" height="22" viewBox="0 0 52 24" aria-hidden="true">${line}${badgeSvg(cat, 20).replace("<svg ", `<svg x="${cat === "both" ? 8 : 16}" y="2" `)}</svg>`;
}
