/**
 * The Moon Phases plates, in stacking order, bottom first.
 *
 * Imported so that @rollup/plugin-url puts them inside main.js as data URLs,
 * the only route that reaches users; pixelCityArt.ts says why. The files are
 * cut by art/moon-phases/render.mjs from the approved drawing. The class names
 * are what the Moon Phases block in styles.css switches on --gp-progress, and
 * the view builds one <img> per entry, in this order.
 * tests/moonPhasesArt.test.ts keeps the list, the files, the stylesheet and
 * the view in step.
 */
import base from "./art/moon-phases/plates/base.png";
import stars0 from "./art/moon-phases/plates/stars-0.png";
import stars1 from "./art/moon-phases/plates/stars-1.png";
import stars2 from "./art/moon-phases/plates/stars-2.png";
import stars3 from "./art/moon-phases/plates/stars-3.png";
import stars4 from "./art/moon-phases/plates/stars-4.png";
import stars5 from "./art/moon-phases/plates/stars-5.png";
import shadow01 from "./art/moon-phases/plates/shadow-01.png";
import shadow02 from "./art/moon-phases/plates/shadow-02.png";
import shadow03 from "./art/moon-phases/plates/shadow-03.png";
import shadow04 from "./art/moon-phases/plates/shadow-04.png";
import shadow05 from "./art/moon-phases/plates/shadow-05.png";
import shadow06 from "./art/moon-phases/plates/shadow-06.png";
import shadow07 from "./art/moon-phases/plates/shadow-07.png";
import shadow08 from "./art/moon-phases/plates/shadow-08.png";
import shadow09 from "./art/moon-phases/plates/shadow-09.png";
import shadow10 from "./art/moon-phases/plates/shadow-10.png";
import shadow11 from "./art/moon-phases/plates/shadow-11.png";
import shadow12 from "./art/moon-phases/plates/shadow-12.png";
import shadow13 from "./art/moon-phases/plates/shadow-13.png";
import shadow14 from "./art/moon-phases/plates/shadow-14.png";
import shadow15 from "./art/moon-phases/plates/shadow-15.png";
import shadow16 from "./art/moon-phases/plates/shadow-16.png";
import shadow17 from "./art/moon-phases/plates/shadow-17.png";
import shadow18 from "./art/moon-phases/plates/shadow-18.png";
import shadow19 from "./art/moon-phases/plates/shadow-19.png";
import shadow20 from "./art/moon-phases/plates/shadow-20.png";
import shadow21 from "./art/moon-phases/plates/shadow-21.png";
import shadow22 from "./art/moon-phases/plates/shadow-22.png";
import shadow23 from "./art/moon-phases/plates/shadow-23.png";
import shadow24 from "./art/moon-phases/plates/shadow-24.png";
import shadow25 from "./art/moon-phases/plates/shadow-25.png";
import shadow26 from "./art/moon-phases/plates/shadow-26.png";
import shadow27 from "./art/moon-phases/plates/shadow-27.png";
import shadow28 from "./art/moon-phases/plates/shadow-28.png";
import shadow29 from "./art/moon-phases/plates/shadow-29.png";
import shadow30 from "./art/moon-phases/plates/shadow-30.png";
import shadow31 from "./art/moon-phases/plates/shadow-31.png";
import shadow32 from "./art/moon-phases/plates/shadow-32.png";
import shadow33 from "./art/moon-phases/plates/shadow-33.png";
import shadow34 from "./art/moon-phases/plates/shadow-34.png";
import shadow35 from "./art/moon-phases/plates/shadow-35.png";
import shadow36 from "./art/moon-phases/plates/shadow-36.png";
import shadow37 from "./art/moon-phases/plates/shadow-37.png";
import shadow38 from "./art/moon-phases/plates/shadow-38.png";
import shadow39 from "./art/moon-phases/plates/shadow-39.png";
import shadow40 from "./art/moon-phases/plates/shadow-40.png";
import shadow41 from "./art/moon-phases/plates/shadow-41.png";
import shadow42 from "./art/moon-phases/plates/shadow-42.png";
import shadow43 from "./art/moon-phases/plates/shadow-43.png";
import shadow44 from "./art/moon-phases/plates/shadow-44.png";
import shadow45 from "./art/moon-phases/plates/shadow-45.png";
import shadow46 from "./art/moon-phases/plates/shadow-46.png";
import shadow47 from "./art/moon-phases/plates/shadow-47.png";
import shadow48 from "./art/moon-phases/plates/shadow-48.png";

export interface MoonPhasesLayer {
  /** The class the theme's CSS addresses. Its suffix is the plate's file name. */
  readonly cls: string;
  /** A data URL once bundled; a plain path under vitest, which never renders it. */
  readonly src: string;
}

/**
 * Bottom to top: the sky with the full moon (never changes), six star waves
 * (0 is there from the start, 1–5 each come out at a threshold), then the dark
 * side in 48 slices. Slice k goes at progress k / 48, so all 48 show at the
 * start and none at the full moon.
 */
export const MOON_PHASES_LAYERS: readonly MoonPhasesLayer[] = [
  { cls: "gp-moon-phases-base", src: base },
  { cls: "gp-moon-phases-stars-0", src: stars0 },
  { cls: "gp-moon-phases-stars-1", src: stars1 },
  { cls: "gp-moon-phases-stars-2", src: stars2 },
  { cls: "gp-moon-phases-stars-3", src: stars3 },
  { cls: "gp-moon-phases-stars-4", src: stars4 },
  { cls: "gp-moon-phases-stars-5", src: stars5 },
  { cls: "gp-moon-phases-shadow-01", src: shadow01 },
  { cls: "gp-moon-phases-shadow-02", src: shadow02 },
  { cls: "gp-moon-phases-shadow-03", src: shadow03 },
  { cls: "gp-moon-phases-shadow-04", src: shadow04 },
  { cls: "gp-moon-phases-shadow-05", src: shadow05 },
  { cls: "gp-moon-phases-shadow-06", src: shadow06 },
  { cls: "gp-moon-phases-shadow-07", src: shadow07 },
  { cls: "gp-moon-phases-shadow-08", src: shadow08 },
  { cls: "gp-moon-phases-shadow-09", src: shadow09 },
  { cls: "gp-moon-phases-shadow-10", src: shadow10 },
  { cls: "gp-moon-phases-shadow-11", src: shadow11 },
  { cls: "gp-moon-phases-shadow-12", src: shadow12 },
  { cls: "gp-moon-phases-shadow-13", src: shadow13 },
  { cls: "gp-moon-phases-shadow-14", src: shadow14 },
  { cls: "gp-moon-phases-shadow-15", src: shadow15 },
  { cls: "gp-moon-phases-shadow-16", src: shadow16 },
  { cls: "gp-moon-phases-shadow-17", src: shadow17 },
  { cls: "gp-moon-phases-shadow-18", src: shadow18 },
  { cls: "gp-moon-phases-shadow-19", src: shadow19 },
  { cls: "gp-moon-phases-shadow-20", src: shadow20 },
  { cls: "gp-moon-phases-shadow-21", src: shadow21 },
  { cls: "gp-moon-phases-shadow-22", src: shadow22 },
  { cls: "gp-moon-phases-shadow-23", src: shadow23 },
  { cls: "gp-moon-phases-shadow-24", src: shadow24 },
  { cls: "gp-moon-phases-shadow-25", src: shadow25 },
  { cls: "gp-moon-phases-shadow-26", src: shadow26 },
  { cls: "gp-moon-phases-shadow-27", src: shadow27 },
  { cls: "gp-moon-phases-shadow-28", src: shadow28 },
  { cls: "gp-moon-phases-shadow-29", src: shadow29 },
  { cls: "gp-moon-phases-shadow-30", src: shadow30 },
  { cls: "gp-moon-phases-shadow-31", src: shadow31 },
  { cls: "gp-moon-phases-shadow-32", src: shadow32 },
  { cls: "gp-moon-phases-shadow-33", src: shadow33 },
  { cls: "gp-moon-phases-shadow-34", src: shadow34 },
  { cls: "gp-moon-phases-shadow-35", src: shadow35 },
  { cls: "gp-moon-phases-shadow-36", src: shadow36 },
  { cls: "gp-moon-phases-shadow-37", src: shadow37 },
  { cls: "gp-moon-phases-shadow-38", src: shadow38 },
  { cls: "gp-moon-phases-shadow-39", src: shadow39 },
  { cls: "gp-moon-phases-shadow-40", src: shadow40 },
  { cls: "gp-moon-phases-shadow-41", src: shadow41 },
  { cls: "gp-moon-phases-shadow-42", src: shadow42 },
  { cls: "gp-moon-phases-shadow-43", src: shadow43 },
  { cls: "gp-moon-phases-shadow-44", src: shadow44 },
  { cls: "gp-moon-phases-shadow-45", src: shadow45 },
  { cls: "gp-moon-phases-shadow-46", src: shadow46 },
  { cls: "gp-moon-phases-shadow-47", src: shadow47 },
  { cls: "gp-moon-phases-shadow-48", src: shadow48 },
];
