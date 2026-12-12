// DOODLE: builds every SVG in generated/ from live GitHub data, drawn like a packed cartoon doodle wall.
// Shaded bands that roll up into curls, gadgets, stars, leaves and bubbles, all in thick ink, nearly all moving.
// Nothing has a box or a background of its own, so every card melts into GitHub's dark page.
// Runs in .github/workflows/build.yml. Locally: GITHUB_TOKEN=$(gh auth token) node scripts/build.mjs
// Offline preview from a saved data snapshot: PROFILE_FIXTURE=path/to/data.json node scripts/build.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from "node:fs";

const root = new URL("../", import.meta.url);
const config = JSON.parse(readFileSync(new URL("profile.config.json", root)));
const icons = JSON.parse(readFileSync(new URL("assets/icons/icons.json", root)));
const OUT = new URL("generated/", root);
const TOKEN = process.env.GITHUB_TOKEN;
const FIXTURE = process.env.PROFILE_FIXTURE;
if (!TOKEN && !FIXTURE) throw new Error("GITHUB_TOKEN is required (or PROFILE_FIXTURE for an offline preview)");
const USER = config.user;

/* ---------------------------------------------------------------- design */

// GitHub's own dark page colour. The few pockets that sit behind text are painted with it,
// so on GitHub nothing ever shows an edge or a box.
const GH = "#0D1117";
const K = "#07060A", W = "#FFFFFF", MUTE = "#9AA4B2", LINE = "#2A2F3A";
// the inks of the reference boards: deep plum, teal, magenta, olive, burnt orange, mustard, periwinkle,
// with paper cream and leaf brown. Each is [body, shine, shadow].
const C = {
  purple: ["#7B4FA8", "#B58BE0", "#472670"],
  teal: ["#2BA39E", "#86DED6", "#14615F"],
  magenta: ["#C9356F", "#F282AD", "#7C1744"],
  olive: ["#8CAB2C", "#C9DE6E", "#4F6416"],
  orange: ["#E27A22", "#F8B862", "#97450C"],
  gold: ["#E9B23B", "#F9E092", "#A57616"],
  lavender: ["#7F7BD2", "#BCB9F2", "#4A4796"],
  cream: ["#EADFC4", "#FFF8E8", "#AF9B70"],
  grey: ["#BFC3CE", "#F0F2F6", "#7D8292"],
  brown: ["#B0763C", "#E2AE72", "#6E4320"],
};
C.lime = C.olive; C.pink = C.magenta; C.yellow = C.gold;
const INKS = ["purple", "teal", "magenta", "olive", "orange", "lavender"];
const WALL_INKS = ["purple", "purple", "teal", "teal", "magenta", "olive", "orange", "lavender", "gold", "purple", "teal"];
const HEAT = ["#161B22", "#3A2758", "#5B3A8A", "#8C5CC6", "#C9A6F2"];

const fontCache = {};
const font = (family, weight, file) => {
  fontCache[file] ??= readFileSync(new URL(`fonts/${file}.woff2`, root)).toString("base64");
  return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${fontCache[file]}) format('woff2');}`;
};
const STYLE = () => `<style>${font("DM Mono", 500, "dmmono-500")}${font("DM Sans", 700, "dmsans-700")}
  .d{font-family:'Arial Black','Archivo Black','DM Sans',Impact,sans-serif;font-weight:900}
  .m{font-family:'DM Mono','JetBrains Mono',Consolas,monospace;font-weight:500}
  .s{font-family:'DM Sans','Segoe UI',sans-serif;font-weight:700}
  .o{stroke:${K};stroke-linejoin:round;paint-order:stroke}
  .u{font-family:'Arial Black','Nirmala UI','Noto Sans','Noto Sans Devanagari','Noto Sans Malayalam','Noto Sans Tamil','Noto Sans Kannada','Noto Sans Telugu','Noto Sans Bengali','Yu Gothic UI','Hiragino Sans','Malgun Gothic','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;font-weight:900}
</style>`;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// fonts are embedded only in the files whose text uses them, which keeps the doodle walls light
const write = (name, svg) => {
  if (!/class="[^"]*\bm\b/.test(svg)) svg = svg.replace(/@font-face\{font-family:'DM Mono'[^}]*\}/, "");
  if (!/class="[^"]*\b[sd]\b/.test(svg)) svg = svg.replace(/@font-face\{font-family:'DM Sans'[^}]*\}/, "");
  writeFileSync(new URL(name, OUT), svg.replace(/\n\s+/g, "\n"));
};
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
// soft: blurs a pocket of page colour so text sits in calm space without a visible edge
const DEFS = `<filter id="toon" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feOffset in="SourceAlpha" dx="-6" dy="-6" result="a"/><feComposite in="SourceAlpha" in2="a" operator="out" result="rs"/>
    <feFlood flood-color="#14061F" flood-opacity=".45"/><feComposite in2="rs" operator="in" result="sh"/>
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
  <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
  <filter id="fade" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="16"/></filter>`;

// a soft-edged window: everything inside it fades out toward the edges, so a wall of doodles
// dissolves into the page instead of stopping at a hard line
const fadeMask = (id, w, h, inset = 26, sides = "all") => {
  const x = sides === "y" ? -60 : inset, y = sides === "x" ? -60 : inset;
  return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-80" y="-80" width="${w + 160}" height="${h + 160}">
    <rect x="${x}" y="${y}" width="${w - 2 * x}" height="${h - 2 * y}" rx="40" fill="#fff" filter="url(#fade)"/></mask>`;
};
// A liquid window: wobbly sides and a bottom edge that hangs in drips, each drip slowly stretching and
// shrinking, with now and then a drop falling off. With goo on, the drips melt into the edge like paint.
const tongue = (x, top, L, wd) => {
  const a = wd * 0.55;
  return `M${f(x - wd)} ${f(top)}L${f(x - a)} ${f(top + L - a)}A${f(a)} ${f(a)} 0 0 0 ${f(x + a)} ${f(top + L - a)}L${f(x + wd)} ${f(top)}Z`;
};
function liquidMask(id, w, h, { inset = 20, seed = 7, drips = 10, len = 70, goo = true } = {}) {
  const R = rng(seed), bot = h - inset - len, j = (n) => (R() - 0.5) * n, pts = [];
  const nx = Math.max(4, Math.round(w / 120)), ny = Math.max(2, Math.round((bot - inset) / 120));
  for (let i = 0; i <= nx; i++) pts.push([inset + (i / nx) * (w - 2 * inset), inset + j(14)]);
  for (let i = 1; i < ny; i++) pts.push([w - inset + j(14), inset + (i / ny) * (bot - inset)]);
  for (let i = nx; i >= 0; i--) pts.push([inset + (i / nx) * (w - 2 * inset), bot + j(12)]);
  for (let i = ny - 1; i > 0; i--) pts.push([inset + j(14), inset + (i / ny) * (bot - inset)]);
  let dd = "";
  for (let i = 0; i < drips; i++) {
    const x = inset + 50 + ((i + 0.2 + R() * 0.6) / drips) * (w - 2 * inset - 100), wd = 9 + R() * 13, L1 = len * (0.35 + R() * 0.4), L2 = Math.min(len + inset * 0.6, L1 * (1.35 + R() * 0.4)), dur = 3.5 + R() * 4;
    dd += `<path d="${tongue(x, bot - 24, L1 + 24, wd)}"><animate attributeName="d" values="${tongue(x, bot - 24, L1 + 24, wd)};${tongue(x, bot - 24, L2 + 24, wd)};${tongue(x, bot - 24, L1 + 24, wd)}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${f(dur)}s" begin="${f(-R() * dur)}s" repeatCount="indefinite"/></path>`;
    if (i % 3 === 1) dd += `<circle cx="${f(x)}" cy="${f(bot + L2)}" r="${f(wd * 0.5)}" opacity="0"><animate attributeName="cy" values="${f(bot + L2)};${f(h + 10)}" dur="${f(dur)}s" begin="${f(R() * dur)}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.8;1" dur="${f(dur)}s" begin="${f(R() * dur)}s" repeatCount="indefinite"/></circle>`;
  }
  const g = goo ? `<filter id="${id}g" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="7"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -10"/></filter>` : "";
  return `${g}<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><g fill="#fff"${goo ? ` filter="url(#${id}g)"` : ""}><path d="${spline(pts, true)}"/>${dd}</g></mask>`;
}
// a drip of paint hanging from a point, drawn in the ink style; it stretches and shrinks
function drip(L, wd, col, dur = 4, delay = 0) {
  const [b, l, s] = C[col], d1 = tongue(0, -6, L, wd), d2 = tongue(0, -6, L * 1.45, wd);
  const an = `<animate attributeName="d" values="${d1};${d2};${d1}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
  return `<path d="${d1}" fill="${b}" stroke="${K}" stroke-width="4.5" stroke-linejoin="round">${an}</path><path d="M${f(-wd * 0.35)} 2V${f(L * 0.55)}" stroke="${l}" stroke-width="3" stroke-linecap="round"/>`;
}
// the wall's lower edge as a band of wet paint, with drips hanging off it (it sits on the liquid mask's edge)
function paintEdge(w, y, col, { seed = 3, wd = 20, drips = 9, len = 40 } = {}) {
  const R = rng(seed), cols = [col, col, "purple", "teal", "magenta", "gold"];
  let dd = "";
  for (let i = 0; i < drips; i++) {
    const x = 40 + ((i + 0.15 + R() * 0.7) / drips) * (w - 80);
    dd += `<g transform="translate(${f(x)} ${f(y + wd * 0.2)})">${drip(len * (0.4 + R() * 0.6), wd * (0.45 + R() * 0.3), cols[Math.floor(R() * cols.length)], 3.2 + R() * 3, R() * 4)}</g>`;
  }
  return `${dd}${put(w / 2, y, tubes([waveD(w + 60, wd * 0.22, w / 260, R() * 6)], col, wd, { flow: 9 }))}`;
}
// a pocket of page colour, blurred at the edges, for text to sit in
const pocket = (cx, cy, rx, ry, op = 0.92) => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${GH}" opacity="${op}" filter="url(#soft)"/>`;

/* ------------------------------------------------------------- motion kit */

const ease = "0.45 0 0.55 1";
const loop = (n) => Array(n).fill(ease).join(";");
// every loop below is written for a group whose content is drawn around (0, 0)
const wiggle = (deg, dur, delay = 0) => `<animateTransform attributeName="transform" type="rotate" values="${-deg};${deg};${-deg}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const float = (dx, dy, dur, delay = 0) => `<animateTransform attributeName="transform" type="translate" values="0 0;${f(dx)} ${f(dy)};0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const spin = (dur, rev = false) => `<animateTransform attributeName="transform" type="rotate" from="0" to="${rev ? -360 : 360}" dur="${f(dur)}s" repeatCount="indefinite"/>`;
const pulse = (a, b, dur, delay = 0) => `<animateTransform attributeName="transform" type="scale" values="${a};${b};${a}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const beat = (dur, delay = 0) => `<animateTransform attributeName="transform" type="scale" values="1;1.18;1;1.12;1;1" keyTimes="0;0.12;0.24;0.36;0.5;1" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
const twinkle = (dur, delay = 0) => `<animate attributeName="opacity" values="0;1;0" dur="${f(dur)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>`;
// pops in once (from nothing, overshoots, settles) and then stays
const popIn = (delay) => `<animateTransform attributeName="transform" type="scale" values="0;1.18;0.94;1" keyTimes="0;0.55;0.8;1" dur="0.7s" begin="${f(delay)}s" fill="freeze" calcMode="spline" keySplines="0.2 0.8 0.3 1;${ease};${ease}"/>`;

// put a doodle (drawn around 0,0) at x,y; each motion gets its own group so they stack
function put(x, y, body, { s = 1, r = 0, motions = [], pop = null } = {}) {
  let inner = body;
  for (const m of motions) inner = `<g>${m}${inner}</g>`;
  if (pop !== null) inner = `<g transform="scale(0)">${popIn(pop)}${inner}</g>`;
  return `<g transform="translate(${f(x)} ${f(y)})${r ? ` rotate(${f(r)})` : ""}${s !== 1 ? ` scale(${f(s * 100) / 100})` : ""}">${inner}</g>`;
}

/* ------------------------------------------------------------ doodle kit */

// filled shapes get toon shading, then the same outlines are inked on top
const ink = (sw = 4.5) => `fill="none" stroke="${K}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"`;
function toon(shapes, sw = 4.5) {
  const fill = shapes.map(([d, c]) => d.startsWith("<") ? d.replace("/>", ` fill="${c}"/>`) : `<path d="${d}" fill="${c}"/>`).join("");
  const line = shapes.map(([d]) => d.startsWith("<") ? d : `<path d="${d}"/>`).join("");
  return `<g filter="url(#toon)">${fill}</g><g ${ink(sw)}>${line}</g>`;
}

// The band every swirl on the reference boards is made of: an ink outline, a dark underside, the body,
// and a broken streak of shine. With flow set, the shine slides along the band, so the wall looks liquid.
let uid = 0;
function tubes(ds, col, w = 14, { flow = 0, delay = 0 } = {}) {
  const [b, l, s] = C[col], o = f(w * 0.13), ids = ds.map((d) => ["t" + (uid++).toString(36), d]);
  const U = (a, inner = "") => ids.map(([id]) => `<use href="#${id}" ${a}>${inner}</use>`).join("");
  const per = w * 7.6, dash = `${f(w * 2.6)} ${f(w * 1.4)} ${f(w * 0.6)} ${f(w * 3)}`;
  const run = flow ? `<animate attributeName="stroke-dashoffset" from="0" to="${f(-per)}" dur="${f(flow)}s" begin="${f(-delay)}s" repeatCount="indefinite"/>` : "";
  return `<defs>${ids.map(([id, d]) => `<path id="${id}" d="${d}"/>`).join("")}</defs><g fill="none" stroke-linecap="round" stroke-linejoin="round">${U(`stroke="${K}" stroke-width="${f(w + 7)}"`)}${U(`stroke="${s}" stroke-width="${w}"`)}
    <g transform="translate(${-o} ${-o})">${U(`stroke="${b}" stroke-width="${f(w * 0.64)}"`)}</g>
    <g transform="translate(${f(-2 * o)} ${f(-2 * o)})" stroke="${l}" stroke-width="${f(Math.max(1.6, w * 0.15))}" stroke-dasharray="${dash}">${U("", run)}</g></g>`;
}

// a band that sweeps in and rolls up into a tight curl, like a fern frond; drawn around the curl's eye
function curlD(R, { turns = 1.6, dir = 1, a0 = 0, tail = 0.7 } = {}) {
  const k = Math.log(1 / 0.15) / (turns * Math.PI * 2), pts = [];
  const t0 = -tail * Math.PI, t1 = turns * Math.PI * 2, N = Math.max(10, Math.round((t1 - t0) * 1.7));
  for (let i = 0; i <= N; i++) {
    const th = t0 + (i / N) * (t1 - t0), r = R * Math.exp(-k * th), a = a0 + dir * th;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return spline(pts);
}
const curlReach = (R, tail = 0.7, turns = 1.6) => R * Math.exp((Math.log(1 / 0.15) / (turns * Math.PI * 2)) * tail * Math.PI);
// a band that rolls across in waves, drawn around its middle
function waveD(len, amp, waves, phase = 0) {
  const pts = [], N = Math.max(8, Math.round(waves * 8));
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push([(t - 0.5) * len, Math.sin(phase + t * waves * Math.PI * 2) * amp]); }
  return spline(pts);
}
const circleD = (r) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

function laptop() {
  const screen = "M-52 -74L56 -82L63 0L-46 7Z", base = "M-46 7L63 0L98 31L-23 44Z";
  const glass = "M-43 -65L47 -72L53 -8L-38 -2Z";
  const code = [[-34, -56, 46, "olive"], [-30, -46, 30, "magenta"], [-30, -36, 56, "teal"], [-34, -26, 22, "orange"], [-30, -16, 40, "lavender"]]
    .map(([x, y, w, c], i) => `<path d="M${x} ${y}l${w} -3.6" stroke="${C[c][0]}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${w + 2}" stroke-dashoffset="${w + 2}">
      <animate attributeName="stroke-dashoffset" values="${w + 2};0;0;${w + 2}" keyTimes="0;0.25;0.85;1" dur="5s" begin="${f(i * 0.45)}s" repeatCount="indefinite"/></path>`).join("");
  const keys = Array.from({ length: 3 }, (_, r) => `<path d="M${-30 + r * 10} ${15 + r * 7}L${62 + r * 9} ${9 + r * 7}" stroke="${C.grey[2]}" stroke-width="3" stroke-dasharray="6 4"/>`).join("");
  return `${toon([[screen, C.grey[0]], [base, C.grey[0]]])}<path d="${glass}" fill="#1E1830" stroke="${K}" stroke-width="3"/>${code}${keys}
    <path d="M14 33l26 -3l6 5l-26 3Z" fill="${C.grey[2]}"/>`;
}

function cup() {
  const body = "M-28 -30L28 -30L21 46Q0 53 -21 46Z", sleeve = "M-25 -4L25 -4L22 22L-22 22Z";
  const lid = "M-35 -44L35 -44L32 -29L-32 -29Z", top = "M-25 -56L25 -56L30 -44L-30 -44Z";
  const steam = [-12, 2, 16].map((x, i) => `<path d="M${x} -64c-7 -8 7 -14 0 -22s7 -14 0 -22" fill="none" stroke="${C.cream[1]}" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="10 60" opacity=".85">
      <animate attributeName="stroke-dashoffset" values="0;-70" dur="2.4s" begin="${f(-i * 0.8)}s" repeatCount="indefinite"/></path>`).join("");
  return `${steam}${toon([[body, C.brown[0]], [sleeve, C.cream[0]], [lid, C.grey[0]], [top, C.grey[1]]])}
    <path d="M-10 9h20" stroke="${C.magenta[0]}" stroke-width="6" stroke-linecap="round"/>`;
}

function board() {
  const pcb = "M-62 -40H58Q64 -40 64 -34V34Q64 40 58 40H-62Q-68 40 -68 34V-34Q-68 -40 -62 -40Z";
  const pins = (y) => Array.from({ length: 9 }, (_, i) => `<rect x="${-40 + i * 10}" y="${y}" width="6" height="7" fill="${K}"/>`).join("");
  const legs = Array.from({ length: 6 }, (_, i) => `<path d="M${-16 + i * 7} -12v-5M${-16 + i * 7} 12v5" stroke="${C.grey[1]}" stroke-width="2.5"/>`).join("");
  return `${toon([[pcb, C.teal[2]], ["M-82 -24H-58V-4H-82Z", C.grey[0]], ["M-80 6H-62V26H-80Z", K]])}
    ${pins(-34)}${pins(27)}${legs}<rect x="-20" y="-12" width="44" height="24" rx="3" fill="${K}" stroke="${C.grey[2]}" stroke-width="1.5"/>
    ${[[-54, -30], [52, -30], [-54, 30], [52, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${K}" stroke="${C.cream[0]}" stroke-width="2"/>`).join("")}
    <circle cx="44" cy="18" r="5" fill="${C.orange[0]}" stroke="${K}" stroke-width="2"><animate attributeName="fill" values="${C.orange[0]};${C.gold[1]};${C.orange[0]}" dur="0.9s" repeatCount="indefinite"/></circle>
    <circle cx="30" cy="18" r="5" fill="${C.olive[0]}" stroke="${K}" stroke-width="2"><animate attributeName="opacity" values="1;0.2;1" dur="1.7s" repeatCount="indefinite"/></circle>`;
}

function robot() {
  const head = "M-38 -32Q-38 -44 -26 -44H26Q38 -44 38 -32V18Q38 30 26 30H-26Q-38 30 -38 18Z";
  const eye = (x) => `<ellipse cx="${x}" cy="-12" rx="7" ry="8" fill="${C.teal[1]}"><animate attributeName="ry" values="8;8;0.8;8;8" keyTimes="0;0.86;0.9;0.94;1" dur="3.4s" repeatCount="indefinite"/></ellipse>`;
  return `${toon([["M-48 -18H-38V8H-48Z", C.grey[0]], ["M48 -18H38V8H48Z", C.grey[0]], [head, C.lavender[0]]])}
    <path d="M0 -44V-62" ${ink(4)}/><circle cy="-66" r="8" fill="${C.gold[0]}" stroke="${K}" stroke-width="3.5"><animate attributeName="fill" values="${C.gold[0]};${C.orange[0]};${C.gold[0]}" dur="1.2s" repeatCount="indefinite"/></circle>
    <rect x="-28" y="-28" width="56" height="34" rx="10" fill="#1E1830" stroke="${K}" stroke-width="3"/>${eye(-12)}${eye(12)}
    <path d="M-12 16q4 5 8 0t8 0t8 0" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>`;
}

function pencil(col = "teal") {
  return `${toon([["M-60 -12H52V12H-60Z", C[col][0]], ["M52 -12L84 0L52 12Z", C.cream[0]], ["M-80 -12H-60V12H-80Z", C.magenta[1]], ["M-66 -13H-56V13H-66Z", C.grey[0]]])}
    <path d="M-50 -4H44M-50 4H44" stroke="${C[col][2]}" stroke-width="2.5"/><path d="M74 -3.6L84 0L74 3.6Z" fill="${K}"/>`;
}

function headphones(col = "magenta") {
  const cupL = "M-62 -6Q-62 -22 -48 -22H-40V34H-48Q-62 34 -62 18Z", cupR = "M62 -6Q62 -22 48 -22H40V34H48Q62 34 62 18Z";
  return `${tubes(["M-50 -14C-56 -74 56 -74 50 -14"], "grey", 10)}${toon([[cupL, C[col][0]], [cupR, C[col][0]], ["M-40 -16H-30V28H-40Z", K], ["M40 -16H30V28H40Z", K]])}
    <g fill="none" stroke="${C.gold[0]}" stroke-width="3.5" stroke-linecap="round">${[0, 1, 2].map((i) => `<path d="M${74 + i * 9} ${-10 - i * 4}q8 14 0 28" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="1.5s" begin="${f(i * 0.25)}s" repeatCount="indefinite"/></path>`).join("")}</g>`;
}

function keyboard() {
  const deck = "M-86 -30L80 -42Q90 -43 91 -33L95 22Q96 32 86 33L-80 44Q-90 45 -91 35L-95 -18Q-96 -28 -86 -30Z";
  const keys = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) {
    const x = -80 + c * 18 + r * 3, y = -24 + r * 19 - c * 1.3;
    const hot = (r * 9 + c) % 7 === 3, col = hot ? C[["magenta", "olive", "gold", "teal"][(r + c) % 4]][0] : C.cream[0];
    keys.push(`<rect x="${f(x)}" y="${f(y)}" width="14" height="14" rx="3" fill="${col}" stroke="${K}" stroke-width="2.4">${hot ? `<animate attributeName="y" values="${f(y)};${f(y + 2.5)};${f(y)}" dur="0.5s" begin="${f((r + c) * 0.37)}s" repeatCount="indefinite"/>` : ""}</rect>`);
  }
  return `${toon([[deck, C.grey[2]]])}${keys.join("")}`;
}

function glasses() {
  const lens = (x) => `M${x - 30} -16Q${x - 30} -24 ${x - 22} -24H${x + 22}Q${x + 30} -24 ${x + 30} -16V6Q${x + 30} 20 ${x + 16} 20H${x - 16}Q${x - 30} 20 ${x - 30} 6Z`;
  return `<path d="${lens(-36)}" fill="${C.teal[1]}" fill-opacity=".35"/><path d="${lens(36)}" fill="${C.teal[1]}" fill-opacity=".35"/>
    <g ${ink(7)}><path d="${lens(-36)}"/><path d="${lens(36)}"/><path d="M-6 -10Q0 -18 6 -10M-66 -16L-80 -26M66 -16L80 -26"/></g>
    <g fill="none" stroke="${C.grey[0]}" stroke-width="3.5" stroke-linejoin="round"><path d="${lens(-36)}"/><path d="${lens(36)}"/></g>
    <path d="M-52 -12l10 -6M20 -12l10 -6" stroke="${W}" stroke-width="3.5" stroke-linecap="round"/>`;
}

function star(col = "gold", r = 26) {
  const pts = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.5 : r; return `${f(Math.cos(a) * q)} ${f(Math.sin(a) * q)}`; });
  return `${toon([[`M${pts.join("L")}Z`, C[col][0]]], 4)}<path d="M${f(-r * 0.22)} ${f(-r * 0.5)}l${f(r * 0.1)} ${f(r * 0.28)}" stroke="${C[col][1]}" stroke-width="3" stroke-linecap="round"/>`;
}
const heart = (col = "magenta") => `${toon([["M0 22C-30 2 -34 -14 -24 -22C-14 -30 -4 -24 0 -14C4 -24 14 -30 24 -22C34 -14 30 2 0 22Z", C[col][0]]])}
  <path d="M-19 -14q3 -6 10 -4" stroke="${C[col][1]}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
function leaf(col = "brown") {
  const [b, l, s] = C[col];
  const edge = Array.from({ length: 9 }, (_, i) => { const x = -44 + i * 11, y = -Math.sin((i / 8) * Math.PI) * 26 - 2; return `${f(x)} ${f(y)}L${f(x + 6)} ${f(y + 6)}`; }).join("L");
  const body = `M-52 0L${edge}L52 0C24 26 -24 28 -52 0Z`;
  const veins = [-30, -16, -2, 12, 26].map((x) => `M${x} 0l12 -14M${x} 0l12 12`).join("");
  return `${toon([[body, b]], 3.5)}<path d="${veins}" stroke="${s}" stroke-width="2.5" stroke-linecap="round"/><path d="M-62 2H48" ${ink(3.5)}/><path d="M-38 -10q14 -10 30 -12" stroke="${l}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
}
function puffs(col = "teal") {
  const [b, l] = C[col];
  return [[0, 0, 17], [20, -9, 14], [-18, -7, 13], [9, 15, 12], [-10, 15, 11], [26, 10, 9]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${b}" stroke="${K}" stroke-width="3.5"/><circle cx="${f(x - r * 0.35)}" cy="${f(y - r * 0.35)}" r="${f(r * 0.28)}" fill="${l}"/>`).join("");
}
function zigzag(n = 6, col = "cream") {
  const d = "M" + Array.from({ length: n + 1 }, (_, i) => `${-n * 9 + i * 18} ${i % 2 ? 14 : -14}`).join("L");
  return tubes([d], col, 10);
}
function plane() {
  return toon([["M-44 6L46 -30L-8 20Z", C.cream[0]], ["M-8 20L46 -30L4 30Z", C.grey[0]], ["M-8 20L4 30L-2 14Z", C.grey[2]]], 4);
}
function eye() {
  return `<circle r="20" fill="${W}" stroke="${K}" stroke-width="4"/><g>
    <animateTransform attributeName="transform" type="translate" values="0 0;6 -4;6 -4;-6 3;-6 3;0 0" keyTimes="0;0.15;0.45;0.6;0.9;1" dur="4.5s" repeatCount="indefinite"/>
    <circle r="9" fill="${C.teal[0]}"/><circle r="4.5" fill="${K}"/><circle cx="-3" cy="-3" r="1.8" fill="${W}"/></g>`;
}
const dot = (col, r = 9) => `<circle r="${r}" fill="${C[col][0]}" stroke="${K}" stroke-width="3.5"/><circle cx="${f(-r * 0.35)}" cy="${f(-r * 0.35)}" r="${f(r * 0.3)}" fill="${C[col][1]}"/>`;
const ring = (col, r = 9) => `<circle r="${r}" fill="none" stroke="${K}" stroke-width="${f(r * 0.7)}"/><circle r="${r}" fill="none" stroke="${C[col][0]}" stroke-width="${f(r * 0.38)}"/>`;
const tri = (col, s = 1) => `<path d="M0 ${-26 * s}L${24 * s} ${16 * s}L${-24 * s} ${16 * s}Z" fill="${C[col][0]}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/><path d="M0 ${-9 * s}L${9 * s} ${7 * s}L${-9 * s} ${7 * s}Z" fill="${K}"/>`;
const sparkle = (col) => `<path d="M0 -16C2 -4 4 -2 16 0C4 2 2 4 0 16C-2 4 -4 2 -16 0C-4 -2 -2 -4 0 -16Z" fill="${C[col][0]}" stroke="${K}" stroke-width="2"/>`;
const braces = () => `<text text-anchor="middle" y="20" class="d" font-size="58" fill="${C.teal[0]}" stroke="${K}" stroke-width="9" stroke-linejoin="round" paint-order="stroke">{ }</text>`;
function chip(col = "orange") {
  const legs = [-12, 0, 12].map((p) => `M${p} -22v-8M${p} 22v8M-22 ${p}h-8M22 ${p}h8`).join("");
  return `<path d="${legs}" ${ink(5)}/><path d="${legs}" stroke="${C.grey[1]}" stroke-width="2"/>${toon([["M-22 -22H22V22H-22Z", C[col][0]]])}<rect x="-10" y="-10" width="20" height="20" rx="3" fill="${K}"/>`;
}

// the little snake that winds through the doodles, swaying, with a flicking tongue
function snake(len = 1) {
  const A = `M-90 26C-60 -18 -24 62 8 22S60 -26 86 4`, B = `M-90 22C-58 46 -26 -14 8 18S62 46 86 6`;
  const sway = `<animate attributeName="d" values="${A};${B};${A}" dur="2.6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="${loop(2)}"/>`;
  return `<g transform="scale(${len} 1)">
    <path d="${A}" fill="none" stroke="${K}" stroke-width="31" stroke-linecap="round">${sway}</path>
    <path d="${A}" fill="none" stroke="${C.olive[2]}" stroke-width="22" stroke-linecap="round">${sway}</path>
    <path d="${A}" transform="translate(-1 -2.5)" fill="none" stroke="${C.olive[0]}" stroke-width="15" stroke-linecap="round">${sway}</path>
    <path d="${A}" fill="none" stroke="${C.purple[0]}" stroke-width="9" stroke-dasharray="7 16" stroke-linecap="round">${sway}</path></g>
    <g transform="translate(${f(86 * len + 10)} 2)"><g><animateTransform attributeName="transform" type="translate" values="0 0;0 2;0 0" dur="2.6s" repeatCount="indefinite"/>
      <path d="M18 2l14 0M32 2l7 -5M32 2l7 5" fill="none" stroke="${C.magenta[0]}" stroke-width="3" stroke-linecap="round">
        <animateTransform attributeName="transform" type="scale" values="0 1;1 1;1 1;0 1;0 1" keyTimes="0;0.08;0.2;0.28;1" dur="2.2s" repeatCount="indefinite"/></path>
      ${snakeHead()}</g></g>`;
}
function snakeHead() {
  return `<ellipse rx="23" ry="17" fill="${C.olive[0]}" stroke="${K}" stroke-width="4.5"/><ellipse cx="-4" cy="-5" rx="13" ry="6" fill="${C.olive[1]}" opacity=".7"/>
    <circle cx="5" cy="-7" r="6.5" fill="${W}" stroke="${K}" stroke-width="2.5"/><circle cx="7" cy="-7" r="3" fill="${K}"/><circle cx="13" cy="4" r="1.8" fill="${K}"/>`;
}

// a ribbon banner like the DESIGN one on the reference boards: a waving band, folded tails behind it
function ribbon(text, col, { w = 260, h = 46, size = 26 } = {}) {
  const [b, l, s] = C[col], hw = w / 2, hh = h / 2;
  const band = (k) => `M${-hw} ${-hh}Q0 ${-hh - k} ${hw} ${-hh}L${hw} ${hh}Q0 ${hh - k} ${-hw} ${hh}Z`;
  const tail = (side) => {
    const x = side * hw, o = side * 44;
    return `<path d="M${x - side * 14} ${-hh + 12}L${x + o} ${-hh + 12}L${x + o - side * 16} ${f(hh / 2 + 7)}L${x + o} ${hh + 14}L${x - side * 14} ${hh + 14}Z" fill="${s}" stroke="${K}" stroke-width="4.5" stroke-linejoin="round"/>
      <path d="M${x} ${hh}L${x - side * 14} ${hh + 14}L${x - side * 14} ${hh}Z" fill="${K}"/>`;
  };
  return `${tail(-1)}${tail(1)}<path d="${band(10)}" fill="${b}" stroke="${K}" stroke-width="5" stroke-linejoin="round">
      <animate attributeName="d" values="${band(10)};${band(-6)};${band(10)}" dur="3s" repeatCount="indefinite" calcMode="spline" keyTimes="0;0.5;1" keySplines="${loop(2)}"/></path>
    <path d="M${-hw + 14} ${-hh + 8}H${hw - 14}" stroke="${l}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${f(w * 0.3)} 14 8 14"/>
    <path d="M${-hw + 10} ${hh - 6}H${hw - 10}" stroke="${s}" stroke-width="4" stroke-linecap="round" opacity=".7"/>
    <text y="${f(size * 0.36)}" text-anchor="middle" class="d" font-size="${size}" letter-spacing="3" fill="${K}">${esc(text)}</text>`;
}

/* --------------------------------------------------------- the doodle wall */
// Packs an area the way the reference boards are packed: long bands rolling across underneath,
// curls thrown in until no more fit, then small bits (dots, rings, stars, bubbles) stuffed into the gaps.
// `keep(x, y, r)` keeps a spot clear (for the photo, the name, a ribbon); `taken` lists [x, y, r] already used.
function wall(w, h, { seed = 1, scale = 1, keep = () => false, taken = [], waves = 1, curls = 1, bits = 1, edge = 30, life = 0, lifeScale = 0.45, slack = 0.9 } = {}) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)];
  const placed = taken.map(([x, y, r]) => ({ x, y, r }));
  const fits = (x, y, r, slack) => placed.every((p) => Math.hypot(p.x - x, p.y - y) > (p.r + r) * slack);
  let back = "", mid = "", front = "";

  const nWaves = Math.round(((w * h) / 70000) * waves);
  for (let i = 0; i < nWaves; i++) {
    const x = R() * w, y = R() * h, len = (300 + R() * 420) * scale, amp = (16 + R() * 26) * scale, wd = (17 + R() * 12) * scale;
    back += put(x, y, tubes([waveD(len, amp, 0.8 + R() * 1.4, R() * 6)], pick(WALL_INKS), wd, { flow: 7 + R() * 7, delay: R() * 8 }),
      { r: R() * 360, motions: [float((R() - 0.5) * 16, (R() - 0.5) * 16, 6 + R() * 5, R() * 5)] });
  }

  // the things from Dev's life go in before the curls, so the curls fill round them
  const nLife = Math.round(((w * h) / 90000) * life);
  for (let t = 0, made = 0; t < nLife * 40 && made < nLife; t++) {
    const [mk, r0, mo] = LIFE[(made + seed * 3) % LIFE.length], s = lifeScale * (0.85 + R() * 0.3) * scale, r = r0 * s;
    const x = r + R() * (w - 2 * r), y = r * 0.8 + R() * (h - 1.6 * r);
    if (keep(x, y, r) || !fits(x, y, r, 1.05)) continue;
    placed.push({ x, y, r }); made++;
    front += put(x, y, mk(), { s, r: (R() - 0.5) * 30, motions: [mo()] });
  }

  const tries = Math.round(((w * h) / 400) * curls);
  for (let t = 0; t < tries; t++) {
    const rad = (15 + Math.pow(R(), 1.3) * 42) * scale, x = -edge + R() * (w + 2 * edge), y = -edge + R() * (h + 2 * edge);
    const reach = curlReach(rad);
    if (keep(x, y, reach) || !fits(x, y, reach, slack)) continue;
    placed.push({ x, y, r: reach });
    const wd = Math.max(7, rad * (0.42 + R() * 0.16)), spinning = R() < 0.35;
    const motion = spinning ? spin(18 + R() * 26, R() < 0.5) : wiggle(10 + R() * 18, 4 + R() * 5, R() * 6);
    mid += put(x, y, tubes([curlD(rad, { turns: 1.3 + R() * 0.8, dir: R() < 0.5 ? 1 : -1, a0: R() * 6.3 })], pick(WALL_INKS), wd, R() < 0.5 ? { flow: 5 + R() * 6, delay: R() * 6 } : {}),
      { motions: [motion] });
  }

  const nBits = Math.round(((w * h) / 2600) * bits);
  for (let t = 0, made = 0; t < nBits * 12 && made < nBits; t++) {
    const x = R() * w, y = R() * h, k = R(), r = (k < 0.5 ? 7 + R() * 6 : 12 + R() * 8) * scale;
    if (keep(x, y, r) || !fits(x, y, r, 0.9)) continue;
    placed.push({ x, y, r }); made++;
    const col = pick(["gold", "magenta", "teal", "olive", "orange", "lavender", "cream", "purple"]);
    let body, motions = [];
    if (k < 0.24) { body = dot(col, f(r)); motions = [float((R() - 0.5) * 8, (R() - 0.5) * 8, 2.4 + R() * 2, R() * 3)]; }
    else if (k < 0.38) { body = put(0, 0, star("gold", 26), { s: r / 24 }); motions = [spin(8 + R() * 8, R() < 0.5)]; }
    else if (k < 0.54) { body = put(0, 0, sparkle(pick(["gold", "cream", "teal"])), { s: r / 14 }); motions = [twinkle(1.8 + R() * 2, R() * 3), spin(6 + R() * 6)]; }
    else if (k < 0.72) { body = put(0, 0, note1(pick(["gold", "teal", "lavender", "magenta", "cream"])), { s: r / 24 }); motions = [float((R() - 0.5) * 10, -10, 2.4 + R() * 1.6, R() * 3)]; }
    else if (k < 0.82) { body = put(0, 0, heart(pick(["magenta", "orange", "lavender"])), { s: r / 28 }); motions = [beat(1.3 + R(), R() * 2)]; }
    else if (k < 0.9) { body = ring(col, f(r * 0.8)); motions = [pulse(0.85, 1.15, 2 + R() * 2, R() * 3)]; }
    else { body = put(0, 0, tri(col), { s: r / 26 }); motions = [wiggle(20, 3 + R() * 2, R() * 3)]; }
    front += put(x, y, body, { r: k >= 0.54 && k < 0.82 ? (R() - 0.5) * 40 : R() * 360, motions });
  }
  return { back, mid, front, placed };
}

/* ------------------------------------------------------------ life doodles */
// Things from Dev's days, work and the rest: music, drawing, the road, the desk, security.
// Same toon fill + thick ink as the rest of the kit, each drawn around (0, 0) and each with its own small motion.

// a single eighth note and a beamed pair, with an inked outline under the coloured stroke
function note1(col = "gold") {
  const [b, l] = C[col];
  return `<path d="M9 -3V-56c4 10 20 14 15 32" fill="none" stroke="${K}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M9 -3V-56c4 10 20 14 15 32" fill="none" stroke="${b}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse rx="12" ry="8.5" transform="rotate(-22)" fill="${b}" stroke="${K}" stroke-width="3.5"/><ellipse cx="-4" cy="-3" rx="4" ry="2.2" transform="rotate(-22)" fill="${l}"/>`;
}
function note2(col = "teal") {
  const [b, l] = C[col], stems = "M9 -3V-58M45 -11V-66";
  return `<path d="${stems}" stroke="${K}" stroke-width="10" stroke-linecap="round"/><path d="M9 -60L45 -68V-54L9 -46Z" fill="${b}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/>
    <path d="${stems}" stroke="${b}" stroke-width="4.5" stroke-linecap="round"/>
    ${[[0, 0], [36, -8]].map(([x, y]) => `<g transform="translate(${x} ${y}) rotate(-22)"><ellipse rx="12" ry="8.5" fill="${b}" stroke="${K}" stroke-width="3.5"/><ellipse cx="-4" cy="-3" rx="4" ry="2.2" fill="${l}"/></g>`).join("")}`;
}

// a violin with its bow sawing across the strings
function violin() {
  const body = "M0 -78C22 -78 36 -70 36 -50C36 -34 24 -30 24 -18C24 -6 42 0 42 26C42 56 22 70 0 70C-22 70 -42 56 -42 26C-42 0 -24 -6 -24 -18C-24 -30 -36 -34 -36 -50C-36 -70 -22 -78 0 -78Z";
  const strings = [-3, -1, 1, 3].map((x) => `M${x} -150L${x * 1.6} 22`).join("");
  return `${toon([[body, C.brown[0]], ["M-7 -158H7V-36H-7Z", "#1E1830"], ["M-8 28H8L5 60H-5Z", K], ["M-16 22H16L11 12H-11Z", C.cream[0]]])}
    <circle cy="-166" r="10" fill="${C.brown[0]}" stroke="${K}" stroke-width="4"/><path d="M0 -166m-5 0a5 5 0 1 1 5 5" fill="none" stroke="${K}" stroke-width="2.5"/>
    <path d="M-7 -150h-10M-7 -138h-10M7 -144h10M7 -132h10" stroke="${K}" stroke-width="6" stroke-linecap="round"/>
    <path d="M-15 -8c-7 8 7 16 0 26M15 -8c7 8 -7 16 0 26" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>
    <path d="${strings}" stroke="${C.grey[1]}" stroke-width="1.4"/>
    <path d="M-28 -66q10 -8 22 -8M-34 8q2 -8 6 -12" fill="none" stroke="${C.brown[1]}" stroke-width="3.5" stroke-linecap="round"/>
    <g transform="translate(0 4) rotate(-24)"><g>
      <animateTransform attributeName="transform" type="translate" values="-38 0;38 0;-38 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="1.6s" repeatCount="indefinite"/>
      <path d="M-112 -6H112" stroke="${K}" stroke-width="9" stroke-linecap="round"/><path d="M-112 -6H112" stroke="${C.brown[2]}" stroke-width="4" stroke-linecap="round"/>
      <path d="M-104 2H108" stroke="${C.cream[1]}" stroke-width="2.4"/><path d="M-112 -10h16v14h-16z" fill="${K}"/></g></g>`;
}

// a backpack with a rolled mat on top
function backpack() {
  const body = "M-44 -50Q-44 -66 -28 -66H28Q44 -66 44 -50V58Q44 70 32 70H-32Q-44 70 -44 58Z";
  const flap = "M-44 -46Q-44 -68 0 -68Q44 -68 44 -46V-12Q0 -2 -44 -12Z", pocketD = "M-30 14H30V52Q30 60 22 60H-22Q-30 60 -30 52Z";
  const mat = "M-52 -96H52Q60 -96 60 -86Q60 -76 52 -76H-52Q-60 -76 -60 -86Q-60 -96 -52 -96Z";
  return `<path d="M-30 -66C-30 -82 30 -82 30 -66" fill="none" stroke="${K}" stroke-width="9" stroke-linecap="round"/>
    ${toon([[mat, C.teal[0]], [body, C.orange[0]], [flap, C.orange[2]], [pocketD, C.olive[0]], ["M-46 -10H-56V44H-46Z", C.brown[0]], ["M46 -10H56V44H46Z", C.brown[0]]])}
    <path d="M-44 -90H44M-44 -82H44" stroke="${C.teal[2]}" stroke-width="2.5"/><circle cx="52" cy="-86" r="4" fill="${C.teal[2]}" stroke="${K}" stroke-width="2"/>
    <path d="M-18 -10V8M18 -10V8" stroke="${K}" stroke-width="6" stroke-linecap="round"/><rect x="-25" y="2" width="14" height="10" rx="2" fill="${C.gold[0]}" stroke="${K}" stroke-width="2.5"/><rect x="11" y="2" width="14" height="10" rx="2" fill="${C.gold[0]}" stroke="${K}" stroke-width="2.5"/>
    <path d="M-20 30H20" stroke="${C.olive[2]}" stroke-width="3" stroke-dasharray="6 5"/><path d="M-32 -40q14 -14 40 -16" fill="none" stroke="${C.orange[1]}" stroke-width="3.5" stroke-linecap="round"/>`;
}

// a spiral sketchbook with a drawing that keeps drawing itself
function sketchbook() {
  const draw = (d, col, w, i, len) => `<path d="${d}" fill="none" stroke="${C[col][0]}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${len}" stroke-dashoffset="${len}">
    <animate attributeName="stroke-dashoffset" values="${len};0;0;${len}" keyTimes="0;0.35;0.85;1" dur="5.5s" begin="${f(i * 0.6)}s" repeatCount="indefinite"/></path>`;
  return `${toon([["M-52 -44H68V64H-52Z", C.purple[0]], ["M-60 -52H60V56H-60Z", C.cream[1]]], 4)}
    ${draw("M-46 34L-20 -6L-2 18L18 -14L46 34", "teal", 4.5, 0, 150)}${draw("M18 -32m-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0", "gold", 4, 1, 70)}${draw("M-48 44H48", "olive", 3.5, 2, 100)}
    ${Array.from({ length: 9 }, (_, i) => `<ellipse cx="${-48 + i * 12}" cy="-52" rx="3.6" ry="8" fill="none" stroke="${C.grey[0]}" stroke-width="2.6"/>`).join("")}`;
}

// a paint palette with a brush dabbing at it
function palette() {
  const body = "M-62 -8C-64 -46 -10 -62 30 -54C68 -46 76 -6 56 12C42 24 22 10 14 26C6 42 24 54 2 60C-40 66 -60 30 -62 -8Z";
  const blobs = [[-38, -16, "magenta"], [-14, -38, "gold"], [16, -40, "teal"], [44, -22, "olive"], [-40, 14, "purple"], [-14, 40, "orange"]];
  return `${toon([[body, C.cream[0]]])}<circle cx="-14" cy="10" r="9" fill="${K}"/>
    ${blobs.map(([x, y, c], i) => `<g transform="translate(${x} ${y})"><g>${pulse(0.9, 1.1, 1.8 + i * 0.25, i * 0.3)}<circle r="10" fill="${C[c][0]}" stroke="${K}" stroke-width="3"/><circle cx="-3" cy="-3" r="3" fill="${C[c][1]}"/></g></g>`).join("")}
    <g transform="translate(30 6) rotate(-38)"><g>${wiggle(7, 1.4)}
      ${toon([["M-4 0H4L5 70H-5Z", C.brown[0]], ["M-6 -12H6V0H-6Z", C.grey[0]], ["M-6 -12C-8 -28 0 -36 0 -40C0 -36 8 -28 6 -12Z", C.teal[0]]], 3)}</g></g>`;
}

// a camera whose flash goes off now and then
function camera() {
  const body = "M-56 -26Q-56 -34 -48 -34H-24L-16 -46H16L24 -34H48Q56 -34 56 -26V34Q56 42 48 42H-48Q-56 42 -56 34Z";
  return `${toon([[body, C.grey[0]], ["M-56 -12H56V0H-56Z", C.brown[0]], ["M30 -42H46V-34H30Z", C.gold[0]], ["M-46 -42H-32V-34H-46Z", C.magenta[0]]])}
    <circle cy="6" r="27" fill="${K}"/><circle cy="6" r="20" fill="${C.teal[2]}" stroke="${C.grey[2]}" stroke-width="3"/><circle cy="6" r="10" fill="${C.lavender[0]}"/><circle cx="-6" cy="0" r="4" fill="${W}"/>
    <g transform="translate(38 -50)" opacity="0"><animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;0.8;0.84;0.92;1" dur="3.6s" repeatCount="indefinite"/>
      <g transform="scale(1.4)">${sparkle("gold")}</g></g>`;
}

// a compass with a needle that swings and settles
function compass() {
  const ticks = Array.from({ length: 8 }, (_, i) => `<path d="M0 -26V${i % 2 ? -21 : -18}" transform="rotate(${i * 45})" stroke="${K}" stroke-width="${i % 2 ? 2 : 3.5}" stroke-linecap="round"/>`).join("");
  return `<circle cy="-46" r="8" fill="none" stroke="${K}" stroke-width="9"/><circle cy="-46" r="8" fill="none" stroke="${C.gold[0]}" stroke-width="4"/>
    ${toon([["<circle r=\"40\"/>", C.gold[0]], ["<circle r=\"31\"/>", C.cream[1]]])}${ticks}
    <g><animateTransform attributeName="transform" type="rotate" values="-40;30;-18;10;-4;0;0;-40" keyTimes="0;0.15;0.3;0.42;0.52;0.6;0.9;1" dur="5s" repeatCount="indefinite"/>
      <path d="M0 -24L7 0H-7Z" fill="${C.magenta[0]}" stroke="${K}" stroke-width="2.5" stroke-linejoin="round"/><path d="M0 24L7 0H-7Z" fill="${C.grey[0]}" stroke="${K}" stroke-width="2.5" stroke-linejoin="round"/></g>
    <circle r="4" fill="${K}"/>`;
}

// mountains with a flag on the peak and the sun bobbing behind
function mountains() {
  return `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -8;0 0" dur="4s" repeatCount="indefinite"/><circle cx="42" cy="-40" r="17" fill="${C.gold[0]}" stroke="${K}" stroke-width="4"/><circle cx="37" cy="-45" r="5" fill="${C.gold[1]}"/></g>
    ${toon([["M-72 40L-10 -46L52 40Z", C.purple[0]], ["M-8 40L36 -14L80 40Z", C.teal[0]], ["M-10 -46L-24 -26L-16 -29L-10 -21L-3 -29L4 -26Z", C.cream[1]], ["M36 -14L27 -2L33 -4L37 1L41 -4L46 -2Z", C.cream[1]]])}
    <path d="M-10 -46V-78" stroke="${K}" stroke-width="4" stroke-linecap="round"/>
    <path d="M-10 -78L14 -72L-10 -64Z" fill="${C.magenta[0]}" stroke="${K}" stroke-width="3" stroke-linejoin="round">
      <animate attributeName="d" values="M-10 -78L14 -72L-10 -64Z;M-10 -78L12 -68L-10 -64Z;M-10 -78L14 -72L-10 -64Z" dur="0.9s" repeatCount="indefinite"/></path>`;
}

// a work briefcase
function briefcase() {
  const body = "M-56 -26Q-56 -32 -50 -32H50Q56 -32 56 -26V34Q56 40 50 40H-50Q-56 40 -56 34Z";
  return `<path d="M-18 -32V-44Q-18 -48 -14 -48H14Q18 -48 18 -44V-32" fill="none" stroke="${K}" stroke-width="10" stroke-linejoin="round"/><path d="M-18 -32V-44Q-18 -48 -14 -48H14Q18 -48 18 -44V-32" fill="none" stroke="${C.brown[2]}" stroke-width="4.5" stroke-linejoin="round"/>
    ${toon([[body, C.brown[0]], ["M-56 -6H56V4H-56Z", C.brown[2]], ["M-9 -10H9V10H-9Z", C.gold[0]]])}
    <path d="M-44 -22q16 -4 40 -4" fill="none" stroke="${C.brown[1]}" stroke-width="3.5" stroke-linecap="round"/>`;
}

// a shield with a padlock (cyber security) whose shackle snaps shut
function shield() {
  const sh = "M0 -58L46 -42V0C46 30 24 50 0 62C-24 50 -46 30 -46 0V-42Z";
  const shackle = "M-11 -4V-16C-11 -30 11 -30 11 -16V-4";
  return `${toon([[sh, C.teal[0]], ["M0 -44L34 -32V0C34 22 18 38 0 48C-18 38 -34 22 -34 0V-32Z", C.teal[2]]])}
    <g><animateTransform attributeName="transform" type="translate" values="0 -8;0 -8;0 0;0 0;0 -8" keyTimes="0;0.4;0.5;0.9;1" dur="3s" repeatCount="indefinite"/>
      <path d="${shackle}" fill="none" stroke="${K}" stroke-width="10" stroke-linecap="round"/><path d="${shackle}" fill="none" stroke="${C.grey[0]}" stroke-width="4.5" stroke-linecap="round"/></g>
    ${toon([["M-18 -6H18V24H-18Z", C.gold[0]]], 4)}<circle cy="5" r="4" fill="${K}"/><path d="M0 6V15" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>`;
}

// the life doodles the walls sprinkle in: [builder, radius at scale 1, motion]
const LIFE = [
  [violin, 90, () => wiggle(5, 3.4)],
  [backpack, 80, () => wiggle(4, 3)],
  [sketchbook, 66, () => float(0, -5, 3.6)],
  [palette, 66, () => wiggle(5, 3.2)],
  [camera, 60, () => float(0, -5, 3.4)],
  [compass, 52, () => float(3, -4, 3.8)],
  [mountains, 72, () => float(0, -4, 4.4)],
  [briefcase, 58, () => wiggle(4, 3.6)],
  [shield, 60, () => float(0, -5, 3.2)],
  [() => note2("teal"), 44, () => float(4, -8, 2.6)],
  [cup, 56, () => wiggle(4, 3.4)],
  [() => headphones("magenta"), 72, () => wiggle(5, 2.8)],
  [laptop, 82, () => wiggle(2.5, 4.2)],
  [plane, 46, () => float(-8, -8, 3.4)],
];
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

// Dev's own "dev" logo (the word, notes and heart), traced from his image once and kept as paths
const LOGO = JSON.parse(readFileSync(new URL("assets/logo.json", root)));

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

/* ---------------------------------------------------------------- output */
// start clean (only once the data is in, so a failed fetch never leaves the folder empty),
// so cards for repos that dropped off the list don't linger
mkdirSync(OUT, { recursive: true });
for (const fl of readdirSync(OUT)) if (fl.endsWith(".svg")) rmSync(new URL(fl, OUT));

const inRect = (x0, y0, x1, y1) => (x, y, r = 0) => x > x0 - r * 0.45 && x < x1 + r * 0.45 && y > y0 - r * 0.45 && y < y1 + r * 0.45;
const roundRectD = (x, y, w, h, r) => `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;

/* ------------------------------------------------------------------ hero */
// The intro is Dev's own logo, exactly as he drew it (the word, the notes and the heart, traced into paths),
// made of clear glass like Apple's: the doodle wall behind shows through it sharp and slightly magnified, with a
// bright rim, a soft lit top and a shine that sweeps across. The notes bob and the heart rocks.
{
  const w = 1200, h = 660, sc = 1.16;
  const [bx, by, bw, bh] = LOGO.box;
  const Tx = f(600 - (bx + bw / 2) * sc), Ty = f(292 - (by + bh / 2) * sc);
  const parts = ["word", "note2", "noteTop", "heart", "noteRight"].map((k) => ({ k, ...LOGO[k] }));
  // one motion per part, in the logo's own pixel space; the same lines move its glass and its window onto the wall
  const motion = (k, cx, cy) => ({
    word: "",
    note2: `<animateTransform attributeName="transform" type="translate" values="0 0;0 -10;0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="2.8s" repeatCount="indefinite" additive="sum"/>
      <animateTransform attributeName="transform" type="rotate" values="-3 ${cx} ${cy};4 ${cx} ${cy};-3 ${cx} ${cy}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="2.8s" repeatCount="indefinite" additive="sum"/>`,
    noteTop: `<animateTransform attributeName="transform" type="translate" values="0 0;-4 -12;0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="3.2s" begin="-1s" repeatCount="indefinite" additive="sum"/>`,
    noteRight: `<animateTransform attributeName="transform" type="translate" values="0 0;5 -11;0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="3s" begin="-0.6s" repeatCount="indefinite" additive="sum"/>`,
    heart: `<animateTransform attributeName="transform" type="rotate" values="-7 ${cx} ${cy};7 ${cx} ${cy};-7 ${cx} ${cy}" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="1.6s" repeatCount="indefinite" additive="sum"/>
      <animateTransform attributeName="transform" type="translate" values="0 0;0 -6;0 0" keyTimes="0;0.5;1" calcMode="spline" keySplines="${loop(2)}" dur="1.6s" repeatCount="indefinite" additive="sum"/>`,
  })[k];
  const tint = { word: W, note2: W, noteTop: W, noteRight: W, heart: C.magenta[1] };
  const clipPaths = parts.map(({ k, d, bbox: [x, y, pw, ph] }) => `<path d="${d}" fill-rule="evenodd">${motion(k, f(x + pw / 2), f(y + ph / 2))}</path>`).join("");
  const glass = parts.map(({ k, d, bbox: [x, y, pw, ph] }, i) => {
    const cx = f(x + pw / 2), cy = f(y + ph / 2);
    return `<g>${motion(k, cx, cy)}
      <clipPath id="g${i}"><path d="${d}" fill-rule="evenodd"/></clipPath>
      <g clip-path="url(#g${i})">
        <rect x="${x - 4}" y="${y - 4}" width="${pw + 8}" height="${ph + 8}" fill="${tint[k]}" opacity="${k === "heart" ? 0.12 : 0.04}"/>
        <rect x="${x - 4}" y="${y - 4}" width="${pw + 8}" height="${ph + 8}" fill="url(#gTop)"/>
        <path d="${d}" fill="none" stroke="${K}" stroke-opacity=".35" stroke-width="12" filter="url(#gIn)" transform="translate(3 4)"/><path d="${d}" fill="none" stroke="${W}" stroke-opacity=".38" stroke-width="10" filter="url(#gIn)" transform="translate(-2 -2)"/>
        ${k === "heart" ? `<path d="${d}" fill="${C.magenta[0]}" opacity="0"><animate attributeName="opacity" values="0;.45;0;.3;0;0" keyTimes="0;0.12;0.24;0.36;0.5;1" dur="1.4s" repeatCount="indefinite"/></path>` : ""}
      </g>
      <path d="${d}" fill="none" stroke="url(#gRim)" stroke-width="4" stroke-linejoin="round"/>
    </g>`;
  }).join("");
  // the sweeping shine, clipped to the whole mark
  const sheen = `<g clip-path="url(#gAll)"><rect x="${bx - 300}" y="${by - 100}" width="120" height="${bh + 200}" fill="url(#gSheen)" transform="rotate(18 ${bx} ${by})">
      <animateTransform attributeName="transform" type="translate" values="0 0;${bw + 600} 0;${bw + 600} 0" keyTimes="0;0.45;1" dur="5.5s" repeatCount="indefinite" additive="sum"/></rect></g>`;
  const logo = `<g transform="translate(${Tx} ${Ty}) scale(${sc})">
    <g opacity=".3" filter="url(#gShadow)" transform="translate(4 12)">${parts.map(({ d }) => `<path d="${d}" fill="#000" fill-rule="evenodd"/>`).join("")}</g>
    <g>${parts.map(({ k, d, bbox: [x, y, pw, ph] }) => `<path d="${d}" fill="none" stroke="${K}" stroke-opacity=".75" stroke-width="13" stroke-linejoin="round">${motion(k, f(x + pw / 2), f(y + ph / 2))}</path>`).join("")}</g>
    <g clip-path="url(#gAll)"><use href="#art" transform="translate(${f(bx + bw / 2)} ${f(by + bh / 2)}) scale(1.07) translate(${f(-(bx + bw / 2))} ${f(-(by + bh / 2))}) scale(${f(1000 / sc) / 1000}) translate(${-Tx} ${-Ty})" filter="url(#frost)"/></g>
    ${glass}${sheen}</g>`;
  const glassDefs = `
    <clipPath id="gAll">${clipPaths}</clipPath>
    <filter id="frost" filterUnits="userSpaceOnUse" x="${f(Tx + (bx - 120) * sc)}" y="${f(Ty + (by - 120) * sc)}" width="${f((bw + 240) * sc)}" height="${f((bh + 240) * sc)}" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="0.7"/><feColorMatrix type="saturate" values="1.2"/>
      <feComponentTransfer><feFuncR type="linear" slope="1.12" intercept=".03"/><feFuncG type="linear" slope="1.12" intercept=".03"/><feFuncB type="linear" slope="1.12" intercept=".05"/></feComponentTransfer></filter>
    <filter id="gIn" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="5"/></filter>
    <filter id="gShadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="10"/></filter>
    <linearGradient id="gTop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${W}" stop-opacity=".2"/><stop offset=".35" stop-color="${W}" stop-opacity="0"/><stop offset="1" stop-color="${W}" stop-opacity="0"/></linearGradient>
    <linearGradient id="gRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${W}"/><stop offset=".4" stop-color="${W}" stop-opacity=".6"/><stop offset=".7" stop-color="${W}" stop-opacity=".45"/><stop offset="1" stop-color="${W}" stop-opacity=".9"/></linearGradient>
    <linearGradient id="gSheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${W}" stop-opacity="0"/><stop offset=".5" stop-color="${W}" stop-opacity=".45"/><stop offset="1" stop-color="${W}" stop-opacity="0"/></linearGradient>`;

  // things from his life round the edges; the wall fills in lightly round them and runs behind the glass
  const objects = [
    [1118, 506, 66, violin(), { s: 0.62, r: 28, motions: [wiggle(4, 3.4)] }],
    [92, 520, 56, backpack(), { s: 0.58, r: -8, motions: [wiggle(4, 3)] }],
    [1110, 92, 56, laptop(), { s: 0.64, r: 6, motions: [wiggle(2.5, 5), float(0, -6, 4.2)] }],
    [250, 96, 44, cup(), { s: 0.62, r: -8, motions: [wiggle(4, 3.6, 1)] }],
    [96, 300, 48, camera(), { s: 0.66, r: -10, motions: [float(0, -5, 3.4)] }],
    [880, 540, 50, sketchbook(), { s: 0.6, r: 6, motions: [float(0, -5, 3.6)] }],
    [300, 530, 46, palette(), { s: 0.6, r: -10, motions: [wiggle(5, 3.2)] }],
    [1110, 300, 44, shield(), { s: 0.62, r: 6, motions: [float(0, -5, 3.2)] }],
    [940, 80, 44, compass(), { s: 0.66, r: 10, motions: [float(3, -4, 3.8)] }],
    [70, 96, 54, mountains(), { s: 0.62, motions: [float(0, -4, 4.4)] }],
    [470, 556, 42, briefcase(), { s: 0.56, r: -6, motions: [wiggle(4, 3.6)] }],
    [720, 560, 40, plane(), { s: 0.7, r: -14, motions: [float(-8, -10, 3.4)] }],
    [420, 70, 44, headphones("magenta"), { s: 0.58, r: -8, motions: [wiggle(5, 2.8)] }],
  ];
  const W1 = wall(w, h - 70, { seed: 41, curls: 0.28, waves: 0.36, bits: 0.36, slack: 1.0, life: 0.5, lifeScale: 0.42, taken: objects.map(([x, y, r]) => [x, y, r]) });
  const pinned = objects.map(([x, y, , body, o]) => put(x, y, body, o)).join("");

  const sparks = [[372, 150, "gold"], [500, 440, "cream"], [1180, 200, "gold"], [960, 470, "teal"], [180, 200, "gold"], [170, 420, "cream"]]
    .map(([sx, sy, col], i) => put(sx, sy, `<g opacity="0">${twinkle(2 + (i % 3) * 0.6, i * 0.5)}${sparkle(col)}</g>`, { s: 0.6 + (i % 3) * 0.2, motions: [spin(6 + i)] })).join("");

  write("hero.svg", `${open(w, h, "dev")}
  <defs>${DEFS}${liquidMask("edge", w, h, { inset: 14, seed: 41, drips: 12, len: 64 })}${glassDefs}</defs>
  <g mask="url(#edge)"><g id="art">
    ${W1.back}${W1.mid}
    ${pocket(600, 300, 330, 210, 0.35)}
    ${pinned}${W1.front}
  </g></g>
  ${paintEdge(w, h - 14 - 64, "purple", { seed: 42, wd: 20, drips: 11, len: 50 })}
  ${logo}${sparks}</svg>`);
}

/* --------------------------------------------------------- section titles */
// a strip of packed doodles with one word on a ribbon in the middle; it doubles as the divider
function band(file, word, col, seed, left, right) {
  const w = 1200, h = 214, cy = 92, rw = word.length * 30 + 110;
  const lx = 600 - rw / 2 - 120, rx = 600 + rw / 2 + 120;
  const W2 = wall(w, h - 40, {
    seed, scale: 0.62, curls: 0.45, waves: 0.35, bits: 0.5, life: 1.6, lifeScale: 0.62, slack: 1.0,
    keep: inRect(600 - rw / 2 - 40, cy - 46, 600 + rw / 2 + 40, cy + 46),
    taken: [[lx, cy, 52], [rx, cy, 52]],
  });
  write(file, `${open(w, h, word)}<defs>${DEFS}${liquidMask("edge", w, h, { inset: 8, seed, drips: 9, len: 40, goo: false })}</defs>
    <g mask="url(#edge)">${W2.back}${W2.mid}${pocket(600, cy, rw / 2 + 100, 74)}
      ${put(lx, cy, left, { s: 0.55, pop: 0.4, motions: [wiggle(8, 2.6)] })}
      ${put(rx, cy, right, { s: 0.55, pop: 0.55, motions: [wiggle(8, 2.9, 1)] })}${W2.front}</g>
    ${paintEdge(w, h - 48, col, { seed, wd: 13, drips: 7, len: 30 })}
    ${put(600, cy, ribbon(word, col, { w: rw, h: 54, size: 32 }), { pop: 0.1, motions: [wiggle(1.5, 3.4)] })}</svg>`);
}
band("t-stack.svg", "STACK", "teal", 51, put(0, 0, shield(), { s: 1.1 }), keyboard());
band("t-projects.svg", "BUILDS", "magenta", 52, laptop(), put(0, 0, sketchbook(), { s: 1.05 }));
band("t-stats.svg", "STATS", "olive", 53, put(0, 0, compass(), { s: 1.25 }), put(0, 0, backpack(), { s: 0.9 }));

/* ----------------------------------------------------------------- stack */
// every tool as a sticker, drifting in three rows; each sticker its own ink, slightly tilted like it was slapped on
{
  const w = 1200, rowH = 76, names = icons.groups.flatMap((g) => g[1]);
  const rowsN = 3, per = Math.ceil(names.length / rowsN);
  let body = "";
  for (let r = 0; r < rowsN; r++) {
    const list = names.slice(r * per, (r + 1) * per);
    let x = 0, chips = "";
    list.forEach((nm, i) => {
      const cw = nm.length * 9.4 + 78, col = INKS[(i * 2 + r) % INKS.length], [b, l, s] = C[col], path = icons.paths[nm];
      const tilt = ((i + r) % 3 - 1) * 2.5;
      chips += `<g transform="translate(${f(x)} 0) rotate(${tilt} ${f(cw / 2)} 24)">
        <rect x="5" y="6" width="${f(cw)}" height="46" rx="23" fill="${s}" stroke="${K}" stroke-width="4"/>
        <rect width="${f(cw)}" height="46" rx="23" fill="${b}" stroke="${K}" stroke-width="4"/>
        <path d="M20 9H${f(cw - 20)}" stroke="${l}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${f(cw * 0.35)} 10 6 10"/>
        <circle cx="25" cy="23" r="15" fill="${K}"/>
        ${path ? `<g transform="translate(16.6 14.6) scale(.7)"><path d="${path}" fill="${l}"/></g>` : `<text x="25" y="29" text-anchor="middle" class="d" font-size="15" fill="${l}">${esc(nm[0])}</text>`}
        <text x="49" y="29.5" class="s" font-size="17" fill="${K}">${esc(nm)}</text></g>`;
      x += cw + 16;
    });
    const L = f(x), dur = f(L / 40), rev = r % 2 === 1;
    body += `<g transform="translate(0 ${24 + r * rowH})"><g>
      <animateTransform attributeName="transform" type="translate" from="${rev ? -L : 0} 0" to="${rev ? 0 : -L} 0" dur="${dur}s" repeatCount="indefinite"/>
      <g id="row${r}">${chips}</g><use href="#row${r}" x="${L}"/><use href="#row${r}" x="${L * 2}"/>
    </g></g>`;
  }
  const h = 24 + rowsN * rowH + 14;
  write("stack.svg", `${open(w, h, "Tech stack: " + names.join(", "))}
  <defs>${DEFS}${fadeMask("edge", w, h, 30, "x")}</defs>
  <g mask="url(#edge)">${body}</g></svg>`);
}

/* ----------------------------------------------------------------- stats */
{
  const w = 1200;
  const tiles = [
    ["ALL-TIME", fmt(allTime), "contributions", "purple"],
    ["PAST YEAR", fmt(lastYearTotal), "contributions", "teal"],
    ["STREAK", fmt(streaks.current), streaks.current === 1 ? "day" : "days", "magenta"],
    ["BEST STREAK", fmt(streaks.longest), streaks.longest === 1 ? "day" : "days", "orange"],
  ];
  const tw = 264, tg = 18, tx0 = (w - (tw * 4 + tg * 3)) / 2;
  const tileSvg = tiles.map(([lab, num, unit, col], i) => {
    const x = tx0 + i * (tw + tg), [b, l, s] = C[col];
    const card = `<rect x="${-tw / 2 + 8}" y="-67" width="${tw}" height="146" rx="26" fill="${s}" stroke="${K}" stroke-width="4.5"/>
      <g filter="url(#toon)"><rect x="${-tw / 2}" y="-75" width="${tw}" height="146" rx="26" fill="${b}"/></g>
      <rect x="${-tw / 2}" y="-75" width="${tw}" height="146" rx="26" fill="none" stroke="${K}" stroke-width="4.5"/>
      <path d="M${-tw / 2 + 22} -64H${tw / 2 - 60}" stroke="${l}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="70 12 8 12"/>
      <text x="${-tw / 2 + 24}" y="-36" class="m" font-size="14" letter-spacing="2.5" fill="${K}">${lab}</text>
      <text x="${-tw / 2 + 22}" y="30" class="d o" font-size="58" stroke-width="8" fill="${W}">${num}</text>
      <text x="${-tw / 2 + 24}" y="56" class="m" font-size="14" fill="${K}">${unit}</text>
      ${put(tw / 2 - 36, -40, tubes([curlD(9, { turns: 1.5, a0: i })], i % 2 ? "gold" : "cream", 5), { motions: [spin(8 + i * 2, i % 2 === 1)] })}`;
    return put(x + tw / 2, 105, card, { r: [-1.5, 1, -1, 1.5][i], pop: 0.1 + i * 0.12, motions: [float(0, -4, 3 + i * 0.4, i * 0.6)] });
  }).join("");

  // the snake eats the year: it slithers column by column through the last 52 weeks,
  // eating every contribution box it passes; the grid grows back each loop
  const P = 15, cell = 12, hx = tx0, hy = 222, hh = 7 * P - (P - cell);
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
  const eater = `<path d="${snakePath}" fill="none" stroke="${K}" ${dash(15, S, 40, S)}>${go(S, -L)}</path>
    <path d="${snakePath}" fill="none" stroke="${C.olive[0]}" ${dash(10, S, 40, S)}>${go(S, -L)}</path>
    <path d="${snakePath}" fill="none" stroke="${K}" ${dash(17, 2, 60, 2)}>${go(2, -L - S + 2)}</path>
    <path d="${snakePath}" fill="none" stroke="${C.magenta[0]}" ${dash(12, 2, 60, 2)}>${go(2, -L - S + 2)}</path>`;
  const legend = `${HEAT.map((c, i) => `<rect x="${hx + i * 16}" y="${hy + hh + 15}" width="12" height="12" rx="3.5" fill="${c}" stroke="${LINE}" stroke-width="1"/>`).join("")}
    ${put(hx + 104, hy + hh + 21, `<g transform="scale(0.18)">${snakeHead()}</g>`)}`;

  const lx = 880, lw = 280;
  const bars = langs.map((l, i) => {
    const y = 246 + i * 34, fw = Math.max(16, (l.pct / langs[0].pct) * lw), col = INKS[i % INKS.length];
    return `<text x="${lx}" y="${y}" class="s o" font-size="15" stroke-width="3" fill="${W}">${esc(l.name)}</text>
      <text x="${lx + lw}" y="${y}" text-anchor="end" class="m o" font-size="14" stroke-width="3" fill="${C[col][1]}">${l.pct.toFixed(1)}%</text>
      <rect x="${lx}" y="${y + 7}" width="${lw}" height="14" rx="7" fill="${HEAT[0]}" stroke="${K}" stroke-width="2.5"/>
      <rect x="${lx}" y="${y + 7}" width="0" height="14" rx="7" fill="${C[col][0]}" stroke="${K}" stroke-width="2.5"><animate attributeName="width" from="0" to="${f(fw)}" dur="1.2s" begin="${f(0.4 + i * 0.15)}s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.16 1 0.3 1"/></rect>`;
  }).join("");

  const chips = [[`★ ${stars}`, "gold"], [`${user.followers.totalCount} followers`, "teal"], [`${repos.length} repos`, "magenta"], [`${activeDays} active days`, "olive"]];
  let chx = hx;
  const chipSvg = chips.map(([c, col]) => {
    const cw = c.length * 9 + 34, s = `<rect x="${chx}" y="${hy + hh + 46}" width="${cw}" height="34" rx="17" fill="${GH}" stroke="${C[col][0]}" stroke-width="3"/><text x="${chx + cw / 2}" y="${hy + hh + 68}" text-anchor="middle" class="m" font-size="14" fill="${W}">${esc(c)}</text>`;
    chx += cw + 10;
    return s;
  }).join("");
  const h = hy + hh + 104;
  write("stats.svg", `${open(w, h, `Stats: ${fmt(allTime)} contributions all-time, ${fmt(lastYearTotal)} in the last year, current streak ${streaks.current} days, longest ${streaks.longest} days. Languages: ${langs.map((l) => l.name).join(", ")}`)}
  <defs>${DEFS}</defs>
    ${tileSvg}
    ${cells}${eater}${legend}${chipSvg}
    ${bars}
    ${put(744, h - 46, tubes([curlD(16, { turns: 1.6 })], "teal", 9, { flow: 5 }), { motions: [spin(12)] })}
    ${put(806, h - 34, dot("magenta", 8), { motions: [float(4, -5, 2.6)] })}
    ${put(840, h - 52, star("gold", 16), { motions: [spin(10, true)] })}</svg>`);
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
const CORNER = [laptop, () => headphones("teal"), () => put(0, 0, robot(), { s: 1.1 }), cup, shield, sketchbook];
const picked = repos.filter((r) => !config.projects.hide.includes(r.name) && !r.isArchived).slice(0, config.projects.max);
// a sticker card on page colour, framed by a shaded band in its ink, with a curl spilling over one corner
const card = (id, col, i, inner) => `<defs>${DEFS}<clipPath id="clip-${id}"><rect x="8" y="8" width="${PW - 26}" height="${PH - 26}" rx="22"/></clipPath></defs>
    <rect x="16" y="18" width="${PW - 26}" height="${PH - 26}" rx="24" fill="${C[col][2]}" stroke="${K}" stroke-width="4"/>
    <rect x="8" y="8" width="${PW - 26}" height="${PH - 26}" rx="22" fill="${GH}"/>
    <g clip-path="url(#clip-${id})">${inner}</g>
    ${tubes([roundRectD(8, 8, PW - 26, PH - 26, 22)], col, 9, { flow: 10, delay: i })}
    ${put(PW - 26, PH - 24, tubes([curlD(15, { turns: 1.5, a0: 2 + i })], INKS[(i + 3) % INKS.length], 8), { motions: [spin(14 + i * 2, i % 2 === 1)] })}`;
picked.forEach((r, i) => {
  const id = "p" + i, o = config.projects.overrides[r.name] ?? {}, col = INKS[i % INKS.length];
  const tagline = o.tagline ?? blurb(r) ?? "Something cooking in the lab.";
  const st = stacks[repos.indexOf(r)];
  const tags = o.tags ?? [...r.repositoryTopics.nodes.map((t) => t.topic.name), ...st.fw].slice(0, 2);
  const lines = wrap(tagline, 40).slice(0, 2);
  if (wrap(tagline, 40).length > 2) lines[1] = lines[1].replace(/\s*\S*$/, "") + "…";
  const nm = r.name.length > 18 ? r.name.slice(0, 17) + "…" : r.name;
  let tx = 32;
  const tagSvg = [...(r.primaryLanguage ? [[r.primaryLanguage.name, true]] : []), ...tags.map((t) => [t, false])].map(([t, lang]) => {
    const cw = t.length * 8.4 + 26, s = `<rect x="${tx}" y="184" width="${cw}" height="30" rx="15" fill="${lang ? C[col][0] : GH}" stroke="${lang ? K : C[col][0]}" stroke-width="2.5"/><text x="${tx + cw / 2}" y="204" text-anchor="middle" class="m" font-size="13" fill="${lang ? K : W}">${esc(t)}</text>`;
    tx += cw + 8;
    return s;
  }).join("");
  write(`project-${r.name}.svg`, `${open(PW, PH, `${r.name}: ${tagline}`)}
  ${card(id, col, i, `
    ${put(PW - 100, 70, CORNER[i % CORNER.length](), { s: 0.6, r: 8, pop: 0.2, motions: [wiggle(5, 2.6 + i * 0.3, i * 0.4)] })}
    ${put(PW - 50, 160, dot(INKS[(i + 2) % INKS.length], 7), { motions: [float(-5, 6, 2.4 + i * 0.2)] })}
    <text x="32" y="58" class="d" font-size="18" fill="${C[col][1]}">${String(i + 1).padStart(2, "0")}</text>
    <text x="68" y="57" class="m" font-size="13" letter-spacing="2" fill="${MUTE}">★ ${r.stargazerCount} · ${esc(shortDate(r.pushedAt).toUpperCase())}</text>
    <text x="32" y="100" class="d o" font-size="30" stroke-width="6" fill="${W}">${esc(nm)}</text>
    ${lines.map((l, j) => `<text x="32" y="${134 + j * 22}" class="m" font-size="15" fill="${W}" fill-opacity=".82">${esc(l)}</text>`).join("")}
    ${tagSvg}
    <g><animateTransform attributeName="transform" type="translate" values="0 0;5 -5;0 0" dur="1.6s" begin="${f(i * 0.3)}s" repeatCount="indefinite"/>
      <text x="${PW - 48}" y="210" text-anchor="end" class="d o" font-size="28" stroke-width="5" fill="${C[col][0]}">↗</text></g>`)}
  </svg>`);
});

// odd number of cards? the last slot becomes a "coming soon" card so the grid stays even
const soon = picked.length % 2 === 1;
if (soon) {
  write("project-coming-soon.svg", `${open(PW, PH, "Coming soon: " + config.projects.comingSoon)}
  ${card("soon", "gold", 7, `
  ${put(118, 122, `<path d="M-46 -40Q-46 -58 -28 -58H32Q50 -58 50 -40V18Q50 36 32 36H-4L-26 58L-20 36H-28Q-46 36 -46 18Z" fill="${C.purple[0]}" stroke="${K}" stroke-width="4.5" stroke-linejoin="round"/>
     <text x="2" y="12" text-anchor="middle" class="d o" font-size="54" stroke-width="7" fill="${C.gold[0]}">?</text>`, { pop: 0.2, motions: [wiggle(8, 2.2)] })}
  ${put(70, 44, `<g opacity="0">${twinkle(1.8)}${sparkle("gold")}</g>`, { s: 0.7 })}
  <text x="232" y="104" class="d o" font-size="32" stroke-width="6" fill="${W}">COMING SOON</text>
  <rect x="232" y="134" width="290" height="16" rx="8" fill="${HEAT[0]}" stroke="${K}" stroke-width="2.5"/>
  <rect x="232" y="134" width="0" height="16" rx="8" fill="${C.olive[0]}" stroke="${K}" stroke-width="2.5"><animate attributeName="width" values="0;290;290" keyTimes="0;0.8;1" dur="3s" repeatCount="indefinite"/></rect>
  <text x="232" y="186" class="m" font-size="13" letter-spacing="2.5" fill="${C.gold[0]}">NEXT DROP<tspan>...<animate attributeName="opacity" values="1;0;1" dur="1s" repeatCount="indefinite"/></tspan></text>`)}
  </svg>`);
}

/* --------------------------------------------------------- connect strip */
{
  const GHI = "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.105 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12";
  const ICONS = {
    github: (c) => `<path d="${GHI}" fill="${c}"/>`,
    repos: (c) => `<path d="M3 4.5A2.5 2.5 0 0 1 5.5 2H20v16H5.5A2.5 2.5 0 0 0 3 20.5zM3 20.5A2.5 2.5 0 0 0 5.5 23H20v-5" fill="none" stroke="${c}" stroke-width="2.4" stroke-linejoin="round"/><path d="M8 7h8M8 11h5" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>`,
    follow: (c) => `<circle cx="9" cy="7.5" r="4.2" fill="${c}"/><path d="M1.5 22c0-4.6 3.4-7.6 7.5-7.6s7.5 3 7.5 7.6z" fill="${c}"/><path d="M19.5 6v8M15.5 10h8" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
  };
  const cols = ["teal", "gold", "magenta"];
  config.connect.forEach((btn, i) => {
    const w = 390, h = 110, col = cols[i % cols.length], [b, l, s] = C[col];
    write(`${btn.file}.svg`, `${open(w, h, `${btn.title}: ${btn.sub}`)}<defs>${DEFS}</defs>
    <rect x="10" y="12" width="${w - 16}" height="${h - 18}" rx="46" fill="${s}" stroke="${K}" stroke-width="4.5"/>
    <g><animateTransform attributeName="transform" type="translate" values="0 0;3 3;0 0;0 0" keyTimes="0;0.12;0.25;1" dur="3s" begin="${f(i * 0.5)}s" repeatCount="indefinite"/>
      <g filter="url(#toon)"><rect x="3" y="3" width="${w - 16}" height="${h - 18}" rx="46" fill="${b}"/></g>
      <rect x="3" y="3" width="${w - 16}" height="${h - 18}" rx="46" fill="none" stroke="${K}" stroke-width="4.5"/>
      <path d="M50 13H${w - 70}" stroke="${l}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="90 12 8 12"/>
      ${put(52, 49, `<circle r="31" fill="${K}"/><g transform="translate(-21.6 -21.6) scale(1.8)">${ICONS[btn.icon](l)}</g>`, { motions: [wiggle(8, 2 + i * 0.3)] })}
      <text x="104" y="52" class="d" font-size="28" letter-spacing="1" fill="${K}">${esc(btn.title)}</text>
      <text x="106" y="76" class="m" font-size="14" letter-spacing="4" fill="${K}" fill-opacity=".75">${esc(btn.sub)}</text>
      <g><animateTransform attributeName="transform" type="translate" values="0 0;5 -5;0 0" dur="1.6s" begin="${f(i * 0.3)}s" repeatCount="indefinite"/>
        <text x="${w - 46}" y="62" text-anchor="end" class="d o" font-size="30" stroke-width="5" fill="${W}">↗</text></g></g></svg>`);
  });
}

/* ---------------------------------------------------------------- footer */
// "see you again", in 16 languages, one after another, in a pocket of calm inside one last doodle wall
{
  const w = 1200, h = 320, cy = 160, N = config.outro.length, per = 1.8, T = f(N * per), win = 1 / N;
  const k = (...xs) => xs.map((x) => (x * win).toFixed(4)).join(";");
  const phrases = config.outro.map(([text, label], i) => {
    const col = INKS[i % INKS.length];
    return `<g opacity="0">
      <animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;${k(0.08, 0.84, 0.98)};1" dur="${T}s" begin="${f(i * per)}s" repeatCount="indefinite"/>
      <animateTransform attributeName="transform" type="translate" values="0 40;0 -10;0 0;0 0;0 -40;0 -40" keyTimes="0;${k(0.1, 0.18, 0.84, 0.98)};1" dur="${T}s" begin="${f(i * per)}s" repeatCount="indefinite"/>
      <text x="607" y="${cy + 7}" text-anchor="middle" class="u" font-size="60" fill="${C[col][2]}" stroke="${K}" stroke-width="10" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>
      <text x="600" y="${cy}" text-anchor="middle" class="u" font-size="60" fill="${C[col][0]}" stroke="${K}" stroke-width="10" stroke-linejoin="round" paint-order="stroke">${esc(text)}</text>
      <text x="600" y="${cy + 46}" text-anchor="middle" class="m" font-size="15" letter-spacing="4" fill="${C[col][1]}">${esc(label)}</text></g>`;
  }).join("");
  const taken = [[1080, 80, 60], [150, 215, 76], [1100, 215, 40], [110, 74, 50]];
  const W3 = wall(w, h - 56, { seed: 61, scale: 0.85, curls: 0.35, waves: 0.4, bits: 0.5, life: 1.2, lifeScale: 0.55, slack: 1.0, keep: inRect(300, cy - 85, 900, cy + 70), taken });
  write("footer.svg", `${open(w, h, "See you again: " + config.outro.map((o) => o[0]).join(" · "))}
  <defs>${DEFS}${liquidMask("edge", w, h, { inset: 12, seed: 61, drips: 11, len: 50 })}</defs>
  <g mask="url(#edge)">${W3.back}${W3.mid}${pocket(600, cy - 10, 400, 110)}
    ${put(1080, 80, violin(), { s: 0.5, r: 30, motions: [wiggle(4, 3.4)] })}
    ${put(150, 215, snake(), { s: 0.6, motions: [float(14, 0, 4.4)] })}
    ${put(1100, 215, heart("magenta"), { s: 1.1, motions: [beat(1.4)] })}
    ${put(110, 74, mountains(), { s: 0.62, motions: [float(0, -4, 4.4)] })}
    ${W3.front}</g>
  ${paintEdge(w, h - 12 - 50, "teal", { seed: 62, wd: 16, drips: 10, len: 38 })}
  ${phrases}</svg>`);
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

console.log(`built doodle profile · ${picked.length} projects${soon ? " + coming soon" : ""} · ${fmt(allTime)} contributions · streak ${streaks.current}/${streaks.longest}`);
