/**
 * The Moon Phases theme's pixel face: Pixelify Sans (SIL Open Font License
 * 1.1), cut to Basic Latin by art/fonts/pixelify-sans/subset.sh and inlined
 * into main.js like the plates.
 *
 * Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans)
 * SIL Open Font License 1.1, https://openfontlicense.org
 *
 * Registered from here and not with an @font-face, so that styles.css carries
 * no base64. A pop-out window is a document of its own with its own fonts,
 * which is why this is asked for per document: the view calls it at open and
 * again when the panel changes window.
 */
import pixelifySans from "./art/fonts/pixelify-sans/GP-PixelifySans.woff2";
import { logger } from "./logger";

/** A private name, so it never collides with a copy the user has installed. */
export const MOON_FONT_FAMILY = "GP Pixelify Sans";

/** The documents already asked. Weak: a closed pop-out takes its entry along. */
const registered = new WeakSet<Document>();

/**
 * Adds the face to `doc`, once per document. Never throws: without it the text
 * falls back to the rounded stack, so a failure is one line in the console.
 */
export function registerMoonFont(
  doc: Document,
  make: (family: string, source: string) => FontFace = (family, source) =>
    makeFace(doc, family, source)
): void {
  try {
    if (registered.has(doc)) return;
    registered.add(doc);
    const face = make(MOON_FONT_FAMILY, `url(${pixelifySans})`);
    // Added only once loaded, so the clock is never blank while it waits.
    face
      .load()
      .then(() => addFace(doc.fonts, face))
      .catch(warnFailed);
  } catch (err) {
    warnFailed(err);
  }
}

/**
 * The document's own window makes its face. The range is the file's weight
 * axis: without it the face counts as 400 only, and the browser would thicken
 * that artificially for the clock (600) and the label (700).
 */
function makeFace(doc: Document, family: string, source: string): FontFace {
  const win = doc.defaultView;
  if (!win) throw new Error("the document has no window");
  return new win.FontFace(family, source, { weight: "400 700" });
}

/** TypeScript's DOM library leaves out the set's own `add`. */
function addFace(fonts: FontFaceSet, face: FontFace): void {
  (fonts as FontFaceSet & { add(face: FontFace): unknown }).add(face);
}

function warnFailed(err: unknown): void {
  logger.warn("The Moon phases font did not load; using the fallback font.", err);
}
