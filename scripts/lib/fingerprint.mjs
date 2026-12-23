/**
 * A card image's fingerprint, exactly as the cards already in the build have it.
 *
 * Three earlier bakes each carried their own copy of this arithmetic, because
 * the page compares their output cell by cell and cannot be told which script
 * made a card. A fourth copy is how one of them would eventually drift, so the
 * maths lives here once. It is the same two steps in the same order: hashes and
 * colour signature from the image itself, then a 104px WebP thumbnail, then the
 * rank grids from THAT thumbnail. Skipping the thumbnail would be simpler and
 * would make new cards systematically sharper than old ones.
 */
import sharp from 'sharp';

export const ART_WINDOW = { x: 0.09, y: 0.11, width: 0.82, height: 0.42 };
export const GRID = { full: [16, 22], art: [16, 16], coarse: [8, 11] };
export const BYTES = { hash: 16, sig: 72, full: 352, art: 256, coarse: 88 };

const window = (w, h) => ({
  left: Math.round(ART_WINDOW.x * w), top: Math.round(ART_WINDOW.y * h),
  width: Math.max(1, Math.round(ART_WINDOW.width * w)), height: Math.max(1, Math.round(ART_WINDOW.height * h)),
});

/** 64 comparisons of neighbouring cells, as 8 bytes. */
async function dHash(img) {
  const d = await img.clone().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  const out = new Uint8Array(8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (d[y * 9 + x] > d[y * 9 + x + 1]) out[y] |= 0x80 >> x;
  return out;
}

/** The mean colour of a 4x6 grid, with the light's own colour divided out. */
async function signature(img) {
  const d = await img.clone().resize(4, 6, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const mean = [0, 0, 0];
  for (let i = 0; i < 72; i++) mean[i % 3] += d[i] / 24;
  const grand = (mean[0] + mean[1] + mean[2]) / 3 || 1;
  return Uint8Array.from({ length: 72 }, (_, i) => Math.max(0, Math.min(255, Math.round((d[i] * grand) / (mean[i % 3] || 1)))));
}

/** Each cell replaced by its place in the brightness order, 0 to 255. */
export function rankNormalise(values) {
  const n = values.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a] - values[b]);
  const out = new Uint8Array(n);
  for (let r = 0; r < n; r++) out[order[r]] = Math.round((r / (n - 1)) * 255);
  return out;
}

/**
 * @param {Buffer|string} input  an image file or its bytes
 * @returns the five parts, each a Uint8Array of BYTES[part]
 */
export async function fingerprint(input) {
  let buf = typeof input === 'string' ? await sharp(input).toBuffer() : input;
  let meta = await sharp(buf).metadata();
  // A few cards are pictured lying on their side. Which way they are turned up
  // does not matter — the page reads every photo both ways up — but sideways
  // they would match nothing.
  if (meta.width > meta.height) {
    buf = await sharp(buf).rotate(90).toBuffer();
    meta = await sharp(buf).metadata();
  }
  const base = sharp(buf).removeAlpha();
  const [hashFull, hashArt, sig, thumb] = await Promise.all([
    dHash(base),
    dHash(sharp(buf).removeAlpha().extract(window(meta.width, meta.height))),
    signature(base),
    sharp(buf).removeAlpha().resize({ width: 104 }).webp({ quality: 62 }).toBuffer(),
  ]);
  const t = await sharp(thumb).metadata();
  const grid = async (img, [w, h]) => rankNormalise(Array.from(await img.greyscale().resize(w, h, { fit: 'fill' }).raw().toBuffer()));
  const [full, art, coarse] = await Promise.all([
    grid(sharp(thumb), GRID.full),
    grid(sharp(thumb).extract(window(t.width, t.height)), GRID.art),
    grid(sharp(thumb), GRID.coarse),
  ]);
  const hash = new Uint8Array(16);
  hash.set(hashFull); hash.set(hashArt, 8);
  return { hash, sig, full, art, coarse };
}

/** Bytes two to one, at sixteen levels. Returns where the next would go. */
export function nibbles(bytes, out, at) {
  for (let i = 0; i < bytes.length; i += 2) out[at + (i >> 1)] = (Math.round(bytes[i] / 17) << 4) | Math.round(bytes[i + 1] / 17);
  return at + (bytes.length >> 1);
}

/** A card's row in docs/catalogue/part-N.bin: the two rank grids the page compares. */
export function catalogueRow(f) {
  const row = new Uint8Array((BYTES.full + BYTES.art) / 2);
  nibbles(f.art, row, nibbles(f.full, row, 0));
  return row;
}
