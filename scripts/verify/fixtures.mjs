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
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cachePathFor, CARDS_DIR, DOCS, download, FIXTURES, GENERATED_DIR, liveRecord } from './lib.mjs';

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
  const tmp = file + '.' + process.pid + '.part';      // two suites may want the same new one at once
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
 *   paper  a sheet of white paper; cream, one of a notebook
 */
export function background(kind, width, height, seed = 7) {
  const tone = {
    cloth: [118, 126, 140], pale: [222, 214, 198], dark: [52, 40, 32], desk: [150, 126, 98], paper: [240, 239, 236], cream: [229, 224, 212],
  }[kind];
  if (!tone) throw new Error('unknown background ' + kind);
  const r = rng(seed);
  const px = Buffer.alloc(width * height * 3);
  const grain = kind === 'dark' ? 14 : kind === 'desk' ? 18 : kind === 'paper' || kind === 'cream' ? 5 : 9;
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

/** A photograph of a table with nothing on it. */
export async function bareTable(bg = 'dark') {
  const p = { bg, width: 4032, height: 3024, seed: 7 };
  return cached(keyOf('table-' + bg, { ...p, v: 1 }) + '.jpg', (out) => sharp(background(bg, p.width, p.height, p.seed), { raw: { width: p.width, height: p.height, channels: 3 } }).jpeg({ quality: 90 }).toFile(out));
}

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
 *   shadow   { x, y, soft, dark }: the card's own shadow on the table, in mm to one side, how soft in mm, how dark (none)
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
    const bg = background(p.bg, p.width, p.height, p.seed), under = [];
    if (p.shadow) {
      const mm = cardH / 88, { x = 0.5, y = 0.8, soft = 0.6, dark = 0.35 } = p.shadow, pad = Math.ceil(3 * soft * mm + 2);
      const cast = await sharp(cardBuf).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).linear([0, 0, 0, dark], [0, 0, 0, 0]).blur(Math.max(0.3, soft * mm)).png().toBuffer();
      under.push({ input: cast, left: left - pad + Math.round(x * mm), top: top - pad + Math.round(y * mm) });
    }
    let frame = await sharp(bg, { raw: { width: p.width, height: p.height, channels: 3 } })
      .composite([...under, { input: cardBuf, left, top }])
      .png().toBuffer();
    if (p.blur) frame = await sharp(frame).blur(p.blur).png().toBuffer();
    await sharp(frame).jpeg({ quality: p.quality }).toFile(out);
  });
}

/** A card cut out of its photo to the edge, as sellers and scanners do; `bars` leaves the rim of the holder it lies in. `id` 'back' is the back of any. */
export async function cutOut(id, { bars = false } = {}) {
  const [w, h, left, top, cw, tone] = bars ? [1150, 1590, 30, 20, 1092, 60] : [1000, 1400, 0, 0, 1000, 10];
  const picture = id === 'back' ? join(DOCS, 'pictures', bars ? 'back-2.webp' : 'back-1.webp') : cardImage(id);
  return cached(keyOf('cut-' + id, { w, h, left, top, cw, tone, v: 1 }) + '.jpg', async (out) => {
    const rim = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="rgb(${tone},${tone},${tone + 4})"/>` +
      `<rect x="2" y="0" width="3" height="${h}" fill="#8a8a92"/><rect x="${w - 6}" y="0" width="3" height="${h}" fill="#77777f"/><rect x="0" y="4" width="${w}" height="2" fill="#6a6a70"/></svg>`);
    const card = await sharp(picture).resize(cw, Math.round(cw * 88 / 63), { fit: 'fill' }).png().toBuffer();
    await sharp(rim).composite([{ input: card, left, top }]).blur(0.8).jpeg({ quality: 90 }).toFile(out);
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
/* Realistic wear                                                             */
/* ------------------------------------------------------------------------ */

/**
 * Handling wear as it actually looks on a card's FRONT, which the smooth
 * ramps above are not:
 *  - CHIPPED, not ramped: the printed face flakes off at the cut edge in short
 *    irregular nicks, each a sharp-edged patch of bare paper;
 *  - PATCHY: light play nicks a fraction of an edge, rarely the whole of it;
 *  - worst at CORNERS: the tip of the die-cut arc frays first and furthest,
 *    and nicks cluster within a centimetre or so of each corner;
 *  - on a ROUNDED corner (die-cut radius 2.93 mm on the official scans).
 * Grades loosely follow TCGplayer's condition guide; depths in millimetres.
 */
export const WEAR_GRADES = {
  nm: { coverage: 0.02, depth: [0.06, 0.14], len: [0.2, 0.6], corner: [0.0, 0.15], cornersHit: 1 },
  lp: { coverage: 0.10, depth: [0.10, 0.30], len: [0.3, 1.5], corner: [0.20, 0.45], cornersHit: 3 },
  mp: { coverage: 0.30, depth: [0.15, 0.50], len: [0.5, 2.5], corner: [0.45, 0.90], cornersHit: 4 },
  hp: { coverage: 0.60, depth: [0.25, 0.80], len: [0.8, 4.0], corner: [0.80, 1.50], cornersHit: 4 },
};

/**
 * Where the frame lies on a picture, in its own pixels: [left, top, right,
 * bottom]; what the two borders of such a card add up to, [across, down], in mm;
 * and how far in from its edge the picture is plain border, in mm. Official
 * pictures of old cards are cropped inside the cut, so a card as wide as its
 * picture has narrower borders than any real one.
 */
const CUTS = {
  'base1-4': { frame: [20, 18.7, 582.6, 806.7], borders: [6.55, 7.5], plain: 0.4 },
  'base1-58': { frame: [19.1, 18.7, 582.1, 806.9], borders: [6.55, 7.5], plain: 0.4 },
  back: { frame: [29.7, 33.4, 568.9, 802.4], borders: [6.35, 7.33], plain: 1.3 },
};
/**
 * A card as it was cut: 63 by 88 mm, with the borders a real one has, its print
 * `off` = [right, down] mm of dead centre. id is a fixture card or 'back'.
 * A flattened, square-cornered card for wornCard's `source`, which rounds it.
 */
export async function cutCard(id, { off = [0, 0], width = 1500 } = {}) {
  const c = CUTS[id];
  if (!c) throw new Error('no cut known for ' + id);
  return cached(keyOf('cut-' + id, { off, width, v: 1 }) + '.png', async (out) => {
    const src = id === 'back' ? join(DOCS, 'pictures', 'back-1.webp') : cardImage(id);
    const { data, info } = await sharp(src).flatten({ background: '#888' }).raw().toBuffer({ resolveWithObject: true });
    const W = width, H = Math.round(width * 88 / 63), px = Buffer.alloc(W * H * 3), n = info.channels;
    // From mm on the card to the picture's pixels, by the frame: it is as wide on every card of its kind.
    const axis = (from, to, size, borders, shift, pixels) => {
      const k = (to - from) / (size - borders), edge = c.plain * k;
      return (mm) => Math.max(edge, Math.min(pixels - 1 - edge, from + (mm - borders / 2 - shift) * k));
    };
    const X = axis(c.frame[0], c.frame[2], 63, c.borders[0], off[0], info.width), Y = axis(c.frame[1], c.frame[3], 88, c.borders[1], off[1], info.height);
    for (let y = 0; y < H; y++) {
      const v = Y((y + 0.5) / H * 88), y0 = Math.min(info.height - 2, v | 0), fy = v - y0;
      for (let x = 0; x < W; x++) {
        const u = X((x + 0.5) / W * 63), x0 = Math.min(info.width - 2, u | 0), fx = u - x0, i = (y0 * info.width + x0) * n, j = i + info.width * n;
        for (let k = 0; k < 3; k++) px[(y * W + x) * 3 + k] = Math.round((data[i + k] * (1 - fx) + data[i + n + k] * fx) * (1 - fy) + (data[j + k] * (1 - fx) + data[j + n + k] * fx) * fy);
      }
    }
    await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toFile(out);
  });
}

/**
 * A flattened card 1500 px wide with rounded (transparent) corners and the
 * given wear: grade null for an undamaged card. Returns { path, truth } where
 * truth records what was done: per side the nick count, the share of the edge
 * nicked, the deepest nick (mm) and the white along it (mm, on average); per
 * corner the depth of fray (mm) and the white there (mm2).
 * Pass the path as photo(id, { source }) to photograph it on a surface.
 *
 *   source   a flattened card to wear instead of the card's own picture (cutCard)
 *   radius   of its corners, in mm: 2.93 on the official scans, 3.12 on real cards
 */
export async function wornCard(id, { grade = null, seed = 1, sides = ['top', 'bottom', 'left', 'right'],
  corners = ['tl', 'tr', 'bl', 'br'], width = 1500, source = null, radius = 2.93 } = {}) {
  const params = { grade, seed, sides, corners, width, v: 2, ...(source ? { source: relative(GENERATED_DIR, source) } : {}), radius };
  let truth = null;
  const path = await cached(keyOf('worn-' + id + '-' + (grade || 'clean'), params) + '.png', async (out) => {
    const r = rng(seed * 7919 + 13);
    const CW = 63, CH = 88, RAD = radius;
    const H0 = Math.round(width * CH / CW);
    const { data } = await sharp(source || cardImage(id)).removeAlpha().resize({ width, height: H0, fit: 'fill' })
      .raw().toBuffer({ resolveWithObject: true });
    const white = { tl: 0, tr: 0, bl: 0, br: 0, top: 0, bottom: 0, left: 0, right: 0 };
    const W = width, H = H0, pxmm = W / CW, R = RAD * pxmm;
    const g = grade ? WEAR_GRADES[grade] : null;
    if (grade && !g) throw new Error('unknown wear grade ' + grade);
    const chips = { top: [], bottom: [], left: [], right: [] };
    const fray = {};
    if (g) {
      for (const side of sides) {
        const len = (side === 'top' || side === 'bottom') ? W : H;
        const usable = len - 2 * R;
        let covered = 0, guard = 0;
        while (covered < g.coverage * usable && guard++ < 500) {
          const half = (g.len[0] + r() * (g.len[1] - g.len[0])) * pxmm / 2;
          let c;
          if (r() < 0.5) c = R + r() * usable;
          else { const near = r() * 12 * pxmm; c = r() < 0.5 ? R + near : len - R - near; }
          const depth = (g.depth[0] + r() * (g.depth[1] - g.depth[0])) * pxmm;
          chips[side].push({ c, half, depth, tone: 232 + r() * 16, jag: r() * 1000 });
          covered += 2 * half;
        }
      }
      const order = ['tl', 'tr', 'bl', 'br'].filter((k) => corners.includes(k));
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      order.forEach((k, i) => {
        if (i < g.cornersHit) fray[k] = { depth: (g.corner[0] + r() * (g.corner[1] - g.corner[0])) * pxmm, phase: r() * 6.28, tone: 234 + r() * 14 };
      });
    }
    const jag = (sv, t) => 0.78 + 0.22 * Math.sin(t * 0.9 + sv) * Math.sin(t * 0.37 + sv * 1.7);
    const px = Buffer.alloc(W * H * 4);
    const hw = W / 2, hh = H / 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 3, o = (y * W + x) * 4;
        const fx = x + 0.5, fy = y + 0.5;
        const qx = Math.abs(fx - hw) - (hw - R), qy = Math.abs(fy - hh) - (hh - R);
        const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - R;
        let cr = data[i], cg = data[i + 1], cb = data[i + 2];
        if (g && sdf < 0) {
          const d = -sdf;
          let depth = 0, tone = 240;
          const key = (fy < hh ? 't' : 'b') + (fx < hw ? 'l' : 'r');
          if (qx > 0 && qy > 0) {
            const f = fray[key];
            if (f) { depth = f.depth * (0.35 + 0.65 * Math.sin(Math.atan2(qy, qx) * 2) ** 0.6) * jag(f.phase, Math.atan2(qy, qx) * 40); tone = f.tone; }
          } else {
            const vertical = qx > qy;
            const side = vertical ? (fx < hw ? 'left' : 'right') : (fy < hh ? 'top' : 'bottom');
            const along = vertical ? fy : fx;
            for (const ch of chips[side]) {
              const u = (along - ch.c) / ch.half;
              if (u <= -1 || u >= 1) continue;
              const dd = ch.depth * Math.sqrt(1 - u * u) * jag(ch.jag, along * 0.6);
              if (dd > depth) { depth = dd; tone = ch.tone; }
            }
            const f = fray[key];
            if (f) {
              const from = vertical ? (fy < hh ? fy - R : H - fy - R) : (fx < hw ? fx - R : W - fx - R);
              if (from < 1.5 * pxmm) {
                const dd = f.depth * 0.35 * Math.max(0, 1 - from / (1.5 * pxmm)) * jag(f.phase, along * 0.6);
                if (dd > depth) { depth = dd; tone = f.tone; }
              }
            }
          }
          if (depth > 0) {
            const t = Math.max(0, Math.min(1, depth - d + 0.5));
            white[qx > 0 && qy > 0 ? key : qx > qy ? (fx < hw ? 'left' : 'right') : fy < hh ? 'top' : 'bottom'] += t;
            if (t > 0) {
              const n = (r() - 0.5) * 8;
              cr = cr * (1 - t) + (tone + n) * t; cg = cg * (1 - t) + (tone - 1 + n) * t; cb = cb * (1 - t) + (tone - 5 + n) * t;
            }
          }
        }
        px[o] = Math.round(cr); px[o + 1] = Math.round(cg); px[o + 2] = Math.round(cb);
        px[o + 3] = Math.round(Math.max(0, Math.min(1, 0.5 - sdf)) * 255);
      }
    }
    truth = {
      sides: Object.fromEntries(Object.entries(chips).map(([k, v]) => [k, {
        nicks: v.length,
        coverage: v.reduce((s2, c) => s2 + 2 * c.half, 0) / (((k === 'top' || k === 'bottom') ? W : H) - 2 * R),
        deepestMm: v.reduce((m, c) => Math.max(m, c.depth), 0) / pxmm,
        white: white[k] / (((k === 'top' || k === 'bottom') ? W : H) - 2 * R) / pxmm,
      }])),
      corners: Object.fromEntries(['tl', 'tr', 'bl', 'br'].map((k) => [k, fray[k] ? +(fray[k].depth / pxmm).toFixed(3) : 0])),
      white: Object.fromEntries(['tl', 'tr', 'bl', 'br'].map((k) => [k, white[k] / pxmm / pxmm])),
    };
    await sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toFile(out);
    writeFileSync(out.replace(/(\.\d+)?\.part$/, '') + '.truth.json', JSON.stringify(truth));      // before the picture gets its name: whoever finds that finds this
  });
  if (!truth) truth = JSON.parse(readFileSync(path + '.truth.json', 'utf8'));
  return { path, truth };
}

/* ------------------------------------------------------------------------ */
/* Camera feeds                                                               */
/* ------------------------------------------------------------------------ */

/* ------------------------------------------------------------------------ */
/* Simulated counterfeits                                                     */
/* ------------------------------------------------------------------------ */

/**
 * A crude copy of a card, as a flattened card image the same size as the
 * official one (alpha and rounded corners kept), to be placed in a scene with
 * photo(id, { source }). These are the copies a check that "rules out a crude
 * copy" has to rule out:
 *
 *   hue        the whole card hue-rotated by `deg` (a green Charizard)
 *   washed     desaturated and lifted, like a cheap inkjet reprint
 *   shifttext  the attack/text block moved down by `dy` of the card height
 *   artswap    another card's artwork pasted into this card's art window
 *   textswap   this card's artwork inside another card's frame and text
 *
 * And two that it is NOT expected to catch, kept so the limit stays measured:
 *
 *   lowres     downsampled by `k` and blown back up (a reprint from a scan)
 *   blursharp  blurred and resharpened
 */
export async function counterfeit(id, kind, opts = {}) {
  return cached(keyOf('fake-' + id + '-' + kind, { ...opts, v: 1 }) + '.png', async (out) => {
    const src = cardImage(id);
    const meta = await sharp(src).metadata();
    const alpha = await sharp(src).ensureAlpha().extractChannel(3).raw().toBuffer();
    const W = meta.width, H = meta.height;
    const withAlpha = async (rgb) => {
      const { data, info } = await rgb.removeAlpha().resize({ width: W, height: H, fit: 'fill' })
        .raw().toBuffer({ resolveWithObject: true });
      const px = Buffer.alloc(W * H * 4);
      for (let i = 0, j = 0, k = 0; i < W * H; i++, j += info.channels, k += 4) {
        px[k] = data[j]; px[k + 1] = data[j + 1]; px[k + 2] = data[j + 2]; px[k + 3] = alpha[i];
      }
      await sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toFile(out);
    };
    const box = { x: 0.09, y: 0.11, w: 0.82, h: 0.42 };   // the art window, as a share of the card
    switch (kind) {
      case 'hue': return withAlpha(sharp(src).modulate({ hue: opts.deg ?? 60 }));
      case 'washed': return withAlpha(sharp(src).modulate({ saturation: 0.45, brightness: 1.12 }).linear(0.75, 45));
      case 'blursharp': return withAlpha(sharp(src).blur(2.5).sharpen({ sigma: 2, m1: 2, m2: 4 }));
      case 'lowres': {
        const small = await sharp(src).removeAlpha().resize({ width: Math.round(W / (opts.k ?? 5)) }).png().toBuffer();
        return withAlpha(sharp(small));
      }
      case 'shifttext': {
        const { data } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const px = Buffer.from(data);
        const yA = Math.round(H * 0.56), yB = Math.round(H * 0.86), dy = Math.round(H * (opts.dy ?? 0.03));
        for (let y = yA; y < yB; y++) {
          for (let x = Math.round(W * 0.06); x < Math.round(W * 0.94); x++) {
            const sy = y - dy;
            if (sy < yA) continue;
            const o = (y * W + x) * 4, s = (sy * W + x) * 4;
            px[o] = data[s]; px[o + 1] = data[s + 1]; px[o + 2] = data[s + 2];
          }
        }
        return sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toFile(out);
      }
      case 'word': {
        // One small piece of print laid over another: opts.from and opts.to are its
        // corners, opts.w and opts.h its size, as shares of the card.
        const at = ([x, y]) => ({ left: Math.round(W * x), top: Math.round(H * y) });
        const piece = await sharp(src).extract({ ...at(opts.from), width: Math.round(W * opts.w), height: Math.round(H * opts.h) }).png().toBuffer();
        return sharp(src).ensureAlpha().composite([{ input: piece, ...at(opts.to) }]).png().toFile(out);
      }
      case 'artswap':
      case 'textswap': {
        // artswap: this card, the other's art. textswap: the other card, this art.
        const [base, art] = kind === 'artswap' ? [src, cardImage(opts.other)] : [cardImage(opts.other), src];
        const { data } = await sharp(base).ensureAlpha().resize({ width: W, height: H, fit: 'fill' }).raw()
          .toBuffer({ resolveWithObject: true });
        const am = await sharp(art).metadata();
        const bx = Math.round(W * box.x), by = Math.round(H * box.y), bw = Math.round(W * box.w), bh = Math.round(H * box.h);
        const crop = await sharp(art).removeAlpha()
          .extract({ left: Math.round(am.width * box.x), top: Math.round(am.height * box.y),
            width: Math.round(am.width * box.w), height: Math.round(am.height * box.h) })
          .resize({ width: bw, height: bh, fit: 'fill' }).raw().toBuffer();
        const px = Buffer.from(data);
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            const o = ((by + y) * W + (bx + x)) * 4, s = (y * bw + x) * 3;
            px[o] = crop[s]; px[o + 1] = crop[s + 1]; px[o + 2] = crop[s + 2]; px[o + 3] = alpha[(by + y) * W + bx + x];
          }
        }
        return sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toFile(out);
      }
      default: throw new Error('unknown counterfeit ' + kind);
    }
  });
}

/**
 * A genuine card under different light, as a whole photo: the scene is
 * re-lit after it is composed, as a camera's white balance or a lamp would.
 */
export async function relit(id, light, opts = {}) {
  const base = await photo(id, opts);
  return cached(keyOf('relit-' + id + '-' + light, { ...opts, v: 1 }) + '.jpg', async (out) => {
    const s = sharp(base);
    const lit = light === 'warm' ? s.linear([1.18, 1.0, 0.78], [0, 0, 0])
      : light === 'cool' ? s.linear([0.82, 1.0, 1.2], [0, 0, 0])
        : light === 'vivid' ? s.modulate({ saturation: 1.3 })
          : light === 'muted' ? s.modulate({ saturation: 0.75 })
            : light === 'hdr' ? s.linear(1.25, -30)
              : light === 'dim' ? s.linear(0.75, 0)
                : light === 'haze' ? s.linear(0.8, 46)
                  : null;
    if (!lit) throw new Error('unknown light ' + light);
    await lit.jpeg({ quality: 90 }).toFile(out);
  });
}

/* ------------------------------------------------------------------------ */
/* Other pictures, light on a card, and the troubles of a photo               */
/* ------------------------------------------------------------------------ */

/** Any reference picture as a file: from the shared cache, fetched into it the first time it is asked for. */
export async function cachedPicture(url) {
  const file = cachePathFor(url);
  return existsSync(file) ? file : download(url, file);
}

/**
 * pokemontcg.io's own scan of a card, to photograph.
 *
 * The page compares a photo with TCGdex's picture of the card, so a photo made
 * from this one is another publisher's scan of the same printing and never the
 * very picture it is compared with, which would agree with itself whatever the
 * code did.
 */
export function scanOf(id) {
  if (FIXTURE_CARDS.includes(id)) return Promise.resolve(cardImage(id));
  const cut = id.lastIndexOf('-');
  return cachedPicture('https://images.pokemontcg.io/' + id.slice(0, cut) + '/' + id.slice(cut + 1) + '_hires.png');
}

/**
 * A card with light on it: `draw(W, H)` gives the SVG, at the picture's own
 * size, of the light to add. It is added the way light is ('screen': it can
 * brighten the print and never darken it) and only where the card is, so the
 * rounded corners stay clear. Photograph it with photo(id, { source }).
 */
export async function lit(name, source, draw) {
  const { width: W, height: H } = await sharp(source).metadata();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${draw(W, H)}</svg>`;
  return cached(keyOf('lit-' + name, { source: relative(FIXTURES, source), svg, v: 1 }) + '.png', async (out) => {
    await sharp(source).ensureAlpha()
      .composite([{ input: Buffer.from(svg), blend: 'screen' }, { input: source, blend: 'dest-in' }])
      .png().toFile(out);
  });
}

/**
 * A card with something on it that its published picture does not have: `draw(W,
 * H)` gives the SVG. A stamp is printed over the card ('atop'); a band of foil
 * turned dark takes the light away from everything in it ('darken').
 */
export async function overprinted(name, source, draw, blend = 'atop') {
  const { width: W, height: H } = await sharp(source).metadata();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${draw(W, H)}</svg>`;
  return cached(keyOf('over-' + name, { source: relative(FIXTURES, source), svg, blend, v: 1 }) + '.png', async (out) => {
    await sharp(source).ensureAlpha().composite([{ input: Buffer.from(svg), blend }, { input: source, blend: 'dest-in' }]).png().toFile(out);
  });
}
/** A set's logo where the reverse holos of the later EX sets have it: the lower right corner of the artwork. */
export const setLogo = (W, H) => [['CRYSTAL', 0.415], ['GUARDIANS', 0.455]].map(([word, y]) =>
  `<text x="${0.79 * W}" y="${y * H}" font-family="Arial, sans-serif" font-weight="900" font-size="${0.05 * W}" textLength="${0.25 * W}" lengthAdjust="spacingAndGlyphs" text-anchor="middle" fill="#46b9c8" stroke="#0d3038" stroke-width="${0.008 * W}" paint-order="stroke">${word}</text>`).join('');
/** The shop's name as it is stamped on promos sold there: a ball and two words, across the right of the text. */
export const shopStamp = (W, H) => `<circle cx="${0.665 * W}" cy="${0.817 * H}" r="${0.022 * W}" fill="#e33" stroke="#111" stroke-width="${0.006 * W}"/>` +
  `<text x="${0.7 * W}" y="${0.826 * H}" font-family="Arial, sans-serif" font-weight="700" font-size="${0.034 * W}" textLength="${0.25 * W}" lengthAdjust="spacingAndGlyphs" fill="#111" stroke="#fff" stroke-width="${0.007 * W}" paint-order="stroke">Pok\u00e9mon Center</text>`;
/** A band of foil gone dark from top to bottom, fading in and out at its sides, with the fine lines foil has. */
export const darkBand = (W, H) => {
  const r = rng(77), out = [];
  for (let i = 0; i < 900; i++) {
    const g = Math.round(30 + 60 * r()), x = (0.56 + 0.13 * r()) * W, y = r() * H;
    out.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(W * (0.004 + 0.02 * r())).toFixed(1)}" height="${(W * 0.004).toFixed(1)}" fill="rgb(${g},${g},${g})"/>`);
  }
  return `<defs><linearGradient id="b"><stop offset="0" stop-color="#403c3a" stop-opacity="0"/><stop offset="0.4" stop-color="#403c3a"/><stop offset="0.6" stop-color="#403c3a"/><stop offset="1" stop-color="#403c3a" stop-opacity="0"/></linearGradient></defs>` +
    `<rect x="${0.36 * W}" y="0" width="${0.54 * W}" height="${H}" fill="url(#b)"/>` + out.join('');
};

/** Where each part of a card is, as shares of its width and height, well inside the frame that is the same on every card of its era. */
const ALTERED = {
  name: { x: 0.2, y: 0.045, w: 0.72, h: 0.05 },
  art: { x: 0.3, y: 0.18, w: 0.4, h: 0.26 },
  strip: { x: 0.06, y: 0.952, w: 0.88, h: 0.026 },
};

/**
 * A card with one part of it altered, as a flattened card image: the same place
 * on another card, `from`, pasted over it. These are the finer relations of
 * counterfeit()'s artswap: another card's name line, a patch in the middle of
 * the artwork, or another card's number along the bottom.
 */
export async function altered(id, part, from) {
  const box = ALTERED[part];
  if (!box) throw new Error('unknown part ' + part);
  return cached(keyOf('altered-' + id + '-' + part, { from, box, v: 1 }) + '.png', async (out) => {
    const { width: W, height: H } = await sharp(cardImage(id)).metadata();
    const left = Math.round(W * box.x), top = Math.round(H * box.y);
    const patch = await sharp(await sharp(cardImage(from)).resize({ width: W, height: H, fit: 'fill' }).png().toBuffer())
      .extract({ left, top, width: Math.round(W * box.w), height: Math.round(H * box.h) }).png().toBuffer();
    await sharp(cardImage(id)).ensureAlpha().composite([{ input: patch, left, top }]).png().toFile(out);
  });
}

/**
 * Figures of another card set into a card, in their own ink on this one's
 * paper, as a forger would. `source` and `other` are pictures of the two; each
 * move is a box on the first and where on the second it is taken from, as
 * shares of a card.
 */
export async function refigured(name, source, other, moves) {
  return cached(keyOf('refigured-' + name, { source: relative(FIXTURES, source), other: relative(FIXTURES, other), moves, v: 1 }) + '.png', async (out) => {
    const W = 1200, H = 1650, pixels = (file) => sharp(file).flatten({ background: '#e8d040' }).resize(W, H, { fit: 'fill' }).raw().toBuffer();
    const a = await pixels(source), b = await pixels(other);
    const at = (d, x, y) => [0, 1, 2].map((k) => d[(y * W + x) * 3 + k]), far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    for (const { box, from } of moves) {
      const [x0, y0, w, h] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H].map(Math.round), [sx, sy] = [from[0] * W, from[1] * H].map(Math.round), rim = [];
      for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) rim.push(at(b, sx + x, sy + y));
      const paper = [0, 1, 2].map((k) => rim.map((p) => p[k]).sort((p, q) => p - q)[rim.length >> 1]);
      let ink = null, most = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = at(b, sx + x, sy + y), d = far(p, paper); if (d > most) { most = d; ink = p; } }
      for (let y = 0; y < h; y++) {
        const left = at(a, x0 - 3, y0 + y), right = at(a, x0 + w + 3, y0 + y);
        for (let x = 0; x < w; x++) {
          const t = Math.min(1, Math.max(0, (far(at(b, sx + x, sy + y), paper) / most - 0.18) / 0.62));
          for (let k = 0; k < 3; k++) a[((y0 + y) * W + x0 + x) * 3 + k] = Math.round((left[k] + (right[k] - left[k]) * x / w) * (1 - t) + ink[k] * t);
        }
      }
    }
    const { width, height } = await sharp(source).metadata();
    const rgb = await sharp(a, { raw: { width: W, height: H, channels: 3 } }).resize(width, height).png().toBuffer();
    await sharp(rgb).joinChannel(await sharp(source).ensureAlpha().extractChannel(3).toBuffer()).png().toFile(out);
  });
}
/** Base Set's Charizard's HP and the damage of its attack, where the Pikachu of that set has its own. */
export const PRICIER = [{ box: [0.625, 0.064, 0.2, 0.042], from: [0.645, 0.064] }, { box: [0.79, 0.742, 0.15, 0.05], from: [0.815, 0.75] }];

/**
 * The back of a card as a flattened image, from the first of the page's two
 * official pictures of it, with the corners a card has:
 *
 *   hue      its colours turned by so many degrees (the wrong blue)
 *   covered  a block of this plain colour over part of it, as a label or a finger;
 *            `size` is its width and height, as shares of the card
 *   worn     a genuine back after years of play, drawn from this seed: its blue
 *            faded, the edges nicked white, fine scratches and a crease through
 *            it, and the grain of old card stock over the whole of it
 *
 * A check that wants a second opinion of it rather than the picture agreeing
 * with itself has the page fetch only the other one.
 */
export async function cardBack({ hue = 0, covered: over = null, size = [0.32, 0.16], worn = 0 } = {}) {
  return cached(keyOf('back', { hue, over, ...(worn || size[0] !== 0.32 ? { size, worn } : {}), v: 1 }) + '.png', async (out) => {
    const src = join(DOCS, 'pictures', 'back-1.webp'), { width: W, height: H } = await sharp(src).metadata();
    const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${inner}</svg>`);
    const layers = over ? [{ input: svg(`<rect x="${0.2 * W}" y="${0.62 * H}" width="${size[0] * W}" height="${size[1] * H}" fill="${over}"/>`) }] : [];
    layers.push({ input: svg(`<rect width="${W}" height="${H}" rx="${0.0465 * W}" fill="#fff"/>`), blend: 'dest-in' });
    let card = src;
    if (hue) card = await sharp(src).modulate({ hue }).png().toBuffer();
    if (worn) card = await played(card, W, H, worn, svg);
    await sharp(card).ensureAlpha().composite(layers).png().toFile(out);
  });
}

/**
 * The back of a Japanese card, drawn: 'now' the one since 2001, 'old' the one before.
 *
 * Nothing in it is a scan. The one of today has the two logos of the English back,
 * and they are taken from the page's own picture of that; its brown rim, the ball
 * with half of it red and the coloured rays round it are drawn, and so is all of
 * the old one, with bars for its letters.
 */
export async function japaneseBack(era = 'now') {
  return cached(keyOf('japanese-back', { era, v: 1 }) + '.png', async (out) => {
    const W = 945, H = 1320, cx = 0.5 * W, turn = (a, r, y) => [cx + r * W * Math.cos(a * Math.PI / 180), y + r * W * Math.sin(a * Math.PI / 180)].map((v) => v.toFixed(1)).join(' ');
    const wedge = (from, to, r, y, more) => `<path d="M${cx} ${y}L${turn(from, r, y)}L${turn(to, r, y)}z" ${more}/>`, ball = (x, y, r, fill) => `<circle cx="${x * W}" cy="${y * H}" r="${r * W}" fill="${fill}"/>`;
    const svg = (inner) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="soft"><feGaussianBlur stdDeviation="16"/></filter><radialGradient id="glow"><stop offset="0" stop-color="#fff"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>${inner}</svg>`);
    if (era === 'old') {
      const y = 0.43 * H, letters = Array.from({ length: 14 }, (_, i) => 180 + 180 / 13 * i).map((a) => `<rect x="${cx - 17}" y="${y - 0.35 * W}" width="34" height="62" rx="6" fill="#e2902f" transform="rotate(${a - 270} ${cx} ${y})"/>`).join('');
      await sharp(svg(`<rect width="${W}" height="${H}" rx="45" fill="#142a63"/>` + [[-124, -112], [-107, -102], [-63, -52], [14, 24], [91, 101], [163, 172]].map(([a, b]) => wedge(a, b, 1.3, y, 'fill="#ece6e4"')).join('') +
        `<rect x="42" y="42" width="${W - 84}" height="${H - 84}" fill="none" stroke="#c22a35" stroke-width="5"/>` + ball(0.5, 0.43, 0.27, '#f2ecea') + ball(0.5, 0.43, 0.235, '#b98f5e') +
        `<path d="M${turn(180, 0.235, y)}A${0.235 * W} ${0.235 * W} 0 0 1 ${turn(0, 0.235, y)}z" fill="#c9202c"/><rect x="${0.27 * W}" y="${y - 6}" width="${0.46 * W}" height="26" fill="#f2ecea"/>` +
        ball(0.46, 0.49, 0.085, '#3d2d1a') + ball(0.46, 0.49, 0.05, '#cdb38a') + letters + `<path d="M${0.24 * W} ${0.655 * H}h${0.52 * W}v74h-${0.52 * W}z" fill="#e39a38"/>` +
        `<rect x="${0.32 * W}" y="${0.67 * H}" width="${0.36 * W}" height="34" fill="#b7302b"/>`)).png().toFile(out);
      return;
    }
    const y = 0.45 * H, ray = (from, to, fill) => wedge(from, to, 0.47, y, `fill="${fill}"`);
    const official = await sharp(join(DOCS, 'pictures', 'back-1.webp')).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer(), gold = new Uint8Array(W * H), logos = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) { const [r, g, b] = [official[i * 3], official[i * 3 + 1], official[i * 3 + 2]], v = Math.floor(i / W) / H; if (r > 170 && g > 120 && b < 0.55 * r && (v < 0.3 || v > 0.7)) gold[i] = 1; }
    // The letters with the dark line round them, a little closer to the middle than on the English one.
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
      let near = false;
      for (let q = -10; q <= 10 && !near; q += 2) for (let p = -10; p <= 10 && !near; p += 2) near = v + q >= 0 && v + q < H && u + p >= 0 && u + p < W && !!gold[(v + q) * W + u + p];
      const at = v < H / 2 ? v + Math.round(0.02 * H) : v - Math.round(0.02 * H);
      if (near) { const o = (at * W + u) * 4, i = (v * W + u) * 3; logos[o] = official[i]; logos[o + 1] = official[i + 1]; logos[o + 2] = official[i + 2]; logos[o + 3] = 255; }
    }
    await sharp(svg(`<rect width="${W}" height="${H}" rx="45" fill="#a9763b"/><rect x="${0.05 * W}" y="${0.036 * H}" width="${0.9 * W}" height="${0.928 * H}" rx="30" fill="#2a66ab" filter="url(#soft)"/>` +
      `<g filter="url(#soft)">` + ray(28, 78, '#ef6f9d') + ray(100, 152, '#69c077') + ray(-28, 26, '#9fd9f0') + ray(154, 205, '#c08fd0') + ray(206, 262, '#f0c9a4') + ray(-84, -30, '#d9c4ec') + `<circle cx="${cx}" cy="${y}" r="${0.33 * W}" fill="url(#glow)"/></g>` +
      ball(0.5, 0.45, 0.205, '#eef0f1') + `<path d="M${turn(190, 0.205, y)}A${0.205 * W} ${0.205 * W} 0 0 1 ${turn(-10, 0.205, y)}Q${cx} ${y - 0.16 * W} ${turn(190, 0.205, y)}z" fill="#cf4a35"/>` +
      `<path d="M${turn(186, 0.2, y)}Q${cx} ${y - 0.19 * W} ${turn(-6, 0.2, y)}L${turn(4, 0.2, y)}Q${cx} ${y - 0.11 * W} ${turn(176, 0.2, y)}z" fill="#1d1d1f"/>` + ball(0.5, 0.385, 0.05, '#1d1d1f') + ball(0.5, 0.385, 0.033, '#f3f4f6') +
      ball(0.13, 0.07, 0.045, '#a9d6b2') + ball(0.87, 0.07, 0.045, '#d9c27a') + ball(0.13, 0.93, 0.045, '#8fdcec') + ball(0.87, 0.93, 0.045, '#e3a58c') + ball(0.16, 0.5, 0.045, '#e58b8b') + ball(0.84, 0.5, 0.045, '#cbd5ee')))
      .composite([{ input: logos, raw: { width: W, height: H, channels: 4 } }]).png().toFile(out);
  });
}

/** The wear of cardBack({ worn }): scuffed white in small places everywhere, and in none over an area. */
async function played(card, W, H, seed, svg) {
  const r = rng(seed * 6151), mm = W / 63, n = (v) => v.toFixed(1), marks = [];
  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, t = r() * 6.28, l = (2 + 14 * r()) * mm;
    marks.push(`<line x1="${n(x)}" y1="${n(y)}" x2="${n(x + Math.cos(t) * l)}" y2="${n(y + Math.sin(t) * l)}" stroke="#eceae4" stroke-width="${n((0.06 + 0.16 * r()) * mm)}" opacity="${(0.3 + 0.5 * r()).toFixed(2)}"/>`);
  }
  for (let i = 0; i < 70; i++) {
    const along = r(), deep = (0.2 + 0.7 * r()) * mm, long = (0.4 + 2.2 * r()) * mm, side = i % 4;
    const [cx, cy, rx, ry] = side < 2 ? [along * W, side * H, long, deep] : [(side - 2) * W, along * H, deep, long];
    marks.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="#efede8"/>`);
  }
  let x = 0, y = (0.3 + 0.4 * r()) * H, crease = `M0 ${n(y)}`;
  while (x < W) { x += (2 + 4 * r()) * mm; y += (r() - 0.5) * 3 * mm; crease += ` L${n(x)} ${n(y)}`; }
  marks.push(`<path d="${crease}" fill="none" stroke="#f0eee8" stroke-width="${n(0.5 * mm)}" opacity="0.8"/>`);
  const faded = await sharp(card).modulate({ saturation: 0.8 }).linear(0.86, 24).composite([{ input: svg(marks.join('')) }]).removeAlpha().raw().toBuffer();
  for (let i = 0; i < faded.length; i += 3) {
    const g = (r() + r() + r() - 1.5) * 26;
    for (let c = 0; c < 3; c++) faded[i + c] = Math.max(0, Math.min(255, faded[i + c] + g));
  }
  return sharp(faded, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

/** A card with weaker colours than its published picture has, and nothing else about it changed: as many old cards are. */
export async function paler(id, saturation) {
  return cached(keyOf('paler-' + id, { saturation, v: 1 }) + '.png', (out) => sharp(cardImage(id)).ensureAlpha().modulate({ saturation }).png().toFile(out));
}

/**
 * A genuine old holo as it lies beside its published picture: the stars of the
 * foil behind the Pokémon are somewhere else, for no two cards have them in the
 * same place. What was printed is all there, and as bright as it was. The stars
 * are changed in these parts of the card.
 */
const FOIL_AT = [[0.1, 0.125, 0.2, 0.14], [0.7, 0.125, 0.2, 0.12], [0.1, 0.36, 0.16, 0.12]];
export async function otherHolo(id, seed = 1) {
  return cached(keyOf('holo-' + id, { seed, at: FOIL_AT, v: 1 }) + '.png', async (out) => {
    const src = cardImage(id), { width: W, height: H } = await sharp(src).metadata(), mm = W / 63, r = rng(seed * 4099), layers = [];
    for (const [x, y, w, h] of FOIL_AT) {
      const box = { left: Math.round(x * W), top: Math.round(y * H), width: Math.round(w * W), height: Math.round(h * H) }, stars = [];
      const { channels: seen } = await sharp(await sharp(src).removeAlpha().extract(box).png().toBuffer()).stats();
      for (let i = 0; i < 26; i++) {
        const R = (0.3 + 0.9 * r() * r()) * mm;
        stars.push(`<circle cx="${(r() * box.width).toFixed(1)}" cy="${(r() * box.height).toFixed(1)}" r="${R.toFixed(1)}" fill="hsl(${Math.round(r() * 360)} 60% 75%)" opacity="${(0.4 + 0.5 * r()).toFixed(2)}"/>`);
      }
      const plain = await sharp(await sharp(src).removeAlpha().extract(box).median(Math.round(2.2 * mm) | 1).png().toBuffer())
        .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}">${stars.join('')}</svg>`) }]).png().toBuffer();
      const { channels: now } = await sharp(plain).stats(), lift = seen.reduce((sum, c, k) => sum + c.mean - now[k].mean, 0) / 3;
      layers.push({ input: await sharp(plain).linear(1, lift).png().toBuffer(), left: box.left, top: box.top });
    }
    await sharp(src).ensureAlpha().composite(layers).png().toFile(out);
  });
}

/**
 * A holo whose foil has gone, so that its artwork looks like that of `twin`, its
 * plain copy in the same set under another number: that card's artwork laid
 * over most of the way, and a crease across it. `hidden` smears the number too.
 */
export async function wornFoil(id, twin, { hidden = false } = {}) {
  return cached(keyOf('wornfoil-' + id, { twin, hidden, v: 1 }) + '.png', async (out) => {
    const own = await scanOf(id), { width: W, height: H } = await sharp(own).metadata(), px = (v) => Math.round(v);
    const box = { left: px(0.1 * W), top: px(0.12 * H), width: px(0.8 * W), height: px(0.4 * H) };
    const art = await sharp(await sharp(await scanOf(twin)).resize({ width: W, height: H, fit: 'fill' }).removeAlpha().png().toBuffer()).extract(box).ensureAlpha(0.85).png().toBuffer();
    const layers = [{ input: art, left: box.left, top: box.top }, { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path d="M0 ${px(0.5 * H)} L${px(0.45 * W)} ${px(0.33 * H)} L${W} ${px(0.22 * H)}" fill="none" stroke="#f3efe6" stroke-width="${(0.006 * W).toFixed(1)}"/></svg>`) }];
    if (hidden) {
      const line = { left: px(0.05 * W), top: px(0.9 * H), width: px(0.9 * W), height: px(0.075 * H) };
      layers.push({ input: await sharp(await sharp(own).removeAlpha().extract(line).png().toBuffer()).blur(0.02 * W).png().toBuffer(), left: line.left, top: line.top });
    }
    await sharp(own).ensureAlpha().composite(layers).png().toFile(out);
  });
}

/**
 * A card that is artwork all over, as a photo sees it: with the shine of its
 * foil. Its own published picture is a drawing without any, and that of the
 * same card in another language a scan with it, so the artwork is taken from
 * that one and the words, in `bands` of the card's height, from its own.
 */
export async function shining(name, own, other, bands) {
  return cached(keyOf('shining-' + name, { own: relative(FIXTURES, own), other: relative(FIXTURES, other), bands, v: 1 }) + '.png', async (out) => {
    const { width: W, height: H } = await sharp(own).metadata(), layers = [];
    for (const [from, to] of bands) {
      const top = Math.round(from * H), height = Math.min(H, Math.round(to * H)) - top;
      layers.push({ input: await sharp(own).removeAlpha().extract({ left: 0, top, width: W, height }).png().toBuffer(), left: 0, top });
    }
    const base = await sharp(other).removeAlpha().resize({ width: W, height: H, fit: 'fill' }).png().toBuffer();
    await sharp(base).composite(layers).png().toFile(out);
  });
}

/**
 * The bottom left corner of a card of 2023 or later as its reverse holo prints
 * it, on pokemontcg.io's scan of the plain one: the code of the set dark on a
 * light box where every published picture has it light on a dark one, and a
 * white edge round the letters and figures beside it.
 */
export async function reverseHolo(id) {
  const source = await scanOf(id);
  return cached(keyOf('reverse-' + id, { source: relative(FIXTURES, source), v: 2 }) + '.png', async (out) => {
    const { data, info: { width: W, height: H } } = await sharp(source).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const kx = W / 600, ky = H / 825, at = ([x0, y0, x1, y1]) => [Math.round(x0 * kx), Math.round(y0 * ky), Math.round(x1 * kx), Math.round(y1 * ky)];
    const [bl, bt, br, bb] = at([56, 775, 95, 797]), [l, t, r, b] = at([26, 757, 186, 800]), light = (x, y) => { const i = (y * W + x) * 3; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
    const inBox = (x, y) => x >= bl && x < br && y >= bt && y < bb, set = (x, y, v) => { for (let c = 0; c < 3; c++) data[(y * W + x) * 3 + c] = v(data[(y * W + x) * 3 + c]); };
    const ground = [];
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (!inBox(x, y)) ground.push(light(x, y));
    const paper = ground.sort((p, q) => p - q)[ground.length >> 1], R = 2.4 * kx, far = Math.ceil(R), ink = new Set(), edge = [];
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) if (!inBox(x, y) && light(x, y) < paper - 45) ink.add(y * W + x);
    for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
      if (inBox(x, y) || ink.has(y * W + x)) continue;
      let near = false;
      for (let dy = -far; dy <= far && !near; dy++) for (let dx = -far; dx <= far && !near; dx++) near = dx * dx + dy * dy <= R * R && ink.has((y + dy) * W + x + dx);
      if (near) edge.push([x, y]);
    }
    for (const [x, y] of edge) set(x, y, () => 240);
    for (let y = bt; y < bb; y++) for (let x = bl; x < br; x++) set(x, y, (v) => 255 - v);
    await sharp(data, { raw: { width: W, height: H, channels: 3 } }).ensureAlpha().composite([{ input: source, blend: 'dest-in' }]).png().toFile(out);
  });
}

/** A card in a toploader, 76 mm by 102, slid down in it: `source` is its picture, `name` tells the files apart. */
export async function inToploader(name, source) {
  return cached(keyOf('toploader-' + name, { source: relative(FIXTURES, source), v: 1 }) + '.png', async (out) => {
    const mm = 13, W = 76 * mm, H = 102 * mm, w = 63 * mm, h = 88 * mm, svg = (inner, a = W, b = H) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${a}" height="${b}">${inner}</svg>`);
    const card = await sharp(source).ensureAlpha().resize(w, h, { fit: 'fill' }).composite([{ input: svg(`<rect width="${w}" height="${h}" rx="${3 * mm}" fill="#fff"/>`, w, h), blend: 'dest-in' }]).png().toBuffer();
    const line = (x) => `<rect x="${x}" y="2" width="5" height="${H - 4}" fill="rgba(255,255,255,.55)"/>`;
    await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([
      { input: svg(`<rect width="${W}" height="${H}" rx="${2 * mm}" fill="rgba(228,232,236,.75)"/><rect x="3" y="3" width="${W - 6}" height="${H - 6}" rx="${2 * mm}" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="5"/>` + line(3 * mm) + line(W - 3 * mm)) },
      { input: card, left: Math.round(6.5 * mm), top: 12 * mm }, { input: svg(`<rect width="${W}" height="${H}" rx="${2 * mm}" fill="rgba(255,255,255,.07)"/>`) }]).png().toFile(out);
  });
}

const FOILS = ['stars', 'lines', 'reverse'];

/**
 * What light does on foil, as the SVG lit() adds to a card's picture: star
 * confetti in the art window (an old holo), fine diagonal lines over the whole
 * card (a V), or a Poké Ball pattern everywhere but the art (a reverse holo).
 * Seeded, so it is the same foil on every machine, and brightest in one band
 * across the card, because light on foil is nowhere even.
 */
export const foil = (kind) => (W, H) => {
  const r = rng(FOILS.indexOf(kind) * 7919 + 5005), mm = W / 63, n = (v) => v.toFixed(1), out = [];
  const tint = () => `hsl(${Math.round(r() * 360)} 90% 80%)`;
  if (kind === 'stars') {
    for (let i = 0; i < 230; i++) {
      const R = mm * (0.6 + 1.3 * r()), cx = W * (0.09 + 0.82 * r()), cy = H * (0.11 + 0.42 * r());
      const points = Array.from({ length: 10 }, (_, k) => { const a = Math.PI * k / 5, q = k % 2 ? R * 0.4 : R; return n(cx + q * Math.sin(a)) + ',' + n(cy - q * Math.cos(a)); });
      out.push(`<polygon fill="${tint()}" opacity="${(0.45 + 0.55 * r()).toFixed(2)}" points="${points.join(' ')}"/>`);
    }
  } else if (kind === 'lines') {
    for (let x = -0.6 * H; x < W; x += mm * 0.95) out.push(`<line x1="${n(x)}" y1="${H}" x2="${n(x + 0.6 * H)}" y2="0" stroke="${tint()}" stroke-width="${n(mm * 0.42)}"/>`);
  } else {
    for (let y = 0, row = 0; y < H; y += mm * 5, row++) {
      for (let x = (row % 2) * mm * 2.5; x < W; x += mm * 5) {
        if (x > 0.08 * W && x < 0.92 * W && y > 0.1 * H && y < 0.54 * H) continue;
        out.push(`<path fill="${tint()}" d="M${n(x - mm * 1.5)} ${n(y)}a${n(mm * 1.5)} ${n(mm * 1.5)} 0 1 1 ${n(mm * 3)} 0h${n(-mm)}a${n(mm / 2)} ${n(mm / 2)} 0 1 0 ${n(-mm)} 0z` +
          `M${n(x - mm * 1.5)} ${n(y + mm * 0.4)}a${n(mm * 1.5)} ${n(mm * 1.5)} 0 0 0 ${n(mm * 3)} 0z"/>`);
      }
    }
  }
  const turn = Math.round(360 * r()), peak = (0.35 + 0.3 * r()).toFixed(2);
  return `<defs><linearGradient id="g" gradientTransform="rotate(${turn} 0.5 0.5)"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/>` +
    `<stop offset="${peak}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0.35"/></linearGradient>` +
    `<mask id="m"><rect width="${W}" height="${H}" fill="url(#g)"/></mask></defs><g mask="url(#m)" opacity="0.8">${out.join('')}</g>`;
};

/** A lamp's reflection that has gone all the way to white, over the bottom strip or over the attack text. */
const LAMPS = { number: [0.5, 0.965, 0.75, 0.07], text: [0.5, 0.725, 0.78, 0.18] };
export const lamp = (over) => (W, H) => {
  const [cx, cy, rx, ry] = LAMPS[over];
  return `<defs><filter id="s" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="${(0.012 * W).toFixed(1)}"/></filter></defs>` +
    `<ellipse cx="${cx * W}" cy="${cy * H}" rx="${rx * W}" ry="${ry * H}" fill="#fff" filter="url(#s)"/>`;
};

/**
 * What a hand-held photo does to a flattened card, in seven kinds: the frame a
 * little tight and tilted (the frame is never on the card's edge), an exposure
 * and a colour cast, JPEG, a little blur, and a lamp in four different places.
 * Applied in the page by installDegrade.
 */
export const DEGRADATIONS = [
  { name: 'mild',       inset: 0.010, rot: 0.8,  gamma: 1.15, cast: [1.03, 1.0, 0.94], jpeg: 0.82, glare: null, blur: 0 },
  { name: 'warm',       inset: 0.022, rot: -1.6, gamma: 0.82, cast: [1.10, 0.99, 0.88], jpeg: 0.74, glare: null, blur: 0.6 },
  { name: 'glare-art',  inset: 0.015, rot: 1.2,  gamma: 1.05, cast: [0.98, 1.0, 1.05], jpeg: 0.80, glare: [0.68, 0.30, 0.42], blur: 0 },
  { name: 'glare-txt',  inset: 0.015, rot: -1.0, gamma: 1.05, cast: [1.02, 1.0, 0.97], jpeg: 0.80, glare: [0.42, 0.74, 0.42], blur: 0 },
  { name: 'glare-low',  inset: 0.020, rot: 0.6,  gamma: 0.95, cast: [1.0, 1.0, 1.0],   jpeg: 0.78, glare: [0.55, 0.93, 0.36], blur: 0 },
  { name: 'glare-wide', inset: 0.012, rot: -0.4, gamma: 1.10, cast: [1.01, 1.0, 0.99], jpeg: 0.80, glare: [0.50, 0.50, 0.72], blur: 0 },
  { name: 'rough',      inset: 0.034, rot: -2.4, gamma: 1.30, cast: [0.94, 0.98, 1.08], jpeg: 0.66, glare: null, blur: 1.1 },
];

/**
 * Put `__degrade(image, trouble, width)` in the page: one of the DEGRADATIONS
 * done to a clean card picture, as the ImageData the page's own flattening would
 * hand on — 1500 across, unless a check has no use for that many pixels.
 */
export function installDegrade(page) {
  return page.evaluate(() => {
    window.__degrade = async (im, v, W = 1500) => {
      const H = Math.round(W / CARD_ASPECT);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true });
      const inset = v.inset * W;
      x.save(); x.translate(W / 2, H / 2); x.rotate((v.rot * Math.PI) / 180); x.translate(-W / 2, -H / 2);
      x.drawImage(im, -inset, -inset * (H / W), W + 2 * inset, H + 2 * inset * (H / W)); x.restore();
      if (v.glare) {
        const [gx, gy, gr] = v.glare;
        const g = x.createRadialGradient(W * gx, H * gy, 0, W * gx, H * gy, W * gr);
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
      // Exposure and cast through a table, one per channel: nine million calls to pow otherwise.
      const lut = v.cast.map((k) => Float64Array.from({ length: 256 }, (_, i) => Math.min(255, 255 * Math.pow(i / 255, v.gamma) * k)));
      const d = x.getImageData(0, 0, W, H), p = d.data;
      for (let i = 0; i < p.length; i += 4) { p[i] = lut[0][p[i]]; p[i + 1] = lut[1][p[i + 1]]; p[i + 2] = lut[2][p[i + 2]]; }
      x.putImageData(d, 0, 0);
      if (v.jpeg) x.drawImage(await __verify.image(c.toDataURL('image/jpeg', v.jpeg)), 0, 0);
      if (v.blur) { x.filter = 'blur(' + v.blur * W / 1500 + 'px)'; x.drawImage(c, 0, 0); x.filter = 'none'; }
      return x.getImageData(0, 0, W, H);
    };
  });
}

/** A genuine card with dust, hairs and fine scratches lying on it, to be placed in a scene with photo(id, { source }). */
export async function dirty(id, seed = 1) {
  return cached(keyOf('dirty-' + id, { seed, v: 1 }) + '.png', async (out) => {
    const src = cardImage(id), { width: W, height: H } = await sharp(src).metadata(), mm = W / 63;
    let n = seed;
    const r = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
    for (let i = 0; i < 9; i++) r();
    const specks = Array.from({ length: 26 }, () => { const s = (0.15 + 0.5 * r() * r()) * mm; return `<ellipse cx="${r() * W}" cy="${r() * H}" rx="${s}" ry="${s * (0.4 + 0.6 * r())}" fill="${r() < 0.5 ? '#f5f3ee' : '#28241f'}" opacity="0.88"/>`; });
    const hairs = Array.from({ length: 4 }, () => {
      let x = r() * W, y = (0.45 + 0.5 * r()) * H, d = `M${x} ${y}`;
      for (let k = 0; k < 4; k++) { x += (r() - 0.5) * 14 * mm; y += (r() - 0.5) * 9 * mm; d += ` L${x} ${y}`; }
      return `<path d="${d}" fill="none" stroke="${r() < 0.5 ? '#1e1a18' : '#f0eee6'}" stroke-width="${0.14 * mm}" opacity="0.85"/>`;
    });
    const scratches = Array.from({ length: 5 }, () => {
      const x = r() * W, y = (0.4 + 0.55 * r()) * H, t = r() * 6.28, l = (8 + 25 * r()) * mm;
      return `<line x1="${x}" y1="${y}" x2="${x + Math.cos(t) * l}" y2="${y + Math.sin(t) * l}" stroke="#fafafa" stroke-width="${(0.1 + 0.15 * r()) * mm}" opacity="${0.35 + 0.4 * r()}"/>`;
    });
    const mess = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${[...specks, ...hairs, ...scratches].join('')}</svg>`);
    await sharp(src).ensureAlpha().composite([{ input: mess, blend: 'atop' }]).png().toFile(out);
  });
}

/**
 * A graded card in its holder, as a flattened picture to be placed in a scene
 * with photo(id, { source }).
 *
 * The holder has a PSA one's outer size, 83 x 133.5 mm, a pale interior with
 * the label across the top, and the card where such a holder keeps it. What
 * matters to a check is its shape: narrower than a card, which is how the page
 * tells that the outline it found is not the card's own.
 */
export async function graded(id, { px = 15 } = {}) {
  return cached(keyOf('graded-' + id, { px, v: 1 }) + '.png', async (out) => {
    const W = 83 * px, H = Math.round(133.5 * px), w = 63 * px, h = 88 * px;
    const card = await sharp(cardImage(id)).ensureAlpha().resize({ width: w, height: h, fit: 'fill' }).png().toBuffer();
    const rect = (x, y, rw, rh, more) => `<rect x="${x * px}" y="${y * px}" width="${rw * px}" height="${rh * px}" ${more}/>`;
    // The label's words are bars, so that no machine's fonts can change the file.
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W}" height="${H}" rx="${4 * px}" fill="rgb(206,210,216)"/>` +
      rect(3, 3, 77, 127.5, `rx="${2 * px}" fill="rgb(238,239,241)"`) +
      rect(5, 4, 73, 17, `fill="#fff" stroke="#b3202a" stroke-width="${1.2 * px}"`) +
      [[8, 8, 30], [8, 12, 16], [56, 8, 18], [66, 12, 8]].map(([x, y, rw]) => rect(x, y, rw, 2, 'fill="#1a1a1a"')).join('') + '</svg>');
    await sharp(svg).composite([{ input: card, left: Math.round((W - w) / 2), top: Math.round(0.18 * H) }]).png().toFile(out);
  });
}

/**
 * A bare card lying on a thing of about a holder's proportions, as a flattened
 * picture: 4 by 6 inch paper, an index card (with lines or without), a pocket
 * notebook. `at` is how far from the middle of it, in mm.
 */
export async function lyingOn(id, { w = 90, h = 140, fill = '#17181b', lines = false, at = [0, 0], px = 14 } = {}) {
  return cached(keyOf('lying-' + id, { w, h, fill, lines, at, px, v: 1 }) + '.png', async (out) => {
    const W = Math.round(w * px), H = Math.round(h * px), cw = 63 * px, ch = 88 * px, left = Math.round((W - cw) / 2 + at[0] * px), top = Math.round((H - ch) / 2 + at[1] * px);
    const card = await sharp(cardImage(id)).ensureAlpha().resize({ width: cw, height: ch, fit: 'fill' }).png().toBuffer();
    const ruled = lines ? Array.from({ length: Math.floor((h - 12) / 7) }, (_, k) => `<rect x="0" y="${(12 + 7 * k) * px}" width="${W}" height="${0.35 * px}" fill="${k ? '#8fb4d8' : '#d0606a'}"/>`).join('') : '';
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="${fill}"/>${ruled}<rect x="${left + 5}" y="${top + 8}" width="${cw}" height="${ch}" rx="${3 * px}" fill="#000" opacity="0.28"/></svg>`);
    await sharp(svg).composite([{ input: card, left, top }]).png().toFile(out);
  });
}

/**
 * A card with something lying over the number along its bottom edge, as a
 * flattened card image:
 *
 *   strip   a band of paper over the whole of the bottom line
 *   thumb   the thumb of the hand that is holding it, over the left half
 *
 * On a modern card the number is all that tells two printings of one picture
 * apart, so a photo of either leaves the printing open.
 */
export async function covered(id, by) {
  return cached(keyOf('covered-' + id + '-' + by, { v: 1 }) + '.png', async (out) => {
    const { width: w, height: h } = await sharp(cardImage(id)).metadata();
    const shape = { strip: `<rect x="0" y="${0.905 * h}" width="${w}" height="${0.095 * h}" fill="#c79a7c"/>`,
      thumb: `<ellipse cx="${0.27 * w}" cy="${h}" rx="${0.32 * w}" ry="${0.12 * h}" fill="#c79a7c"/>` }[by];
    if (!shape) throw new Error('unknown cover ' + by);
    // 'atop' paints only where the card is, so its rounded corners stay clear.
    await sharp(cardImage(id)).ensureAlpha()
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${shape}</svg>`), blend: 'atop' }])
      .png().toFile(out);
  });
}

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
 *
 * And, for the viewfinder's own timing, three options that only enter the
 * file's hash when given (so every feed made before them keeps its file):
 *
 *   lead     frames of the empty surface before the card arrives (0). The
 *            camera plays the file on a loop, so the card ARRIVES once per loop.
 *   slide    the card slides back and forth by this many pixels a frame (0),
 *            across +-span of the frame's width (span, 0.08)
 *   jitter   'px1' — the one-pixel tremor above (default) — or 'none'
 */
export async function feed(id, opts = {}) {
  const p = { fill: 0.6, blur: 0, bg: 'cloth', width: 1080, height: 1440, frames: 60, fps: 15, angle: 0, seed: 11, ...opts };
  const lead = p.lead || 0, slide = p.slide || 0, span = p.span ?? 0.08, jitter = p.jitter || 'px1';
  return cached(keyOf('feed-' + (id || 'empty'), { ...p, v: 1 }) + '.y4m', async (out) => {
    const bg = background(p.bg, p.width, p.height, p.seed);
    let card = null, cm = null;
    if (id) {
      card = await sharp(cardImage(id)).ensureAlpha().resize({ height: Math.round(p.height * p.fill) }).png().toBuffer();
      if (p.angle) card = await sharp(card).rotate(p.angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      cm = await sharp(card).metadata();
    }
    const amplitude = Math.round(p.width * span);
    const period = slide ? Math.max(2, Math.round((4 * amplitude) / slide)) : 0;
    const w = y4mWriter(out, p.width, p.height, p.fps);
    try {
      for (let i = 0; i < lead + p.frames; i++) {
        let img = sharp(bg, { raw: { width: p.width, height: p.height, channels: 3 } });
        if (card && i >= lead) {
          const k = i - lead;
          let dx = jitter === 'px1' ? (k % 3) - 1 : 0;
          const dy = jitter === 'px1' ? k % 2 : 0;
          if (slide) {
            const t = (k % period) / period;
            dx += Math.round((t < 0.5 ? 4 * t - 1 : 3 - 4 * t) * amplitude);   // a triangle wave, -1..1..-1
          }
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

/**
 * A live-camera feed in which one card takes another's place under the lens.
 *
 *   scenes   in order, { source, frames }: a picture of a card, or no source
 *            for the empty surface between two cards
 *
 * Held steady with the same one-pixel tremor as feed(). A new camera session
 * starts at the first scene, and the file goes round after the last one.
 */
export async function swapFeed(scenes, opts = {}) {
  const p = { fill: 0.8, bg: 'cloth', width: 1080, height: 1440, fps: 10, seed: 11, ...opts };
  const named = scenes.map((c) => ({ card: c.source ? relative(FIXTURES, c.source) : null, frames: c.frames }));
  return cached(keyOf('feed-swap', { ...p, scenes: named, v: 1 }) + '.y4m', async (out) => {
    const bg = background(p.bg, p.width, p.height, p.seed);
    const w = y4mWriter(out, p.width, p.height, p.fps);
    try {
      for (const { source, frames } of scenes) {
        const card = source ? await sharp(source).ensureAlpha().resize({ height: Math.round(p.height * p.fill) }).png().toBuffer() : null;
        const cm = card ? await sharp(card).metadata() : null;
        for (let k = 0; k < frames; k++) {
          let img = sharp(bg, { raw: { width: p.width, height: p.height, channels: 3 } });
          if (card) img = img.composite([{ input: card, left: Math.round((p.width - cm.width) / 2) + (k % 3) - 1, top: Math.round((p.height - cm.height) / 2) + (k % 2) }]);
          w.frame(await img.removeAlpha().raw().toBuffer());
        }
      }
    } finally {
      w.close();
    }
  });
}

/* ------------------------------------------------------------------------ */
/* Prices                                                                     */
/* ------------------------------------------------------------------------ */

let ARCHIVE = null;
/**
 * The price archive beside the page (docs/history), read straight from its
 * files, so that a check on a figure has something to hold it to that is not
 * the page's own reading of them: card id -> { file, dates, printings }.
 */
export function priceArchive() {
  if (!ARCHIVE) {
    ARCHIVE = new Map();
    const dir = join(DOCS, 'history');
    for (const file of readdirSync(dir).filter((f) => /^(hist|cat)-\d+\.json$/.test(f))) {
      const { dates, cards } = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      for (const id of Object.keys(cards)) ARCHIVE.set(id, { file, dates, printings: cards[id] });
    }
  }
  return ARCHIVE;
}

/** One printing's readings in the archive, oldest first: [{ date, amount }]. */
export function readings(id, printing) {
  const { file, dates, printings } = priceArchive().get(id), raw = printings[printing];
  // The catalogue's files hold a first day and then a price a day; the others
  // hold a day beside each price.
  const points = file.startsWith('cat-') ? raw.slice(1).map((cents, i) => (cents === null ? null : { date: dates[raw[0] + i], amount: cents / 100 }))
    : raw.map(([day, cents]) => ({ date: dates[day], amount: cents / 100 }));
  return points.filter((p) => p && p.amount > 0);
}

/**
 * What a printing with these readings has been selling for: the last of them,
 * or the middle of the last five where that one is more than 1.8 times away
 * from it, which is the rule the page follows for the odd figure TCGplayer has.
 */
export function usual(points) {
  const five = points.slice(-5).map((p) => p.amount), m = [...five].sort((a, b) => a - b)[five.length >> 1], x = five[five.length - 1];
  return five.length === 5 && (x > m * 1.8 || x < m / 1.8) ? m : x;
}

export const dayAfter = (iso, days = 1) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

/** The last day in the archive. "Today", for a check on prices, is the day after it. */
export const archiveEnds = () => [...priceArchive().values()].map((c) => c.dates[c.dates.length - 1]).sort().pop();

/**
 * A frozen live record (scripts/verify/live) as the card database would answer
 * it on a given day: today, unless told otherwise, so that it stays newer than
 * the archive however often that is refreshed. `prices` changes some of its
 * market prices: { holofoil: 1234.56 }. Null for a card that was not copied,
 * which the harness answers as the database does, with a 404.
 */
export function priceToday(id, prices = {}, date = dayAfter(archiveEnds())) {
  const r = liveRecord(id);
  if (!r) return null;
  for (const p of [r.pricing, ...(r.variants_detailed || []).map((v) => v.pricing)]) {
    if (!p) continue;
    for (const block of [p.tcgplayer, p.cardmarket]) if (block) block.updated = date + 'T09:00:00.000Z';
    for (const key of Object.keys(prices)) if (p.tcgplayer && p.tcgplayer[key]) p.tcgplayer[key].marketPrice = prices[key];
  }
  return r;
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
