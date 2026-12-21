import { inflateSync } from "node:zlib";

/**
 * A minimal reader for the PNGs art/moon-phases/png.mjs writes, so the plate
 * tests can look at pixels without a new dependency. It reads exactly one kind
 * of file (indexed colour, no interlace, filter 0 on every row) and throws on
 * anything else: a plate that is some other kind of PNG did not come from the
 * generator, and guessing at it would hide that.
 */

const SIGNATURE = "89504e470d0a1a0a";
const INDEXED = 3;

export function decodeIndexed(bytes: Uint8Array): {
  width: number;
  height: number;
  rgba: Uint8Array;
} {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (file.subarray(0, 8).toString("hex") !== SIGNATURE) throw new Error("not a PNG");

  let header: Buffer | null = null;
  let palette: Buffer | null = null;
  let alpha: Buffer = Buffer.alloc(0);
  const data: Buffer[] = [];
  for (let at = 8; at < file.length; ) {
    const length = file.readUInt32BE(at);
    const type = file.toString("ascii", at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header = body;
    else if (type === "PLTE") palette = body;
    else if (type === "tRNS") alpha = body;
    else if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  if (!header) throw new Error("no IHDR chunk");
  if (header[9] !== INDEXED) throw new Error(`colour type ${header[9]}, expected 3 (indexed)`);
  if (!palette) throw new Error("no PLTE chunk");
  if (header[12] !== 0) throw new Error("interlaced");

  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const depth = header[8];
  const stride = Math.ceil((width * depth) / 8);
  const raw = inflateSync(Buffer.concat(data));
  if (raw.length !== height * (stride + 1)) throw new Error("wrong amount of pixel data");

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    if (raw[row] !== 0) throw new Error(`row ${y} uses filter ${raw[row]}, expected 0`);
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      const byte = raw[row + 1 + (bit >> 3)];
      const index = (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      if (index * 3 >= palette.length) throw new Error(`pixel ${x},${y} is outside the palette`);
      const o = (y * width + x) * 4;
      rgba.set(palette.subarray(index * 3, index * 3 + 3), o);
      rgba[o + 3] = index < alpha.length ? alpha[index] : 255;
    }
  }
  return { width, height, rgba };
}
