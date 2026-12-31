// Dawn to midnight: a whole day. Rose dawn, lilac, azure morning, cobalt noon, turquoise, gold, orange, red, violet dusk, indigo, midnight.
// o(hue, chroma, lum): a colour by OKLCH hue and chroma x100 and by real luminance (white contrast = 1.05 / (lum + .05));
// chroma gives way when the screen cannot show it. Behind the text lum falls gently from .225 (row 34) to .18 (row 95).
const o = (h, c, lum) => {
  const a = Math.cos(h * Math.PI / 180), b = Math.sin(h * Math.PI / 180);
  const lin = (L, C) => { const A = C * a, B = C * b, l = (L + .3963377774 * A + .2158037573 * B) ** 3, m = (L - .1055613458 * A - .0638541728 * B) ** 3, s = (L - .0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; };
  for (let C = c / 100; ; C -= .002) {
    let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const L = (lo + hi) / 2, v = lin(L, C); if (.2126 * v[0] + .7152 * v[1] + .0722 * v[2] > lum) hi = L; else lo = L; }
    const v = lin(lo, C);
    if (C <= 0 || v.every((x) => x > -.002 && x < 1.002)) return "#" + v.map((x) => { x = Math.max(0, Math.min(1, x)); return Math.round(255 * (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055)).toString(16).padStart(2, "0"); }).join("");
  }
};
// seam(y, warm, cool, w): the evening light climbing the sky. Below row y the sky is warm, w rows higher it is cool, and between
// them the hue goes round by coral, rose and violet, never by green, so blue turns to gold with no olive on the way.
const seam = (yb, warm, cool, w, top, low) => { const out = [], lum = (y) => (y < 34 ? .215 + (top - .215) * ((34 - y) / 34) ** 1.25 : .222 - .038 * (y - 34) / 61);
  for (let y = 0; y <= 94; y += 5) { const u = Math.max(0, Math.min(1, (yb - y) / w)), h = u > 0 ? warm + (cool - 360 - warm) * u ** 1.65 : warm - (warm - low) * Math.min(1, (y - yb) / 45); out.push([y, o(h, 17 - 4 * Math.sin(Math.PI * u) - 2 * u, lum(y))]); }
  return out; };
return {
  moments: [
    { at: 0, sky: [[0, "#b8a0ea"], [10, "#dcb0ea"], [18, "#fab8d8"], [25, "#f29cc4"], [31, o(346, 16, .3)], [36, o(346, 17, .235)], [44, o(348, 17, .222)], [66, o(356, 17, .205)], [84, o(4, 16, .19)], [94, o(12, 15, .185)], [99, "#ffc4b4"], [106, "#ffdcb8"], [113, "#ffecd0"]], glow: { r: 1.9, a: 1, color: "#fffef8", xy: [107, 14], squash: 1 }, cloud: ["#fff6f0", "#ffd8dc", "#e8a4cc", "#b07cc0"], streak: ["#ffd0e0", "#f498c8"],
      light: { side: -1, sun: "#ffdcd2", shade: "#b094e0", wash: 0.42, shadow: 0, near: 1.14, haze: "#9c5890" } },
    { at: 0.1, sky: [[0, "#b8f4d8"], [10, "#bcdcf0"], [20, "#acaaf0"], [34, "#8070d0"], [66, "#8266c8"], [84, "#9a68c0"], [94, "#d890b8"], [99, "#ffcabc"], [106, "#ffe6c4"], [113, "#fff2d8"]], cloud: ["#fffaf0", "#ffe6dc", "#c8b8f0", "#9490dc"], streak: ["#e8dcff", "#b4acf8"],
      light: { side: -1, sun: "#ffeace", shade: "#a0a4e8", wash: 0.24, shadow: 0, near: 1.1, haze: "#7060b0" } },
    { at: 0.2, sky: [[0, "#7fdcf4"], [14, "#3cb4ea"], [34, "#1090cc"], [66, "#0c8cc4"], [92, "#1c94bc"], [99, "#b4f0dc"], [113, "#f0fcdc"]], cloud: ["#ffffff", "#e6f8fa", "#a4dcf0", "#5cb4e0"], streak: ["#d8f6fc", "#78d0f0"],
      light: { side: -1, sun: "#fff2d4", shade: "#a8c2f0", wash: 0.14, shadow: 0, near: 1.06 } },
    { at: 0.3, sky: [[0, "#0a48c4"], [20, "#1258dc"], [40, "#1c6cec"], [66, "#1e74ea"], [92, "#2080dc"], [100, "#8ce0fc"], [113, "#d4f8fc"]], cloud: ["#ffffff", "#e4f0fc", "#a0c8f8", "#5c98ea"], streak: ["#6cb0f8", "#3c84ee"],
      light: { sun: "#fff8e8", shade: "#90a8e6", wash: 0.12, shadow: 0 } },
    // the afternoon climbs: gold at the horizon, rose and violet over it, blue above
    { at: 0.345, sky: [...seam(101, 44, 254, 44, .16, 40), [99, "#ffc89c"], [113, "#fff0cc"]] },
    { at: 0.38, sky: [...seam(84, 47, 246, 44, .2, 38), [99, "#ffc484"], [113, "#fff0c4"]], glow: { r: 34, a: 0.45, color: "#c4ecf4" }, cloud: ["#fffdf4", "#f0f0f4", "#b4c4ec", "#7494e0"], streak: ["#a8dcf4", "#64a8e8"],
      light: { sun: "#fff0c0", shade: "#8c9ce2", wash: 0.18, shadow: 0.07, haze: "#85587c" } },
    { at: 0.41, sky: [...seam(70, 49, 238, 44, .28, 38), [99, "#ffc274"], [113, "#fff0bc"]], glow: { r: 34, a: 0.6, color: "#dcf0e8" } },
    { at: 0.44, sky: [...seam(55, 51, 230, 44, .4, 38), [99, "#ffc068"], [113, "#fff0b4"]], glow: { r: 34, a: 0.75, color: "#f8f0cc" }, cloud: ["#fffce8", "#ffeacc", "#ecb8bc", "#a88cd0"], streak: ["#fce8dc", "#dcb8dc"],
      light: { sun: "#ffe4a4", shade: "#a094d8", wash: 0.27, shadow: 0.14, haze: "#84404a", glass: "#2c5484" } },
    { at: 0.47, sky: [...seam(33, 58, 270, 44, .6, 44), [99, "#ffc060"], [113, "#ffeeac"]], glow: { r: 36, a: 0.85, color: "#fff0b0" } },
    { at: 0.505, sky: [[0, "#ffe060"], [12, "#ffcc3c"], [20, "#f8b82c"], [26, o(73, 17, .42)], [31, o(70, 17, .3)], [36, o(68, 17, .234)], [44, o(67, 17, .22)], [66, o(62, 17, .203)], [94, o(53, 17, .183)], [99, "#ffc050"], [113, "#ffec98"]], glow: { r: 46, a: 0.85, color: "#fff2a0" }, cloud: ["#fffce0", "#ffeca0", "#f8bc50", "#c88838"], streak: ["#fff2a4", "#ffd868"],
      light: { sun: "#ffda74", shade: "#b08ca0", wash: 0.36, shadow: 0.24, haze: "#8c4824", glass: "#345878" } },
    { at: 0.6, sky: [[0, "#ffa040"], [16, "#f07c28"], [36, "#d45c14"], [66, "#cc4a0c"], [94, "#c43c0c"], [101, "#ffab48"], [113, "#ffd074"]], glow: { r: 52, a: 0.9, color: "#ffd262" }, cloud: ["#fff0b8", "#ffc468", "#f08a3c", "#b85a30"], streak: ["#ffd878", "#ff9c44"],
      light: { sun: "#ffbc60", shade: "#a47ca4", wash: 0.38, shadow: 0.42, haze: "#8a3420", glass: "#5c4868" } },
    { at: 0.665, sky: [[0, "#a02c3c"], [24, "#c02c30"], [58, "#cc2a26"], [92, "#d8401c"], [101, "#ff8a40"], [113, "#ffb464"]], glow: { r: 50, a: 0.85, color: "#ffa040" }, cloud: ["#ffd488", "#ff8c50", "#d44c40", "#8c3444"], streak: ["#ff9450", "#e4503c"],
      light: { sun: "#ff9250", shade: "#96689c", wash: 0.4, shadow: 0.66 } },
    { at: 0.725, sky: [[0, "#54206c"], [24, "#86246c"], [58, "#b02c68"], [92, "#d44460"], [101, "#ff7c74"], [113, "#ffa88c"]], glow: { r: 40, a: 0.6, color: "#ff7c60", xy: [114, 98] }, cloud: ["#ff9c98", "#dc5480", "#8c306c", "#542460"], streak: ["#f06488", "#a83478"],
      light: { sun: "#ff8490", shade: "#8858a4", wash: 0.42, shadow: 1 } },
    { at: 0.815, sky: [[0, "#2a1866"], [24, "#4c2490"], [58, "#6c2ea4"], [92, "#9440ac"], [101, "#d068bc"], [113, "#f090c0"]], cloud: ["#c07cd8", "#8048b0", "#50308c", "#34206c"], streak: ["#9048b8", "#5c309c"],
      light: { sun: "#b870cc", shade: "#6650a8", wash: 0.44, shadow: 1, near: 1.08 } },
    { at: 0.9, sky: [[0, "#0c1048"], [24, "#181c6c"], [58, "#242c8c"], [92, "#3848a4"], [101, "#5468b8"], [113, "#748ccc"]], cloud: ["#7088d8", "#4458a8", "#283880", "#18245c"],
      light: { side: -1, sun: "#8698e0", shade: "#383c84", wash: 0.38, shadow: 0.35, near: 1.2 } },
    { at: 1, sky: [[0, "#03061a"], [24, "#060b28"], [58, "#0a1338"], [92, "#121f4c"], [101, "#1c2c60"], [113, "#2a3c74"]], cloud: ["#5870ac", "#304478", "#1a2850", "#0f1a3a"],
      light: { side: -1, sun: "#90a6e8", shade: "#282f64", wash: 0.34, shadow: 0, near: 1.2 } },
  ],
  sun: { r: 6, path: [[0, 10, 44], [0.09, 11, 25], [0.2, 32, 11], [0.32, 68, 8], [0.38, 86, 8], [0.44, 104, 14], [0.5, 115, 24], [0.58, 117, 44], [0.67, 115, 72], [0.75, 114, 103]],
    looks: [[0, "#fff6e4", "#ffdcb4", "#ffb8b0"], [0.16, "#fffdf0", "#fff2b8", "#c8f0f4"], [0.32, "#fffff4", "#fff4b0", "#7cc0fc"], [0.47, "#fffde0", "#fff0a0", "#ffe27c"], [0.6, "#fff2b0", "#ffd860", "#ffb040"], [0.7, "#ffe08c", "#ffb048", "#ff7c3c"]] },
  moon: { path: [[0.76, 10, 72], [0.86, 11, 40], [0.92, 11, 26], [1, 25, 18]] },
  stars: { when: [0.78, 0.99] },
  windows: { when: [0.6, 0.93], sleep: 0.95, dawn: 0.09, waves: 8 },
  events: { birds: [[0.05, 0.25, 26, 1], [0.54, 0.7, 30, -1]], pigeons: [[0.12, 0.36], [0.15, 0.31], [0.2, 0.42], [0.23, 0.46]], wash: [0.18, 0.3, 0.4, 0.5], glints: [0.05, 0.21, 0.36, 0.48],
    cat: [[0, "curl"], [0.13, "sit"], [0.6, "walkL", 77], [0.66, "sitL", 75], [0.87, "loafL", 75], [0.95, "curlL", 75]], bulbs: [0.72, 0.75], smoke: [[0.74, 0.82]] },
};
