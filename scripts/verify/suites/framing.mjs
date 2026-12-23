/**
 * Which part of a photo gets read as the card.
 *
 *  - A card that FILLS the image — a tight crop, a screenshot, a scan — was
 *    framed on its artwork window or an inner panel and read as some other
 *    card, and the reader was never shown the frame. Now an automatic frame
 *    that yields an unsettled match is tried against the other frames there
 *    are, and the matcher's confidence decides (rescueFrame).
 *  - The pile path threw away a correct detection of any off-centre card and
 *    analysed the centred live-camera guide instead, so the same photo was
 *    right through one button and wrong through the other.
 *  - A card lying small in the photo was outlined almost exactly and then thrown
 *    away for being small, and the aligner opened on a blind rectangle in the
 *    middle of the photo instead — analysed as it stood, the desk was named.
 *  - A modern card off to one side was framed on its own inner panel and that
 *    frame was offered as "found automatically".
 *  - A frame nobody found was described as found.
 */
import { CARDS_DIR, RESULTS_DIR, launch, openApp, scan, serve, suite } from '../lib.mjs';
import { background, photo } from '../fixtures.mjs';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const sharp = createRequire(import.meta.url)('sharp');

const s = suite('framing');
const server = await serve();
const browser = await launch();

try {
  const app = await openApp(browser, server, { shards: true });
  const { page } = app;

  s.section('a card that fills the whole image');
  for (const id of ['base1-2', 'base1-4', 'base1-58']) {
    const r = await scan(page, join(CARDS_DIR, id + '.png'));
    const top = r.summary && r.summary.top[0];
    s.check(id + ' scanned as a bare card image is read as itself, with a score that settles it',
      top && top.id === id && top.score >= 0.8, top ? top.id + ' score ' + top.score.toFixed(3) + ' p ' + top.probability.toFixed(3) : r.outcome);
  }

  s.section('the pile reads an off-centre card the way the library button does');
  /** The pile's own pipeline on one photo, read directly. */
  const pile = (url) => page.evaluate(async (u) => {
    const blob = await (await fetch(u)).blob();
    const r = await analyzePhoto(new File([blob], 'p.jpg', { type: blob.type }));
    return { id: r.candidates[0] && r.candidates[0].card.id, score: r.candidates[0] && r.candidates[0].score,
      method: r.detection && r.detection.method };
  }, url);
  for (const [label, opts] of [['a quarter of the frame to the right', { dx: 0.25 }], ['up and to the left', { dx: -0.22, dy: -0.18 }]]) {
    const file = await photo('base1-4', { fill: 0.5, ...opts });
    const lib = await scan(page, file);
    const p = await pile(server.fixtureUrl(file));
    s.check('off-centre ' + label + ': the pile names the card the library button names',
      p.id === 'base1-4' && lib.summary && lib.summary.top[0].id === 'base1-4',
      'pile ' + p.id + ' (' + p.method + ', ' + (p.score || 0).toFixed(3) + ') vs library ' + (lib.summary && lib.summary.top[0].id));
  }
  const centred = await pile(server.fixtureUrl(await photo('base1-2')));
  s.check('a centred card is unchanged on the pile path', centred.id === 'base1-2', centred.id + ' ' + (centred.score || 0).toFixed(3));

  /* ---------- the outline put in front of the reader ---------------------- */

  /** Overlap of the frame the aligner opened on (or that was analysed) with the card really there. */
  const frameOn = (card) => page.evaluate((c) => {
    const src = ALIGN.source, q = ALIGN.corners;
    if (!src || !q) return { iou: 0, detected: null };
    const xs = q.map((p) => p.x / src.width), ys = q.map((p) => p.y / src.height);
    const a = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const w = Math.max(0, Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0)), h = Math.max(0, Math.min(a.y1, c.y1) - Math.max(a.y0, c.y0));
    const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
    return { iou: w * h / (area(a) + area(c) - w * h), detected: !!ALIGN.detected, asked: !document.getElementById('sec-align').hidden,
      note: document.getElementById('align-note') ? document.getElementById('align-note').textContent : '' };
  }, card);
  /** Where photo() put the card, as fractions of the frame. */
  const truth = async (id, { fill = 0.55, dx = 0, dy = 0 }) => {
    const m = await sharp(join(CARDS_DIR, id + '.png')).metadata();
    const h = fill, w = fill * 3024 * (m.width / m.height) / 4032;
    return { x0: 0.5 + dx - w / 2, x1: 0.5 + dx + w / 2, y0: 0.5 + dy - h / 2, y1: 0.5 + dy + h / 2 };
  };
  const framed = async (id, opts) => {
    await scan(page, await photo(id, opts), { frame: 'leave' });
    const at = await frameOn(await truth(id, opts));
    let top = null;
    if (at.asked) await page.click('#btn-analyse').catch(() => {});
    await page.waitForFunction(() => !document.getElementById('results').hidden && document.getElementById('sec-progress').hidden,
      null, { timeout: 60000 }).catch(() => {});
    top = await page.evaluate(() => LAST_RESULT && LAST_RESULT.candidates[0] && LAST_RESULT.candidates[0].card.name).catch(() => null);
    return { ...at, top };
  };

  s.section('a card lying small in the photo keeps the outline found for it');
  for (const [id, name] of [['base1-2', 'Blastoise'], ['base1-4', 'Charizard'], ['swsh45-18', 'Cinderace V']]) {
    const r = await framed(id, { fill: 0.3 });
    s.check(id + ' at 30% of the photo\'s height: the frame opens on the card, not in the middle of the photo',
      r.iou >= 0.9 && r.detected, 'overlap ' + r.iou.toFixed(2));
    s.check('and read as it stands, it is ' + name, r.top === name, String(r.top));
  }

  s.section('a modern card off to one side is framed on its edges, not on a panel inside it');
  for (const [id, name, opts] of [
    ['swsh45-18', 'Cinderace V', { dx: 0.15, dy: -0.1 }], ['swsh45-18', 'Cinderace V', { dx: -0.2, dy: 0.12 }],
    ['sv3pt5-6', 'Charizard ex', { dx: 0.15, dy: -0.1 }], ['sv3pt5-6', 'Charizard ex', { dx: -0.2, dy: 0.12 }],
  ]) {
    const r = await framed(id, opts);
    s.check(id + ' at ' + opts.dx + ', ' + opts.dy + ' from centre: framed on the card and read as ' + name,
      r.iou >= 0.9 && r.top === name, 'overlap ' + r.iou.toFixed(2) + ', read as ' + r.top);
  }

  s.section('a frame nobody found is not described as found');
  {
    mkdirSync(RESULTS_DIR, { recursive: true });
    const empty = join(RESULTS_DIR, 'framing-empty-desk.jpg');
    await sharp(background('cloth', 2016, 1512), { raw: { width: 2016, height: 1512, channels: 3 } }).jpeg({ quality: 90 }).toFile(empty);
    await scan(page, empty, { frame: 'leave' });
    const at = await frameOn({ x0: 0, x1: 1, y0: 0, y1: 1 });
    s.check('a photo with no card in it: the aligner says the edges could not be found and asks for the corners',
      at.asked && !at.detected && /could not be found/.test(at.note) && !/found automatically/.test(at.note), at.note.slice(0, 120));
    if (at.asked) await page.click('#btn-analyse').catch(() => {});
    await page.waitForFunction(() => !document.getElementById('results').hidden || !document.getElementById('sec-error').hidden, null, { timeout: 60000 }).catch(() => {});
    const note = await page.evaluate(() => (document.getElementById('results').hidden ? 'error' : document.getElementById('reframe-note').textContent));
    s.check('and analysed as it stands, the report says the frame was placed, not found',
      note === 'error' || (/not found in this photo/.test(note) && !/found automatically/.test(note)), note.slice(0, 120));
  }

  s.section('a card absent from the build is not "rescued" into another card');
  const absent = await scan(page, join(CARDS_DIR, 'sm12-241.png'));
  const at = absent.summary && absent.summary.top[0];
  s.check('nothing clears the confidence bar for a card that is not there', at && at.score < 0.8, at && at.id + ' ' + at.score.toFixed(3));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
