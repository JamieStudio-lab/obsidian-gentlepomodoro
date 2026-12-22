// The art the maintainer chose on 2026-12-21 (lineup round 2, variant sky-silver).
// This is the BODY of a factory: new Function(body)() returns draw(ctx, p), ctx = 2D context of a 128x128 canvas.
// Kept verbatim; do not tidy. See SPEC.md.
var N = 128, CX = 64, CY = 64, R = 57, D = Math.PI / 180;
// 14 colours. LIT[0..2] are bold (never used in the text zone), LIT[3..6] are zone-safe.
var LIT = ["#5b6a85", "#7f8ea7", "#9ca9be", "#b7c2d3", "#ccd5e2", "#e2e8f0", "#f8fbff"];
var DRK = ["#131a2b", "#1c2438", "#273148", "#333f59"];
var SKY = ["#04060f", "#080c1b", "#0e1529"];
function rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
var cL = LIT.map(rgb), cD = DRK.map(rgb), cS = SKY.map(rgb);
var seed = 7331;
function rnd() { seed = (seed + 0x6D2B79F5) | 0; var t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
var G = []; for (var i = 0; i < 4096; i++) G.push(rnd());
function noise(x, y) {
  var a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  function g(i, j) { return G[((i & 63) + (j & 63) * 64)]; }
  return (g(a, b) * (1 - u) + g(a + 1, b) * u) * (1 - v) + (g(a, b + 1) * (1 - u) + g(a + 1, b + 1) * u) * v;
}
function ss(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }
var B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function bay(x, y) { return (B4[(x & 3) + (y & 3) * 4] + 0.5) / 16 - 0.5; }
// a point on the near side from latitude / longitude, x east, y north, z to the viewer
function at(la, lo) { return [Math.cos(la * D) * Math.sin(lo * D), Math.sin(la * D), Math.cos(la * D) * Math.cos(lo * D)]; }
function ang(p, c) { return Math.acos(Math.min(1, p[0] * c[0] + p[1] * c[1] + p[2] * c[2])) / D; }
// maria: lat, lon, angular radius, depth
var SEA = [
  [34, -17, 18, 1], [44, -31, 6, 1],                                   // Imbrium, Iridum
  [27, 18, 10.5, 1],                                                    // Serenitatis
  [10, 27, 11, 1.1], [6, 37, 9.5, 1.1], [16, 34, 7, 1], [0, 27, 6, 1],   // Tranquillitatis
  [17, 58, 8.5, 1.2], [17, 63, 7.5, 1.2],                               // Crisium
  [-3, 50, 8.5, .9], [-11, 53, 7, .9], [-17, 54, 4.5, .9],              // Fecunditatis
  [-15, 35, 6, .9],                                                     // Nectaris
  [57, -34, 4, .8], [59, -20, 3.7, .8], [59, -5, 3.7, .8], [57, 10, 4, .8], [54, 24, 4, .8], // Frigoris
  [42, -57, 10, 1], [27, -58, 12, 1.1], [12, -56, 13, 1.1], [0, -48, 11, 1.1], [13, -42, 8, 1], [-10, -44, 7, 1], // Procellarum
  [4, -30, 8, .9], [-10, -24, 8, .9],                                   // Insularum, Cognitum
  [-20, -15, 9, .95], [-24, -22, 7, .95],                               // Nubium
  [-24, -39, 7, 1.15],                                                  // Humorum
  [13, 3.5, 5, .8], [2, 0, 4, .7],                                      // Vaporum, Medii
  [-5, -68, 3.6, 1.3], [51.5, -9, 2.6, 1.3], [57, 80, 6, 1], [2, 86, 6, 1] // Grimaldi, Plato, limb seas
].map(function (s) { return { c: at(s[0], s[1]), r: s[2], d: s[3] }; });
// craters: lat, lon, angular radius, strength, central peak
var CR = [
  [-43, -11, 5.2, 1.4, 1], [9.7, -20, 4.6, 1.3, 1], [8, -38, 2.9, 1.2, 0], [23.7, -47, 3, 1.2, 0],
  [-58, -14, 6, 1, 0], [-54, 0, 3.6, .8, 0], [-50, -26, 4, .9, 0], [-8, -2, 4.8, .9, 0], [-15, -3, 3.8, .95, 1], [-21, -2, 3.2, 1, 0],
  [-11.4, 26.4, 4, 1.1, 1], [-17, 22, 3.4, .9, 0], [-18, 24, 2.6, .8, 0], [-9, 61, 4, 1, 1], [-25, 60, 5, 1, 1], [-36, 60, 4.5, 1, 0],
  [30, -4, 3.4, 1, 0], [50, 17, 3, 1, 0], [44, 16, 2.6, .95, 0], [32, 30, 3, .9, 0], [46, 44, 3.2, 1, 0], [47, 39, 2.6, 1, 0],
  [-44, -55, 6, .9, 0], [-17.5, -40, 3.2, .9, 0], [-30, -61, 3.4, .9, 0], [-51, 5, 3.2, .8, 0], [-42, 14, 4, .9, 0], [-40, 5, 3, .8, 0],
  [-33, 1, 3.8, .8, 0], [-28, 1, 3, .7, 0], [-30, 34, 3, .8, 0], [-45, 40, 3.8, 1, 0], [-50, 28, 3, .9, 0], [-70, 5, 4, 1, 0],
  [-66, -40, 4.5, 1, 0], [-67, 38, 4, 1, 0], [-56, 55, 4, 1, 0], [16, 47, 1.8, 1.2, 0], [28, 56, 4, .9, 0], [38, 60, 3.6, 1, 0],
  [72, 10, 4, 1, 0], [70, -40, 4, 1, 0], [66, 42, 4, 1, 0], [-21, 14, 2.6, .7, 0], [-5, 14, 2.4, .7, 0], [6, 72, 4, 1, 0],
  [-6, 5, 2.4, .7, 0], [-36, -40, 3, .9, 0], [-36, -26, 3, .8, 0], [-22, 45, 2.6, .8, 0], [49, -70, 5, 1, 0], [-20, -72, 4, 1, 0], [21, -11, 1.8, .7, 0], [37, 2, 1.8, .7, 0]
];
// small craters scattered over the southern and far highlands
for (i = 0; i < 70; i++) {
  var la = -78 + rnd() * 74, lo = -25 + rnd() * 100;
  if (i % 4 === 0) { la = 30 + rnd() * 45; lo = 20 + rnd() * 55; }
  if (i % 7 === 0) { la = -25 - rnd() * 45; lo = -75 + rnd() * 50; }
  if (ang(at(la, lo), at(-43, -11)) < 13) continue; // keep Tycho clear
  CR.push([la, lo, 1.5 + rnd() * 1.2, .75, 0]);
}
CR = CR.map(function (c) { return { c: at(c[0], c[1]), r: c[2], s: c[3], k: c[4] }; });
// ray systems: centre, bearings (degrees from north, clockwise) with reach
function sys(la, lo, w, rays) {
  var c = at(la, lo), e = [Math.cos(lo * D), 0, -Math.sin(lo * D)];
  var n = [-Math.sin(la * D) * Math.sin(lo * D), Math.cos(la * D), -Math.sin(la * D) * Math.cos(lo * D)];
  return { c: c, e: e, n: n, w: w, rays: rays };
}
var RAY = [
  sys(-43, -11, 1.15, [[12, 62], [32, 85], [52, 48], [78, 60], [112, 38], [150, 30], [205, 30], [246, 42], [284, 46], [318, 58], [345, 34]]),
  sys(9.7, -20, 1, [[10, 13], [55, 12], [95, 14], [140, 12], [185, 15], [230, 13], [275, 16], [325, 14]]),
  sys(8, -38, .8, [[30, 9], [100, 10], [170, 9], [240, 10], [310, 9]]),
  sys(23.7, -47, .8, [[70, 9], [150, 9], [220, 8]]),
  sys(16, 47, .7, [[20, 10], [75, 9], [330, 9]])
];
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
// per-pixel result: palette index lit, palette index dark, or sky
var isM = new Uint8Array(N * N), iL = new Uint8Array(N * N), iD = new Uint8Array(N * N), iS = new Uint8Array(N * N);
var LX = 0.86, LY = 0.5; // light comes from the right, a little above
for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
  var o = y * N + x, dx = (x + .5 - CX) / R, dy = -(y + .5 - CY) / R, rr = dx * dx + dy * dy, b = bay(x, y);
  if (rr >= 1) {
    var band = noise(x / 15 + 3, y / 15 + 9) * .7 + noise(x / 6, y / 6) * .3 - Math.abs(x + y - 128 - (x - y) * .15) / 260;
    iS[o] = band + b * .16 > .56 ? 2 : band + b * .16 > .34 ? 1 : 0;
    continue;
  }
  isM[o] = 1;
  var p = [dx, dy, Math.sqrt(1 - rr)], rad = Math.sqrt(rr);
  // shaped shorelines: warp the angular distance with two octaves of noise
  var w = (noise(x / 7, y / 7) - .5) * 7 + (noise(x / 2.6 + 20, y / 2.6) - .5) * 5, sea = 0;
  for (i = 0; i < SEA.length; i++) {
    var e = SEA[i].r - ang(p, SEA[i].c) + w * Math.min(1, SEA[i].r / 9);
    if (e > 0) sea = Math.max(sea, SEA[i].d * (.72 + .28 * ss(0, 4, e)));
  }
  var h = .62 + (noise(x / 9 + 40, y / 9) - .5) * .26 + (noise(x / 3.2, y / 3.2 + 30) - .5) * .20;
  var v = h - sea * (.46 + (noise(x / 7 + 11, y / 7 + 5) - .5) * .34);
  // rays
  for (i = 0; i < RAY.length; i++) {
    var S = RAY[i], q = ang(p, S.c), az = Math.atan2(dot(p, S.e), dot(p, S.n)) / D;
    for (var j = 0; j < S.rays.length; j++) {
      var da = Math.abs(((az - S.rays[j][0]) % 360 + 540) % 360 - 180), L = S.rays[j][1];
      if (q < L && da < 90) {
        var off = Math.sin(da * D) * Math.sin(q * D) / D, f = 1 - off / (S.w * (1 + q / 40));
        if (f > 0) v += .38 * Math.min(1, f * 1.8) * (1 - q / L * .6) * (noise(x / 3 + j * 7, y / 3) > .28 ? 1 : .25);
      }
    }
    v += (i ? .10 : .22) * (1 - ss(S.w * 4, S.w * 8, q));
  }
  // craters
  var cut = 0, inC = 0;
  for (i = 0; i < CR.length; i++) {
    var C = CR[i], a = ang(p, C.c) / C.r;
    if (a > 1.45) continue;
    inC = Math.max(inC, C.s);
    var ux = dx - C.c[0], uy = dy - C.c[1], ul = Math.sqrt(ux * ux + uy * uy) || 1, l = (ux * LX + uy * LY) / ul;
    if (a < .62) { v += (-.12 - l * .14 * a) * C.s; if (C.k && a < .3) v += .5; }
    else if (a < 1.02) { v += (l > 0 ? -.60 * l : -.42 * l) * C.s; if (l > .25) cut = Math.max(cut, l * C.s); }
    else v += (l > 0 ? .42 * l : .16 * l) * C.s * (1.45 - a) / .43;
  }
  // sphere shading: soft falloff away from the light and at the limb
  var bold = 0, zx = Math.max(20 - x, x - 108, 0), zy = Math.max(32 - y, y - 96, 0), zd = Math.sqrt(zx * zx + zy * zy);
  if (zd > 0) bold = ss(0, 13, zd);
  var shade = dx * LX + dy * LY;
  v -= ss(.80, 1.02, rad) * (.20 - shade * .16) + ss(.1, 1, -shade) * .08;
  // tone: 0..1 maps to the 4 safe tones; the bold ramp reaches further down
  var t = 3 + Math.max(-.2, v) * 3.6 - .15;
  if (bold > 0) t -= bold * (sea * 1.0 + ss(.86, 1, rad) * (.9 - shade * .7));
  if (zd > 0) t -= ss(0, 3, zd) * cut * 2.1;
  var k = Math.round(t + b * (inC > .85 ? .15 : .44));
  iL[o] = Math.max(zd > 0 ? 0 : 3, Math.min(6, k));
  var dv = v * 3.1 + b * .5 + ss(.93, 1, rad) * .7;
  iD[o] = Math.max(0, Math.min(3, Math.round(dv)));
}
// stars: x, y, size (3 sparkle, 2 plus, 1 dot, 0 faint dot), threshold in p
var ST = [[15, 17, 3, 0], [113, 109, 3, 0], [110, 14, 2, 0], [17, 112, 2, .1], [22, 9, 1, 0], [8, 28, 1, .2], [30, 4, 0, .35], [103, 6, 1, .3],
  [120, 24, 1, 0], [115, 22, 0, .5], [119, 34, 0, .15], [8, 98, 1, 0], [11, 104, 0, .4], [27, 121, 1, .25], [24, 114, 0, .6], [36, 124, 0, 0],
  [101, 122, 1, 0], [121, 98, 1, .45], [106, 116, 0, .7], [46, 3, 1, .55], [84, 3, 0, 0], [3, 45, 0, .1], [3, 78, 1, .65], [124, 50, 1, .8], [125, 84, 0, .2],
  [52, 125, 0, .75], [80, 125, 1, .85], [9, 21, 0, .9], [104, 12, 0, .8], [23, 17, 0, .7], [18, 23, 0, .15], [119, 104, 0, .3], [12, 116, 0, .5], [66, 3, 0, .4]];
return function draw(ctx, p) {
  p = Math.max(0, Math.min(1, +p || 0));
  var im = ctx.createImageData(N, N), d = im.data, K = Math.cos((.16 + p * .84) * Math.PI);
  function put(x, y, c) {
    var o = y * N + x;
    if (x < 0 || y < 0 || x >= N || y >= N || isM[o]) return;
    d[o * 4] = c[0]; d[o * 4 + 1] = c[1]; d[o * 4 + 2] = c[2];
  }
  for (var y = 0; y < N; y++) {
    var yy = y + .5 - CY, edge = CX + K * Math.sqrt(Math.max(0, R * R - yy * yy)) - 1e-6;
    for (var x = 0; x < N; x++) {
      var o = y * N + x, c;
      if (isM[o]) c = x + .5 >= edge ? cL[iL[o]] : cD[iD[o]];
      else c = cS[iS[o]];
      o *= 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
  }
  for (var i = 0; i < ST.length; i++) {
    var s = ST[i], X = s[0], Y = s[1], z = s[2];
    if (p < s[3]) continue;
    for (var a = z; a > 0 && z > 1; a--) {
      var q = a === z ? cL[0] : a === 2 ? cL[1] : cL[3];
      if (z === 2) q = a === 2 ? cL[0] : cL[2];
      put(X + a, Y, q); put(X - a, Y, q); put(X, Y + a, q); put(X, Y - a, q);
    }
    put(X, Y, z === 0 ? cL[0] : z === 1 ? cL[3] : cL[6]);
  }
  ctx.putImageData(im, 0, 0);
};
