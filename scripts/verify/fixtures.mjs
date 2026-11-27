/**
 * Deterministic test fixtures for the scanner's browser checks.
 *
 *   node scripts/verify/fixtures.mjs           build the standard set
 *
 * Everything here is generated from the official card images in
 * test-fixtures/cards/ (scripts/fetch-fixtures.ts) into test-fixtures/generated/,
 * which is gitignored. Generation is deterministic — a seeded PRNG, fixed
 * parameters — and each output's name carries a hash of its parameters, so a
 * suite asking for the same photo twice gets the same file, and asking for a
 * different one can never be handed a stale file of the same name.
 */

import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS_DIR, GENERATED_DIR } from './lib.mjs';

/** Mirrors FIXTURE_IDS in scripts/fetch-fixtures.ts. */
export const FIXTURE_CARDS = ['base1-2', 'base1-4', 'base1-58', 'xy7-54', 'sm12-241', 'swsh45-18', 'swsh4-188', 'sv3pt5-6'];

export function cardImage(id) {
  const file = join(CARDS_DIR, id + '.png');
  if (!existsSync(file)) {
    throw new Error('missing fixture ' + file + ' — run `npx tsx scripts/fetch-fixtures.ts`');
  }
  return file;
}

export const missingCards = () => FIXTURE_CARDS.filter((id) => !existsSync(join(CARDS_DIR, id + '.png')));

const keyOf = (kind, params) => kind + '-' +
  createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 10);

async function cached(name, build) {
  mkdirSync(GENERATED_DIR, { recursive: true });
  const file = join(GENERATED_DIR, name);
  if (existsSync(file)) return file;
  const tmp = file + '.part';
  await build(tmp);
  renameSync(tmp, file);
  return file;
}

/** mulberry32: small, seeded, and the same on every machine. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------------ */
/* Backgrounds                                                                */
/* ------------------------------------------------------------------------ */

/**
 * What a card is photographed on. Each is a raw RGB buffer.
 *   cloth  mid blue-grey with a fine weave — the ordinary case
 *   pale   light beige linen — the hard control: it carries LESS ink than a
 *          yellow border, so leaving the card can look like losing ink
 *   dark   dark wood grain
 *   desk   warm mid-tone with coarse texture
 */
export function background(kind, width, height, seed = 7) {
  const tone = {
    cloth: [118, 126, 140], pale: [222, 214, 198], dark: [52, 40, 32], desk: [150, 126, 98],
  }[kind];
  if (!tone) throw new Error('unknown background ' + kind);
  const r = rng(seed);
  const px = Buffer.alloc(width * height * 3);
  const grain = kind === 'dark' ? 14 : kind === 'desk' ? 18 : 9;
  for (let y = 0; y < height; y++) {
    // A slow vertical drift, the way a surface is never evenly lit.
    const light = 1 + 0.06 * Math.sin(y / height * Math.PI * 1.3 + seed);
    for (let x = 0; x < width; x++) {
      let n = (r() - 0.5) * grain;
      if (kind === 'cloth' || kind === 'pale') n += ((x + y) % 4 < 2 ? 3 : -3) + ((x - y) % 6 < 3 ? 2 : -2);
      if (kind === 'dark') n += 10 * Math.sin(x / 37 + 3 * Math.sin(y / 211));
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) px[i + c] = Math.max(0, Math.min(255, Math.round(tone[c] * light + n)));
    }
  }
  return px;
}

/* ------------------------------------------------------------------------ */
/* Photos                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * A photograph of a card lying on a surface.
 *
 *   fill     card height as a fraction of the frame height (0.55)
 *   angle    in-plane rotation in degrees (0); 180 is a card held upside down
 *   dx, dy   offset of the card centre, as fractions of the frame (0)
 *   blur     gaussian sigma applied to the whole frame afterwards (0)
 *   glare    { x, y, r, strength } in card-relative units, a specular patch (null)
 *   bg       background kind (cloth)
 *   width, height   frame size (4032 x 3024, a phone's landscape photo)
 *   quality  JPEG quality (90)
 *   source   a path to use instead of the fixture card image (e.g. a worn card)
 */
export async function photo(id, opts = {}) {
  const p = {
    fill: 0.55, angle: 0, dx: 0, dy: 0, blur: 0, glare: null, bg: 'cloth',
    width: 4032, height: 3024, quality: 90, seed: 7, source: null, ...opts,
  };
  const src = p.source || cardImage(id);
  return cached(keyOf('photo-' + id, { ...p, v: 1 }) + '.jpg', async (out) => {
    const cardH = Math.round(p.height * p.fill);
    let cardBuf = await sharp(src).ensureAlpha().resize({ height: cardH }).png().toBuffer();
    if (p.glare) {
      const meta = await sharp(cardBuf).metadata();
      const g = p.glare;
      const svg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">` +
        `<defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="${g.strength ?? 0.9}"/>` +
        `<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
        `<ellipse cx="${g.x * meta.width}" cy="${g.y * meta.height}" rx="${g.r * meta.width}" ry="${g.r * meta.width * 0.7}" fill="url(#g)"/></svg>`);
      // 'atop' paints only where the card is, so its rounded corners stay clear.
      cardBuf = await sharp(cardBuf).composite([{ input: svg, blend: 'atop' }]).png().toBuffer();
    }
    if (p.angle) {
      cardBuf = await sharp(cardBuf).rotate(p.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    }
    const cm = await sharp(cardBuf).metadata();
    const left = Math.round((p.width - cm.width) / 2 + p.dx * p.width);
    const top = Math.round((p.height - cm.height) / 2 + p.dy * p.height);
    const bg = background(p.bg, p.width, p.height, p.seed);
    let frame = await sharp(bg, { raw: { width: p.width, height: p.height, channels: 3 } })
      .composite([{ input: cardBuf, left, top }])
      .png().toBuffer();
    if (p.blur) frame = await sharp(frame).blur(p.blur).png().toBuffer();
    await sharp(frame).jpeg({ quality: p.quality }).toFile(out);
  });
}

/* ------------------------------------------------------------------------ */
/* Wear: flattened cards with known damage                                    */
/* ------------------------------------------------------------------------ */

/**
 * The original smooth-gradient wear set, kept so the measurement's history is
 * still checkable. It is NOT a model of real wear: real whitening is patchy,
 * concentrated at corners, and never a clean ramp along a whole edge.
 *   clean, worn-light, worn-heavy, worn-left-only, pale-border, blurred
 */
export async function legacyWear(name, id = 'base1-4') {
  return cached(keyOf('wear-' + name + '-' + id, { v: 1 }) + '.png', async (out) => {
    const base = await sharp(cardImage(id)).removeAlpha().resize({ width: 1500 }).toBuffer();
    const meta = await sharp(base).metadata();
    const W = meta.width;
    const raw = async (buf) => sharp(buf).raw().toBuffer({ resolveWithObject: true });
    const wear = async (depth, amount, sides) => {
      const { data, info } = await raw(base);
      const px = Buffer.from(data);
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          const d = Math.min(
            sides.includes('left') ? x : 1e9, sides.includes('right') ? info.width - 1 - x : 1e9,
            sides.includes('top') ? y : 1e9, sides.includes('bottom') ? info.height - 1 - y : 1e9);
          const t = (d < depth ? 1 - d / depth : 0) * amount;
          if (t <= 0) continue;
          const i = (y * info.width + x) * info.channels;
          for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * (1 - t) + 236 * t);
        }
      }
      return sharp(px, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
    };
    const pale = async () => {
      const { data, info } = await raw(base);
      const px = Buffer.from(data);
      const band = Math.round(info.width * 0.035);
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (Math.min(x, info.width - 1 - x, y, info.height - 1 - y) >= band) continue;
          const i = (y * info.width + x) * info.channels;
          for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * 0.35 + 226 * 0.65);
        }
      }
      return sharp(px, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
    };
    const all = ['left', 'right', 'top', 'bottom'];
    const make = {
      clean: async () => base,
      'worn-light': () => wear(Math.round(W * 0.010), 0.55, all),
      'worn-heavy': () => wear(Math.round(W * 0.018), 0.92, all),
      'worn-left-only': () => wear(Math.round(W * 0.018), 0.92, ['left']),
      'pale-border': pale,
      blurred: () => sharp(base).blur(4).png().toBuffer(),
    }[name];
    if (!make) throw new Error('unknown legacy wear fixture ' + name);
    await sharp(await make()).png().toFile(out);
  });
}

/* ------------------------------------------------------------------------ */
/* Camera feeds                                                               */
/* ------------------------------------------------------------------------ */

/**
 * A .y4m writer for Chromium's fake camera (--use-file-for-fake-video-capture),
 * which plays the file on a loop. Frames are packed RGB; converted to 4:2:0
 * with the full-range BT.601 matrix that the C420jpeg tag declares.
 */
export function y4mWriter(path, width, height, fps = 15) {
  if (width % 2 || height % 2) throw new Error('y4m frames need even dimensions');
  const fd = openSync(path, 'w');
  writeSync(fd, `YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`);
  const ySize = width * height, cSize = (width / 2) * (height / 2);
  return {
    frame(rgb) {
      if (rgb.length !== ySize * 3) throw new Error('frame is ' + rgb.length + ' bytes, expected ' + ySize * 3);
      const out = Buffer.alloc(ySize + 2 * cSize);
      for (let i = 0, j = 0; i < ySize; i++, j += 3) {
        out[i] = Math.max(0, Math.min(255, Math.round(0.299 * rgb[j] + 0.587 * rgb[j + 1] + 0.114 * rgb[j + 2])));
      }
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          let r = 0, g = 0, b = 0;
          for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const j = ((y + oy) * width + (x + ox)) * 3;
            r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2];
          }
          r /= 4; g /= 4; b /= 4;
          const k = (y / 2) * (width / 2) + x / 2;
          out[ySize + k] = Math.max(0, Math.min(255, Math.round(-0.168736 * r - 0.331264 * g + 0.5 * b + 128)));
          out[ySize + cSize + k] = Math.max(0, Math.min(255, Math.round(0.5 * r - 0.418688 * g - 0.081312 * b + 128)));
        }
      }
      writeSync(fd, 'FRAME\n');
      writeSync(fd, out);
    },
    close() { closeSync(fd); },
  };
}

/**
 * A live-camera feed: a card held in front of the lens, with a little hand
 * shake so the frames are not identical.
 *
 *   id       card fixture, or null for an empty scene
 *   fill     card height / frame height (0.6)
 *   blur     sigma over the whole frame — a lens that cannot resolve (0)
 *   bg       background (cloth)
 *   width, height, frames, fps   (1080 x 1440, 60 frames, 15 fps)
 */
export async function feed(id, opts = {}) {
  const p = { fill: 0.6, blur: 0, bg: 'cloth', width: 1080, height: 1440, frames: 60, fps: 15, angle: 0, seed: 11, ...opts };
  return cached(keyOf('feed-' + (id || 'empty'), { ...p, v: 1 }) + '.y4m', async (out) => {
    const bg = background(p.bg, p.width, p.height, p.seed);
    let card = null, cm = null;
    if (id) {
      card = await sharp(cardImage(id)).ensureAlpha().resize({ height: Math.round(p.height * p.fill) }).png().toBuffer();
      if (p.angle) card = await sharp(card).rotate(p.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      cm = await sharp(card).metadata();
    }
    const w = y4mWriter(out, p.width, p.height, p.fps);
    try {
      for (let i = 0; i < p.frames; i++) {
        let img = sharp(bg, { raw: { width: p.width, height: p.height, channels: 3 } });
        if (card) {
          const dx = (i % 3) - 1, dy = i % 2;
          img = img.composite([{ input: card, left: Math.round((p.width - cm.width) / 2 + dx), top: Math.round((p.height - cm.height) / 2 + dy) }]);
        }
        let buf = await img.png().toBuffer();
        // Blur AFTER compositing: a subject inside the lens's near limit is soft
        // across the whole frame, not a sharp card pasted onto a soft desk.
        if (p.blur) buf = await sharp(buf).blur(p.blur).png().toBuffer();
        const { data } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        w.frame(data);
      }
    } finally {
      w.close();
    }
  });
}

/* ------------------------------------------------------------------------ */

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const missing = missingCards();
  if (missing.length) {
    console.error('missing card fixtures: ' + missing.join(', ') + ' — run `npx tsx scripts/fetch-fixtures.ts`');
    process.exit(1);
  }
  const made = [];
  for (const id of FIXTURE_CARDS) made.push(await photo(id));
  for (const n of ['clean', 'worn-light', 'worn-heavy', 'worn-left-only', 'pale-border', 'blurred']) made.push(await legacyWear(n));
  made.push(await feed(null), await feed('base1-4'));
  console.log('fixtures ready (' + made.length + ') in ' + GENERATED_DIR);
}
