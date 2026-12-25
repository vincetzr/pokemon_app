/**
 * The pictures on the repository's main page: one card taken through the whole
 * app, from the camera to the price of the condition it is in.
 *
 *   npm run showcase        docs/showcase/tour.gif and one picture for each step
 *
 * Nothing in them is drawn. The built page (docs/index.html) is driven in a
 * browser the way the suites in scripts/verify do it: a simulated camera shows
 * it a card on a desk, the card is turned over, a forged copy is held against
 * the official picture, and what the page then shows is photographed. The words
 * beside the pictures take their figures from the page as well, so they cannot
 * say something it does not.
 *
 * The card is cut and worn to order from its official picture, with its
 * fixtures (scripts/verify/fixtures.mjs); the forged copy has another card's
 * figures set into it here. Prices are the frozen ones the suites use, and
 * nothing leaves the machine. Run it on a page that has been rebuilt, and look
 * at the pictures before committing them.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { DOCS, GENERATED_DIR, launch, openApp, openDetails, scan, serve } from './verify/lib.mjs';
import { cardImage, cutCard, photo, swapFeed, wornCard } from './verify/fixtures.mjs';
import { grades } from './verify/grades.mjs';

const OUT = join(DOCS, 'showcase'), CARD = 'base1-58', OTHER = 'base1-4';
mkdirSync(OUT, { recursive: true });

/** A phone, and how much finer than its screen the pictures are taken. */
const PHONE = { viewport: { width: 390, height: 690 }, contextOptions: { deviceScaleFactor: 2, isMobile: true, hasTouch: true } };

/* ------------------------------------------------------------------------ */
/* The cards                                                                  */
/* ------------------------------------------------------------------------ */

const front = (await wornCard(CARD, { source: await cutCard(CARD), radius: 3.12 })).path;
const back = (await wornCard('back', { source: await cutCard('back'), radius: 3.12, grade: 'lp', seed: 1 })).path;
/** The card held too far from the camera: smaller, in the same picture. */
const far = await (async () => {
  const out = join(GENERATED_DIR, 'showcase-far.png'), { width, height } = await sharp(front).metadata(), x = Math.round(width * 0.3), y = Math.round(height * 0.3);
  await sharp(front).extend({ top: y, bottom: y, left: x, right: x, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(out);
  return out;
})();

/**
 * Figures of another card set into this one, in their own ink on this one's
 * paper, as a forger would. Each move is a box here and where to take it from
 * there, as shares of a card.
 */
async function forged(moves) {
  const W = 1200, H = 1650, out = join(GENERATED_DIR, 'showcase-forged.png');
  const pixels = async (id) => (await sharp(cardImage(id)).flatten({ background: '#e8d040' }).resize(W, H, { fit: 'fill' }).raw().toBuffer());
  const a = await pixels(CARD), b = await pixels(OTHER);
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
  const { width, height } = await sharp(cardImage(CARD)).metadata();
  const rgb = await sharp(a, { raw: { width: W, height: H, channels: 3 } }).resize(width, height).png().toBuffer();
  await sharp(rgb).joinChannel(await sharp(cardImage(CARD)).ensureAlpha().extractChannel(3).toBuffer()).png().toFile(out);
  return out;
}
const forgery = await forged([{ box: [0.625, 0.064, 0.2, 0.042], from: [0.645, 0.064] }, { box: [0.79, 0.742, 0.15, 0.05], from: [0.815, 0.75] }]);

/* ------------------------------------------------------------------------ */
/* Photographing the page                                                     */
/* ------------------------------------------------------------------------ */

const server = await serve();

/** The screen as it stands; `mark` is what to look at on it, as a box in its own pixels. */
async function screen(page, mark = null, { top = null, by = 12 } = {}) {
  if (top) await page.evaluate(([sel, by]) => { const e = document.querySelector(sel); window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - by, behavior: 'instant' }); }, [top, by]);
  await page.waitForTimeout(250);
  const box = mark && await page.evaluate((sels) => {
    const r = sels.map((s) => document.querySelector(s)).filter((e) => e && e.getClientRects().length).map((e) => e.getBoundingClientRect());
    return r.length ? { x: Math.min(...r.map((q) => q.left)), y: Math.min(...r.map((q) => q.top)), r: Math.max(...r.map((q) => q.right)), b: Math.max(...r.map((q) => q.bottom)) } : null;
  }, [].concat(mark));
  return { png: await page.screenshot(), box };
}
/** A part of the page, wherever it is on it. */
async function part(page, from, to = from, pad = [0, 0, 0, 0]) {
  const clip = await page.evaluate(([a, b, pad]) => {
    const p = document.querySelector(a).getBoundingClientRect(), q = document.querySelector(b).getBoundingClientRect(), x = Math.min(p.left, q.left) - pad[3], y = p.top + scrollY - pad[0];
    return { x, y, width: Math.max(p.right, q.right) + pad[1] - x, height: q.bottom + scrollY + pad[2] - y };
  }, [from, to, pad]);
  return page.screenshot({ clip, fullPage: true });
}

/** The camera's own way in: what the viewfinder says from an empty table to the picture taken. Long enough at the end for a slow machine: the film starts again after it. */
async function throughCamera(...cards) {
  const scenes = [{ source: null, frames: 8 }, ...cards.map((source, i) => ({ source, frames: i < cards.length - 1 ? 16 : 100 }))];
  const browser = await launch({ video: await swapFeed(scenes, { bg: 'dark', fill: 0.78, fps: 5 }) }), seen = {};
  try {
    const { page } = await openApp(browser, server, { ...PHONE, shards: true, contextOptions: { ...PHONE.contextOptions, permissions: ['camera'] } });
    const named = { empty: /line the card up/i, closer: /closer/i, taken: /captured/i };
    for (const until = Date.now() + 60000; Date.now() < until && !seen.taken;) {
      const say = await page.evaluate(() => { window.scrollTo({ top: document.getElementById('sec-camera').getBoundingClientRect().top + scrollY - 14, behavior: 'instant' }); return document.getElementById('cam-hint').textContent; });
      const what = Object.keys(named).find((k) => named[k].test(say));
      if (what && !seen[what]) {
        // The film runs on: both pictures are of the same moment, and only if it was still that moment.
        const png = await page.screenshot(), [then, box] = await page.evaluate(() => { const r = document.getElementById('viewfinder').getBoundingClientRect(); return [document.getElementById('cam-hint').textContent, [r.left, r.top, r.width, r.height]]; });
        const [left, top, width, height] = box.map((v) => Math.round(v * PHONE.contextOptions.deviceScaleFactor));
        if (then === say) seen[what] = { say, png, finder: await sharp(png).extract({ left, top, width, height }).png().toBuffer() };
      }
      await page.waitForTimeout(60);
    }
  } finally { await browser.close(); }
  if (!seen.taken) throw new Error('the viewfinder took no picture: ' + Object.keys(seen).join());
  return seen;
}

const camera = await throughCamera(far, front), turnedOver = await throughCamera(back);

const browser = await launch(), shots = {}, said = {};
try {
  const { page } = await openApp(browser, server, { ...PHONE, shards: true }), { look, turned, state } = grades(page);
  const priced = () => page.waitForFunction(() => !WORTH.pending && !document.getElementById('history-panel').hidden, null, { timeout: 30000 });
  const table = { bg: 'dark', fill: 0.7 };

  // Which card it is, and whether it is real.
  const taken = await photo(CARD, { ...table, source: front, angle: 4 });
  await look(taken);
  await priced();
  await page.evaluate(() => { document.getElementById('report-details').open = false; });
  shots.know = await screen(page, ['#rectified', '#sum-name', '#sum-set', '#sum-what'], { top: '#sec-summary' });
  shots.real = await screen(page, ['#sum-real']);
  shots.knowPart = await part(page, '#sec-summary', '#sum-what', [0, 0, 6, 0]);
  said.near = await page.evaluate(() => worthSaid(worthOffer(), 'NM'));
  said.cards = await page.evaluate(() => CARDS.length.toLocaleString('en-US'));
  said.genuine = await part(page, '#sum-real', '#sum-real', [10, 14, 12, 14]);

  // Its back, the grade, and the price for that.
  await turned(await photo('back', { ...table, source: back }));
  await priced();
  Object.assign(said, await page.evaluate(() => { const est = gradeOf(LAST_RESULT); return { psa: numberSaid(est.all[0]), shape: CONDITION_LABELS[WORTH.condition], now: worthSaid(worthOffer(), WORTH.condition) }; }));
  await page.evaluate(() => { document.getElementById('report-details').open = false; });
  shots.grade = await screen(page, ['#grade-now', '#grade-side', '#grade-tiles'], { top: '#grade-now', by: 28 });
  shots.corners = await screen(page, ['#grade-shots .shots:last-child'], { top: '#grade-parts', by: 28 });
  shots.price = await screen(page, ['#sum-worth'], { top: '#sum-worth', by: 40 });
  shots.shapes = await screen(page, ['#price-conditions', '#price-wear'], { top: '#price-conditions', by: 190 });
  shots.gradePart = await part(page, '#grade-now', '#grade-tiles', [10, 15, 10, 15]);
  shots.gradeRows = await part(page, '#grade-parts', '#grade-parts li:nth-child(3)', [2, 15, 4, 15]);
  shots.cornersPart = await part(page, '#grade-shots .shots:last-child', '#grade-shots .shots:last-child', [4, 15, 6, 15]);
  shots.worthPart = await part(page, '#sum-worth', '#history-panel svg', [8, 15, 4, 15]);
  shots.shapesPart = await part(page, '#price-conditions', '#price-wear', [30, 15, 12, 15]);
  await state();

  // The forged copy, held against the official picture.
  await page.evaluate(() => startAfresh());
  await scan(page, await photo('showcase-forged', { bg: 'dark', fill: 0.66, source: forgery }));
  await page.waitForFunction(() => /Look closer/.test(document.getElementById('sum-real').textContent), null, { timeout: 30000 });
  said.forged = await page.evaluate(() => document.getElementById('sum-real').textContent.replace(/\s+/g, ' ').trim());
  shots.doubt = await screen(page, ['#sum-real'], { top: '#sec-summary' });
  shots.doubtPart = await part(page, '#sum-real', '#sum-real', [10, 14, 12, 14]);
  await openDetails(page);
  await page.click('#btn-compare');
  await page.waitForTimeout(900);
  shots.yours = await screen(page);
  await page.click('#btn-view-official');
  await page.waitForTimeout(700);
  shots.official = await screen(page);
  shots.photo = await sharp(taken).resize({ width: 900 }).jpeg({ quality: 88 }).toBuffer();
  // Of the photo of its back, the card and a little round it.
  const backPhoto = sharp(await photo('back', { ...table, source: back })), size = await backPhoto.metadata(), tall = Math.round(size.height * 0.8), broad = Math.round(tall * 0.86);
  shots.photoBack = await backPhoto.extract({ left: Math.round((size.width - broad) / 2), top: Math.round((size.height - tall) / 2), width: broad, height: tall }).resize({ width: 900 }).jpeg({ quality: 88 }).toBuffer();

  /* ---------------------------------------------------------------------- */
  /* Putting the pictures together                                            */
  /* ---------------------------------------------------------------------- */

  const uri = (b, type = 'png') => 'data:image/' + type + ';base64,' + b.toString('base64');
  const STYLE = `*{box-sizing:border-box;margin:0}body{font-family:Inter,system-ui,sans-serif;color:#e9ebf2;-webkit-font-smoothing:antialiased}
    .no{flex:none;width:44px;height:44px;border-radius:50%;background:#f0b53c;color:#14161f;font:700 22px/44px Inter;text-align:center}
    h1{font:650 25px/1.2 'Inter Display',Inter;letter-spacing:-.01em}p{font:400 15px/1.42 Inter;color:#a9aec0}`;
  const stage = await browser.newPage({ viewport: { width: 480, height: 900 }, deviceScaleFactor: 1 });

  /** One picture of the tour: what is being shown, and the phone. */
  async function frame(no, title, words, { png, box }) {
    const k = 440 / PHONE.viewport.width, pad = 7;
    const ring = box ? `<div style="position:absolute;left:${Math.max(3, box.x * k - pad)}px;top:${Math.max(3, box.y * k - pad)}px;width:${Math.min(434, (box.r - box.x) * k + 2 * pad)}px;height:${(Math.min(box.b, PHONE.viewport.height) - Math.max(0, box.y)) * k + 2 * pad}px;border:2px solid #f0b53c;border-radius:12px;box-shadow:0 0 0 2000px rgba(8,9,13,.42)"></div>` : '';
    await stage.setContent(`<style>${STYLE}body{width:480px;height:900px;background:#08090d;padding:16px 20px}</style>
      <div style="display:flex;gap:14px;height:92px"><div class="no">${no}</div><div><h1>${title}</h1><p style="margin-top:3px">${words}</p></div></div>
      <div style="position:relative;width:440px;height:${Math.round(PHONE.viewport.height * k)}px;border-radius:26px;overflow:hidden;border:1px solid #2a2e3a">
        <img src="${uri(png)}" style="width:440px;display:block">${ring}</div>`);
    await stage.waitForTimeout(60);
    return stage.screenshot();
  }

  const steps = [
    // The first of them has the card in it: where a moving picture stands still, that is the one shown.
    [1, 'Scan', 'Hold a card in the frame. It says what it still needs…', camera.closer || camera.empty, 1700],
    [1, 'Scan', '…and takes the picture by itself.', camera.taken, 1600],
    [2, 'Know the card', `One of ${said.cards}: its name, its set, its number and its printing.`, shots.know, 2700],
    [3, 'Authenticate it', 'Every part of it is laid over the official picture.', shots.real, 2300],
    [3, 'Authenticate it', 'Now a forged copy of the same card. Something is off.', shots.doubt, 1900],
    [3, 'Authenticate it', 'The card in hand: the boxes show where it differs…', shots.yours, 1700],
    [3, 'Authenticate it', '…from the official one.', shots.official, 1700],
    [4, 'Grade its condition', 'Turn it over: wear shows first on the back.', turnedOver.taken, 1600],
    [4, 'Grade its condition', 'An estimate of what six grading companies would give it.', shots.grade, 2700],
    [4, 'Grade its condition', 'Read off the white on its corners and edges.', shots.corners, 2300],
    [5, 'Price it as it is', `${said.now}, ${said.shape.toLowerCase()}. Near mint it would be ${said.near}.`, shots.price, 2900],
    [5, 'Price it as it is', 'And what it would be worth in any other shape.', shots.shapes, 2700],
  ];
  const holds = [];
  for (const [no, title, words, shot, ms] of steps) holds.push({ ms, rgb: await sharp(await frame(no, title, words, shot)).removeAlpha().raw().toBuffer() });
  // From one to the next in three pale steps.
  const frames = [];
  holds.forEach((h, i) => {
    const next = holds[(i + 1) % holds.length];
    frames.push([h.rgb, h.ms]);
    for (const t of [0.3, 0.6, 0.85]) { const mix = Buffer.allocUnsafe(h.rgb.length); for (let k = 0; k < mix.length; k++) mix[k] = h.rgb[k] + (next.rgb[k] - h.rgb[k]) * t; frames.push([mix, 60]); }
  });
  await sharp(Buffer.concat(frames.map(([b]) => b)), { raw: { width: 480, height: 900 * frames.length, channels: 3, pageHeight: 900 }, limitInputPixels: false })
    .gif({ delay: frames.map(([, ms]) => ms), loop: 0, effort: 10, dither: 0.5, interFrameMaxError: 6, interPaletteMaxError: 6 }).toFile(join(OUT, 'tour.gif'));

  /** The picture of one step: parts of the page side by side, each with its line. */
  const wide = await browser.newPage({ viewport: { width: 860, height: 700 }, deviceScaleFactor: 2 });
  async function still(name, panels) {
    await wide.setContent(`<style>${STYLE}body{width:860px;padding:2px;background:transparent}#row{display:flex;gap:14px;align-items:stretch}
      figure{display:flex;flex-direction:column;border-radius:14px;overflow:hidden;background:#0e1016;border:1px solid #262a36}img{display:block;width:100%}img.fill{flex:1;min-height:0;object-fit:cover}figcaption{margin-top:auto;padding:10px 15px 12px;font:500 14px/1.4 Inter;color:#c3c7d6;border-top:1px solid #1b1e2a}</style>
      <div id="row">${panels.map(({ parts, say, grow = 1 }) => `<figure style="flex:${grow} 1 0">${parts.map((p) => (typeof p === 'string' ? p : `<img class="${p.type === 'jpeg' ? 'fill' : ''}" src="${uri(p.png || p, p.type)}" style="${p.style || ''}">`)).join('')}<figcaption>${say}</figcaption></figure>`).join('')}</div>`);
    await wide.waitForTimeout(80);
    await sharp(await wide.locator('#row').screenshot({ omitBackground: true })).webp({ quality: 86, alphaQuality: 90 }).toFile(join(OUT, name + '.webp'));
  }
  /** Of the enlarged view, the line with the name and the attacks: where the forged copy differs. */
  const strips = async (png) => { const { width, height } = await sharp(png).metadata(), cut = (y, h) => sharp(png).extract({ left: 24, top: Math.round(y * height), width: width - 48, height: Math.round(h * height) }).png().toBuffer(); return [await cut(0.205, 0.075), { png: await cut(0.6, 0.255), style: 'border-top:3px solid #0e1016' }]; };
  await still('1-scan', [{ parts: [camera.empty.finder], say: 'The frame waits for a card,' }, { parts: [(camera.closer || camera.empty).finder], say: 'says what it still needs,' }, { parts: [camera.taken.finder], say: 'and takes the picture by itself.' }]);
  await still('2-know', [{ parts: [{ png: shots.photo, type: 'jpeg' }], say: 'What the camera saw', grow: 1.05 }, { parts: [shots.knowPart], say: 'What the page made of it' }]);
  await still('3-authenticate', [{ parts: [...await strips(shots.yours.png), shots.doubtPart], say: 'A forged copy, with the figures of another card set into it' }, { parts: [...await strips(shots.official.png), said.genuine], say: 'The official picture, and what is said of the genuine card' }]);
  await still('4-grade', [{ parts: [{ png: shots.photoBack, type: 'jpeg' }, shots.cornersPart], say: 'Its back, and the corners the grade is read off' }, { parts: [shots.gradePart, shots.gradeRows], say: 'What each company would give it, and why', grow: 1.12 }]);
  await still('5-price', [{ parts: [shots.worthPart], say: 'What it is worth in that shape, and the chart' }, { parts: [shots.shapesPart], say: 'What it would be worth in any other' }]);
  console.log(JSON.stringify({ ...said, genuine: undefined }, null, 1));
} finally {
  await browser.close();
  await server.close();
}
