// PIXEL CITY "ROOFTOPS": the shared scene. Colour and time of day come from JOURNEY; the drawing lives here.
// ---------------------------------------------------------------------------------------------------------------
// JOURNEY FORMAT. A journey file is a function body: return { moments, sun, moon, stars, windows, clouds, events }.
// Hexes are "#rrggbb"; p is session progress 0..1; positions are art pixels (128 x 128, y down).
//
// moments: 10 to 14 full ones (sky-only ones extra), in time order; the first has at: 0 and the last at: 1. Every one repaints sky, clouds
//   and city together; each fades in over the one before, from its time (or "from") to its own "at". Fields:
//   at      when this picture is fully there.
//   from    optional: when the SKY picture starts fading in (default: the previous moment's at). City and clouds always
//           use the full span. Use it to hurry through an ugly half-way mix (blue to gold); keep at - from >= 0.03.
//   A moment with no light and no cloud is a SKY-ONLY in-between: it costs one picture and keeps a colour change clean (blue
//           to gold by way of violet and rose, say) while city and clouds fade straight between their own moments.
//   sky     [[row, hex], ...] top to bottom, rows 0..113, blended in OKLab. Rows 34-95 are behind the text: colours
//           there are deepened automatically to about luminance 0.23 (rows 34-66) and 0.19 (rows 71-95), yellow turning
//           amber. Paint them deep yourself; put the brightest colours in rows 0-20 and 98-113. The city hides most of
//           row 100+ (it shows between the far roofs and under the water tank).
//   glow    optional { color, r, a, xy, squash }: soft light in the sky, radius r px (30-54), strength a 0..1, centred on
//           the sun at that moment or on xy: [x, y]. It is held back behind the text by itself, so it lives at the right edge.
//   streak  optional [light hex, dark hex]: long thin clouds, same shapes every time. Leave out for none.
//   cloud   [lightest, light, shade, deepest] for the two big clouds. Their lit side follows the sun (from below when it
//           is low) or, with side: -1, the upper left. cloud[0] also colours glints, [1] and [2] the smoke.
//   light   sun     colour of a white wall in full light (the right faces and ledges).
//           shade   colour of a white wall in shadow. Keep it clearly lighter than the darkest sky, and of another hue
//                   than sun (violet against orange), or the city goes brown.
//           side    1 (default) light from the right, -1 from the left (moonlight, or a morning sun).
//           shadow  0..1. side 1: how far the shadow line has climbed the buildings (0 all lit, 1 all in shade).
//                   side -1: how weak the light from the left is (1 none, 0 full).
//           wash    0..0.5 how strongly walls take the hue of the light over their own colour (default 0.3).
//           near    optional 1..1.3, brightens the near roofs, for night.
//           vivid   optional 1..1.4, stronger colour on every wall.
//           brick   optional 0..1, how much brick and wood stay red (default 0.55 by moonlight, else 0), so night walls are plum, not grey.
//           haze    optional hex the distance fades to (default: the sky near row 84, darker).
//           glass   optional hex for dark panes (default: a deep reflection of the sky at row 34).
//           far     optional [front, lit, dark] hexes painted straight on the far city instead of the derived ones.
// sun:  { r: 6, path: [[p, x, y], ...], looks: [[p, core, body, halo], ...] }. Straight lines between points. It appears at
//       the first p and goes at the last, so start or end it behind something: y >= 103 at x 113-116 is hidden by the roofs. The gap
//       between the green tower and the right tower is x 109-119. Keep x >= 115 while y is 24-76 (clear of the clock).
//       Each look is fully there at its p, fading in from the look before; the first look's p is ignored. halo may be left out.
// moon: { path, tones: [5 hexes light to dark], out: [a, b] }. Radius 8. Fades in over 0.05 at the first p; x 8-12 rises
//       behind the left tower (hidden below about y 60). Keep x <= 11 while y > 25. Always needed: [[0.99, 10, 90], [1, 10, 90]] hides it.
// stars: { when: [a, b], colours: [bright, middle, dim] } five waves fading in from a to b. Leave out for none.
// windows: { when: [a, b], waves: 9, sleep: p, dawn: p, colours: [8 hexes] } lights come on wave by wave from a to b; at
//       sleep a few go dark again (0 = never); dawn: a few lamps are on at the start and go out at p.
//       colours: white-hot, warm yellow, amber, ember, pink, teal, silhouette, screen blue.
// clouds: { drift: [px, px] } how far the big and the small cloud travel to the right in a session (default 24, 16).
// events (all optional): birds: [[a, b, row, 1 or -1], ...] (row 24-32, 1 flies right); pigeons: [[a, b], ...]
//       up to 4 perches; wash: [sock, sheet, towel, shirt] when each is taken in (0 = not there); glints: [p, ...] sun flashes
//       in panes; bulbs: [a, b] lights on the washing line (after the shirt is in); smoke: [[a, b], ...] chimney, one colour
//       per range, so keep ranges short; cat: [[p, pose, x], ...] poses curl, loaf, sit, walk, each also with L (facing
//       left); first p 0; x 75-77; walk goes from its own x to the next pose's x.
// cityColours (44) and skyColours (48) may be set at the top level: palette size of each picture.
//
// Derived, not asked for: face shading, far city, glass, brick wear, shadow lines, props and cat light, building outline.
// COST: base uses 105 pictures of 110. Each extra moment costs about 3 to 5. If over: fewer glints or smoke ranges, waves: 8, fewer cat poses.
// ---------------------------------------------------------------------------------------------------------------
const N = 128, NN = N * N, J = JOURNEY;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t, mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
const pack = (c) => (Math.round(clamp(c[0], 0, 1) * 255) << 16) | (Math.round(clamp(c[1], 0, 1) * 255) << 8) | Math.round(clamp(c[2], 0, 1) * 255);
const hash = (a, b, c) => { let h = (a * 374761393 + b * 668265263 + (c || 0) * 974634777) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const hash2 = (a, b, c) => { let h = Math.imul(a + 101, 0x9e3779b1) ^ Math.imul(b + 57, 0x85ebca6b) ^ Math.imul(c + 13, 0xc2b2ae35); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; // the one dither matrix, anchored to the canvas
// ---------- colour space (OKLab) ----------
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), gam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toLab = (c) => { const r = lin(c[0]), g = lin(c[1]), b = lin(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const labLin = (q) => { const l = (q[0] + 0.3963377774 * q[1] + 0.2158037573 * q[2]) ** 3, m = (q[0] - 0.1055613458 * q[1] - 0.0638541728 * q[2]) ** 3, s = (q[0] - 0.0894841775 * q[1] - 1.291485548 * q[2]) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => clamp(v, 0, 1)); };
const fromLab = (q) => labLin(q).map((v) => clamp(gam(v), 0, 1)), H = (h) => toLab(hex(h));
const lumLab = (q) => { const c = labLin(q); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const luma = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
const d2 = (a, b) => (a[0] - b[0]) ** 2 + 2.2 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// ---------- the moments ----------
const SK = J.moments, M = SK.filter((m) => m.light), at = M.map((m) => m.at), NM = M.length;
const path = (list) => (p) => { let i = 0; while (i < list.length - 2 && p > list[i + 1][0]) i++; const a = list[i], b = list[i + 1], t = clamp((p - a[0]) / (b[0] - a[0]), 0, 1); return [Math.round(mix(a[1], b[1], t)), Math.round(mix(a[2], b[2], t))]; };
const sunAt = path(J.sun.path), moonAt = path(J.moon.path);
const rampAt = (stops, y) => { let j = 0; while (j < stops.length - 2 && y > stops[j + 1][0]) j++; const u = clamp((y - stops[j][0]) / (stops[j + 1][0] - stops[j][0]), 0, 1); return mix3(stops[j][2], stops[j + 1][2], u); };
SK.forEach((m) => { m.stops = m.sky.map(([y, h]) => [y, h, H(h)]); });
const layers = [], seen = new Map(), add = (id, w, h, px, o) => { if (w * h < 2000) { const k = w + ':' + px.join(); if (seen.has(k)) px = seen.get(k); else seen.set(k, px); } layers.push(Object.assign({ id, w, h, px, x: 0, y: 0 }, o)); };

// ---------- SKY ----------
// Text needs a dark enough sky: anything brighter behind it is deepened (same hue and strength of colour), feathered outside.
const away = (x, y, a) => Math.hypot(Math.max(a[0] - x, x - a[2], 0), Math.max(a[1] - y, y - a[3], 0));
const capAt = (x, y) => Math.min(0.232 - 0.02 * clamp((y - 34) / 33, 0, 1) + 0.7 * smooth(away(x, y, [-40, 34, 104, 66]) / 26), 0.197 - 0.012 * clamp((y - 72) / 24, 0, 1) + 0.7 * smooth(away(x, y, [-40, 71, 107, 95]) / 22));
// deepening turns yellow toward amber instead of olive
const deepen = (q, cap) => { if (lumLab(q) <= cap) return q; const warm = clamp((q[2] - 0.02) / 0.05, 0, 1) * 0.2, at2 = (L) => [L, q[1] + (q[0] - L) * warm, q[2]]; let lo = 0, hi = q[0]; for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (lumLab(at2(m)) > cap) hi = m; else lo = m; } return at2(lo); };
// long thin clouds, always the same shapes: [row, from, to, thickness]
const STREAKS = [[30, 84, 127, 1], [28, 96, 127, 2], [7, 66, 118, 1], [5, 84, 127, 2], [26, 0, 22, 2], [28, 0, 30, 1], [40, 117, 127, 1], [48, 112, 127, 1]];
const streakAt = new Uint8Array(NN); for (const [y, a, b, h] of STREAKS) for (let j = 0; j < h; j++) for (let x = a; x <= b; x++) { const e = Math.round(hash(x >> 2, y, 40) * 1.4), u = x - a, v = b - x; if ((a > 0 && u < 4 + e - j * 3 && u % 3 === 2 - j) || (b < 127 && v < 5 && v % 3 === 2 - j)) continue; streakAt[y * N + x + j * N] = j === h - 1 && h > 1 ? 2 : 1; }
const SKYH = 116;
const skyPicture = (m, mi) => { const T = new Array(N * SKYH), g = m.glow, G = g ? H(g.color) : null, [gx, gy] = g ? g.xy || sunAt(m.at) : [0, 0], S = m.streak ? m.streak.map(H) : null;
  for (let y = 0; y < SKYH; y++) { const base = deepen(rampAt(m.stops, y), capAt(64, y)); for (let x = 0; x < N; x++) { let q = base; if (g) { const d = Math.hypot(x - gx, (y - gy) * (g.squash || 1.15)) / g.r; if (d < 1) q = mix3(q, G, Math.min(1, (1 - d) ** 1.3 * g.a * 1.25) * (0.36 + 0.64 * smooth((capAt(x, y) - 0.2) / 0.42))); }
    const s = S && capAt(x, y) > 0.4 && streakAt[y * N + x]; T[y * N + x] = deepen(q, capAt(x, y)); if (s) T[y * N + x] = deepen(mix3(T[y * N + x], S[s - 1], 0.8), capAt(x, y)); } }
  // Math.pow differs in its last bit between versions of Node, and a palette is picked by comparing: round first, so every machine picks the same.
  for (let i = 0; i < T.length; i++) T[i] = T[i].map((v) => Math.round(v * 1e9) / 1e9);
  // palette: farthest-point start, then k-means
  const K = J.skyColours || 48, smp = []; for (let y = 0; y < SKYH; y += 2) for (let x = (y >> 1) % 5; x < N; x += 5) smp.push(T[y * N + x]);
  const cs = [smp[0]], nd = smp.map((q) => d2(q, cs[0])); while (cs.length < K) { let b = 0; nd.forEach((v, i) => { if (v > nd[b]) b = i; }); if (nd[b] < 1e-5) break; cs.push(smp[b]); smp.forEach((q, i) => { nd[i] = Math.min(nd[i], d2(q, smp[b])); }); }
  for (let it = 0; it < 12; it++) { const ac = cs.map(() => [0, 0, 0, 0]); for (const q of smp) { let b = 0, bv = 9; cs.forEach((c, i) => { const v = d2(q, c); if (v < bv) { bv = v; b = i; } }); const a = ac[b]; a[0] += q[0]; a[1] += q[1]; a[2] += q[2]; a[3]++; } ac.forEach((a, i) => { if (a[3]) cs[i] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; }); }
  cs.sort((a, b) => a[0] - b[0]);
  const pairs = []; for (let a = 0; a < cs.length; a++) for (let b = a; b < cs.length; b++) { const d = d2(cs[a], cs[b]); if (d < 0.02) pairs.push([a, b, d]); }
  const memo = new Map(), pick = (q) => { const k = Math.round(q[0] * 400) * 1e6 + Math.round((q[1] + 0.5) * 400) * 1e3 + Math.round((q[2] + 0.5) * 400); let o = memo.get(k); if (o) return o; let bv = 9; for (const [a, b, d] of pairs) { const A = cs[a], B = cs[b]; let t = 0; if (d) t = clamp(((q[0] - A[0]) * (B[0] - A[0]) + 2.2 * ((q[1] - A[1]) * (B[1] - A[1]) + (q[2] - A[2]) * (B[2] - A[2]))) / d, 0, 1); const e = d2(mix3(A, B, t), q) + d * t * (1 - t) * 0.75; if (e < bv) { bv = e; o = [a, b, t]; } } memo.set(k, o); return o; };
  const rgb = cs.map((c) => pack(fromLab(c))), px = new Int32Array(N * SKYH);
  for (let y = 0; y < SKYH; y++) for (let x = 0; x < N; x++) { const [a, b, t] = pick(T[y * N + x]), th = (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16; px[y * N + x] = rgb[t > th ? b : a]; }
  return px; };

// ---------- LIGHT ----------
const MAT = { brick: "#bd5a3e", brick2: "#9a4a4c", stone: "#d6c2a2", conc: "#a6acb6", sand: "#d29a76", teal: "#4fa294", steel: "#525a6c", wood: "#a8623e", tar: "#7d7a88", slate: "#6b7892", trim: "#ece2ce", glass: "#40628c", green: "#5aa05a", red: "#d8504a", yellow: "#efb04e", blue: "#4c8cd2", white: "#f4eee0", ginger: "#ee9440", cream: "#fce4c0", dark: "#383446", clay: "#c8704a", far: "#8a90a4", far2: "#9a96a4" };
const RED = { brick: 1, brick2: 1, wood: 1, clay: 1 }, RGB = {}; for (const k in MAT) RGB[k] = hex(MAT[k]);
const HAZE = { n: 0, m: 0.1, m2: 0.3, f: 0.44, g: 0.72 }, KEEP = { teal: 0.72, green: 0.65, ginger: 0.7, cream: 0.35, red: 0.55, wood: 0.25, clay: 0.3, yellow: 0.3 };
const LT = M.map((m, i) => { const l = m.light, o = { side: l.side === undefined ? 1 : l.side, shadow: l.shadow || 0, wash: l.wash === undefined ? 0.3 : l.wash, near: l.near || 1, vivid: l.vivid || 1, brick: l.brick === undefined ? (l.side < 0 && luma(hex(l.shade)) < 0.4 ? 0.55 : 0) : l.brick, sun: hex(l.sun), shade: hex(l.shade) };
  o.mid = fromLab(rampAt(m.stops, 84)); o.haze = l.haze ? hex(l.haze) : fromLab(mix3(rampAt(m.stops, 84).map((v, j) => (j ? v : v * 0.84)), toLab(o.shade.map((v) => v * 0.62)), 0.14)); const refl = fromLab(rampAt(m.stops, 34)); o.glass = l.glass ? hex(l.glass) : mix3(refl.map((v) => v * 0.62), o.shade.map((v) => v * 0.4), 0.4);
  o.far = l.far ? l.far.map(hex) : null; return o; });
const DETS = [[-3, 0.4], [-2, 0.57], [-1, 0.76], [0, 1], [1, 1.16], [2, 1.34]], detOf = (d) => { let i = 0; while (i < 4 && d > DETS[i + 1][0]) i++; return mix(DETS[i][1], DETS[i + 1][1], d - DETS[i][0]); };
const S_ = { R: 0.96, F: 0.86, L: 0.68, T: 1.06 };
const shade = (c, L, lit) => { // c: { mat, face, det, lay }
  let f = c.face; if (L.side < 0) f = f === "R" ? "L" : f === "L" ? "R" : f; // the light now comes from the left
  const a = c.mat === "glass" ? L.glass.map((v) => v * 1.9) : RGB[c.mat], sh = L.shade.map((v) => v * S_[f]), key = f === "R" ? L.sun.map((v) => v * 1.14) : f === "T" ? L.sun.map((v) => v * 1.1) : f === "F" ? mix3(sh, L.sun, 0.62) : sh, m = mix3(sh, key, lit), d = detOf(c.det);
  let o = [a[0] * m[0] * (d < 1 ? d ** 1.12 : d), a[1] * m[1] * d, a[2] * m[2] * (d < 1 ? d ** 0.84 : d ** 0.75)];
  const l = luma(o), hue = mix3(L.shade, L.sun, f === "L" ? 0 : lit), hl = Math.max(0.02, luma(hue)); o = mix3(o, hue.map((v) => (v / hl) * l), L.wash * (0.55 + 0.45 * lit) * (c.mat === "glass" ? 0.35 : 1));
  if (KEEP[c.mat]) { const q = toLab(o), k = toLab(a), z = KEEP[c.mat] * (c.lay === "n" ? 1 : 0.8), r = clamp(q[0] / k[0], c.mat === "teal" ? 0.72 : 0, 1) * (c.mat === "teal" ? 1.15 : 1); o = fromLab([q[0] * (1 + 0.1 * z), mix(q[1], k[1] * r, z), mix(q[2], k[2] * r, z)]); }
  if (L.brick && RED[c.mat]) { const q = toLab(o), k = toLab(a), r = q[0] / k[0]; o = fromLab([q[0], mix(q[1], k[1] * r * 1.1, L.brick), mix(q[2], k[2] * r * 0.55, L.brick)]); }
  if (L.vivid !== 1) { const q = toLab(o); o = fromLab([q[0], q[1] * L.vivid, q[2] * L.vivid]); }
  if (c.mat === "glass") { const q = toLab(o), h = Math.hypot(q[1], q[2]); if (h > 0.13) o = fromLab([q[0], q[1] * 0.13 / h, q[2] * 0.13 / h]); } // no neon panes
  if (c.lay === "n") o = o.map((v) => v * L.near); if (c.mat === "ginger" || c.mat === "cream") o = o.map((v, j) => v + a[j] * d * [0.5, 0.35, 0.16][j] * (1 - luma(o)));
  if (L.far && (c.lay === "f" || c.lay === "g")) { const [F, Lt, Dk] = L.far; o = f === "R" ? mix3(F, Lt, lit) : f === "L" ? Dk : f === "T" ? mix3(F, Lt, 0.4 + 0.6 * lit) : F; if (c.det < 0) o = mix3(o, Dk, 0.8); return c.lay === "g" ? mix3(o, L.mid, 0.42) : o; }
  o = mix3(o, L.haze, HAZE[c.lay]); if (c.lay !== "g" && c.lay !== "f") return o; const q = deepen(toLab(o), 0.185); return fromLab(c.lay === "f" ? [q[0] * 0.9, q[1], q[2]] : q); };

// ---------- canvas ----------
const classes = [], cmap = new Map(), klass = (mat, face, det, lay) => { const k = mat + face + det + lay; let c = cmap.get(k); if (c === undefined) { c = classes.length; cmap.set(k, c); classes.push({ mat, face, det, lay }); } return c; };
const cls = new Int16Array(NN).fill(-1), bld = new Uint8Array(NN), floor = new Uint8Array(NN), em = new Uint8Array(NN), emId = new Uint16Array(NN), glow = new Uint16Array(NN);
const lamps = [null], blds = [null]; let LAY = "n", BLD = 0;
const lamp = (rank, sleeps) => { lamps.push({ rank: clamp(rank, 0, 1), sleeps: !!sleeps }); return lamps.length - 1; };
const setB = (top, base, slope, first) => { blds.push({ top, base, slope: slope || 0, first: first || 0 }); BLD = blds.length - 1; };
const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;
const px = (x, y, mat, face, det) => { if (!inside(x, y)) return; const k = y * N + x; cls[k] = klass(mat, face, det || 0, LAY); bld[k] = BLD; floor[k] = em[k] = 0; emId[k] = glow[k] = 0; };
const rect = (x, y, w, h, mat, face, det) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px(i, j, mat, face, det); };
const redet = (x, y, d) => { if (!inside(x, y)) return; const k = y * N + x; if (cls[k] < 0) return; const c = classes[cls[k]]; cls[k] = klass(c.mat, c.face, clamp(c.det + d, -3, 2), c.lay); };
const lit = (x, y, id, e) => { if (inside(x, y)) { em[y * N + x] = e; emId[y * N + x] = id; } };
const shine = (x, y, id) => { if (inside(x, y) && !emId[y * N + x]) glow[y * N + x] = id; };
// quiet wear on a plain wall: short dashes gathered in patches, never lone pixels
const wear = (x, y, w, h, mat, amt, seed) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { if (!inside(i, j)) continue; const k = j * N + i; if (cls[k] < 0) continue; const c = classes[cls[k]]; if (c.mat !== mat || c.det !== 0) continue; const patch = hash2(i >> 3, j >> 3, seed), dash = hash2((i + (j & 1) * 2) >> 2, j, seed + 1); if (patch < amt && dash < 0.4) redet(i, j, -0.5); else if (patch > 0.8 && dash > 0.76) redet(i, j, 0.45); } };
// emitted colours: 1 white-hot, 2 warm yellow, 3 amber, 4 ember, 5 pink, 6 teal, 7 dim brown, 8 screen blue
const EM = [0, ...((J.windows && J.windows.colours) || ["#fff2c4", "#ffd173", "#f29a43", "#b9603a", "#ff8a9c", "#7fd0c0", "#5e3640", "#8fb6ec"]).map((h) => pack(hex(h)))];

// ---------- FAR CITY ----------
// kinds of roof: 1 stepped spire, 2 roof box, 3 gable, 4 dome, 5 water tank, 6 twin stacks, 7 steeple, 8 mansard
const farRow = (lay, list, mat, rank0) => { LAY = lay; BLD = 0;
  for (const [x, w, top, kind] of list) { const sr = Math.max(1, Math.round(w * 0.3)), c = x + (w >> 1), tall = (X, Y, W, H2) => { rect(X, Y, W, H2, mat, "F", 0); rect(X + W - Math.max(1, Math.round(W * 0.3)), Y, Math.max(1, Math.round(W * 0.3)), H2, mat, "R", 0); };
    tall(x, top, w, N - top); rect(x, top, w, 1, mat, "T", 0);
    if (kind === 1) { tall(x + 2, top - 3, w - 4, 3); rect(x + 2, top - 3, w - 4, 1, mat, "T", 0); rect(c, top - 7, 1, 4, mat, "F", 0); }
    if (kind === 2) { tall(x + 1, top - 2, 4, 2); }
    if (kind === 3) for (let i = 0; i * 2 < w; i++) { rect(x + i, top - 1 - i, w - 2 * i, 1, mat, "F", -1); rect(x + w - 1 - i - 1, top - 1 - i, 2, 1, mat, "R", 0); }
    if (kind === 4) { [[0, 1], [0, 2], [1, 3], [2, 4]].forEach(([d, u]) => { if (w - 2 * d - 2 > 0) tall(x + 1 + d, top - u, w - 2 - 2 * d, 1); }); rect(c, top - 7, 1, 3, mat, "F", 0); }
    if (kind === 5) { rect(x + 2, top - 1, 1, 1, mat, "F", -1); rect(x + 5, top - 1, 1, 1, mat, "F", -1); tall(x + 2, top - 5, 4, 4); rect(x + 3, top - 6, 2, 1, mat, "T", 0); }
    if (kind === 6) { rect(x + 1, top - 5, 2, 5, mat, "F", 0); px(x + 2, top - 5, mat, "R", 0); rect(x + 5, top - 4, 2, 4, mat, "F", 0); px(x + 6, top - 4, mat, "R", 0); }
    if (kind === 7) { const s = c - 1; for (let i = 0; i < 6; i++) { const q = i > 3 ? 0 : i > 1 ? 1 : 2; rect(s - (q > 1 ? 1 : 0), top - 1 - i, q + 1 + (q > 1 ? 1 : 0), 1, mat, "F", 0); if (q) px(s + q, top - 1 - i, mat, "R", 0); } }
    if (kind === 8) { rect(x + 1, top - 1, w - 2, 1, mat, "F", -1); rect(x + 1, top - 2, w - 2, 1, mat, "F", -1); rect(x + 2, top - 3, w - 4, 1, mat, "T", 0); }
    if (lay === "f") for (let y = top + 2; y < 112; y += 3) for (let i = x + 1; i < x + w - sr - 1; i += 3) { const h = hash(i, y, 5); if (h < 0.7) { rect(i, y, 2, 1, mat, "F", -1); if (h < 0.36) { const id = lamp(rank0 + h * 1.6); lit(i, y, id, h < 0.14 ? 3 : 4); if (h < 0.24) lit(i + 1, y, id, h < 0.14 ? 3 : 4); } } }
  } };
farRow("g", [[26, 9, 89], [34, 7, 95, 7], [40, 8, 93, 5], [47, 8, 96, 3], [54, 7, 91, 1], [61, 9, 96, 4], [70, 8, 94, 6], [78, 8, 96], [85, 8, 92, 2], [106, 7, 88, 8], [112, 9, 92, 2]], "far2", 0);
farRow("f", [[28, 8, 95], [36, 8, 99, 8], [43, 10, 98, 2], [53, 8, 101, 3], [60, 8, 99, 5], [68, 8, 101, 4], [76, 8, 99, 7], [83, 11, 99, 8], [104, 9, 95, 2], [113, 9, 98]], "far", 0.3);

// ---------- MIDDLE CITY ----------
const tone = (h) => (h < 0.16 ? 1 : h < 0.55 ? 2 : h < 0.84 ? 3 : h < 0.92 ? 6 : 8);
// small window: glass, lit sill, dark lintel; at night a room with a blind, a curtain, or a low lamp
const mw = (x, y, w, h, face, id, tn) => { rect(x, y, w, h, "glass", face, -1); rect(x, y, w, 1, "glass", face, -2); if (w > 1) rect(x + w - 1, y + 1, 1, Math.max(1, h - 2), "glass", face, 1); for (let i = 0; i < w; i++) { redet(x + i, y + h, 0.8); redet(x + i, y - 1, -1); }
  if (!id) return; const s = hash(x, y, 3), dim = tn === 2 ? 3 : 4; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let e = tn; if (tn < 6) { if (s < 0.3 && j < h / 2) e = dim; else if (s > 0.62 && s < 0.8 && i === 0 && w > 1) e = dim; else if (s >= 0.8 && j < h - 2) e = 4; } lit(x + i, y + j, id, e); } };
const block = (o) => { const { x, w, top, s, side, mat } = o, fx = side === "L" ? x + s : x, fw = w - s, sx = side === "L" ? x : x + w - s;
  rect(fx, top, fw, N - top, mat, "F", 0); rect(sx, top, s, N - top, mat, side, 0); wear(x, top + 3, w, N - top, mat, 0.45, x);
  rect(x - 1, top, w + 2, 1, mat, "T", 1); rect(fx - (side === "R" ? 1 : 0), top + 1, fw + 1, 1, mat, "F", 1); rect(side === "L" ? sx - 1 : sx, top + 1, s + 1, 1, mat, side, 1); for (let i = x; i < x + w; i++) redet(i, top + 2, -2); return { fx, fw, sx }; };

// A: stepped stone tower, far left
LAY = "m"; setB(40, 106, 0.25);
{ rect(5, 38, 1, 9, "steel", "F", -1); rect(3, 47, 5, 5, "stone", "F", 0); rect(7, 47, 2, 5, "stone", "R", 0); rect(2, 46, 8, 1, "teal", "T", 0); rect(4, 45, 4, 1, "teal", "F", 0); rect(3, 48, 6, 1, "stone", "F", -1.5); rect(4, 49, 1, 3, "stone", "F", -1); rect(6, 49, 1, 3, "stone", "F", -1);
  rect(-2, 54, 12, 12, "stone", "F", 0); rect(10, 54, 3, 12, "stone", "R", 0); wear(-2, 56, 15, 9, "stone", 0.5, 3); rect(-2, 52, 15, 1, "stone", "T", 1); rect(-2, 53, 12, 1, "stone", "F", 1); rect(10, 53, 3, 1, "stone", "R", 1); for (let i = 0; i < 13; i++) { redet(i, 54, -2); redet(i, 55, -0.6); }
  rect(-2, 66, 14, 62, "stone", "F", 0); rect(12, 66, 4, 62, "stone", "R", 0); wear(-2, 69, 18, 34, "stone", 0.5, 4); rect(-2, 65, 19, 1, "stone", "T", 1); rect(-2, 66, 14, 1, "stone", "F", 1); rect(12, 66, 5, 1, "stone", "R", 1); for (let i = 0; i < 16; i++) { redet(i, 67, -2); redet(i, 68, -0.6); }
  for (const c of [1, 4, 7]) { rect(c, 56, 1, 8, "stone", "F", -2); for (const y of [56, 60]) { const h = hash(c, y, 8); mw(c, y, 1, 3, "F", lamp(0.2 + h * 0.8), h < 0.5 ? 2 : 3); } }
  for (let r = 0; r < 5; r++) for (const c of [2, 5, 8]) { const y = 70 + r * 7, h = hash(c, y, 1); rect(c, y - 1, 2, 7, "stone", "F", -1); mw(c, y, 2, 4, "F", h < 0.72 ? lamp(h * 1.35, h > 0.3 && h < 0.42) : 0, tone(hash(c, y, 2))); }
  for (let r = 0; r < 5; r++) { const y = 70 + r * 7; mw(13, y, 1, 4, "R", r === 1 || r === 3 ? lamp(0.4 + r * 0.1) : 0, 3); } }
// B: plaster apartment house with a brick top floor
setB(68, 106, 0.25);
{ block({ x: 24, w: 13, top: 80, s: 4, side: "R", mat: "sand" }); rect(24, 83, 9, 5, "brick2", "F", 0); rect(33, 83, 4, 5, "brick2", "R", 0); wear(24, 83, 13, 5, "brick2", 0.9, 5); rect(24, 88, 9, 1, "sand", "F", 1); rect(33, 88, 4, 1, "sand", "R", 1); rect(24, 89, 13, 1, "sand", "F", -1); rect(33, 89, 4, 1, "sand", "R", -1);
  rect(27, 76, 4, 4, "conc", "F", -1); rect(31, 76, 2, 4, "conc", "R", 0); rect(26, 75, 8, 1, "conc", "T", 0); rect(35, 73, 1, 7, "steel", "F", -1); rect(34, 73, 3, 1, "steel", "F", -1); rect(34, 75, 3, 1, "steel", "F", -1); px(35, 72, "steel", "F", -1);
  for (let r = 0; r < 3; r++) for (const c of [26, 30]) { const y = r ? 85 + r * 6 : 84, h = hash(c, y, 4); mw(c, y, 2, 3, "F", h < 0.85 ? lamp(h * 1.1) : 0, tone(hash(c, y, 9))); } mw(34, 91, 2, 3, "R", lamp(0.55), 3); }
// C, D, E: low houses between the roofs, each with its own hat
LAY = "m2"; setB(86, 116, 0.2);
{ // mansard with dormers
  rect(38, 103, 7, 20, "sand", "F", 0); rect(45, 103, 3, 20, "sand", "R", 0); for (let i = 0; i < 5; i++) { const a = 38 + (i > 2 ? 1 : 0), b = 47 - (i > 2 ? 1 : 0); rect(a, 102 - i, b - a + 1, 1, "slate", "F", i === 4 ? 1 : 0); rect(b - 2, 102 - i, 3, 1, "slate", "R", 0); } rect(37, 103, 12, 1, "sand", "T", 1); rect(38, 104, 10, 1, "sand", "F", -1); rect(40, 99, 3, 3, "trim", "F", 0); mw(41, 100, 1, 2, "F", lamp(0.5), 2); rect(44, 95, 2, 3, "brick", "F", 0); px(45, 95, "brick", "R", 0); px(45, 96, "brick", "R", 0);
  mw(40, 106, 2, 3, "F", lamp(0.35), 3); mw(43, 106, 1, 3, "F", 0, 3); }
setB(90, 116, 0);
{ // gable house, brick walk-up with a tank, a little domed theatre
  rect(50, 104, 8, 20, "clay", "F", 0); rect(58, 104, 3, 20, "clay", "R", 0); for (let i = 0; i < 4; i++) { rect(49 + i * 2, 104 - i, 9 - i * 2 > 0 ? 9 - i * 2 : 1, 1, "clay", "F", 0); rect(58 - i, 104 - i, 4 - (i >> 1), 1, "slate", "R", 0.5); px(49 + i, 104 - i, "slate", "T", 0); } mw(53, 103, 1, 2, "F", lamp(0.62), 2); mw(52, 107, 2, 2, "F", lamp(0.3), 3); mw(55, 107, 2, 2, "F", 0, 3);
  block({ x: 63, w: 10, top: 101, s: 3, side: "R", mat: "brick2" }); rect(65, 98, 3, 3, "wood", "F", 0); px(68, 98, "wood", "R", 0); px(68, 99, "wood", "R", 0); px(68, 100, "wood", "R", 0); rect(65, 97, 4, 1, "slate", "T", 0); px(66, 96, "slate", "T", 0); px(67, 96, "slate", "R", 0); mw(65, 105, 2, 2, "F", lamp(0.15), 2); mw(68, 105, 1, 2, "F", 0, 4); mw(65, 109, 2, 2, "F", 0, 4);
  rect(84, 103, 8, 20, "sand", "F", 0); rect(92, 103, 3, 20, "sand", "R", 0); rect(83, 102, 12, 1, "sand", "T", 1); rect(84, 104, 10, 1, "sand", "F", -1); [[0, 101], [0, 100], [1, 99], [2, 98]].forEach(([d, y]) => { rect(85 + d, y, 5 - d + 1, 1, "teal", "F", 0); rect(90, y, 3 - d, 1, "teal", "R", 0); }); rect(88, 95, 1, 3, "steel", "F", 0); mw(90, 106, 1, 3, "F", lamp(0.45), 2); }
// F: green deco block
LAY = "m"; setB(60, 116, -0.25);
{ rect(98, 69, 7, 5, "teal", "F", 0); rect(96, 69, 2, 5, "teal", "L", 0); rect(105, 69, 1, 5, "teal", "R", 0); rect(95, 68, 12, 1, "teal", "T", 1); rect(100, 62, 1, 6, "steel", "F", -1); rect(99, 63, 3, 1, "steel", "F", -1); rect(98, 65, 5, 1, "steel", "F", -1); rect(98, 70, 7, 1, "teal", "F", -1); for (const x of [99, 101, 103]) rect(x, 71, 1, 3, "teal", "F", -1);
  block({ x: 92, w: 16, top: 74, s: 4, side: "L", mat: "teal" }); for (const c of [96, 100, 104, 107]) rect(c, 77, 1, 40, "teal", c === 107 ? "R" : "F", c === 107 ? 0 : 1);
  for (let r = 0; r < 6; r++) for (const c of [97, 101]) { const y = 79 + r * 6, h = hash(c, y, 12); mw(c, y, 3, 3, "F", r < 3 && h < 0.8 ? lamp(h * 1.2, h > 0.5 && h < 0.7) : 0, tone(hash(c, y, 13))); }
  for (let r = 0; r < 6; r++) mw(105, 79 + r * 6, 2, 3, "F", r === 1 ? lamp(0.4) : 0, 3); for (const y of [79, 91]) mw(93, y, 1, 3, "L", 0, 3); }
// G: brick tower at the right edge, one plain fire escape
setB(50, 118, -0.25);
{ rect(123, 60, 5, 68, "brick", "F", 0); rect(120, 60, 3, 68, "brick", "L", 0); wear(120, 66, 8, 40, "brick", 0.8, 9); rect(119, 60, 9, 1, "sand", "T", 1); rect(119, 61, 4, 1, "sand", "L", 1); rect(123, 61, 5, 1, "sand", "F", 1); rect(120, 62, 8, 1, "brick", "F", -2); rect(120, 62, 3, 1, "brick", "L", -2); rect(120, 63, 3, 1, "sand", "L", 0); rect(123, 63, 5, 1, "sand", "F", 0); rect(124, 55, 4, 5, "brick", "F", -1); rect(123, 54, 5, 1, "sand", "T", 0);
  for (let r = 0; r < 7; r++) { const y = 66 + r * 6, h = hash(3, y, 14), esc = r === 1 || r === 3; mw(124, y, 3, 3, "F", !esc && h < 0.9 ? lamp(0.1 + h) : 0, r === 2 ? 8 : 2 + (r & 1)); rect(123, y + 3, 5, 1, "sand", "F", 0); if (!esc) { px(121, y + 1, "glass", "L", -1); px(121, y + 2, "glass", "L", -1); } }
  for (const y of [77, 89]) { rect(121, y - 3, 7, 1, "steel", "F", 0); rect(121, y, 7, 1, "steel", "T", 1); rect(121, y + 1, 7, 1, "brick", "F", -2); for (const x of [121, 124, 127]) rect(x, y - 2, 1, 2, "steel", "F", -1); } }

// ---------- NEAR ROOFS ----------
LAY = "n";
const bricks = (x0, y0, w, h, mat, face, sd) => { rect(x0, y0, w, h, mat, face, 0); for (let y = y0; y < y0 + h; y++) { const r = y - y0, row = (r / 3) | 0; for (let x = x0; x < x0 + w; x++) { const bx = (x + (row & 1) * 2) >> 2, patch = hash2((bx + row) >> 1, row >> 1, sd), q = hash2(bx, row, sd + 1);
    if (r % 3 === 2) { if (hash2((x + row * 3) >> 2, row, sd + 2) < 0.7) redet(x, y, -0.8); continue; } if (r % 3 === 0 && (x + (row & 1) * 2) % 4 === 0 && patch < 0.5) { redet(x, y, -0.55); continue; }
    if (patch < 0.34 && q < 0.7) redet(x, y, -0.6); else if (patch > 0.62 && q > 0.45) redet(x, y, 0.6); } } };
const ledge = (x, y, w, mat, face, worn) => { rect(x, y, w, 1, mat, "T", 1); rect(x, y + 1, w, 2, mat, face, 0); for (let i = x; i < x + w; i++) { const h = hash2(i >> 1, y, worn); if (h < 0.16) redet(i, y, -0.8); if (h > 0.7) redet(i, y + 2, -0.7); else if (hash2(i >> 2, y, worn + 1) < 0.2) redet(i, y + 1, 0.5); } };
// near window 6 x 9: frame, sill, reflected sky, and somebody's room at night
const win = (x, y, kind, on, sleeps) => { const w = 6, h = 9, id = on === undefined ? 0 : lamp(on, sleeps);
  rect(x - 1, y - 2, w + 2, 1, "stone", "F", 1); rect(x - 1, y - 1, w + 2, 1, "stone", "F", -1.4); rect(x, y, w, h, "glass", "F", -1); rect(x, y, w, 1, "glass", "F", -3); rect(x, y, 1, h, "glass", "F", -2);
  for (const [i, j, d] of [[4, 1, 1], [3, 2, 1], [4, 2, 1], [2, 3, 1], [3, 3, 1], [1, 4, 0], [2, 4, 0], [4, 6, 0], [5, 6, 0], [3, 7, 0], [4, 7, 0]]) px(x + i, y + j, "glass", "F", d);
  if (id) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let e = 2; if (j === 0) e = 3;
    if (kind === "blind") e = j < 5 ? (j & 1 ? 3 : 4) : 2; if (kind === "curtain") e = i === 0 || i === 5 ? 4 : i === 1 || i === 4 ? (j > 5 ? 2 : 3) : j < 2 ? 2 : 1;
    if (kind === "plant") { e = j < 2 ? 3 : 2; if (((j === 8 || j === 7) && i > 1 && i < 5) || (j === 6 && (i === 1 || i === 3 || i === 5)) || (j === 5 && (i === 2 || i === 4))) e = 7; }
    if (kind === "figure") { e = 2; if ((i === 2 || i === 3) && j >= 3 && j <= 5) e = 7; if (j > 5 && i > 0 && i < 5) e = 7; }
    if (kind === "lamp") { e = j < 3 ? 3 : 2; if (j === 3 && i > 1 && i < 5) e = 1; if (j === 4 && i > 0) e = 1; if (j > 4 && i === 3) e = 7; if (j === 8) e = 4; }
    lit(x + i, y + j, id, e); }
  rect(x, y + 4, w, 1, "trim", "F", -1); if (id) for (let i = 0; i < w; i++) shine(x + i, y + 4, id);
  rect(x - 1, y + h, w + 2, 1, "stone", "T", 0); if (id) for (let i = -1; i <= w; i++) shine(x + i, y + h, id); };

// left brick house with the water tank
setB(78, 134, 0.35);
{ bricks(0, 104, 38, 24, "brick", "F", 20); bricks(38, 104, 6, 24, "brick", "R", 24); for (let x = 0; x < 45; x++) for (let j = 1; j < 3; j++) redet(x, 126 + j - 1, -0.6);
  ledge(0, 100, 39, "stone", "F", 50); ledge(39, 100, 7, "stone", "R", 50); rect(0, 103, 38, 1, "stone", "F", -2); rect(38, 103, 7, 1, "stone", "R", -2); for (let x = 0; x < 44; x++) { redet(x, 104, -1.8); redet(x, 105, -0.7); } for (let x = 1; x < 38; x += 4) rect(x, 103, 2, 1, "stone", "F", -0.4);
  for (const x of [5, 16, 27]) { rect(x - 1, 121, 8, 1, "brick", "F", -2); rect(x, 122, 5, 1, "brick", "F", -0.8); }
  win(5, 111, "plant", 0.42); win(16, 111, "blind", 0.12); win(27, 111, "figure", 0.68, true);
  rect(40, 111, 2, 8, "glass", "R", -1); rect(39, 119, 4, 1, "stone", "R", 0); rect(39, 110, 4, 1, "stone", "R", 1); { const id = lamp(0.8); for (let j = 0; j < 8; j++) for (let i = 0; i < 2; i++) lit(40 + i, 111 + j, id, j < 3 ? 4 : 3); }
  setB(76, 110, 0);
  for (const x of [11, 23]) rect(x, 95, 1, 5, "steel", x > 15 ? "R" : "F", -1); rect(17, 95, 1, 5, "steel", "F", -2); for (let i = 0; i < 5; i++) { px(12 + i, 95 + i, "steel", "F", -2); px(22 - i, 95 + i, "steel", "F", -2); }
  rect(9, 94, 17, 1, "wood", "T", 0); rect(9, 95, 17, 1, "wood", "F", -3);
  for (let y = 82; y < 94; y++) for (let x = 10; x < 25; x++) { const u = x - 10, f = u > 9 ? "R" : u < 2 ? "L" : "F", plank = (u / 3) | 0, d = (u % 3 === 2 ? -0.9 : hash(plank, y >> 2, 61) < 0.3 ? -0.4 : 0) + (u > 1 && u < 5 ? -0.5 : u === 14 ? -0.9 : 0) + (u === 10 || u === 11 ? 0.5 : 0); px(x, y, "wood", f, d); }
  for (const y of [84, 89]) for (let x = 10; x < 25; x++) px(x, y, "steel", x > 19 ? "R" : "F", x < 13 ? -2 : x > 19 ? 1 : -1);
  for (let i = 0; i < 6; i++) { const y = 81 - i, a = 9 + Math.round(i * 1.45), b = 25 - Math.round(i * 1.45); for (let x = a; x <= b; x++) { const u = (x - a) / Math.max(1, b - a); px(x, y, "slate", u > 0.6 ? "R" : u < 0.2 ? "L" : "F", u > 0.6 ? (i & 1 ? 0 : 0.5) : i & 1 ? -1 : -0.4); } } px(17, 75, "slate", "R", 0); rect(10, 82, 15, 1, "wood", "F", -2.4);
  // air conditioner with a round fan
  rect(29, 94, 6, 5, "conc", "F", 0.6); rect(35, 94, 2, 5, "conc", "R", 0); rect(29, 93, 8, 1, "conc", "T", 1); for (const [i, j, d] of [[1, 0, -2], [2, 0, -2], [3, 0, -2], [0, 1, -2], [4, 1, -2], [0, 2, -2], [4, 2, -2], [1, 3, -2], [2, 3, -2], [3, 3, -2], [1, 1, -3], [2, 1, -1], [3, 1, -3], [1, 2, -1], [2, 2, -3], [3, 2, -1]]) px(29 + i, 95 + j, "conc", "F", d); rect(30, 99, 1, 1, "steel", "F", -2); rect(35, 99, 1, 1, "steel", "R", -1); }
// the middle roof, seen a little from above
setB(100, 124, 0);
{ rect(44, 113, 52, 9, "tar", "T", -1); rect(44, 111, 52, 1, "stone", "T", 0); rect(44, 112, 52, 1, "stone", "F", -2); rect(44, 113, 52, 1, "tar", "T", -3); for (let y = 114; y < 121; y++) for (let x = 44; x < 96; x++) { if (y === 117 && hash(x >> 2, 1, 71) < 0.8) redet(x, y, -0.5); else if (hash(x >> 2, y >> 1, 70) > 0.84) redet(x, y, 0.4); }
  for (let y = 114; y < 121; y++) for (let x = 44; x < 75; x++) floor[y * N + x] = 1 + Math.max(0, 75 - x + (y - 114)); for (let y = 114; y < 121; y++) for (let x = 90; x < 95; x++) floor[y * N + x] = 1;
  rect(44, 114, 4, 8, "tar", "F", -2); for (let i = 0; i < 4; i++) rect(48 + i, 114 + i * 2, 1, 8 - i * 2, "tar", "F", -2);
  ledge(44, 121, 52, "stone", "F", 52); rect(44, 124, 52, 1, "brick2", "F", -2); bricks(44, 125, 52, 3, "brick2", "F", 28);
  // skylight
  rect(53, 116, 13, 1, "trim", "F", 0); for (let j = 0; j < 3; j++) for (let i = 0; i < 13; i++) px(53 + i - (j > 1 ? 1 : 0), 117 + j, "glass", "T", i % 4 === 0 ? -2 : i % 4 === 3 ? 1 : 0); rect(51, 120, 15, 1, "trim", "F", 0);
  { const id = lamp(0.32); for (let j = 0; j < 3; j++) for (let i = 0; i < 13; i++) if (i % 4) lit(53 + i - (j > 1 ? 1 : 0), 117 + j, id, j ? 2 : 3); for (let i = 51; i < 67; i++) { shine(i, 120, id); shine(i, 116, id); } }
  // stair hut
  rect(75, 107, 11, 13, "sand", "F", 0); rect(86, 107, 3, 13, "sand", "R", 0); wear(75, 108, 14, 12, "sand", 0.6, 11); rect(74, 105, 16, 1, "slate", "T", 1); rect(74, 106, 12, 1, "slate", "F", 0); rect(86, 106, 4, 1, "slate", "R", 0); rect(75, 107, 11, 1, "sand", "F", -1.8); rect(86, 107, 3, 1, "sand", "R", -1.2); rect(75, 118, 11, 2, "sand", "F", -0.6);
  rect(77, 110, 5, 10, "teal", "F", -1); rect(77, 110, 5, 1, "teal", "F", -3); rect(77, 110, 1, 10, "teal", "F", -3); rect(79, 112, 2, 3, "glass", "F", 0); rect(79, 117, 2, 2, "teal", "F", -1.8); px(81, 116, "yellow", "F", 0); rect(76, 120, 14, 1, "tar", "T", -3);
  { const id = lamp(0.18); rect(83, 110, 2, 1, "steel", "F", -1); rect(83, 111, 2, 1, "trim", "F", 0); lit(83, 111, id, 1); lit(84, 111, id, 1); for (const [x, y] of [[82, 111], [85, 111], [82, 112], [83, 112], [84, 112], [85, 112], [83, 113], [84, 113]]) shine(x, y, id); for (const y of [112, 113, 114]) { lit(79, y, id, 3); lit(80, y, id, 3); } for (let x = 78; x < 88; x++) shine(x, 120, id); }
  // striped parasol over a small table
  ["....k....", "..rrccr..", ".rrrccrr.", "RrrcccrrR", "R.r.c.r.R", "....k....", "..ttttT..", "....k....", "....k....", "...kkk..."].forEach((r, j) => [...r].forEach((c, i) => { const m = { k: ["wood", "R", 0], r: ["red", i < 4 ? "F" : "T", 0], R: ["red", "F", i > 4 ? 0 : -0.8], c: ["white", "T", 0], t: ["trim", "T", 0], T: ["trim", "R", 0] }[c]; if (m) px(66 + i, 110 + j, m[0], m[1], j === 4 ? -0.8 : m[2]); })); for (let i = 66; i < 74; i++) redet(i, 120, -1);
  // pole and washing line
  rect(47, 101, 1, 14, "wood", "R", 0); rect(46, 102, 3, 1, "wood", "T", 0); }
const lineY = (x) => 103 + Math.round(2.1 * (1 - ((x - 61) / 14) ** 2)); for (let x = 48; x < 75; x++) px(x, lineY(x), "steel", "F", 0);
// right brick house: terrace, chimney, iron balcony
setB(86, 138, -0.35);
{ bricks(95, 108, 5, 20, "brick2", "L", 32); bricks(100, 108, 28, 20, "brick2", "F", 36);
  ledge(93, 104, 7, "stone", "L", 54); ledge(100, 104, 28, "stone", "F", 54); rect(94, 107, 6, 1, "stone", "L", -2); rect(100, 107, 28, 1, "stone", "F", -2); for (let x = 95; x < 128; x++) { redet(x, 108, -1.8); redet(x, 109, -0.6); }
  win(103, 113, "lamp", 0.05); win(114, 113, "curtain", 0.52);
  rect(102, 122, 21, 1, "brick2", "F", -0.8); rect(101, 119, 21, 1, "steel", "T", 1); rect(101, 125, 22, 1, "steel", "T", 0); rect(101, 126, 22, 1, "steel", "F", -3); for (let x = 101; x < 123; x += 3) rect(x, 120, 1, 5, "steel", "F", -1);
  setB(84, 112, 0); bricks(114, 95, 5, 9, "brick", "F", 40); rect(112, 95, 2, 9, "brick", "L", 0); rect(111, 94, 9, 1, "stone", "T", 1); rect(112, 95, 7, 1, "brick", "F", -2); for (const x of [113, 116]) { rect(x, 91, 2, 3, "clay", "F", 0); rect(x + 1, 91, 1, 3, "clay", "R", 0); rect(x, 93, 2, 1, "clay", "F", -1); }
  // planter: a wooden box, three round shrubs and flowers
  rect(96, 100, 13, 4, "wood", "F", 0); rect(96, 100, 13, 1, "wood", "T", 1); rect(96, 103, 13, 1, "wood", "F", -1.6); for (const x of [99, 103, 107]) rect(x, 101, 1, 2, "wood", "F", -1);
  for (const [cx, cy, r] of [[98, 97, 2.4], [107, 97, 2.4], [102.5, 95.5, 3.6]]) for (let y = 90; y < 100; y++) for (let x = 94; x < 111; x++) { const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy <= r * r) { const s = (dx * 0.6 - dy * 0.8) / r; px(x, y, "green", s > 0.35 ? "T" : "F", s > 0.35 ? 0.6 : s > -0.35 ? 0 : -1.5); } } rect(97, 99, 11, 1, "green", "F", -1.8);
  for (const [x, y, m] of [[97, 96, "red"], [101, 94, "yellow"], [104, 97, "red"], [107, 96, "yellow"]]) rect(x, y, 2, 1, m, "T", 0.5); }

// a lamp mostly hidden behind something nearer would leave one stray lit pixel: put it out
for (let k = 0; k < NN; k++) if (emId[k] && ![k - 1, k + 1, k - N, k + N].some((q) => emId[q] === emId[k])) emId[k] = em[k] = 0;

// ---------- CITY PICTURES, one per moment ----------
let Y0 = N; for (let k = 0; k < NN; k++) if (cls[k] >= 0) { Y0 = (k / N) | 0; break; }
const litAt = (k, L) => { if (L.side < 0) return 1 - L.shadow; const b = blds[bld[k]]; if (!b) return 1 - L.shadow; if (floor[k] && floor[k] <= 1 + 3 + 30 * L.shadow) return 0; const y = (k >> 7) + b.slope * ((k & 127) - 64) + (((k & 127) >> 1) & 1); return y < mix(b.base + 6, b.top - 14, L.shadow) ? 1 : 0; };
// merge close tones until a picture has few enough colours: flat clusters instead of noise
const reduce = (rgbs, counts, max) => { let g = rgbs.map((c, i) => ({ q: toLab(c), n: counts[i], m: [i] })).filter((o) => o.n > 0); while (g.length > max) { let bi = 0, bj = 1, bv = 99; for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) { const v = d2(g[i].q, g[j].q) * Math.sqrt(Math.min(g[i].n, g[j].n) + 4); if (v < bv) { bv = v; bi = i; bj = j; } } const a = g[bi], b = g[bj], n = a.n + b.n; a.q = mix3(a.q, b.q, b.n / n); a.n = n; a.m.push(...b.m); g[bj] = g[g.length - 1]; g.pop(); } const o = new Int32Array(rgbs.length).fill(-1); for (const a of g) { const c = pack(fromLab(a.q)); for (const i of a.m) o[i] = c; } return o; };
const cityPicture = (L) => { const nc = classes.length, id = new Int32Array(NN).fill(-1), cnt = new Array(nc * 2).fill(0); for (let k = Y0 * N; k < NN; k++) if (cls[k] >= 0) { const v = litAt(k, L), i = cls[k] * 2 + (v > 0.5 ? 1 : 0); id[k] = i; cnt[i]++; }
  const part = L.side < 0 ? 1 - L.shadow : 1, rgbs = cnt.map((_, i) => shade(classes[i >> 1], L, i & 1 ? part : L.side < 0 ? part : 0)), map = reduce(rgbs, cnt, J.cityColours || 44), o = new Int32Array(N * (N - Y0)).fill(-1); for (let k = Y0 * N; k < NN; k++) if (id[k] >= 0) o[k - Y0 * N] = map[id[k]]; return o; };

// ---------- things that move or change: relit over time ----------
// nodes: colours at the moments a sprite lives through; dropped where the fade between neighbours already gives them
const relit = (id, w, h, colourOf, from, to, o) => { const cols = M.map((_, i) => colourOf(i)), blend = (p) => { let i = 0; while (i < NM - 2 && p > at[i + 1]) i++; const t = clamp((p - at[i]) / (at[i + 1] - at[i]), 0, 1); return cols[i].map((c, k) => (c ? mix3(c, cols[i + 1][k], t) : null)); };
  let nodes = [{ t: from, c: blend(from) }]; for (let i = 0; i < NM; i++) if (at[i] > from && (i === 0 || at[i - 1] < to)) nodes.push({ t: at[i], c: cols[i] });
  for (;;) { let bi = -1, bv = (o && o.tol) || 0.05; for (let i = 1; i < nodes.length - 1; i++) { const a = nodes[i - 1], b = nodes[i + 1], t = (nodes[i].t - a.t) / (b.t - a.t); let e = 0, n = 0; nodes[i].c.forEach((c, k) => { if (c) { const m = mix3(a.c[k], b.c[k], t); e += Math.abs(m[0] - c[0]) + Math.abs(m[1] - c[1]) + Math.abs(m[2] - c[2]); n++; } }); e /= n * 3; if (e < bv) { bv = e; bi = i; } } if (bi < 0) break; nodes.splice(bi, 1); }
  nodes.forEach((q, i) => add(`${id}-${i}`, w, h, Int32Array.from(q.c, (c) => (c ? pack(c) : -1)), Object.assign({}, o && o.at ? { x: o.at[0], y: o.at[1] } : {}, o && o.pos ? { pos: o.pos } : {}, i ? { in: [nodes[i - 1].t, q.t] } : from > 0 ? { in: [from, from] } : {}, to < 1 ? { out: [to, to] } : {}))); };
const still = (id, w, h, px_, o) => add(id, w, h, px_, o);
const sprite = (rows, map) => { const w = Math.max(...rows.map((r) => r.length)), c = []; rows.forEach((r) => { for (let i = 0; i < w; i++) { const q = map[r[i]]; c.push(q ? { mat: q[0], face: q[1], det: q[2] || 0, lay: q[3] || "n" } : null); } }); return { w, h: rows.length, c }; };
const mirror = (s) => { const c = []; for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) c.push(s.c[y * s.w + s.w - 1 - x]); return { w: s.w, h: s.h, c }; };
const sprColours = (s) => (i) => { const L = LT[i], v = L.side < 0 ? 1 - L.shadow : clamp(1.3 - L.shadow * 1.3, 0, 1); return s.c.map((c) => (c ? shade(c, L, v) : null)); };
const E = Object.assign({ birds: [], pigeons: [], wash: [0.13, 0.25, 0.34, 0.45], cat: [[0, "curl"]], bulbs: null, smoke: [], glints: [] }, J.events);

// ===== build the layers, back to front =====
SK.forEach((m, i) => add("sky-" + i, N, SKYH, skyPicture(m, i), i ? { in: [m.from === undefined ? SK[i - 1].at : m.from, m.at] } : {}));
// stars, in waves
if (J.stars) { const S = [], [sa, sb] = J.stars.when, col = (J.stars.colours || ["#fffbe8", "#c9cfea", "#8e98c8"]).map((h) => pack(hex(h))), WV = 5; for (let i = 0; i < 90; i++) { const x = 5 + ((i * 47 + ((hash(i, 1) * 9) | 0)) % 119), y = 3 + ((hash(i, 2) ** 1.5 * 78) | 0), txt = y > 31 && x > 15 && x < 112; if (txt && i % 4) continue; if (S.some((q) => Math.abs(q[0] - x) + Math.abs(q[1] - y) < 7)) continue; let near = false; for (let b = -2; b < 3; b++) for (let a = -2; a < 3; a++) if (inside(x + a, y + b) && cls[(y + b) * N + x + a] >= 0) near = true; if (near) continue; S.push([x, y, S.length % WV, txt ? 0 : i % 2 === 0 && x > 34 && y < 34 && !S.some((q) => q[3] === 3 && Math.hypot(q[0] - x, q[1] - y) < 24) ? 3 : i % 3 === 0 ? 2 : 1]); }
  for (let w = 0; w < WV; w++) { const o = new Int32Array(N * 88).fill(-1), put = (x, y, c) => { if (inside(x, y)) o[y * N + x] = c; }; for (const [x, y, v, k] of S) if (v === w) { put(x, y, col[k > 1 ? 0 : k ? 1 : 2]); if (k === 3) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + a, y + b, col[2]); } const t = mix(sa, sb - 0.08, w / (WV - 1)); add("stars-" + w, N, 88, o, { in: [t, t + 0.08] }); } }
// sun
{ const R = J.sun.r || 6, W = R * 2 + 5, c0 = R + 2, end = J.sun.path[J.sun.path.length - 1][0], pos = (p) => { const [x, y] = sunAt(p); return [x - c0, y - c0]; };
  J.sun.looks.forEach(([t, core, body, halo], i) => { const o = new Int32Array(W * W).fill(-1), C = pack(hex(core)), B = pack(hex(body)), A = halo ? pack(hex(halo)) : -1; for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const dx = x - c0, dy = y - c0, r = dx * dx + dy * dy, R2 = R * R + R * 0.7; if (r <= R2) o[y * W + x] = r > (R - 1.2) ** 2 || (dx - dy < -R * 0.55 && r > (R - 2.6) ** 2) ? B : C; else if (r <= (R + 1.6) ** 2) o[y * W + x] = A; }
    const prev = i ? J.sun.looks[i - 1][0] : 0; add("sun-" + i, W, W, o, Object.assign({ pos }, i ? { in: [prev, t] } : J.sun.path[0][0] > 0 ? { in: [J.sun.path[0][0], J.sun.path[0][0]] } : {}, end < 1 ? { out: [end, end] } : {})); }); }
// moon: lit from the upper left, seas and small craters
{ const R = 8, W = 17, T = (J.moon.tones || ["#fffdf0", "#e4e6ee", "#bcc4dc", "#96a0c6", "#7680ae"]).map((h) => pack(hex(h))), o = new Int32Array(W * W).fill(-1), sea = [[-2.5, -2.5, 2.7], [1.5, -3.5, 1.7], [-3.5, 1.5, 1.9], [3, 1, 1.8], [0, 4.5, 1.5]];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const r = x * x + y * y; if (r > R * R + 4) continue; const e = Math.hypot(x + 3, y + 2.4); let t = e < 7.4 ? 0 : e < 9.3 ? 1 : e < 10.6 ? 2 : 3; for (const [a, b, s] of sea) if ((x - a) ** 2 + (y - b) ** 2 < s * s) { t = Math.min(4, t + 2); break; } if ((x === 4 && y === -3) || (x === -1 && y === 1) || (x === 3 && y === 5)) t = Math.min(4, t + 1); if ((x === 5 && y === -4) || (x === 4 && y === 4)) t = 0; o[(y + R) * W + x + R] = T[t]; }
  const a = J.moon.path[0][0]; add("moon", W, W, o, Object.assign({ pos: (p) => { const [x, y] = moonAt(p); return [x - R, y - R]; } }, a > 0 ? { in: [a, a + 0.05] } : {}, J.moon.out ? { out: J.moon.out } : {})); }
// birds
const atTime = (p) => { let i = 0; while (i < NM - 2 && p > at[i + 1]) i++; return clamp((p - at[i]) / (at[i + 1] - at[i]), 0, 1) < 0.5 ? i : i + 1; };
E.birds.forEach(([a, b, y0, dir], n) => { const W = 22, i = atTime((a + b) / 2), D = pack(mix3(fromLab(rampAt(M[i].stops, 26)), LT[i].shade.map((v) => v * 0.2), 0.82)), o = new Int32Array(W * 13).fill(-1); for (const [x, y, k] of [[15, 2, 0], [8, 5, 1], [9, 0, 1], [1, 8, 0]]) for (const [i2, j] of k ? [[0, 1], [1, 1], [2, 2], [3, 1], [4, 1]] : [[0, 0], [1, 1], [2, 2], [3, 1], [4, 0]]) o[(y + j) * W + (dir < 0 ? W - 1 - x - i2 : x + i2)] = D; add("birds-" + n, W, 13, o, { pos: (p) => { const t = clamp((p - a) / (b - a), 0, 1); return [Math.round(dir < 0 ? mix(130, -24, t) : mix(-24, 130, t)), Math.round(y0 - 6 * Math.sin(t * 3))]; }, in: [a, a], out: [b, b] }); });
// clouds: puffs shaded as balls, lit from where the light is at that moment; the outline never changes
const cloud = (id, puffs, base, x0, y0, W, HH, drift) => { const cx0 = x0 + drift / 2; relit(id, W, HH, (i) => { const L = LT[i], src = L.side < 0 ? moonAt(at[i]) : sunAt(at[i]); let ux = clamp((src[0] - cx0) / 70, -0.75, 0.75), uy = clamp((src[1] - y0 - 16) / 60, -0.75, 0.62); if (L.side < 0) { ux = -0.6; uy = -0.5; } const ul = Math.hypot(ux, uy, 0.45), T = M[i].cloud.map(hex), out = [];
    for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) { let best = null, bz = -9; const X = x - (W >> 1), Y = y - (HH - base); if (Y < base) for (const [cx, cy, r] of puffs) { const dx = X - cx, dy = Y - cy, q = r * r - dx * dx - dy * dy; if (q > 0) { const z = Math.sqrt(q) + r * 0.25; if (z > bz) { bz = z; best = (dx * ux + dy * uy + Math.sqrt(q) * 0.45) / r / ul; } } }
      if (best === null) { out.push(null); continue; } const low = base - Y, bulk = ((X / (W * 0.5)) * ux + ((Y + HH * 0.35 - base * 0.4) / (HH * 0.5)) * uy * 1.1 + 0.42) / ul * 0.9, s = best * 0.55 + bulk * 0.45 + (uy < 0.15 ? (low < 3 ? -0.5 : 0) + (low > 8 ? 0.1 : 0) : low < 3 ? 0.12 : low > 8 ? -0.15 : 0); out.push(T[s > 0.8 ? 0 : s > 0.5 ? 1 : s > 0.12 ? 2 : 3]); } return out; }, 0, 1, { pos: (p) => [x0 - (W >> 1) + Math.round(drift * p), y0 - (HH - base)], tol: W > 40 ? 0.036 : 0.055 }); };
const D = (J.clouds && J.clouds.drift) || [24, 16];
cloud("cloud-a", [[-13, 1, 5], [-6, -3, 7], [3, -5, 8], [11, -1, 6], [18, 2, 4]], 5, 36, 20, 46, 19, D[0]);
cloud("cloud-b", [[-9, 2, 3.2], [-3, 0, 4.4], [4, 1, 3.6], [10, 2.5, 2.5]], 4, 76, 13, 30, 10, D[1]);
// the city
LT.forEach((L, i) => add("city-" + i, N, N - Y0, cityPicture(L), Object.assign({ y: Y0 }, i ? { in: [at[i - 1], at[i]] } : {})));
// low sun flashing in a pane
const GL = [[13, 70, 1, 4], [34, 91, 2, 2], [101, 85, 3, 3], [105, 79, 2, 3], [26, 91, 2, 3], [97, 91, 3, 3]]; E.glints.forEach((t, n) => { const [x, y, w, h] = GL[n % GL.length], i = atTime(t), c = pack(hex(M[i].cloud[0])), c2 = pack(mix3(hex(M[i].cloud[0]), LT[i].sun, 0.6)); add("glint-" + n, w, h, Int32Array.from({ length: w * h }, (_, k) => (((k / w) | 0) + (k % w) < 2 ? c : c2)), { x, y, in: [t, t + 0.02], out: [t + 0.05, t + 0.08] }); });
// windows, in waves
{ const w = Object.assign({ when: [0.4, 0.9], waves: 9, sleep: 0.93 }, J.windows), last = LT[atTime(w.when[1])], Y1 = 54, pic = (test) => { const o = new Int32Array(N * (N - Y1)).fill(-1); let n = 0; for (let k = Y1 * N; k < NN; k++) { const e = emId[k], g = glow[k]; if (e && test(lamps[e], e)) { o[k - Y1 * N] = EM[em[k]]; n++; } else if (!e && g && test(lamps[g], g)) { const c = classes[cls[k]], a = RGB[c.mat], b = shade(c, last, 1), d = detOf(c.det); o[k - Y1 * N] = pack([b[0] + a[0] * d * 0.42, b[1] + a[1] * d * 0.24, b[2] + a[2] * d * 0.05]); n++; } } return n ? o : null; };
  if (w.dawn) { const o = pic((l, e) => hash(e, 7, 3) < 0.3); add("win-dawn", N, N - Y1, o, { y: Y1, out: [w.dawn - 0.04, w.dawn] }); }
  for (let i = 0; i < w.waves; i++) for (const s of [false, true]) { const o = pic((l) => l.sleeps === s && Math.min(w.waves - 1, (l.rank * w.waves) | 0) === i); if (!o) continue; const t = mix(w.when[0], w.when[1], i / (w.waves - 1)); add(`win-${i}${s ? "s" : ""}`, N, N - Y1, o, Object.assign({ y: Y1, in: [t, t + 0.012] }, s && w.sleep ? { out: [w.sleep, w.sleep + 0.012] } : {})); } }
// smoke from the chimney
E.smoke.forEach(([a, b], n) => { const i = atTime((a + b) / 2 + 0.05), T = M[i].cloud.map((h) => pack(mix3(hex(h), LT[i].mid, 0.62))), small = Int32Array.from([-1, T[1], T[1], T[2], T[2], T[1], T[2], T[2], -1]), big = Int32Array.from(".aa..aaabbabbbb..bb.", (c) => ({ a: T[1], b: T[2] })[c] || -1), LIFE = 0.12, STEP = 0.05; for (let t = a, k = 0; t < b; t += STEP, k++) { const y = (p) => 88 - Math.round(((p - t) / LIFE) * 17), x = (p) => 113 + (k % 2) * 3 + Math.round(Math.sin((p - t) * 40 + k) * 1.2); add(`smoke-${n}-${k}a`, 3, 3, small, { pos: (p) => [x(p), y(p)], in: [t, t + 0.015], out: [t + LIFE / 2, t + LIFE / 2] }); add(`smoke-${n}-${k}b`, 5, 4, big, { pos: (p) => [x(p) - 1, y(p)], in: [t + LIFE / 2, t + LIFE / 2], out: [t + LIFE - 0.03, t + LIFE] }); } });
// washing, taken in one piece at a time
const CL = { shirt: sprite(["w.ww.W", "wwwwwW", ".wwwW.", ".wwwW.", ".wdwW.", ".wwwW."], { w: ["white", "F"], W: ["white", "R"], d: ["white", "F", -1] }), sock: sprite(["bB.", "bB.", "bBB"], { b: ["red", "F"], B: ["red", "R"] }), sheet: sprite(["yyyyyY", "yyyyyY", "ydyyyY", "ydyydY", "ydyydY", "yyyydY", "yy.yyY"], { y: ["yellow", "F"], Y: ["yellow", "R"], d: ["yellow", "F", -1] }), towel: sprite(["rrrR", "rrrR", "yyyY", "rrrR", "rrrR", "rdrR"], { r: ["blue", "F"], R: ["blue", "R"], d: ["blue", "F", -1], y: ["cream", "F"], Y: ["cream", "R"] }) };
[["sock", 56], ["sheet", 59], ["towel", 67], ["shirt", 49]].forEach(([k, x], i) => { if (E.wash[i] > 0) relit("wash-" + k, CL[k].w, CL[k].h, sprColours(CL[k]), 0, E.wash[i], { at: [x, lineY(x + 2) + 1], tol: 0.08 }); });
// lights on the line
if (E.bulbs) [0, 1].forEach((g) => { const o = new Int32Array(27 * 5).fill(-1); [50, 54, 58, 62, 66, 70].forEach((x, i) => { if ((i & 1) !== g) return; const y = lineY(x) + 1 - 103; o[y * 27 + x - 48] = EM[g ? 2 : 3]; o[(y + 1) * 27 + x - 48] = EM[1]; }); const t = E.bulbs[g]; add("bulbs-" + g, 27, 5, o, { x: 48, y: 103, in: [t, t + 0.01] }); });
// pigeons on the ledges
{ const P = sprite([".aA", "aaA", "aa.", "d.."], { a: ["slate", "F", -1], A: ["slate", "R", 1], d: ["slate", "F", -2] }), spots = [[2, 96], [39, 96], [6, 96], [121, 100]], i = atTime(0.15), px_ = Int32Array.from(sprColours(P)(i), (c) => (c ? pack(c) : -1)); E.pigeons.forEach(([a, b], n) => { const [x, y] = spots[n % 4]; add("pigeon-" + n, P.w, P.h, px_, { x, y, in: [a, a], out: [b, b] }); }); }
// the ginger cat on the stair hut
{ const CM = { a: ["ginger", "F", 0], A: ["ginger", "R", 0], d: ["ginger", "F", -1.6], c: ["cream", "F", 0], C: ["cream", "R", 0], e: ["dark", "F", -3] };
  const P = { curl: sprite(["..a.a.......", "..aaa.aaaA..", ".aeaddaddaA.", ".caaadaadaAA", ".ccaaaaaadaA", "..ccdaaaaaA."], CM), sit: sprite(["......a..A.", "......aaaA.", "......aaeA.", "......aacC.", ".....aaacC.", "....ddaacA.", "a..aaaaacA.", "d..ddaaaaA.", "a..aaaaaaA.", ".aaddaaacC."], CM), loaf: sprite([".......a..A.", ".......aaaA.", ".......aaeA.", "..aaaaaaacC.", ".addaddaaaA.", "aaddaaaaacC.", "daaaaaaaaaA."], CM), walk: sprite(["..........a.a.", "d.........aaA.", ".a...aaaaaaeA.", "..aaddaddaacC.", "...aaaaaaaaA..", "...aacccccaA..", "...a.d...a.A..", "...a.d...a.A.."], CM) };
  E.cat.forEach(([t, k, x], i) => { const left = k.endsWith("L"), s = left ? mirror(P[k.slice(0, -1)]) : P[k], to = i < E.cat.length - 1 ? E.cat[i + 1][0] : 1, x0 = x === undefined ? 77 : x, walk = k.startsWith("walk"), next = E.cat[i + 1]; relit(`cat-${i}`, s.w, s.h, sprColours(s), t, to, Object.assign({ tol: 0.07 }, walk && next ? { pos: (p) => [Math.round(mix(x0, next[2] === undefined ? 77 : next[2], clamp((p - t) / (to - t), 0, 1))), 105 - s.h] } : { at: [x0, 105 - s.h] })); }); }
return { layers };
