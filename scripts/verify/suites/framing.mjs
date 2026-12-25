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
 *  - Cards lying small, to one side or at a slant were outlined rightly, and
 *    the reader was asked about the outline all the same: on 17 photos of 56.
 *    The card on it says whether an outline is right (frameByCard).
 *  - An outline a few percent out cut the card's edge off, and what was missing
 *    was reported as printed differently. The official picture, once it lies on
 *    the photo, says where the card's corners are (snapFrame).
 *  - An outline with one corner a fifth of a card out counted as tried already
 *    wherever the right one came up, for the other three agree and it went by the
 *    mean. A black card on a black cloth was "Not identified" in a pile, and known
 *    when scanned alone.
 *  - A graded card was found by its own rim inside the holder, and the holder was
 *    forgotten: it was asked for its back, called worn for the holder's white
 *    inside, and priced as a card that is not in one (holderRound).
 */
import { CARDS_DIR, RESULTS_DIR, launch, openApp, scan, serve, setAside, suite } from '../lib.mjs';
import { background, cardBack, cardImage, cutOut, graded, inToploader, lyingOn, photo } from '../fixtures.mjs';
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

  // No edge is found on these, and the whole picture was not tried: the reader was asked about a rectangle in the
  // middle of it, and whoever said yes was told that there was no card, or given another one.
  for (const [id, bars, how] of [['sv3pt5-6', false, 'cut to its edges'], ['swsh45-18', true, 'cut to the rim of its holder']]) {
    const r = await scan(page, await cutOut(id, { bars })), top = r.summary && r.summary.top[0];
    s.check(id + ' ' + how + ' is read as itself, without a question about where it is', r.outcome === 'report' && !r.asked && top.id === id && top.score >= 0.64,
      r.asked ? 'asked, then ' + (top ? top.id : r.outcome) : top ? top.id + ' score ' + top.score.toFixed(3) : r.outcome);
  }
  // A name the reading is sure of, on a match too weak to go by. What was framed before said a stranger's.
  const better = await page.evaluate(async (url) => {
    const source = imageDataFromImg(await loadImage(await (await fetch(url)).blob())), W = source.width, H = source.height, x = (q) => q.x / W, y = (q) => q.y / H;
    const inside = [{ x: W * 0.12, y: H * 0.1 }, { x: W * 0.88, y: H * 0.1 }, { x: W * 0.88, y: H * 0.55 }, { x: W * 0.12, y: H * 0.55 }];
    const of = (q) => { const c = identify(rectifyCard(source, q, RECTIFIED_WIDTH, RECTIFIED_HEIGHT), 3).candidates; return c; };
    const before = of(inside), got = await rescueFrame(source, { candidates: before, report: { signals: [] }, sourceCorners: inside });
    return { before: before[0].card.id, corners: got && got.corners.map((q) => [x(q), y(q)]), by: got && got.framedBy, after: got && of(got.corners)[0].card.id, score: got && got.score,
      back: await rescueFrame(source, { candidates: before, report: { signals: [] }, sourceCorners: inside, shownBack: true }) };
  }, server.fixtureUrl(await cutOut('sv3pt5-6')));
  s.check('a frame on a panel of it is given up for the whole picture, whose card is known', better.before !== 'sv3pt5-6' && better.after === 'sv3pt5-6' && !!better.corners, JSON.stringify(better).slice(0, 220));
  s.check('but not where the photo is known to show a back', better.back === null);
  // The same with a back: by itself, and through the button that asks for one.
  const backs = [];
  for (const bars of [false, true]) {
    await page.evaluate(() => { LAST_RESULT = null; });          // with no front before it that it could be the back of
    const r = await scan(page, await cutOut('back', { bars }));
    backs.push((r.asked ? 'asked, ' : '') + (r.outcome === 'report' ? await page.evaluate(() => document.getElementById('sum-name').textContent) : r.outcome));
  }
  s.check('a back cut to its edges is known for a back, without a question', backs.every((said) => said === 'The back of a card'), backs.join(' | '));
  await scan(page, await cutOut('sv3pt5-6'));
  const joined = [];
  let edgeless = '';
  for (const bars of [false, true]) {
    await page.evaluate(() => { LAST_RESULT.back = null; });
    await page.setInputFiles('#file-back', await cutOut('back', { bars }));
    await page.waitForFunction(() => LAST_RESULT.back && !document.getElementById('btn-back').disabled, null, { timeout: 60000 });
    joined.push(await page.evaluate(() => LAST_RESULT.back.state));
    if (!bars) edgeless = await page.evaluate(() => document.getElementById('grade-none').textContent);
  }
  s.check('and is read through "Check the back too"', joined.every((state) => state === 'match'), joined.join(' | '));
  s.check('that no edge shows on either is said once, with what to do about it', /^Front and back alike: the photo ends at the card's edges/.test(edgeless) && edgeless.split('some of the table').length === 2, edgeless);

  // A toploader's edges stand out better than the card's, so its outline was found and the card in it was not: nothing came of nine photos of eighteen.
  s.section('a card in a toploader');
  const cased = [];
  for (const [name, source, bg] of [['Charizard', cardImage('base1-4'), 'dark'], ['Cinderace V', cardImage('swsh45-18'), 'desk'], ['The back of a card', await cardBack(), 'cloth'], ['The back of a card', await cardBack(), 'dark']]) {
    await page.evaluate(() => { LAST_RESULT = null; BACK_BEFORE = null; });
    const r = await scan(page, await photo('in a toploader', { source: await inToploader(name, source), fill: 0.7, bg, seed: 5 }));
    await page.waitForFunction(() => LAST_RESULT.rim, null, { timeout: 60000 }).catch(() => {});
    cased.push({ want: name, asked: r.asked, ...(await page.evaluate(() => ({ name: document.getElementById('sum-name').textContent, graded: !!gradeOf(LAST_RESULT), said: document.getElementById('grade-none').textContent, top: document.getElementById('sum-grade').textContent }))) });
  }
  s.check('a front or a back in one is known for what it is, without a question', cased.every((r) => !r.asked && r.name === r.want), cased.map((r) => (r.asked ? 'asked, ' : '') + r.name).join(' | '));
  s.check('and is not graded by the edges of the case: the page asks for it to be taken out', cased.every((r) => !r.graded && /in a sleeve or a case/.test(r.said)), cased.map((r) => (r.graded ? 'graded' : r.said.slice(0, 45))).join(' | '));
  s.check('at the top as well, where its back is asked for: that is not to be scanned in its case', cased.slice(0, 2).every((r) => /Its back decides: .* Take the card out of its sleeve or case for it\.$/.test(r.top)), cased.slice(0, 2).map((r) => r.top).join(' | '));

  s.section('a graded card, found by its own rim inside the holder');
  const held = [];
  for (const [id, name, opts] of [['xy7-54', 'Gardevoir', { bg: 'dark', fill: 0.72 }], ['base1-4', 'Charizard', { bg: 'desk', fill: 0.62, dx: 0.06 }]]) {
    const file = await photo(id, { source: await graded(id), ...opts }), r = await scan(page, file);
    held.push({ want: name, asked: r.asked, ...(await page.evaluate(() => ({ name: document.getElementById('sum-name').textContent, slab: LAST_RESULT.slab, settled: settledMatch(LAST_RESULT), graded: !!gradeOf(LAST_RESULT), said: document.getElementById('sum-grade').textContent }))),
      piled: await page.evaluate(async (u) => { const b = await (await fetch(u)).blob(), q = await analyzePhoto(new File([b], 'p.jpg', { type: b.type }), undefined, { skipVision: true }); return q.slab; }, server.fixtureUrl(file)) });
  }
  s.check('is named, without a question, and is still known to be in one, scanned by itself or in a pile', held.every((r) => !r.asked && r.name === r.want && r.settled && r.slab && r.piled), JSON.stringify(held).slice(0, 260));
  s.check('so that no grade is worked out for it: the number is on its label', held.every((r) => !r.graded && /Graded already: the number is on its label/.test(r.said)), held.map((r) => r.said).join(' | '));
  const rooms = await page.evaluate(() => {
    const O = [[0, 0], [830, 0], [830, 1335], [0, 1335]].map(([x, y]) => ({ x, y })), at = (x, y, w = 630, h = 880) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b }));
    const paper = (draw) => { const c = document.createElement('canvas'); c.width = 900; c.height = 1400; const g = c.getContext('2d'); g.fillStyle = '#eee'; g.fillRect(0, 0, 900, 1400); g.fillStyle = '#222'; draw(g); return g.getImageData(0, 0, 900, 1400); };
    const words = (y) => (g) => { for (const k of [0, 40]) for (let x = 90; x < 740; x += 90) g.fillRect(x, y + k, 50, 22); }, written = paper(words(80)), round = (source, card) => holderRound(source, O, card);
    return { label: round(written, at(100, 240)), turned: round(paper(words(1190)), at(100, 215)), plain: round(paper(() => {}), at(100, 240)), ruled: round(paper((g) => { for (let y = 60; y < 1335; y += 70) g.fillRect(0, y, 830, 4); }), at(100, 240)),
      loose: round(paper((g) => { g.fillRect(0, 0, 90, 1400); g.fillRect(740, 0, 160, 1400); }), at(100, 240)), top: round(written, at(100, 20)), side: round(written, at(10, 240)), itself: round(written, O), card: holderRound(written, at(0, 0, 700, 980), at(35, 50)) };
  });
  s.check('a holder is known by where the card lies in it, under the label and in the middle: not a card at the top or to one side of something of that shape', rooms.label && !rooms.top && !rooms.side && !rooms.itself && !rooms.card, JSON.stringify(rooms));
  s.check('and by the words on its label, either way up: plain paper has none, lines on it are none, nor is the table at both sides of it', rooms.turned && !rooms.plain && !rooms.ruled && !rooms.loose, JSON.stringify(rooms));

  // A pocket notebook, an index card and a sheet of 4 by 6 inches have a holder's proportions. "Graded already: the number is on its label", it said of the card on one.
  s.section('a bare card on a notebook, an index card or a sheet of paper');
  const bare = [];
  for (const [id, name, on, opts] of [['base1-4', 'Charizard', {}, { bg: 'desk', fill: 0.78 }], ['base1-58', 'Pikachu', { w: 76.2, h: 127, fill: '#f6f5f0', lines: true }, { bg: 'dark', fill: 0.8 }], ['base1-2', 'Blastoise', { w: 101.6, h: 152.4, fill: '#f7f7f7', at: [2, -4] }, { bg: 'cloth', fill: 0.8, angle: 3 }],
    ['xy7-54', 'Gardevoir', { w: 76.2, h: 127, fill: '#f6f5f0' }, { bg: 'dark', fill: 0.8 }], ['base1-58', 'Pikachu', { fill: '#b08d62', at: [-3, 5] }, { bg: 'pale', fill: 0.76 }]]) {
    const file = await photo(id, { source: await lyingOn(id, on), ...opts }), r = await scan(page, file);
    await page.waitForFunction(() => LAST_RESULT && LAST_RESULT.rim, null, { timeout: 30000 }).catch(() => {});
    bare.push({ want: name, on: Object.values(on).slice(0, 3).join(' ') || 'notebook', ...(await page.evaluate(() => { const t = (id) => document.getElementById(id).textContent, R = LAST_RESULT; return { name: t('sum-name'), settled: settledMatch(R), slab: !!R.slab, sleeved: !!R.sleeved, said: t('sum-grade'), worth: /holder/.test(t('sum-worth')), size: (referenceOf(R).id && R.report.signals.find((q) => q.id === 'geometry') || {}).status }; })),
      piled: await page.evaluate(async (u) => { const b = await (await fetch(u)).blob(), q = await analyzePhoto(new File([b], 'p.jpg', { type: b.type }), undefined, { skipVision: true }); return !!q.slab; }, server.fixtureUrl(file)) });
  }
  s.check('is a bare card: named, asked for its back, and not said to be in a holder or a case, scanned by itself or in a pile', bare.every((r) => r.name === r.want && r.settled && !r.slab && !r.sleeved && !r.piled && !r.worth && !/Graded already|sleeve/.test(r.said) && /Its back decides/.test(r.said)),
    bare.map((r) => r.name + (r.slab || r.piled ? ' graded' : r.sleeved ? ' in a case' : ' bare') + ' on ' + r.on).join(', '));
  s.check('  and the proportions of the paper are not held against the card', bare.every((r) => r.size !== 'ok'), bare.map((r) => r.size).join());

  // The blue border round a back is a card's shape round a card's shape, which is what a case looks like too.
  s.section('a frame cut along the border of a back');
  const cutIn = await page.evaluate(async (url) => {
    const source = imageDataFromImg(await loadImage(await (await fetch(url)).blob())), region = photoRegion(source), det = detectCard(source, region ? { roi: region.roi, expect: region.expect } : undefined);
    const card = (await compareBack(rectifyCard(source, det.corners, RECTIFIED_WIDTH, RECTIFIED_HEIGHT), { source, corners: det.corners })).frame;
    const inner = [[0.05, 0.04], [0.95, 0.04], [0.95, 0.965], [0.05, 0.965]].map(([u, v]) => quadPoint(card, u, v));
    const read = (subject, outline) => compareBack(rectifyCard(source, inner, RECTIFIED_WIDTH, RECTIFIED_HEIGHT), { source, corners: inner, subject, outline });
    const bare = await read('holder', card), cased = await read('holder', [[-0.1, -0.13], [1.1, -0.13], [1.1, 1.02], [-0.1, 1.02]].map(([u, v]) => quadPoint(card, u, v)));
    return { out: frameOff(inner, card), left: frameOff(bare.frame, card), state: bare.state, bare: bare.bare, why: (bare.rim || {}).why || null, corners: bare.rim && bare.rim.corners ? bare.rim.corners.length : 0, cased: cased.bare, casedWhy: (cased.rim || {}).why || null };
  }, server.fixtureUrl(await photo('back', { source: await cardBack({ worn: 1 }), fill: 0.7, bg: 'dark' })));
  s.check('is put right by the official picture before anything is read off it', cutIn.out > 0.05 && cutIn.left < 0.008 && cutIn.state === 'match' && cutIn.corners >= 3, (100 * cutIn.out).toFixed(1) + '% out, then ' + (100 * cutIn.left).toFixed(2) + '%, ' + cutIn.state + ', ' + cutIn.corners + ' corners read');
  s.check('and the outline round it is taken for a case only where it stands off the card', cutIn.bare === true && cutIn.why === null && cutIn.cased === false && /in a sleeve or a case/.test(cutIn.casedWhy), JSON.stringify([cutIn.bare, cutIn.why, cutIn.cased]));

  s.section('the pile reads an off-centre card the way the library button does');
  /** The pile's own pipeline on one photo, read directly. */
  const pile = (url) => page.evaluate(async (u) => {
    const blob = await (await fetch(u)).blob();
    const r = await analyzePhoto(new File([blob], 'p.jpg', { type: blob.type }));
    return { id: r.candidates[0] && r.candidates[0].card.id, score: r.candidates[0] && r.candidates[0].score,
      method: r.detection && r.detection.method, settled: settledMatch(r) };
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
  const black = server.fixtureUrl(await photo('sm12-241', { bg: 'dark', fill: 0.62 })), piled = await pile(black);
  s.check('and so is a black one on a black cloth, whose outline is a fifth of a card out at one corner', piled.id === 'sm12-241' && piled.settled, piled.id + ' ' + (piled.score || 0).toFixed(3));
  const saved = await page.evaluate(async (url) => {
    const source = imageDataFromImg(await loadImage(await (await fetch(url)).blob())), region = photoRegion(source), det = detectCard(source, { roi: region.roi, expect: region.expect });
    const first = await analyzeSource(source, null, { corners: det.corners, measured: det, skipVision: true }), q = [[0, 0], [100, 0], [100, 140], [0, 140]].map(([x, y]) => ({ x, y })), one = q.map((c, i) => (i === 2 ? { x: c.x + 18, y: c.y - 18 } : c));
    const better = await rescueFrame(source, first);
    return { sure: sureOutline(det), was: first.candidates[0].score, now: better && better.score, mean: cornersApart(q, one), same: [sameFrame(q, one, 10), sameFrame(q, q.map((c) => ({ x: c.x + 6, y: c.y - 6 })), 10)] };
  }, black);
  s.check('it is not gone ahead with as sure, and where such an outline was, the right one is not passed over as tried already', !saved.sure && saved.was < 0.5 && saved.now > 0.85 && saved.mean < 10 && saved.same.join() === 'false,true', JSON.stringify(saved));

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
  const truth = async (id, { fill = 0.55, dx = 0, dy = 0, width = 4032, height = 3024 }) => {
    const m = await sharp(join(CARDS_DIR, id + '.png')).metadata();
    const h = fill, w = fill * height * (m.width / m.height) / width;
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

  s.section('the card says whether a frame is right, so the reader is not asked');
  /** One scan, stopped if the page asks: was it asked, what was read, and how the frame read lies on the card, corner by corner in shares of its width. */
  const read = async (id, opts) => {
    const out = await scan(page, await photo(id, opts), { frame: 'stop' }), t = await truth(id, opts);
    return page.evaluate(({ id, t, asked }) => {
      const r = LAST_RESULT, src = ALIGN.source, at = [[t.x0, t.y0], [t.x1, t.y0], [t.x1, t.y1], [t.x0, t.y1]].map(([x, y]) => ({ x: x * src.width, y: y * src.height }));
      if (asked) return { asked };
      const ref = r.report.signals.find((x) => x.id === 'reference');
      return { asked, right: family(r.candidates[0].card) === family(CARDS.find((c) => c.id === id)), settled: settledMatch(r), reframed: r.reframed, flag: ref.flag || null,
        out: cornersApart(r.sourceCorners, at) / (at[1].x - at[0].x), parts: (ref.parts || []).map((p) => p.part + ' ' + p.state).join(', ') };
    }, { id, t, asked: out.asked });
  };
  const tall = { width: 2250, height: 3000 }, wide = { width: 3000, height: 2250 }, places = [];
  for (const [id, where, opts] of [
    ['swsh45-18', 'filling most of it, to one side', { ...tall, fill: 0.75, dx: 0.12, dy: -0.08, bg: 'desk' }],
    ['sm12-241', 'filling most of it, to one side', { ...tall, fill: 0.75, dx: 0.12, dy: -0.08, bg: 'desk' }],
    ['base1-2', 'a fifth of its height', { ...wide, fill: 0.2 }], ['xy7-54', 'in a corner, on dark wood', { ...tall, fill: 0.4, dx: -0.2, dy: 0.25, bg: 'dark' }],
    ['swsh4-188', 'in the other corner', { ...wide, fill: 0.35, dx: 0.3, dy: 0.25, bg: 'desk' }], ['sv3pt5-6', 'to one side', { ...wide, fill: 0.5, dx: -0.2, dy: 0.12 }],
  ]) places.push({ id, where, ...(await read(id, opts)) });
  const sad = (list) => list.map((r) => r.id + ' ' + r.where + ': ' + (r.asked ? 'asked' : (r.right ? '' : 'the WRONG card, ') + (r.settled ? 'settled' : 'open') + ', ' + (100 * r.out).toFixed(1) + '% out')).join('; ');
  s.check('six cards, small, in corners and off to one side, are read and settled without a question', places.every((r) => !r.asked && r.right && r.settled), sad(places));
  s.check('each cut out to within a hundredth of its width', places.every((r) => r.out < 0.012), sad(places.filter((r) => !(r.out < 0.012))) || 'at worst ' + (100 * Math.max(...places.map((r) => r.out))).toFixed(1) + '%');

  s.section('a frame that is a little out is put right by the official picture');
  const nudged = await page.evaluate(async ({ url, id, t }) => {
    const img = await __verify.image(url), source = imageDataFromImg(img), W = source.width, H = source.height;
    const at = [[t.x0, t.y0], [t.x1, t.y0], [t.x1, t.y1], [t.x0, t.y1]].map(([x, y]) => ({ x: x * W, y: y * H })), w = at[1].x - at[0].x, out = {};
    // Exactly right; four hundredths of the card cut off its left and its foot, with a corner pulled in further; and the same with room to spare all round.
    for (const [name, by] of Object.entries({ right: [[0, 0], [0, 0], [0, 0], [0, 0]], tight: [[0.04, 0], [0, 0], [0, -0.05], [0.055, -0.05]], loose: [[-0.04, -0.03], [0.03, -0.04], [0.05, 0.03], [-0.03, 0.04]] })) {
      const corners = at.map((c, i) => ({ x: c.x + by[i][0] * w, y: c.y + by[i][1] * w }));
      const r = await analyzeSource(source, null, { corners, skipVision: true }), ref = r.report.signals.find((x) => x.id === 'reference'), shape = r.report.signals.find((x) => x.id === 'geometry');
      out[name] = { was: cornersApart(corners, at) / w, now: cornersApart(r.sourceCorners, at) / w, reframed: r.reframed, right: r.candidates[0].card.id === id, flag: ref.flag || null, status: ref.status, shape: shape.status };
    }
    return out;
  }, { url: server.fixtureUrl(await photo('xy7-54', { width: 2400, height: 1800, fill: 0.8 })), id: 'xy7-54', t: await truth('xy7-54', { width: 2400, height: 1800, fill: 0.8 }) });
  const pct = (v) => (100 * v).toFixed(1) + '%', told = Object.entries(nudged).map(([k, r]) => k + ' ' + pct(r.was) + ' → ' + pct(r.now)).join(', ');
  s.check('a tight frame and a loose one both end on the card\'s own corners', ['tight', 'loose'].every((k) => nudged[k].was > 0.03 && nudged[k].reframed && nudged[k].now < 0.008 && nudged[k].right), told);
  s.check('and one that was right is left alone', !nudged.right.reframed && nudged.right.now === nudged.right.was, told);
  s.check('so that nothing the frame had cut off is said to be printed differently', ['tight', 'loose'].every((k) => nudged[k].status === 'ok' && nudged[k].flag === null), JSON.stringify(nudged.tight));
  s.check('but the proportions of a card cut out so are not scored: the picture says where it is, not what shape', ['tight', 'loose'].every((k) => nudged[k].shape !== 'ok'), nudged.tight.shape);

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
    const told = () => page.evaluate(() => { const t = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
      return { name: t('sum-name'), what: t('sum-what'), worth: t('sum-worth'), note: document.getElementById('sec-reframe').hidden ? '' : t('reframe-note'), list: document.querySelectorAll('#candidates .cand').length }; });
    const none = await told();
    s.check('and analysed as it stands, the report says that no card was found, and suggests none', none.name === 'No card found' && none.list === 0 && !/\d/.test(none.worth), none.name + ', ' + none.list + ' suggested');
    s.check('with what to do about it: the whole card in the picture, or the frame put on it', /all four/.test(none.what) && /put the frame/i.test(none.note) && !/found automatically/.test(none.note), none.what.slice(0, 120));

    // The bottom of the card outside the photo: whatever is left of it is no other card.
    await scan(page, await photo('sv3pt5-6', { fill: 0.98, dy: 0.07 }));
    const cut = await told();
    s.check('a card cut off by the edge of the photo is not named as another, and is asked for whole', /^(Not settled|No card found)$/.test(cut.name) && /all four of its edges|all four edges/.test(cut.what) && !/\d/.test(cut.worth),
      cut.name + ' | ' + cut.what.slice(0, 100));
  }

  s.section('a card absent from the build is not "rescued" into another card');
  await setAside(page, ['sm12-241']);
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
