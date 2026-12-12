// DOODLE — builds every SVG in generated/ from live GitHub data, as a hand-drawn cartoon doodle board:
// thick ink outlines, toon shading, swirls, gadgets and a little snake (hebi), all of it moving.
// Runs hourly in .github/workflows/build.yml. Locally: GITHUB_TOKEN=$(gh auth token) node scripts/build.mjs
// Offline preview from a saved data snapshot: PROFILE_FIXTURE=path/to/data.json node scripts/build.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";

const root = new URL("../", import.meta.url);
const config = JSON.parse(readFileSync(new URL("profile.config.json", root)));
const icons = JSON.parse(readFileSync(new URL("assets/icons/icons.json", root)));
const OUT = new URL("generated/", root);
mkdirSync(OUT, { recursive: true });
// start clean, so cards for repos that dropped off the list don't linger
for (const fl of readdirSync(OUT)) if (fl.endsWith(".svg")) rmSync(new URL(fl, OUT));
const TOKEN = process.env.GITHUB_TOKEN;
const FIXTURE = process.env.PROFILE_FIXTURE;
if (!TOKEN && !FIXTURE) throw new Error("GITHUB_TOKEN is required (or PROFILE_FIXTURE for an offline preview)");
const USER = config.user;

/* ---------------------------------------------------------------- design */

// the doodle palette: [base, light, shade] per ink, pulled from the inspiration board
const BG = "#0E0B14", PANEL = "#1A1524", PANEL2 = "#2A2238", K = "#0A0810", W = "#FFFFFF", MUTE = "#A59DB8", LINE = "#4A4060";
const C = {
  lime: ["#9BC53D", "#CDE77E", "#5E8A1E"],
  purple: ["#8E5CC4", "#BE98EC", "#57318A"],
  pink: ["#E8649E", "#F8A6CA", "#A2306A"],
  orange: ["#F3962B", "#FFC670", "#B35A0C"],
  teal: ["#3FC0C4", "#96E7E5", "#1B7F86"],
  cream: ["#F1D7A0", "#FFF3D4", "#C29A55"],
  yellow: ["#FFE600", "#FFF59A", "#C9A800"],
  grey: ["#C9C6D6", "#F4F3F8", "#8C88A0"],
};
const INKS = ["lime", "purple", "pink", "orange", "teal", "cream"];
const HEAT = [PANEL2, "#3D5A1C", "#5E8A1E", "#8DB63C", "#CDE77E"];

const fontCache = {};
const font = (family, weight, file) => {
  fontCache[file] ??= readFileSync(new URL(`fonts/${file}.woff2`, root)).toString("base64");
  return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${fontCache[file]}) format('woff2');}`;
};
const STYLE = () => `<style>${font("DM Mono", 500, "dmmono-500")}${font("DM Sans", 700, "dmsans-700")}
  .d{font-family:'Arial Black','Archivo Black','DM Sans',Impact,sans-serif;font-weight:900}
  .m{font-family:'DM Mono','JetBrains Mono',Consolas,monospace;font-weight:500}
  .s{font-family:'DM Sans','Segoe UI',sans-serif;font-weight:700}
  .u{font-family:'Arial Black','Nirmala UI','Noto Sans','Noto Sans Devanagari','Noto Sans Malayalam','Noto Sans Tamil','Noto Sans Kannada','Noto Sans Telugu','Noto Sans Bengali','Yu Gothic UI','Hiragino Sans','Malgun Gothic','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;font-weight:900}
</style>`;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const write = (name, svg) => writeFileSync(new URL(name, OUT), svg.replace(/\n\s+/g, "\n"));
const f = (n) => Math.round(n * 10) / 10;
const fmt = (n) => n.toLocaleString("en-US");
const open = (w, h, label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title>${STYLE()}`;

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// an open Catmull-Rom spline through the points, as cubic beziers
function spline(pts, closed = false) {
  const n = pts.length, P = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + "Z" : d;
}

/* --------------------------------------------------------- shared filters */

// toon: a hard shade along the lower-right inside edge and a soft shine along the upper-left
// boil: a hand-drawn line jitter that flips a few times a second, like a doodle that never sits still
const DEFS = `<filter id="toon" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feOffset in="SourceAlpha" dx="-6" dy="-6" result="a"/><feComposite in="SourceAlpha" in2="a" operator="out" result="rs"/>
    <feFlood flood-color="#1A0B2E" flood-opacity=".42"/><feComposite in2="rs" operator="in" result="sh"/>
    <feOffset in="SourceAlpha" dx="4" dy="4" result="b"/><feComposite in="SourceAlpha" in2="b" operator="out" result="rl"/>
    <feGaussianBlur in="rl" stdDeviation="1.2" result="rlb"/>
    <feFlood flood-color="#FFFFFF" flood-opacity=".5"/><feComposite in2="rlb" operator="in" result="hl"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="sh"/><feMergeNode in="hl"/></feMerge>
  </filter>
  <filter id="boil" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="1" seed="1" result="n">
      <animate attributeName="seed" values="1;2;3;4" dur="0.6s" calcMode="discrete" repeatCount="indefinite"/></feTurbulence>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="4" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="${LINE}" fill-opacity=".55"/></pattern>`;

/* ------------------------------------------------------------- motion kit */

const ease = "0.45 0 0.55 1";
const loop = (n) => Array(n).fill(ease).join(";");
const kts = (n) => Array.from({ length: n }, (_, i) => f(i / (n - 1) * 1000) / 1000).join(";");
// every loop below is written for a group whose content is drawn around (0, 0)
const wiggle = (deg, dur, delay = 0) => `<animateTransform attributeName="transform" type="rotate" values="${-deg};${deg};${-deg}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${dur}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const float = (dx, dy, dur, delay = 0) => `<animateTransform attributeName="transform" type="translate" values="0 0;${dx} ${dy};0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${dur}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const spin = (dur, rev = false) => `<animateTransform attributeName="transform" type="rotate" from="0" to="${rev ? -360 : 360}" dur="${dur}s" repeatCount="indefinite"/>`;
const pulse = (a, b, dur, delay = 0) => `<animateTransform attributeName="transform" type="scale" values="${a};${b};${a}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${dur}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const twinkle = (dur, delay = 0) => `<animate attributeName="opacity" values="0;1;0" dur="${dur}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const blink = `<animate attributeName="opacity" values="1;1;0;0" keyTimes="0;0.5;0.5;1" dur="1s" repeatCount="indefinite"/>`;
// pops in once (from nothing, overshoots, settles) and then stays
const popIn = (delay) => `<animateTransform attributeName="transform" type="scale" values="0;1.18;0.94;1" keyTimes="0;0.55;0.8;1" dur="0.7s" begin="${f(delay)}s" fill="freeze" calcMode="spline" keySplines="0.2 0.8 0.3 1;${ease};${ease}"/>`;
const fadeIn = (delay, dy = 12) =>
  `<animate attributeName="opacity" from="0" to="1" dur="0.5s" begin="${f(delay)}s" fill="freeze"/><animateTransform attributeName="transform" type="translate" from="0 ${dy}" to="0 0" dur="0.6s" begin="${f(delay)}s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.16 1 0.3 1"/>`;

// put a doodle (drawn around 0,0) at x,y; each motion gets its own group so they stack
function put(x, y, body, { s = 1, r = 0, motions = [], pop = null } = {}) {
  let inner = body;
  for (const m of motions) inner = `<g>${m}${inner}</g>`;
  if (pop !== null) inner = `<g transform="scale(0)">${popIn(pop)}${inner}</g>`;
  return `<g transform="translate(${f(x)} ${f(y)})${r ? ` rotate(${r})` : ""}${s !== 1 ? ` scale(${s})` : ""}">${inner}</g>`;
}

/* ------------------------------------------------------------ doodle kit */

// filled shapes get toon shading, then the same outlines are inked on top
const ink = (sw = 4.5) => `fill="none" stroke="${K}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"`;
function toon(shapes, sw = 4.5) {
  const fill = shapes.map(([d, c]) => d.startsWith("<") ? d.replace("/>", ` fill="${c}"/>`) : `<path d="${d}" fill="${c}"/>`).join("");
  const line = shapes.map(([d]) => d.startsWith("<") ? d : `<path d="${d}"/>`).join("");
  return `<g filter="url(#toon)">${fill}</g><g ${ink(sw)}>${line}</g>`;
}

// a curled band like the ones packing the inspiration board
function swirl(col, R = 50, { turns = 2.1, w = 15, seed = 1 } = {}) {
  const [b, l, s] = C[col], pts = [], N = Math.round(turns * 18), rr = rng(seed);
  const a0 = rr() * Math.PI * 2;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = a0 + t * turns * Math.PI * 2, rad = 6 + t * R;
    pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  const d = spline(pts);
  return `<path d="${d}" ${ink(w + 9)}/><path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round"/>
    <path d="${d}" transform="translate(-1.6 -1.6)" fill="none" stroke="${b}" stroke-width="${f(w * 0.62)}" stroke-linecap="round"/>
    <path d="${d}" transform="translate(-3.2 -3.4)" fill="none" stroke="${l}" stroke-width="${f(w * 0.2)}" stroke-linecap="round" stroke-opacity=".9"/>
    <circle cx="${f(pts[N][0])}" cy="${f(pts[N][1])}" r="${f(w * 0.62)}" fill="${b}" stroke="${K}" stroke-width="4"/>`;
}

function laptop() {
  const screen = "M-52 -74L56 -82L63 0L-46 7Z", base = "M-46 7L63 0L98 31L-23 44Z";
  const glass = "M-43 -65L47 -72L53 -8L-38 -2Z";
  const code = [[-34, -56, 46, "lime"], [-30, -46, 30, "pink"], [-30, -36, 56, "teal"], [-34, -26, 22, "orange"], [-30, -16, 40, "purple"]]
    .map(([x, y, w, c], i) => `<path d="M${x} ${y}l${w} -3.6" stroke="${C[c][0]}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${w + 2}" stroke-dashoffset="${w + 2}">
      <animate attributeName="stroke-dashoffset" values="${w + 2};0;0;${w + 2}" keyTimes="0;0.25;0.85;1" dur="5s" begin="${f(i * 0.45)}s" repeatCount="indefinite"/></path>`).join("");
  const keys = Array.from({ length: 3 }, (_, r) => `<path d="M${-30 + r * 10} ${15 + r * 7}L${62 + r * 9} ${9 + r * 7}" stroke="${C.grey[2]}" stroke-width="3" stroke-dasharray="6 4"/>`).join("");
  const zap = `<g fill="none" stroke="${C.yellow[0]}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">${twinkle(1.6)}
      <path d="M62 -90l10 -8l2 10l10 -8"/><path d="M76 -40l14 -2l-6 8l14 -1"/><path d="M-62 -58l-12 -6l3 10l-12 -5"/></g>`;
  return `${toon([[screen, C.grey[0]], [base, C.grey[0]]])}<path d="${glass}" fill="#2B2440" stroke="${K}" stroke-width="3"/>${code}${keys}
    <path d="M14 33l26 -3l6 5l-26 3Z" fill="${C.grey[2]}"/>${zap}`;
}

function cup() {
  const body = "M-28 -30L28 -30L21 46Q0 53 -21 46Z", sleeve = "M-25 -4L25 -4L22 22L-22 22Z";
  const lid = "M-35 -44L35 -44L32 -29L-32 -29Z", top = "M-25 -56L25 -56L30 -44L-30 -44Z";
  const steam = [-12, 2, 16].map((x, i) => `<path d="M${x} -64c-7 -8 7 -14 0 -22s7 -14 0 -22" fill="none" stroke="${W}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="10 60" opacity=".8">
      <animate attributeName="stroke-dashoffset" values="0;-70" dur="2.4s" begin="${f(-i * 0.8)}s" repeatCount="indefinite"/></path>`).join("");
  return `${steam}${toon([[body, "#C98C4E"], [sleeve, C.cream[0]], [lid, C.grey[0]], [top, C.grey[1]]])}
    <circle cy="9" r="7" fill="${C.orange[0]}" stroke="${K}" stroke-width="3"/>`;
}

function board() {
  const pcb = "M-62 -40H58Q64 -40 64 -34V34Q64 40 58 40H-62Q-68 40 -68 34V-34Q-68 -40 -62 -40Z";
  const pins = (y) => Array.from({ length: 9 }, (_, i) => `<rect x="${-40 + i * 10}" y="${y}" width="6" height="7" fill="${K}"/>`).join("");
  const legs = Array.from({ length: 6 }, (_, i) => `<path d="M${-16 + i * 7} -12v-5M${-16 + i * 7} 12v5" stroke="${C.grey[1]}" stroke-width="2.5"/>`).join("");
  return `${toon([[pcb, C.teal[2]], ["M-82 -24H-58V-4H-82Z", C.grey[0]], ["M-80 6H-62V26H-80Z", K]])}
    ${pins(-34)}${pins(27)}${legs}<rect x="-20" y="-12" width="44" height="24" rx="3" fill="${K}" stroke="${C.grey[2]}" stroke-width="1.5"/>
    ${[[-54, -30], [52, -30], [-54, 30], [52, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${BG}" stroke="${C.cream[0]}" stroke-width="2"/>`).join("")}
    <path d="M32 -4h16M32 4h12" stroke="${C.teal[1]}" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="44" cy="18" r="5" fill="${C.orange[0]}" stroke="${K}" stroke-width="2"><animate attributeName="fill" values="${C.orange[0]};${C.yellow[1]};${C.orange[0]}" dur="0.9s" repeatCount="indefinite"/></circle>
    <circle cx="30" cy="18" r="5" fill="${C.lime[0]}" stroke="${K}" stroke-width="2"><animate attributeName="opacity" values="1;0.2;1" dur="1.7s" repeatCount="indefinite"/></circle>`;
}

function antenna() {
  const tower = "M-4 -40L4 -40L26 60L-26 60Z";
  const lattice = "M-6 -20L12 0L-14 20L18 40M6 -20L-12 0L14 20L-18 40";
  const arcs = [1, 2, 3].map((k) => [-1, 1].map((side) => {
    const r = 14 + k * 13, a = 0.75;
    const x1 = f(side * Math.sin(a) * r), y1 = f(-50 - Math.cos(a) * r), y2 = f(-50 + Math.cos(a) * r);
    return `<path d="M${x1} ${y1}A${r} ${r} 0 0 ${side > 0 ? 1 : 0} ${x1} ${y2}" fill="none" stroke="${C[["lime", "teal", "pink"][k - 1]][0]}" stroke-width="5" stroke-linecap="round" opacity="0">
      <animate attributeName="opacity" values="0;1;0" dur="1.8s" begin="${f(k * 0.3)}s" repeatCount="indefinite"/></path>`;
  }).join("")).join("");
  return `${arcs}${toon([[tower, C.grey[0]]])}<path d="${lattice}" ${ink(3)}/>
    <circle cy="-50" r="11" fill="${C.pink[0]}" stroke="${K}" stroke-width="4"/><circle cx="-3.5" cy="-53.5" r="3.5" fill="${C.pink[1]}"/>`;
}

function robot() {
  const head = "M-38 -32Q-38 -44 -26 -44H26Q38 -44 38 -32V18Q38 30 26 30H-26Q-38 30 -38 18Z";
  const eye = (x) => `<ellipse cx="${x}" cy="-12" rx="7" ry="8" fill="${C.teal[1]}"><animate attributeName="ry" values="8;8;0.8;8;8" keyTimes="0;0.86;0.9;0.94;1" dur="3.4s" repeatCount="indefinite"/></ellipse>`;
  return `${toon([["M-48 -18H-38V8H-48Z", C.grey[0]], ["M48 -18H38V8H48Z", C.grey[0]], [head, C.purple[0]]])}
    <path d="M0 -44V-62" ${ink(4)}/><circle cy="-66" r="8" fill="${C.yellow[0]}" stroke="${K}" stroke-width="3.5"><animate attributeName="fill" values="${C.yellow[0]};${C.orange[0]};${C.yellow[0]}" dur="1.2s" repeatCount="indefinite"/></circle>
    <rect x="-28" y="-28" width="56" height="34" rx="10" fill="#241B36" stroke="${K}" stroke-width="3"/>${eye(-12)}${eye(12)}
    <path d="M-12 16q4 5 8 0t8 0t8 0" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>`;
}

function pencil(col = "purple") {
  return `${toon([["M-60 -12H52V12H-60Z", C[col][0]], ["M52 -12L84 0L52 12Z", C.cream[0]], ["M-80 -12H-60V12H-80Z", C.pink[0]], ["M-66 -13H-56V13H-66Z", C.grey[0]]])}
    <path d="M-50 -4H44M-50 4H44" stroke="${C[col][2]}" stroke-width="2.5"/><path d="M74 -3.6L84 0L74 3.6Z" fill="${K}"/>`;
}

function setSquare() {
  return `${toon([["M-50 42L52 42L-50 -56Z", C.cream[0]]])}<path d="M-32 30L16 30L-32 -16Z" fill="${BG}" stroke="${K}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="${Array.from({ length: 9 }, (_, i) => `M${-46 + i * 11} 42v-${i % 2 ? 6 : 10}`).join("")}" stroke="${C.cream[2]}" stroke-width="2.5"/>`;
}

const playBall = () => `${toon([[`<circle r="30"/>`, C.grey[1]]])}<path d="M-9 -14L16 0L-9 14Z" fill="${C.grey[2]}" stroke="${K}" stroke-width="3.5" stroke-linejoin="round"/>`;

function eye() {
  return `<circle r="20" fill="${W}" stroke="${K}" stroke-width="4"/><g>
    <animateTransform attributeName="transform" type="translate" values="0 0;6 -4;6 -4;-6 3;-6 3;0 0" keyTimes="0;0.15;0.45;0.6;0.9;1" dur="4.5s" repeatCount="indefinite"/>
    <circle r="9" fill="${C.teal[0]}"/><circle r="4.5" fill="${K}"/><circle cx="-3" cy="-3" r="1.8" fill="${W}"/></g>`;
}

const dot = (col, r = 9) => `<circle r="${r}" fill="${C[col][0]}" stroke="${K}" stroke-width="3.5"/><circle cx="${f(-r * 0.35)}" cy="${f(-r * 0.35)}" r="${f(r * 0.3)}" fill="${C[col][1]}"/>`;
const tri = (col, s = 1) => `<path d="M0 ${-26 * s}L${24 * s} ${16 * s}L${-24 * s} ${16 * s}Z" fill="${C[col][0]}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/><path d="M0 ${-10 * s}L${10 * s} ${8 * s}L${-10 * s} ${8 * s}Z" fill="${BG}"/>`;
const sparkle = (col) => `<path d="M0 -16C2 -4 4 -2 16 0C4 2 2 4 0 16C-2 4 -4 2 -16 0C-4 -2 -2 -4 0 -16Z" fill="${C[col][0]}" stroke="${K}" stroke-width="2"/>`;
const bolt = () => toon([["M-14 -52H24L4 -12H28L-26 54L-10 6H-32Z", C.pink[0]]]);
const braces = () => `<text text-anchor="middle" y="20" class="d" font-size="58" fill="${C.teal[0]}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">{ }</text>`;
function chip(col = "orange") {
  const legs = [-12, 0, 12].map((p) => `M${p} -22v-8M${p} 22v8M-22 ${p}h-8M22 ${p}h8`).join("");
  return `<path d="${legs}" ${ink(5)}/><path d="${legs}" stroke="${C.grey[1]}" stroke-width="2"/>${toon([["M-22 -22H22V22H-22Z", C[col][0]]])}<rect x="-10" y="-10" width="20" height="20" rx="3" fill="${K}"/>`;
}

// hebi (蛇): the snake mascot, swaying, with a flicking tongue
function snake(len = 1) {
  const A = `M-90 26C-60 -18 -24 62 8 22S60 -26 86 4`, B = `M-90 22C-58 46 -26 -14 8 18S62 46 86 6`;
  const sway = `<animate attributeName="d" values="${A};${B};${A}" dur="2.6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="${loop(2)}"/>`;
  const headY = `<animateTransform attributeName="transform" type="translate" values="0 0;0 2;0 0" dur="2.6s" repeatCount="indefinite"/>`;
  return `<g transform="scale(${len} 1)">
    <path d="${A}" fill="none" stroke="${K}" stroke-width="31" stroke-linecap="round">${sway}</path>
    <path d="${A}" fill="none" stroke="${C.lime[2]}" stroke-width="22" stroke-linecap="round">${sway}</path>
    <path d="${A}" transform="translate(-1 -2.5)" fill="none" stroke="${C.lime[0]}" stroke-width="15" stroke-linecap="round">${sway}</path>
    <path d="${A}" fill="none" stroke="${C.purple[0]}" stroke-width="9" stroke-dasharray="7 16" stroke-linecap="round">${sway}</path></g>
    <g transform="translate(${f(86 * len + 10)} 2)"><g>${headY}
      <path d="M18 2l14 0M32 2l7 -5M32 2l7 5" fill="none" stroke="${C.pink[0]}" stroke-width="3" stroke-linecap="round">
        <animateTransform attributeName="transform" type="scale" values="0 1;1 1;1 1;0 1;0 1" keyTimes="0;0.08;0.2;0.28;1" dur="2.2s" repeatCount="indefinite"/></path>
      <ellipse rx="23" ry="17" fill="${C.lime[0]}" stroke="${K}" stroke-width="4.5"/>
      <ellipse cx="-4" cy="-5" rx="13" ry="6" fill="${C.lime[1]}" opacity=".7"/>
      <circle cx="5" cy="-7" r="6.5" fill="${W}" stroke="${K}" stroke-width="2.5"/><circle cx="7" cy="-7" r="3" fill="${K}"/>
      <circle cx="13" cy="4" r="1.8" fill="${K}"/></g></g>`;
}

// a ribbon banner like the one across the inspiration board
function ribbon(text, col, { w = 260, h = 46, size = 26 } = {}) {
  const [b, l, s] = C[col], hw = w / 2, hh = h / 2;
  const band = (k) => `M${-hw} ${-hh}Q0 ${-hh - k} ${hw} ${-hh}L${hw} ${hh}Q0 ${hh - k} ${-hw} ${hh}Z`;
  const tail = (side) => {
    const x = side * hw, o = side * 34;
    return `<path d="M${x} ${-hh + 10}L${x + o} ${-hh + 10}L${x + o - side * 14} ${f(hh / 2 + 6)}L${x + o} ${hh + 14}L${x} ${hh + 14}Z" fill="${s}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/>`;
  };
  return `${tail(-1)}${tail(1)}<path d="${band(10)}" fill="${b}" stroke="${K}" stroke-width="4.5" stroke-linejoin="round">
      <animate attributeName="d" values="${band(10)};${band(-6)};${band(10)}" dur="3s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="${loop(2)}"/></path>
    <path d="M${-hw + 12} ${-hh + 7}H${hw - 12}" stroke="${l}" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <text y="${f(size * 0.36)}" text-anchor="middle" class="d" font-size="${size}" letter-spacing="3" fill="${K}">${esc(text)}</text>`;
}

// ink flecks and hand-drawn accent strokes scattered over the empty space (they boil)
function flecks(w, h, n, seed, avoid = () => false) {
  const R = rng(seed);
  let out = "";
  for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) {
    const x = f(R() * w), y = f(R() * h);
    if (avoid(x, y)) continue;
    i++;
    const k = R();
    if (k < 0.45) out += `<circle cx="${x}" cy="${y}" r="${f(1.5 + R() * 2.5)}" fill="${R() < 0.5 ? W : LINE}" opacity="${f(0.4 + R() * 0.5)}"/>`;
    else if (k < 0.8) { const a = R() * Math.PI, L = 8 + R() * 14; out += `<path d="M${x} ${y}l${f(Math.cos(a) * L)} ${f(Math.sin(a) * L)}" stroke="${R() < 0.4 ? W : LINE}" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>`; }
    else out += `<path d="M${x} ${y}c6 -8 12 8 18 0s12 8 18 0" fill="none" stroke="${LINE}" stroke-width="2.5" stroke-linecap="round"/>`;
  }
  return out;
}

/* ------------------------------------------------------------------ data */

async function gh(path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `bearer ${TOKEN}`, "User-Agent": USER, Accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}
async function graphql(query, variables) {
  const { data, errors } = await gh("/graphql", { query, variables });
  if (errors) throw new Error(JSON.stringify(errors));
  return data;
}
const DAYS = `weeks { contributionDays { date contributionCount } }`;
async function load() {
  const { user } = await graphql(
    `query($login: String!) {
      user(login: $login) {
        login name createdAt
        followers { totalCount }
        contributionsCollection { contributionYears contributionCalendar { totalContributions ${DAYS} } }
        repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) {
          nodes {
            name description isFork isArchived stargazerCount pushedAt
            primaryLanguage { name }
            languages(first: 8, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
            repositoryTopics(first: 4) { nodes { topic { name } } }
            readme: object(expression: "HEAD:README.md") { ... on Blob { text } }
            pkg: object(expression: "HEAD:package.json") { ... on Blob { text } }
            req: object(expression: "HEAD:requirements.txt") { ... on Blob { text } }
            tree: object(expression: "HEAD:") { ... on Tree { entries { name } } }
          }
        }
      }
    }`,
    { login: USER },
  );
  const years = user.contributionsCollection.contributionYears;
  const yearly = await graphql(
    `query($login: String!) { user(login: $login) { ${years
      .map((y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { contributionCalendar { totalContributions ${DAYS} } }`)
      .join("\n")} } }`,
    { login: USER },
  );
  return { user, yearly };
}
const { user, yearly } = FIXTURE ? JSON.parse(readFileSync(FIXTURE, "utf8")) : await load();
const years = user.contributionsCollection.contributionYears;

// the photo inside the hero: assets/dp.jpg (a square crop of the profile picture)
const dpFile = new URL("assets/dp.jpg", root);
const dp = existsSync(dpFile) ? `data:image/jpeg;base64,${readFileSync(dpFile).toString("base64")}` : null;

const todayISO = new Date().toLocaleDateString("en-CA", { timeZone: config.timezone });
const repos = user.repositories.nodes.filter((r) => !r.isFork);
const stars = repos.reduce((n, r) => n + r.stargazerCount, 0);
const allTime = years.reduce((n, y) => n + yearly.user[`y${y}`].contributionCalendar.totalContributions, 0);
const dayMap = new Map();
for (const y of years) for (const w of yearly.user[`y${y}`].contributionCalendar.weeks) for (const d of w.contributionDays) if (d.date <= todayISO) dayMap.set(d.date, d.contributionCount);
const allDays = [...dayMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
const calWeeks = user.contributionsCollection.contributionCalendar.weeks.map((w) => w.contributionDays.filter((d) => d.date <= todayISO));
const lastYear = calWeeks.flat();
const lastYearTotal = lastYear.reduce((n, d) => n + d.contributionCount, 0);
const streaks = (() => {
  let longest = 0, run = 0;
  for (const [, c] of allDays) { run = c > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
  let current = 0, i = allDays.length - 1;
  if (i >= 0 && allDays[i][1] === 0) i--; // today isn't over yet
  for (; i >= 0 && allDays[i][1] > 0; i--) current++;
  return { current, longest };
})();
const activeDays = lastYear.filter((d) => d.contributionCount > 0).length;
const bestDay = Math.max(0, ...allDays.map((d) => d[1]));
const langs = (() => {
  const bytes = {};
  for (const r of repos) for (const e of r.languages.edges) bytes[e.node.name] = (bytes[e.node.name] ?? 0) + e.size;
  const total = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(bytes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, b]) => ({ name, pct: (b / total) * 100 }));
})();
// --- what each repo is built with, read from its package.json / requirements.txt / root files
const FRAMEWORKS = {
  react: "React", next: "Next.js", vue: "Vue", svelte: "Svelte", "@sveltejs/kit": "SvelteKit", "@angular/core": "Angular",
  express: "Express", fastify: "Fastify", hono: "Hono", "react-native": "React Native", expo: "Expo", electron: "Electron",
  "@tauri-apps/api": "Tauri", three: "Three.js", "@react-three/fiber": "React Three Fiber", gsap: "GSAP",
  "framer-motion": "Framer Motion", motion: "Motion", astro: "Astro", "@capacitor/core": "Capacitor",
  flask: "Flask", fastapi: "FastAPI", django: "Django", streamlit: "Streamlit", langchain: "LangChain",
  torch: "PyTorch", tensorflow: "TensorFlow", "scikit-learn": "scikit-learn", "@modelcontextprotocol/sdk": "MCP SDK", mcp: "MCP SDK",
  ai: "AI SDK", openai: "OpenAI SDK", "@anthropic-ai/sdk": "Anthropic SDK", anthropic: "Anthropic SDK", "google-generativeai": "Gemini SDK", "@google/genai": "Gemini SDK",
};
const TECH = {
  vite: "Vite", tailwindcss: "Tailwind CSS", typescript: "TypeScript", "@supabase/supabase-js": "Supabase", firebase: "Firebase",
  prisma: "Prisma", mongoose: "MongoDB", pg: "PostgreSQL", sass: "Sass", eslint: "ESLint", vitest: "Vitest", jest: "Jest",
  webpack: "Webpack", "socket.io": "Socket.IO", zod: "Zod", numpy: "NumPy", pandas: "Pandas", "opencv-python": "OpenCV",
  matplotlib: "Matplotlib", pyserial: "PySerial", requests: "Requests", pydantic: "Pydantic", uvicorn: "Uvicorn",
};
const FILES = [
  [/^package\.json$/, "Node.js"], [/^Dockerfile$|^docker-compose/, "Docker"], [/^\.github$/, "GitHub Actions"], [/^vercel\.json$/, "Vercel"],
  [/^netlify\.toml$/, "Netlify"], [/^firebase\.json$/, "Firebase"], [/^supabase$/, "Supabase"], [/^pubspec\.yaml$/, "Flutter"],
  [/^Cargo\.toml$/, "Rust"], [/^go\.mod$/, "Go"], [/^platformio\.ini$|\.ino$/, "Arduino"], [/^tsconfig\.json$/, "TypeScript"],
  [/^tailwind\.config/, "Tailwind CSS"], [/^vite\.config/, "Vite"], [/^\.env\.example$/, "dotenv"], [/^index\.html$/, "HTML/CSS"],
];
const stackOf = (r) => {
  const fw = new Set(), tech = new Set();
  try {
    const p = JSON.parse(r.pkg?.text ?? "{}");
    for (const d of Object.keys({ ...p.dependencies, ...p.devDependencies })) { if (FRAMEWORKS[d]) fw.add(FRAMEWORKS[d]); if (TECH[d]) tech.add(TECH[d]); }
  } catch { /* not valid JSON */ }
  for (const line of (r.req?.text ?? "").split("\n")) {
    const d = line.trim().split(/[=<>~!\[; ]/)[0].toLowerCase();
    if (FRAMEWORKS[d]) fw.add(FRAMEWORKS[d]); if (TECH[d]) tech.add(TECH[d]);
  }
  for (const e of r.tree?.entries ?? []) for (const [re, label] of FILES) if (re.test(e.name)) (label === "Flutter" ? fw : tech).add(label);
  return { fw, tech };
};
const rank = (sets) => {
  const n = {};
  for (const s of sets) for (const x of s) n[x] = (n[x] ?? 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
};
const stacks = repos.map(stackOf);
const topFrameworks = rank(stacks.map((s) => s.fw));
const topTech = rank(stacks.map((s) => s.tech));

// a project's blurb: config override, else its GitHub description, else the first real paragraph of its README
function blurb(r) {
  const d = (r.description ?? "").trim();
  if (d && !/^https?:\/\/\S+$/.test(d)) return d;
  const md = (r.readme?.text ?? "").replace(/```[\s\S]*?```/g, "").replace(/<[^>]+>/g, " ");
  for (const para of md.split(/\n\s*\n/)) {
    const t = para.split("\n").filter((l) => !/^\s*(#|!\[|\[!\[|\||>|-{3,}|={3,})/.test(l)).join(" ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`~]/g, "").replace(/\s+/g, " ").trim();
    if ((t.match(/ · | \| /g) ?? []).length >= 2) continue; // a row of nav links, not a description
    if (t.length >= 30) return t.length > 150 ? t.slice(0, 147).replace(/\s+\S*$/, "") + "…" : t;
  }
  return null;
}
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const busiestDow = (() => {
  const n = Array(7).fill(0);
  for (const [date, c] of allDays) n[new Date(date + "T00:00:00Z").getUTCDay()] += c;
  return DOW[n.indexOf(Math.max(...n))];
})();
const busiestMonth = (() => {
  const n = {};
  for (const d of lastYear) { const m = d.date.slice(0, 7); n[m] = (n[m] ?? 0) + d.contributionCount; }
  const [m] = Object.entries(n).sort((a, b) => b[1] - a[1])[0] ?? ["—"];
  return m === "—" ? m : new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
})();
const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: config.timezone });
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  for (const [u, sec] of [["y", 31536000], ["mo", 2592000], ["w", 604800], ["d", 86400], ["h", 3600], ["m", 60]]) if (s >= sec) return `${Math.floor(s / sec)}${u} ago`;
  return "just now";
}

function uptime(from) {
  const a = new Date(from), b = new Date();
  let y = b.getUTCFullYear() - a.getUTCFullYear(), m = b.getUTCMonth() - a.getUTCMonth();
  if (b.getUTCDate() < a.getUTCDate()) m--;
  if (m < 0) { y--; m += 12; }
  return `${y}y ${m}m on GitHub`;
}

/* ------------------------------------------------------------------ hero */
// One card that says it all: the photo in a doodle storm, the name, aka hebi, what I do. No separate About me.
{
  const w = 1200, h = 600, px = 250, py = 300, pr = 158;
  const nameCx = 815;

  // the name: chunky letters, each its own doodle ink, popping in then bobbing
  const name = (config.hero.name || user.name || USER).toUpperCase();
  const size = Math.min(108, 690 / (name.length * 0.78));
  const em = { I: 0.3, "-": 0.36, " ": 0.3, J: 0.6, L: 0.62, "1": 0.55 };
  const adv = [...name].map((c) => (em[c] ?? 0.72) * size + size * 0.06);
  const total = adv.reduce((a, b) => a + b, 0);
  let x = nameCx - total / 2;
  const R = rng(99), base = 238;
  const letters = [...name].map((c, i) => {
    const cx = x + adv[i] / 2; x += adv[i];
    const [b, , s] = C[INKS[i % INKS.length]];
    const glyph = `<text x="6" y="7" text-anchor="middle" class="d" font-size="${f(size)}" fill="${s}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(c)}</text>
      <text text-anchor="middle" class="d" font-size="${f(size)}" fill="${b}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(c)}</text>`;
    return put(cx, base, glyph, {
      r: f((R() * 2 - 1) * 6),
      pop: 0.15 + i * 0.07,
      motions: [`<animateTransform attributeName="transform" type="translate" values="0 0;0 -10;0 3;0 0" keyTimes="0;0.4;0.75;1" dur="3.4s" begin="${f(-i * 0.28)}s" repeatCount="indefinite" calcMode="spline" keySplines="${loop(3)}"/>`],
    });
  }).join("");

  // rotating phrases, typed into a cream pill
  const phrases = config.hero.phrases;
  const cw = 10.8, per = 4, T = phrases.length * per, pillW = Math.max(...phrases.map((p) => p.length)) * cw + 70, pillY = 360;
  const kt = `0;${f(0.3 / phrases.length * 100) / 100};${f(0.82 / phrases.length * 100) / 100};${f(0.95 / phrases.length * 100) / 100};1`;
  const typed = phrases.map((p, i) => {
    const tw = p.length * cw, tx = nameCx - tw / 2 - 8;
    return `<clipPath id="type-${i}"><rect x="${f(tx)}" y="${pillY - 16}" width="0" height="34"><animate attributeName="width" values="0;${f(tw + 4)};${f(tw + 4)};0;0" keyTimes="${kt}" dur="${T}s" begin="${i * per}s" repeatCount="indefinite"/></rect></clipPath>
      <text x="${f(tx + 2)}" y="${pillY + 8}" class="m" font-size="18" fill="${K}" clip-path="url(#type-${i})">${esc(p)}</text>
      <rect x="${f(tx)}" y="${pillY - 10}" width="10" height="22" fill="${C.pink[0]}" opacity="0"><animate attributeName="x" values="${f(tx)};${f(tx + tw + 4)};${f(tx + tw + 4)};${f(tx)};${f(tx)}" keyTimes="${kt}" dur="${T}s" begin="${i * per}s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;1;1;1;0" keyTimes="${kt}" calcMode="discrete" dur="${T}s" begin="${i * per}s" repeatCount="indefinite"/></rect>`;
  }).join("");
  const pill = `<g transform="translate(5 6)"><rect x="${f(nameCx - pillW / 2)}" y="${pillY - 22}" width="${f(pillW)}" height="46" rx="23" fill="${C.cream[2]}" stroke="${K}" stroke-width="4"/></g>
    <rect x="${f(nameCx - pillW / 2)}" y="${pillY - 22}" width="${f(pillW)}" height="46" rx="23" fill="${C.cream[0]}" stroke="${K}" stroke-width="4"/>${typed}`;

  // three stickers instead of a wall of About me text
  const tags = config.hero.tags ?? [["AI", "purple", "robot"], ["WEB", "teal", "braces"], ["HARDWARE", "orange", "chip"]];
  const mini = { robot: () => put(0, 4, robot(), { s: 0.34 }), braces: () => `<text text-anchor="middle" y="8" class="d" font-size="22" fill="${K}">&lt;/&gt;</text>`, chip: () => put(0, 0, chip("yellow"), { s: 0.42 }) };
  const tagW = tags.map(([t]) => t.length * 15 + 78), gap = 22, tagsW = tagW.reduce((a, b) => a + b, 0) + gap * (tags.length - 1);
  let tx0 = nameCx - tagsW / 2;
  const stickers = tags.map(([t, col, icon], i) => {
    const tw = tagW[i], cx = tx0 + tw / 2; tx0 += tw + gap;
    const body = `<rect x="${f(-tw / 2 + 5)}" y="-18" width="${tw}" height="44" rx="22" fill="${C[col][2]}" stroke="${K}" stroke-width="4"/>
      <rect x="${f(-tw / 2)}" y="-24" width="${tw}" height="44" rx="22" fill="${C[col][0]}" stroke="${K}" stroke-width="4"/>
      <circle cx="${f(-tw / 2 + 24)}" cy="-2" r="16" fill="${C[col][1]}" stroke="${K}" stroke-width="3"/>
      <g transform="translate(${f(-tw / 2 + 24)} -2)">${mini[icon]?.() ?? ""}</g>
      <text x="${f(-tw / 2 + 50)}" y="5" class="d" font-size="18" letter-spacing="1.5" fill="${K}">${esc(t)}</text>`;
    return put(cx, 440, body, { r: [-4, 3, -2][i % 3], pop: 1.1 + i * 0.15, motions: [float(0, -6, 2.8 + i * 0.4, i * 0.7)] });
  }).join("");

  // the photo, framed by an inked ring and a dashed orbit that spins
  const orbitR = pr + 22;
  const photo = `<circle cx="${px + 8}" cy="${py + 10}" r="${pr + 8}" fill="${C.purple[2]}" stroke="${K}" stroke-width="5"/>
    ${dp ? `<image href="${dp}" x="${px - pr}" y="${py - pr}" width="${pr * 2}" height="${pr * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#ph)"/>`
      : `<circle cx="${px}" cy="${py}" r="${pr}" fill="${PANEL}"/><text x="${px}" y="${py + 34}" text-anchor="middle" class="d" font-size="96" fill="${C.lime[0]}">${esc(USER[0])}</text>`}
    <circle cx="${px}" cy="${py}" r="${pr}" fill="none" stroke="${K}" stroke-width="9"/>
    <circle cx="${px}" cy="${py}" r="${pr - 7}" fill="none" stroke="${C.lime[0]}" stroke-width="3" stroke-opacity=".8"/>
    <g transform="translate(${px} ${py})"><g>${spin(26)}
      <circle r="${orbitR}" fill="none" stroke="${C.lime[0]}" stroke-width="5" stroke-dasharray="22 14" stroke-linecap="round"/></g>
      <g>${spin(40, true)}<circle r="${orbitR + 13}" fill="none" stroke="${W}" stroke-width="2.5" stroke-dasharray="2 11" stroke-linecap="round" opacity=".6"/>
        ${[0, 120, 240].map((a, i) => `<g transform="rotate(${a})"><circle cx="${orbitR + 13}" r="7" fill="${C[["pink", "teal", "orange"][i]][0]}" stroke="${K}" stroke-width="3"/></g>`).join("")}</g></g>`;

  // the open-to-collab sticker, slapped on the photo
  const sticker = put(px + 128, py + 118, `<circle r="56" fill="${C.pink[0]}" stroke="${K}" stroke-width="5"/>
      <circle r="38" fill="none" stroke="${K}" stroke-width="2" stroke-dasharray="3 6"/>
      <path id="ring" d="M0 -44a44 44 0 1 1 -0.1 0" fill="none"/>
      <g>${spin(14)}<text class="m" font-size="11.5" letter-spacing="2" fill="${K}"><textPath href="#ring">${esc(config.hero.sticker)}</textPath></text></g>
      <g>${spin(7, true)}<path d="M0 -20C3 -5 5 -3 20 0C5 3 3 5 0 20C-3 5 -5 3 -20 0C-5 -3 -3 -5 0 -20Z" fill="${C.yellow[0]}" stroke="${K}" stroke-width="2.5"/></g>`,
    { r: 12, pop: 1.6, motions: [wiggle(6, 3.2)] });

  // the doodle storm, back to front
  const storm = [
    put(92, 118, swirl("lime", 62, { seed: 3, w: 17 }), { motions: [spin(18)] }),
    put(70, 478, swirl("purple", 56, { seed: 8, w: 16 }), { motions: [spin(22, true)] }),
    put(432, 150, swirl("pink", 38, { seed: 5, w: 13 }), { motions: [spin(14)] }),
    put(640, 588, swirl("teal", 46, { seed: 12, w: 15 }), { motions: [spin(20, true)] }),
    put(760, 62, swirl("orange", 34, { seed: 21, w: 12 }), { motions: [spin(12)] }),
    put(1178, 330, swirl("purple", 38, { seed: 30, w: 13 }), { motions: [spin(16, true)] }),
    put(44, 300, setSquare(), { s: 0.62, r: -18, motions: [wiggle(5, 4)] }),
    put(1060, 96, laptop(), { s: 0.92, r: 4, motions: [wiggle(2.5, 5), float(0, -6, 4.2)] }),
    put(578, 92, cup(), { s: 0.72, r: -8, motions: [wiggle(4, 3.6, 1)] }),
    put(902, 96, board(), { s: 0.6, r: -10, motions: [float(4, -5, 3.8, 0.5)] }),
    put(548, 520, antenna(), { s: 0.72, r: 6, motions: [wiggle(3, 4.4)] }),
    put(1120, 470, robot(), { s: 0.78, r: -6, motions: [wiggle(6, 2.4), float(0, -6, 3.2)] }),
    put(305, 560, pencil(), { s: 0.78, r: -14, motions: [wiggle(4, 3)] }),
    put(430, 52, eye(), { motions: [float(3, 4, 5)] }),
    put(128, 568, playBall(), { s: 0.9, motions: [spin(9)] }),
    put(1166, 560, bolt(), { s: 0.62, r: 12, motions: [wiggle(8, 1.6)] }),
    put(492, 452, braces(), { s: 0.8, r: -10, motions: [pulse(0.92, 1.08, 2.2)] }),
    put(890, 544, snake(), { s: 0.82, motions: [float(10, 0, 5.2)] }),
    put(675, 150, tri("teal", 0.8), { motions: [spin(10)] }),
    put(1000, 560, tri("lime", 0.7), { r: 20, motions: [wiggle(18, 3.4)] }),
    put(26, 40, dot("orange", 11), { motions: [float(4, 6, 3)] }),
    put(422, 380, dot("lime", 8), { motions: [float(-4, 6, 3.6)] }),
    put(470, 590, dot("pink", 10), { motions: [float(4, -6, 2.8)] }),
    put(1186, 34, dot("teal", 12), { motions: [float(-6, 5, 3.3)] }),
    put(984, 196, dot("yellow", 7), { motions: [float(5, 5, 2.6)] }),
  ].join("");
  const sparks = [[350, 110, "yellow"], [640, 300, "lime"], [1172, 160, "yellow"], [520, 240, "pink"], [1000, 340, "teal"], [210, 70, "yellow"], [740, 520, "orange"], [400, 470, "yellow"]]
    .map(([sx, sy, col], i) => put(sx, sy, `<g opacity="0">${twinkle(2 + (i % 3) * 0.6, i * 0.5)}${sparkle(col)}</g>`, { s: 0.55 + (i % 3) * 0.2, motions: [spin(6 + i)] })).join("");
  const keep = (x0, y0) => (Math.hypot(x0 - px, y0 - py) < pr + 40) || (x0 > 470 && x0 < 1150 && y0 > 160 && y0 < 470);

  write("hero.svg", `${open(w, h, `${name}, aka Hebi — ${phrases.join(" ")} ${tags.map((t) => t[0]).join(" · ")}`)}
  <defs>${DEFS}<clipPath id="clip"><rect width="${w}" height="${h}" rx="30"/></clipPath><clipPath id="ph"><circle cx="${px}" cy="${py}" r="${pr}"/></clipPath></defs>
  <g clip-path="url(#clip)">
    <rect width="${w}" height="${h}" fill="${BG}"/><rect width="${w}" height="${h}" fill="url(#dots)"/>
    <g filter="url(#boil)">${flecks(w, h, 70, 7, keep)}</g>
    ${storm}${photo}${sticker}${sparks}
    ${letters}
    ${put(nameCx, 296, ribbon(config.hero.aka ?? "AKA HEBI", "teal", { w: 250, h: 44, size: 24 }), { pop: 0.95, motions: [float(0, -4, 3)] })}
    ${pill}${stickers}
  </g>
  <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="29" fill="none" stroke="${PANEL2}" stroke-width="3"/></svg>`);
}

/* --------------------------------------------------------------- divider */
// a pencil scribbles a squiggle across, the line fades, and it goes again
{
  const w = 1200, h = 70, R = rng(5), pts = [];
  for (let x = 30; x <= 1170; x += 38) pts.push([x, 35 + (R() * 2 - 1) * 14]);
  const d = spline(pts), L = 1000, T = 6;
  const draw = `<animate attributeName="stroke-dashoffset" values="${L};0;0;0" keyTimes="0;0.7;0.92;1" dur="${T}s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;1;1;0" keyTimes="0;0.7;0.92;1" dur="${T}s" repeatCount="indefinite"/>`;
  write("divider.svg", `${open(w, h, "doodle divider")}<defs>${DEFS}</defs>
    <path d="${d}" fill="none" stroke="${K}" stroke-width="11" stroke-linecap="round" pathLength="1000" stroke-dasharray="${L}" stroke-dashoffset="${L}">${draw}</path>
    <path d="${d}" fill="none" stroke="${C.purple[0]}" stroke-width="6" stroke-linecap="round" pathLength="1000" stroke-dasharray="${L}" stroke-dashoffset="${L}">${draw}</path>
    ${[[60, "lime"], [400, "pink"], [760, "teal"], [1140, "orange"]].map(([dx, col], i) => put(dx, 35, dot(col, 6), { pop: 0.3 + i * 0.4, motions: [float(0, -5, 2 + i * 0.3)] })).join("")}
    <g><animateMotion path="${d}" keyPoints="0;1;1;1" keyTimes="0;0.7;0.92;1" calcMode="linear" dur="${T}s" repeatCount="indefinite" rotate="0"/>
      <g transform="rotate(40) translate(-35.3 0) scale(0.42)">${pencil("purple")}</g></g></svg>`);
}

/* --------------------------------------------------------- section titles */
// one word on a ribbon, a doodle on each side; no numbers, no commands
function title(file, word, col, left, right) {
  const w = 1200, h = 120;
  write(file, `${open(w, h, word)}<defs>${DEFS}</defs>
    ${put(600, 60, ribbon(word, col, { w: word.length * 26 + 90, h: 50, size: 30 }), { pop: 0.1, motions: [wiggle(1.5, 3.4)] })}
    ${put(600 - (word.length * 13 + 160), 60, left, { s: 0.55, pop: 0.4, motions: [wiggle(8, 2.6)] })}
    ${put(600 + (word.length * 13 + 160), 60, right, { s: 0.55, pop: 0.55, motions: [wiggle(8, 2.9, 1)] })}
    ${put(600 - (word.length * 13 + 250), 40, `<g opacity="0">${twinkle(2.2)}${sparkle("yellow")}</g>`, { s: 0.6 })}
    ${put(600 + (word.length * 13 + 250), 80, `<g opacity="0">${twinkle(2.6, 1)}${sparkle("yellow")}</g>`, { s: 0.5 })}</svg>`);
}
title("t-stack.svg", "STACK", "lime", put(0, 0, chip("orange"), { s: 1.2 }), braces());
title("t-projects.svg", "BUILDS", "pink", laptop(), put(0, 0, robot(), { s: 0.9 }));
title("t-stats.svg", "STATS", "orange", antenna(), put(0, 0, swirl("purple", 40, { seed: 4 }), { s: 1.2 }));

/* ----------------------------------------------------------------- stack */
// sticker chips drifting in three rows, each chip its own ink, slightly tilted like it was slapped on
{
  const w = 1200, rowH = 74, names = icons.groups.flatMap((g) => g[1]);
  const rowsN = 3, per = Math.ceil(names.length / rowsN);
  let body = "";
  for (let r = 0; r < rowsN; r++) {
    const list = names.slice(r * per, (r + 1) * per);
    let x = 0, chips = "";
    list.forEach((nm, i) => {
      const cw = nm.length * 9.4 + 76, col = INKS[(i * 2 + r) % INKS.length], [b, l, s] = C[col], path = icons.paths[nm];
      const tilt = ((i + r) % 3 - 1) * 2.5;
      chips += `<g transform="translate(${f(x)} 0) rotate(${tilt} ${f(cw / 2)} 24)">
        <rect x="4" y="5" width="${f(cw)}" height="46" rx="23" fill="${s}" stroke="${K}" stroke-width="3.5"/>
        <rect width="${f(cw)}" height="46" rx="23" fill="${b}" stroke="${K}" stroke-width="3.5"/>
        <path d="M18 9H${f(cw - 18)}" stroke="${l}" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
        <circle cx="25" cy="23" r="15" fill="${K}"/>
        ${path ? `<g transform="translate(16.6 14.6) scale(.7)"><path d="${path}" fill="${l}"/></g>` : `<text x="25" y="29" text-anchor="middle" class="d" font-size="15" fill="${l}">${esc(nm[0])}</text>`}
        <text x="49" y="29.5" class="s" font-size="17" fill="${K}">${esc(nm)}</text></g>`;
      x += cw + 16;
    });
    const L = f(x), dur = f(L / 40), rev = r % 2 === 1;
    body += `<g transform="translate(0 ${30 + r * rowH})"><g>
      <animateTransform attributeName="transform" type="translate" from="${rev ? -L : 0} 0" to="${rev ? 0 : -L} 0" dur="${dur}s" repeatCount="indefinite"/>
      <g id="row${r}">${chips}</g><use href="#row${r}" x="${L}"/><use href="#row${r}" x="${L * 2}"/>
    </g></g>`;
  }
  const h = 30 + rowsN * rowH + 20;
  write("stack.svg", `${open(w, h, "Tech stack: " + names.join(", "))}
  <defs>${DEFS}<clipPath id="clip"><rect width="${w}" height="${h}" rx="28"/></clipPath>
    <linearGradient id="fadeL"><stop offset="0" stop-color="${BG}"/><stop offset="1" stop-color="${BG}" stop-opacity="0"/></linearGradient>
    <linearGradient id="fadeR"><stop offset="0" stop-color="${BG}" stop-opacity="0"/><stop offset="1" stop-color="${BG}"/></linearGradient>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="${w}" height="${h}" fill="${BG}"/><rect width="${w}" height="${h}" fill="url(#dots)"/>
    ${body}
    <rect width="130" height="${h}" fill="url(#fadeL)"/><rect x="${w - 130}" width="130" height="${h}" fill="url(#fadeR)"/>
  </g></svg>`);
}

/* ----------------------------------------------------------------- stats */
{
  const w = 1200;
  const tiles = [
    ["ALL-TIME", fmt(allTime), "contributions", "lime"],
    ["PAST YEAR", fmt(lastYearTotal), "contributions", "purple"],
    ["STREAK", fmt(streaks.current), streaks.current === 1 ? "day" : "days", "pink"],
    ["BEST STREAK", fmt(streaks.longest), streaks.longest === 1 ? "day" : "days", "orange"],
  ];
  const tw = 264, tg = 18, tx0 = (w - (tw * 4 + tg * 3)) / 2;
  const tileSvg = tiles.map(([lab, num, unit, col], i) => {
    const x = tx0 + i * (tw + tg), [b, l, s] = C[col];
    const card = `<rect x="${-tw / 2 + 7}" y="-68" width="${tw}" height="146" rx="26" fill="${s}" stroke="${K}" stroke-width="4"/>
      <g filter="url(#toon)"><rect x="${-tw / 2}" y="-75" width="${tw}" height="146" rx="26" fill="${b}"/></g>
      <rect x="${-tw / 2}" y="-75" width="${tw}" height="146" rx="26" fill="none" stroke="${K}" stroke-width="4"/>
      <text x="${-tw / 2 + 24}" y="-40" class="m" font-size="14" letter-spacing="2.5" fill="${K}">${lab}</text>
      <text x="${-tw / 2 + 22}" y="28" class="d" font-size="58" fill="${W}" stroke="${K}" stroke-width="7" stroke-linejoin="round" paint-order="stroke">${num}</text>
      <text x="${-tw / 2 + 24}" y="54" class="m" font-size="14" fill="${K}">${unit}</text>
      <circle cx="${tw / 2 - 34}" cy="-42" r="12" fill="${l}" stroke="${K}" stroke-width="3"/>`;
    return put(x + tw / 2, 115, card, { r: [-1.5, 1, -1, 1.5][i], pop: 0.1 + i * 0.12, motions: [float(0, -4, 3 + i * 0.4, i * 0.6)] });
  }).join("");

  // ---- hebi eats the year: the snake slithers column by column through the last 52 weeks,
  // eating every contribution box it passes; the grid grows back each loop
  const P = 15, cell = 12, hx = tx0, hy = 262, hh = 7 * P - (P - cell);
  const maxC = Math.max(1, ...lastYear.map((d) => d.contributionCount));
  const level = (c) => (c === 0 ? 0 : Math.min(4, Math.ceil((c / maxC) * 4)));
  const weeks = calWeeks.slice(-52);
  const firstDow = new Date(weeks[0][0].date + "T00:00:00Z").getUTCDay();
  const center = (c, r) => [hx + c * P + cell / 2, hy + r * P + cell / 2];
  const order = [];
  for (let c = 0; c < 52; c++) for (let k = 0; k < 7; k++) order.push([c, c % 2 ? 6 - k : k]);
  const L = (order.length - 1) * P, S = 7 * P, step = 0.055, move = f(((L + S) / P) * step), T = f(move + 2.5);
  const snakePath = order.map(([c, r], i) => `${i ? "L" : "M"}${center(c, r).join(" ")}`).join("");
  const at = new Map(order.map(([c, r], i) => [`${c},${r}`, i]));
  const cells = weeks.map((wk, wi) => wk.map((d, di) => {
    const r = wi === 0 ? firstDow + di : new Date(d.date + "T00:00:00Z").getUTCDay(), lv = level(d.contributionCount);
    const eatAt = (at.get(`${wi},${r}`) * P) / (L + S) * (move / T);
    return `<rect x="${hx + wi * P}" y="${hy + r * P}" width="${cell}" height="${cell}" rx="3.5" fill="${HEAT[lv]}">${lv ? `<animate attributeName="fill" values="${HEAT[lv]};${HEAT[0]}" keyTimes="0;${eatAt.toFixed(4)}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>` : ""}</rect>`;
  }).join("")).join("");
  const kt = `0;${(move / T).toFixed(4)};1`;
  const dash = (wd, len, gapExtra, off) => `stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${len} ${L + S + gapExtra}" stroke-dashoffset="${off}"`;
  const go = (from, to) => `<animate attributeName="stroke-dashoffset" values="${from};${to};${to}" keyTimes="${kt}" dur="${T}s" repeatCount="indefinite"/>`;
  const snake = `<path d="${snakePath}" fill="none" stroke="${K}" ${dash(15, S, 40, S)}>${go(S, -L)}</path>
    <path d="${snakePath}" fill="none" stroke="${C.purple[0]}" ${dash(10, S, 40, S)}>${go(S, -L)}</path>
    <path d="${snakePath}" fill="none" stroke="${K}" ${dash(17, 2, 60, 2)}>${go(2, -L - S + 2)}</path>
    <path d="${snakePath}" fill="none" stroke="${C.lime[0]}" ${dash(12, 2, 60, 2)}>${go(2, -L - S + 2)}</path>`;
  const legend = `${HEAT.map((c, i) => `<rect x="${hx + i * 16}" y="${hy + hh + 15}" width="12" height="12" rx="3.5" fill="${c}"/>`).join("")}
    ${put(hx + 104, hy + hh + 21, snake.length ? `<g transform="scale(0.18)">${snakeHead()}</g>` : "", {})}`;

  const lx = 880, lw = 280;
  const bars = langs.map((l, i) => {
    const y = 286 + i * 34, fw = Math.max(16, (l.pct / langs[0].pct) * lw), col = INKS[i % INKS.length];
    return `<text x="${lx}" y="${y}" class="s" font-size="15" fill="${W}">${esc(l.name)}</text>
      <text x="${lx + lw}" y="${y}" text-anchor="end" class="m" font-size="14" fill="${C[col][1]}">${l.pct.toFixed(1)}%</text>
      <rect x="${lx}" y="${y + 7}" width="${lw}" height="14" rx="7" fill="${PANEL2}" stroke="${K}" stroke-width="2"/>
      <rect x="${lx}" y="${y + 7}" width="0" height="14" rx="7" fill="${C[col][0]}" stroke="${K}" stroke-width="2"><animate attributeName="width" from="0" to="${f(fw)}" dur="1.2s" begin="${f(0.4 + i * 0.15)}s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.16 1 0.3 1"/></rect>`;
  }).join("");

  const chips = [[`★ ${stars}`, "yellow"], [`${user.followers.totalCount} followers`, "teal"], [`${repos.length} repos`, "pink"], [`${activeDays} active days`, "lime"]];
  let chx = hx;
  const chipSvg = chips.map(([c, col]) => {
    const cw = c.length * 9 + 34, s = `<rect x="${chx}" y="${hy + hh + 46}" width="${cw}" height="34" rx="17" fill="${PANEL}" stroke="${C[col][0]}" stroke-width="2.5"/><text x="${chx + cw / 2}" y="${hy + hh + 68}" text-anchor="middle" class="m" font-size="14" fill="${W}">${esc(c)}</text>`;
    chx += cw + 10;
    return s;
  }).join("");
  const h = hy + hh + 112;
  write("stats.svg", `${open(w, h, `Stats: ${fmt(allTime)} contributions all-time, ${fmt(lastYearTotal)} in the last year, current streak ${streaks.current} days, longest ${streaks.longest} days. Languages: ${langs.map((l) => l.name).join(", ")}`)}
  <defs>${DEFS}<clipPath id="clip"><rect width="${w}" height="${h}" rx="30"/></clipPath></defs>
  <g clip-path="url(#clip)">
    <rect width="${w}" height="${h}" fill="${BG}"/><rect width="${w}" height="${h}" fill="url(#dots)"/>
    ${tileSvg}
    ${cells}${snake}${legend}${chipSvg}
    ${bars}
    ${put(720, h - 50, swirl("teal", 26, { seed: 9, w: 10 }), { motions: [spin(12)] })}
    ${put(800, h - 36, dot("pink", 8), { motions: [float(4, -5, 2.6)] })}
  </g>
  <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="29" fill="none" stroke="${PANEL2}" stroke-width="3"/></svg>`);
}
// a tiny snake head for the legend
function snakeHead() {
  return `<ellipse rx="23" ry="17" fill="${C.lime[0]}" stroke="${K}" stroke-width="4.5"/><circle cx="5" cy="-7" r="6.5" fill="${W}" stroke="${K}" stroke-width="2.5"/><circle cx="7" cy="-7" r="3" fill="${K}"/>`;
}

/* -------------------------------------------------------------- projects */
function wrap(text, max) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if ((line + " " + word).trim().length > max) { lines.push(line.trim()); line = ""; }
    line += " " + word;
  }
  return [...lines, line.trim()].filter(Boolean);
}
const PW = 590, PH = 260;
const CORNER = [laptop, antenna, () => put(0, 0, robot(), { s: 1.1 }), cup, board, () => put(0, 0, swirl("lime", 44, { seed: 2 }), { s: 1.2 })];
const picked = repos.filter((r) => !config.projects.hide.includes(r.name) && !r.isArchived).slice(0, config.projects.max);
// a sticker card: inked outline, a solid offset shadow in the card's ink, a doodle that won't sit still
const card = (id, col, inner) => `<defs>${DEFS}<clipPath id="clip-${id}"><rect x="2" y="2" width="${PW - 14}" height="${PH - 14}" rx="24"/></clipPath></defs>
    <rect x="12" y="12" width="${PW - 14}" height="${PH - 14}" rx="24" fill="${C[col][0]}" stroke="${K}" stroke-width="4"/>
    <rect x="2" y="2" width="${PW - 14}" height="${PH - 14}" rx="24" fill="${PANEL}"/>
    <g clip-path="url(#clip-${id})"><rect x="2" y="2" width="${PW - 14}" height="${PH - 14}" fill="url(#dots)"/>${inner}</g>
    <rect x="2" y="2" width="${PW - 14}" height="${PH - 14}" rx="24" fill="none" stroke="${K}" stroke-width="4"/>
    <rect x="6" y="6" width="${PW - 22}" height="${PH - 22}" rx="21" fill="none" stroke="${C[col][0]}" stroke-width="2.5" stroke-opacity=".9"/>`;
picked.forEach((r, i) => {
  const id = "p" + i, o = config.projects.overrides[r.name] ?? {}, col = INKS[i % INKS.length];
  const tagline = o.tagline ?? blurb(r) ?? "Something cooking in the lab.";
  const st = stacks[repos.indexOf(r)];
  const tags = o.tags ?? [...r.repositoryTopics.nodes.map((t) => t.topic.name), ...st.fw].slice(0, 2);
  const lines = wrap(tagline, 40).slice(0, 2);
  if (wrap(tagline, 40).length > 2) lines[1] = lines[1].replace(/\s*\S*$/, "") + "…";
  const nm = r.name.length > 18 ? r.name.slice(0, 17) + "…" : r.name;
  let tx = 28;
  const tagSvg = [...(r.primaryLanguage ? [[r.primaryLanguage.name, true]] : []), ...tags.map((t) => [t, false])].map(([t, lang]) => {
    const cw = t.length * 8.4 + 26, s = `<rect x="${tx}" y="190" width="${cw}" height="30" rx="15" fill="${lang ? C[col][0] : PANEL2}" stroke="${K}" stroke-width="2.5"/><text x="${tx + cw / 2}" y="210" text-anchor="middle" class="m" font-size="13" fill="${lang ? K : W}">${esc(t)}</text>`;
    tx += cw + 8;
    return s;
  }).join("");
  write(`project-${r.name}.svg`, `${open(PW, PH, `${r.name} — ${tagline}`)}
  ${card(id, col, `
    ${put(PW - 92, 64, CORNER[i % CORNER.length](), { s: 0.62, r: 8, pop: 0.2, motions: [wiggle(5, 2.6 + i * 0.3, i * 0.4)] })}
    ${put(PW - 40, 160, dot(INKS[(i + 2) % INKS.length], 7), { motions: [float(-5, 6, 2.4 + i * 0.2)] })}
    <text x="28" y="56" class="d" font-size="18" fill="${C[col][0]}">${String(i + 1).padStart(2, "0")}</text>
    <text x="64" y="55" class="m" font-size="13" letter-spacing="2" fill="${MUTE}">★ ${r.stargazerCount} · ${esc(shortDate(r.pushedAt).toUpperCase())}</text>
    <text x="28" y="100" class="d" font-size="30" fill="${W}" stroke="${K}" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${esc(nm)}</text>
    ${lines.map((l, j) => `<text x="28" y="${136 + j * 22}" class="m" font-size="15" fill="${W}" fill-opacity=".8">${esc(l)}</text>`).join("")}
    ${tagSvg}
    <g><animateTransform attributeName="transform" type="translate" values="0 0;5 -5;0 0" dur="1.6s" begin="${f(i * 0.3)}s" repeatCount="indefinite"/>
      <text x="${PW - 40}" y="216" text-anchor="end" class="d" font-size="28" fill="${C[col][0]}" stroke="${K}" stroke-width="5" paint-order="stroke">↗</text></g>`)}
  </svg>`);
});

// odd number of cards? the last slot becomes a "coming soon" card so the grid stays even
const soon = picked.length % 2 === 1;
if (soon) {
  write("project-coming-soon.svg", `${open(PW, PH, "Coming soon — " + config.projects.comingSoon)}
  <defs>${DEFS}</defs>
  <rect x="5" y="5" width="${PW - 14}" height="${PH - 14}" rx="24" fill="${PANEL}"/>
  <rect x="5" y="5" width="${PW - 14}" height="${PH - 14}" rx="24" fill="none" stroke="${C.yellow[0]}" stroke-width="3" stroke-dasharray="12 10"><animate attributeName="stroke-dashoffset" from="0" to="-44" dur="1.2s" repeatCount="indefinite"/></rect>
  ${put(118, 122, `<path d="M-46 -40Q-46 -58 -28 -58H32Q50 -58 50 -40V18Q50 36 32 36H-4L-26 58L-20 36H-28Q-46 36 -46 18Z" fill="${C.purple[0]}" stroke="${K}" stroke-width="4.5" stroke-linejoin="round"/>
     <text x="2" y="12" text-anchor="middle" class="d" font-size="54" fill="${C.yellow[0]}" stroke="${K}" stroke-width="7" paint-order="stroke">?</text>`, { pop: 0.2, motions: [wiggle(8, 2.2)] })}
  ${put(70, 44, `<g opacity="0">${twinkle(1.8)}${sparkle("yellow")}</g>`, { s: 0.7 })}
  <text x="232" y="104" class="d" font-size="32" fill="${W}" stroke="${K}" stroke-width="6" paint-order="stroke">COMING SOON</text>
  <rect x="232" y="134" width="300" height="16" rx="8" fill="${PANEL2}" stroke="${K}" stroke-width="2.5"/>
  <rect x="232" y="134" width="0" height="16" rx="8" fill="${C.lime[0]}" stroke="${K}" stroke-width="2.5"><animate attributeName="width" values="0;300;300" keyTimes="0;0.8;1" dur="3s" repeatCount="indefinite"/></rect>
  <text x="232" y="186" class="m" font-size="13" letter-spacing="2.5" fill="${C.yellow[0]}">NEXT DROP<tspan>...<animate attributeName="opacity" values="1;0;1" dur="1s" repeatCount="indefinite"/></tspan></text>
  </svg>`);
}

/* --------------------------------------------------------- connect strip */
{
  const GH = "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.105 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12";
  const ICONS = {
    github: (c) => `<path d="${GH}" fill="${c}"/>`,
    repos: (c) => `<path d="M3 4.5A2.5 2.5 0 0 1 5.5 2H20v16H5.5A2.5 2.5 0 0 0 3 20.5zM3 20.5A2.5 2.5 0 0 0 5.5 23H20v-5" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/><path d="M8 7h8M8 11h5" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>`,
    follow: (c) => `<circle cx="9" cy="7.5" r="4.2" fill="${c}"/><path d="M1.5 22c0-4.6 3.4-7.6 7.5-7.6s7.5 3 7.5 7.6z" fill="${c}"/><path d="M19.5 6v8M15.5 10h8" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
  };
  const cols = ["teal", "yellow", "pink"];
  config.connect.forEach((btn, i) => {
    const w = 390, h = 110, col = cols[i % cols.length], [b, l, s] = C[col];
    write(`${btn.file}.svg`, `${open(w, h, `${btn.title} — ${btn.sub}`)}<defs>${DEFS}</defs>
    <rect x="10" y="12" width="${w - 16}" height="${h - 18}" rx="46" fill="${s}" stroke="${K}" stroke-width="4"/>
    <g><animateTransform attributeName="transform" type="translate" values="0 0;3 3;0 0;0 0" keyTimes="0;0.12;0.25;1" dur="3s" begin="${f(i * 0.5)}s" repeatCount="indefinite"/>
      <g filter="url(#toon)"><rect x="3" y="3" width="${w - 16}" height="${h - 18}" rx="46" fill="${b}"/></g>
      <rect x="3" y="3" width="${w - 16}" height="${h - 18}" rx="46" fill="none" stroke="${K}" stroke-width="4"/>
      ${put(52, 49, `<circle r="31" fill="${K}"/><g transform="translate(-21.6 -21.6) scale(1.8)">${ICONS[btn.icon](l)}</g>`, { motions: [wiggle(8, 2 + i * 0.3)] })}
      <text x="104" y="52" class="d" font-size="28" letter-spacing="1" fill="${K}">${esc(btn.title)}</text>
      <text x="106" y="76" class="m" font-size="14" letter-spacing="4" fill="${K}" fill-opacity=".75">${esc(btn.sub)}</text>
      <g><animateTransform attributeName="transform" type="translate" values="0 0;5 -5;0 0" dur="1.6s" begin="${f(i * 0.3)}s" repeatCount="indefinite"/>
        <text x="${w - 46}" y="62" text-anchor="end" class="d" font-size="30" fill="${W}" stroke="${K}" stroke-width="5" paint-order="stroke">↗</text></g></g></svg>`);
  });
}

/* ---------------------------------------------------------------- footer */
// "see you again", in 16 languages, one after another; hebi waves goodbye
{
  const w = 1200, h = 300, N = config.outro.length, per = 1.8, T = f(N * per), win = 1 / N;
  const k = (...xs) => xs.map((x) => (x * win).toFixed(4)).join(";");
  const phrases = config.outro.map(([text, label], i) => {
    const col = INKS[i % INKS.length];
    return `<g opacity="0">
      <animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;${k(0.08, 0.84, 0.98)};1" dur="${T}s" begin="${f(i * per)}s" repeatCount="indefinite"/>
      <animateTransform attributeName="transform" type="translate" values="0 40;0 -10;0 0;0 0;0 -40;0 -40" keyTimes="0;${k(0.1, 0.18, 0.84, 0.98)};1" dur="${T}s" begin="${f(i * per)}s" repeatCount="indefinite"/>
      <text x="606" y="146" text-anchor="middle" class="u" font-size="60" fill="${C[col][2]}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>
      <text x="600" y="140" text-anchor="middle" class="u" font-size="60" fill="${C[col][0]}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>
      <text x="600" y="186" text-anchor="middle" class="m" font-size="15" letter-spacing="4" fill="${C[col][1]}">${esc(label)}</text></g>`;
  }).join("");
  write("footer.svg", `${open(w, h, "Outro: " + config.outro.map((o) => o[0]).join(" · "))}
  <defs>${DEFS}<clipPath id="clip"><rect width="${w}" height="${h}" rx="30"/></clipPath></defs>
  <g clip-path="url(#clip)">
    <rect width="${w}" height="${h}" fill="${BG}"/><rect width="${w}" height="${h}" fill="url(#dots)"/>
    <g filter="url(#boil)">${flecks(w, h, 34, 17, (x0, y0) => x0 > 260 && x0 < 940 && y0 > 70 && y0 < 210)}</g>
    ${put(90, 84, swirl("pink", 50, { seed: 14, w: 15 }), { motions: [spin(16)] })}
    ${put(1110, 216, swirl("lime", 54, { seed: 15, w: 16 }), { motions: [spin(18, true)] })}
    ${put(1090, 66, cup(), { s: 0.6, r: 10, motions: [wiggle(5, 3)] })}
    ${put(180, 236, snake(), { s: 0.7, motions: [float(14, 0, 4.4)] })}
    ${put(980, 120, dot("teal", 9), { motions: [float(4, 6, 2.6)] })}
    ${put(260, 150, dot("orange", 7), { motions: [float(-4, 5, 3)] })}
    ${[[330, 60, "yellow"], [880, 236, "yellow"], [960, 40, "lime"]].map(([sx, sy, col], i) => put(sx, sy, `<g opacity="0">${twinkle(2.2, i * 0.7)}${sparkle(col)}</g>`, { s: 0.6 })).join("")}
    <text x="600" y="54" text-anchor="middle" class="m" font-size="14" letter-spacing="8" fill="${MUTE}">✦ BYE-BYE ✦</text>
    ${phrases}
  </g>
  <rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="29" fill="none" stroke="${PANEL2}" stroke-width="3"/></svg>`);
}

/* ------------------------------------------------------- README projects */
const readmePath = new URL("README.md", root);
const readme = readFileSync(readmePath, "utf8");
const cards = [
  ...picked.map((r) => `<a href="https://github.com/${USER}/${r.name}"><img src="./generated/project-${r.name}.svg" width="49%" alt="${esc(r.name)}"/></a>`),
  ...(soon ? [`<a href="https://github.com/${USER}?tab=repositories"><img src="./generated/project-coming-soon.svg" width="49%" alt="Coming soon"/></a>`] : []),
];
const grid = [];
for (let i = 0; i < cards.length; i += 2) grid.push(cards.slice(i, i + 2).join("\n"));
writeFileSync(readmePath, readme.replace(/<!-- PROJECTS:START -->[\s\S]*<!-- PROJECTS:END -->/, `<!-- PROJECTS:START -->\n${grid.join("\n<br/>\n")}\n<!-- PROJECTS:END -->`));

console.log(`built doodle profile · ${picked.length} projects${soon ? " + coming soon" : ""} · ${fmt(allTime)} contributions · streak ${streaks.current}/${streaks.longest} · photo ${dp ? "embedded" : "missing"}`);
