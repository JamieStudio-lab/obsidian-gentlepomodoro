import { constants, deflateSync } from "node:zlib";

/**
 * A small indexed-PNG writer (colour type 3) for the Moon Phases plates.
 *
 * The same pixels always give the same bytes, on any machine: the plates are
 * committed and a test compares them with a fresh render.
 */

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
  const named = Buffer.concat([Buffer.from(type, "ascii"), body]);
  const out = Buffer.alloc(named.length + 8);
  out.writeUInt32BE(body.length, 0);
  named.copy(out, 4);
  out.writeUInt32BE(crc32(named), named.length + 4);
  return out;
}

/**
 * The palette is the colours present, in reading order, never padded. Clear
 * pixels share one entry, placed first so that tRNS is a single byte. Partial
 * alpha is refused: the art is hard-edged, so it can only be a mistake.
 *
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgba
 * @param {number} [strategy] how to deflate; the default gives the same bytes on any machine
 * @returns {Buffer}
 */
export function encodeIndexed(width, height, rgba, strategy = constants.Z_RLE) {
  if (rgba.length !== width * height * 4) throw new Error("rgba does not match width x height");
  const CLEAR = -1;
  const keys = new Array(width * height);
  for (let i = 0; i < keys.length; i++) {
    const [r, g, b, a] = rgba.subarray(i * 4, i * 4 + 4);
    if (a !== 0 && a !== 255) throw new Error(`pixel ${i} is partly transparent`);
    keys[i] = a === 0 ? CLEAR : (r << 16) | (g << 8) | b;
  }
  const present = new Set(keys);
  const hasClear = present.delete(CLEAR);
  const colours = hasClear ? [CLEAR, ...present] : [...present];
  if (colours.length > 256) throw new Error(`${colours.length} colours; a palette holds 256`);
  const index = new Map(colours.map((c, i) => [c, i]));

  const depth = [1, 2, 4, 8].find((d) => colours.length <= 1 << d);
  const stride = Math.ceil((width * depth) / 8);
  const raw = Buffer.alloc(height * (stride + 1)); // each row's first byte is its filter: 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      raw[y * (stride + 1) + 1 + (bit >> 3)] |=
        index.get(keys[y * width + x]) << (8 - depth - (bit & 7));
    }
  }

  const header = Buffer.alloc(13); // compression, filter method and interlace stay 0
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = 3;
  const palette = Buffer.from(
    colours.flatMap((c) => (c === CLEAR ? [0, 0, 0] : [c >> 16, (c >> 8) & 255, c & 255]))
  );

  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("PLTE", palette),
    ...(hasClear ? [chunk("tRNS", Buffer.from([0]))] : []),
    // Z_RLE, not the default strategy: the default finds its matches through a
    // hash that Node's zlib computes with CPU instructions, so its output may
    // differ between a Mac and CI. Run-length matching uses no hash.
    chunk("IDAT", deflateSync(raw, { level: 9, strategy })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
