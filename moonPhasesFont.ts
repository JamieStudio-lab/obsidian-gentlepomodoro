/**
 * The pixel face of two themes, Moon Phases and (since 0.7.7) Pixel City 2:
 * Pixelify Sans (SIL Open Font License
 * 1.1), cut to Basic Latin by art/fonts/pixelify-sans/subset.sh and inlined
 * into main.js like the plates.
 *
 * The font is a Modified Version: a subset, one redrawn glyph, digits of one
 * width. Its licence follows this comment in full, because the licence asks
 * for the copyright notice and its own text in every copy, and a user's copy
 * of the font is main.js.
 *
 * Registered from here and not with an @font-face, so that styles.css carries
 * no base64. A pop-out window is a document of its own with its own fonts,
 * which is why this is asked for per document: the view calls it at open and
 * again when the panel changes window.
 */
/*
 * The licence of the font below, as art/fonts/pixelify-sans/OFL.txt has it.
 *
 * Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans)
 *
 * This Font Software is licensed under the SIL Open Font License, Version 1.1.
 * This license is copied below, and is also available with a FAQ at:
 * https://scripts.sil.org/OFL
 *
 *
 * -----------------------------------------------------------
 * SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
 * -----------------------------------------------------------
 *
 * PREAMBLE
 * The goals of the Open Font License (OFL) are to stimulate worldwide
 * development of collaborative font projects, to support the font creation
 * efforts of academic and linguistic communities, and to provide a free and
 * open framework in which fonts may be shared and improved in partnership
 * with others.
 *
 * The OFL allows the licensed fonts to be used, studied, modified and
 * redistributed freely as long as they are not sold by themselves. The
 * fonts, including any derivative works, can be bundled, embedded,
 * redistributed and/or sold with any software provided that any reserved
 * names are not used by derivative works. The fonts and derivatives,
 * however, cannot be released under any other type of license. The
 * requirement for fonts to remain under this license does not apply
 * to any document created using the fonts or their derivatives.
 *
 * DEFINITIONS
 * "Font Software" refers to the set of files released by the Copyright
 * Holder(s) under this license and clearly marked as such. This may
 * include source files, build scripts and documentation.
 *
 * "Reserved Font Name" refers to any names specified as such after the
 * copyright statement(s).
 *
 * "Original Version" refers to the collection of Font Software components as
 * distributed by the Copyright Holder(s).
 *
 * "Modified Version" refers to any derivative made by adding to, deleting,
 * or substituting -- in part or in whole -- any of the components of the
 * Original Version, by changing formats or by porting the Font Software to a
 * new environment.
 *
 * "Author" refers to any designer, engineer, programmer, technical
 * writer or other person who contributed to the Font Software.
 *
 * PERMISSION & CONDITIONS
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of the Font Software, to use, study, copy, merge, embed, modify,
 * redistribute, and sell modified and unmodified copies of the Font
 * Software, subject to the following conditions:
 *
 * 1) Neither the Font Software nor any of its individual components,
 * in Original or Modified Versions, may be sold by itself.
 *
 * 2) Original or Modified Versions of the Font Software may be bundled,
 * redistributed and/or sold with any software, provided that each copy
 * contains the above copyright notice and this license. These can be
 * included either as stand-alone text files, human-readable headers or
 * in the appropriate machine-readable metadata fields within text or
 * binary files as long as those fields can be easily viewed by the user.
 *
 * 3) No Modified Version of the Font Software may use the Reserved Font
 * Name(s) unless explicit written permission is granted by the corresponding
 * Copyright Holder. This restriction only applies to the primary font name as
 * presented to the users.
 *
 * 4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
 * Software shall not be used to promote, endorse or advertise any
 * Modified Version, except to acknowledge the contribution(s) of the
 * Copyright Holder(s) and the Author(s) or with their explicit written
 * permission.
 *
 * 5) The Font Software, modified or unmodified, in part or in whole,
 * must be distributed entirely under this license, and must not be
 * distributed under any other license. The requirement for fonts to
 * remain under this license does not apply to any document created
 * using the Font Software.
 *
 * TERMINATION
 * This license becomes null and void if any of the above conditions are
 * not met.
 *
 * DISCLAIMER
 * THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
 * OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
 * COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 * INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
 * DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
 * FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
 * OTHER DEALINGS IN THE FONT SOFTWARE.
 */
import pixelifySans from "./art/fonts/pixelify-sans/GP-PixelifySans.woff2";
import { logger } from "./logger";

/** A private name, so it never collides with a copy the user has installed. */
export const MOON_FONT_FAMILY = "GP Pixelify Sans";

/** The documents already asked. Weak: a closed pop-out takes its entry along. */
const registered = new WeakSet<Document>();

/**
 * Each face this plugin added and the set it went into. `document.fonts`
 * outlives the plugin, and this module starts empty every time main.js is
 * run again, so without taking them back each disable and enable, and each
 * update, would leave one more copy behind.
 */
const added: Array<{ doc: Document; fonts: FontFaceSet; face: FontFace }> = [];

/** Set by `unregisterMoonFonts`: a load that lands after unload adds nothing. */
let unloaded = false;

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
    forgetClosedWindows();
    if (registered.has(doc)) return;
    registered.add(doc);
    const face = make(MOON_FONT_FAMILY, `url(${pixelifySans})`);
    // Added only once loaded, so the clock is never blank while it waits.
    face
      .load()
      .then(() => {
        if (unloaded) return;
        addFace(doc.fonts, face);
        added.push({ doc, fonts: doc.fonts, face });
      })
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

/**
 * Drops the record of a pop-out that has closed: its fonts went with it, and
 * holding its document here would keep the whole window in memory until the
 * plugin unloads.
 */
function forgetClosedWindows(): void {
  for (let i = added.length - 1; i >= 0; i--) {
    const win = added[i].doc.defaultView;
    if (!win || win.closed) added.splice(i, 1);
  }
}

/**
 * Takes back every face this plugin added, at unload. Never throws: a set
 * that belonged to a closed window may refuse, and there is nothing to do.
 */
export function unregisterMoonFonts(): void {
  unloaded = true;
  for (const { fonts, face } of added.splice(0)) {
    try {
      (fonts as FontFaceSet & { delete(face: FontFace): unknown }).delete(face);
    } catch {
      // A closed window's set: its fonts went with it.
    }
  }
}

function warnFailed(err: unknown): void {
  logger.warn("The Moon phases font did not load; using the fallback font.", err);
}
