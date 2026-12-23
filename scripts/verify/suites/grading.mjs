/**
 * Grading readiness: the centering ceiling and edge/corner wear.
 *
 * The controls matter more than the cases. The worst thing the wear reading
 * can do is tell someone an intact card is worn — that is the reading that
 * stops them submitting a card worth submitting — so undamaged cards on every
 * kind of surface, tilted, small in the frame and badly compressed all have to
 * read clean. And the second-worst is the one this suite was rebuilt to catch:
 * the previous measure read every grade of realistic wear, heavily played
 * included, as an unhandled card.
 *
 * Wear here is MODELLED (fixtures.wornCard): sharp-edged nicks along part of
 * each edge and frayed corner tips on a rounded die-cut corner, with the truth
 * recorded. It is not a photograph of a real played card; that validation is
 * still owed, and the README says so.
 */
import { launch, openApp, openDetails, scan, serve, suite, textOf } from '../lib.mjs';
import { photo, wornCard } from '../fixtures.mjs';

const s = suite('grading');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app;

/** Scan, tap the top candidate the way a reader confirms it, and read the panel. */
async function report(file) {
  const r = await scan(page, file);
  if (r.outcome !== 'report') return { outcome: r.outcome, error: r.error };
  await openDetails(page);
  await page.click('#candidates .cand');
  await page.waitForFunction(() => !document.getElementById('sec-centering').hidden, null, { timeout: 30000 });
  return page.evaluate(() => {
    const R = LAST_RESULT;
    const ctx = Object.assign({ cardWidthPx: R.cardWidthPx }, R.centeringContext);
    const gate = wearGate(ctx);
    const t0 = performance.now();
    const w = gate.length ? { status: 'abstained', reasons: gate }
      : measureWear(wearFrame(R.sourceImage, R.sourceCorners, RECTIFIED_WIDTH, RECTIFIED_HEIGHT));
    const ms = performance.now() - t0;
    const block = document.getElementById('whitening-block');
    return {
      outcome: 'report',
      top: R.candidates[0] && R.candidates[0].card.id,
      wear: w, ms,
      shown: !block.hidden,
      intro: document.getElementById('whitening-intro').textContent,
      rows: [...document.querySelectorAll('#whitening-chart .wear-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      panel: block.textContent.replace(/\s+/g, ' '),
      centeringIntro: document.getElementById('centering-intro').textContent,
      centeringNotes: document.getElementById('centering-notes').textContent,
      ceilingHidden: document.getElementById('grading-ceiling').hidden,
      limits: document.getElementById('grading-limits').textContent,
    };
  });
}
const worst = (w) => (w.status === 'ok' ? w.worst.mm : null);
const by = (w) => Object.fromEntries(w.edges.map((e) => [e.where, e.status === 'ok' ? e.depthMax : null])
  .concat(w.corners.map((c) => [c.where, c.status === 'ok' ? c.mm : null])));
const fmt = (w) => (w.status !== 'ok' ? w.status + ': ' + (w.reasons || []).join(' ').slice(0, 80)
  : Object.entries(by(w)).map(([k, v]) => k.replace('top', 'T').replace('bottom', 'B').replace('left', 'L').replace('right', 'R') + '=' + (v == null ? 'x' : v.toFixed(2))).join(' '));

try {
  /* ---------- the ceiling is arithmetic on published tolerances ------------ */
  s.section('centering ceiling');
  const ceil = await page.evaluate(() => ({
    perfect: centeringCeiling(50), ten: centeringCeiling(55), justOver: centeringCeiling(55.4),
    nine: centeringCeiling(60), eight: centeringCeiling(65), seven: centeringCeiling(70),
    six: centeringCeiling(78), five: centeringCeiling(84), three: centeringCeiling(90), beyond: centeringCeiling(93), bands: CENTERING_BANDS.map((b) => b.label + ':' + b.ratio).join(' '),
  }));
  s.check('a dead-centre card is capped at the top published band', ceil.perfect === 'PSA 10' && ceil.ten === 'PSA 10', ceil.bands);
  s.check('each tolerance line steps the ceiling down',
    ceil.justOver === 'PSA 9' && ceil.nine === 'PSA 9' && ceil.eight === 'PSA 8' && ceil.seven === 'PSA 7' &&
    ceil.six === 'PSA 6' && ceil.five === 'PSA 5' && ceil.three === 'PSA 3',
    [ceil.justOver, ceil.nine, ceil.eight, ceil.seven, ceil.six, ceil.five, ceil.three].join(' '));
  s.check('beyond the lowest published line there is no ceiling rather than an invented one', ceil.beyond === null, String(ceil.beyond));

  /* ---------- controls: undamaged cards must read clean ---------------------- */
  s.section('wear controls — undamaged cards');
  const clean = (await wornCard('base1-4')).path;
  const controls = [
    ['on cloth', { bg: 'cloth' }],
    ['on pale linen (paler than the border: leaving the card looks like losing ink)', { bg: 'pale' }],
    ['on dark wood', { bg: 'dark' }],
    ['tilted 9 degrees on pale linen', { bg: 'pale', angle: -9 }],
    ['saved at JPEG quality 55', { quality: 55 }],
    ['a third of the frame', { fill: 0.35 }],
  ];
  let controlPeak = 0;
  for (const [label, opts] of controls) {
    const r = await report(await photo('base1-4', { source: clean, fill: 0.55, ...opts }));
    const w = r.wear || {};
    if (w.status === 'ok') controlPeak = Math.max(controlPeak, worst(w));
    s.check('an undamaged card reads clean ' + label,
      w.status === 'ok' && w.notable.length === 0 && r.rows.every((x) => /clean$/.test(x)), fmt(w));
  }
  const pika = await report(await photo('base1-58', { source: (await wornCard('base1-58')).path, fill: 0.55 }));
  if (pika.wear.status === 'ok') controlPeak = Math.max(controlPeak, worst(pika.wear));
  s.check('and so does a different design (Base Set Pikachu, a common)',
    pika.wear.status === 'ok' && pika.wear.notable.length === 0, fmt(pika.wear));
  s.check('and the panel says so in words', /No whitening found/.test(pika.intro), pika.intro.slice(0, 80));

  /* ---------- cases: modelled wear is found, where it is ------------------- */
  s.section('wear cases — modelled handling wear');
  const lpCard = await wornCard('base1-4', { grade: 'lp', seed: 1 });
  const lp = await report(await photo('base1-4', { source: lpCard.path, fill: 0.55 }));
  const t = lpCard.truth;
  s.check('light play is found', lp.wear.status === 'ok' && lp.wear.notable.length >= 4, fmt(lp.wear));
  const cornerKeys = { tl: 'top-left', tr: 'top-right', bl: 'bottom-left', br: 'bottom-right' };
  const untouched = Object.entries(t.corners).filter(([, v]) => v === 0).map(([k]) => cornerKeys[k]);
  const lpBy = lp.wear.status === 'ok' ? by(lp.wear) : {};
  s.check('an untouched corner on a played card still reads clean',
    untouched.length > 0 && untouched.every((k) => lpBy[k] != null && lpBy[k] < 0.15),
    untouched.map((k) => k + '=' + (lpBy[k] ?? 'x')).join(' '));
  const cornerErr = Object.entries(t.corners).filter(([, v]) => v > 0)
    .map(([k, v]) => Math.abs((lpBy[cornerKeys[k]] ?? 9) - v));
  s.check('worn corners are read to within 0.1 mm of the truth',
    cornerErr.length > 0 && Math.max(...cornerErr) <= 0.1,
    'errors ' + cornerErr.map((e) => e.toFixed(2)).join(' '));
  const edgeErr = ['top', 'bottom', 'left', 'right'].map((k) => Math.abs((lpBy[k] ?? 9) - t.sides[k].deepestMm));
  s.check('the deepest nick on each edge is read to within 0.1 mm',
    Math.max(...edgeErr) <= 0.1, 'errors ' + edgeErr.map((e) => e.toFixed(2)).join(' '));
  s.check('and the panel names the places and the depth',
    /Whitening at the/.test(lp.intro) && /mm short of the cut edge/.test(lp.intro), lp.intro.slice(0, 100));

  const hp = await report(await photo('base1-4', { source: (await wornCard('base1-4', { grade: 'hp', seed: 1 })).path, fill: 0.55 }));
  s.check('heavy play is found at all eight places', hp.wear.status === 'ok' && hp.wear.notable.length === 8, fmt(hp.wear));
  s.check('and reads deeper than light play', hp.wear.status === 'ok' && lp.wear.status === 'ok' && worst(hp.wear) > worst(lp.wear) + 0.3,
    worst(hp.wear)?.toFixed(2) + ' vs ' + worst(lp.wear)?.toFixed(2));
  const lpMin = lp.wear.status === 'ok' ? Math.min(...lp.wear.notable.map((x) => x.mm)) : 0;
  s.check('the quiet readings and the worn ones do not overlap',
    lpMin - controlPeak >= 0.05, 'controls peak ' + controlPeak.toFixed(2) + ' mm, light play starts ' + lpMin.toFixed(2) + ' mm');

  const one = await report(await photo('base1-4', { source: (await wornCard('base1-4', { grade: 'mp', seed: 3, sides: ['left'], corners: [] })).path, fill: 0.55 }));
  const oneBy = one.wear.status === 'ok' ? by(one.wear) : {};
  s.check('wear on one edge is reported on that edge alone',
    (oneBy.left ?? 0) >= 0.15 && ['right', 'top', 'bottom'].every((k) => oneBy[k] != null && oneBy[k] < 0.15), fmt(one.wear));

  /* ---------- refusals ---------------------------------------------------- */
  s.section('refusals');
  const sv = await report(await photo('sv3pt5-6', { source: (await wornCard('sv3pt5-6')).path, fill: 0.55 }));
  s.check('a patterned silver frame (Scarlet & Violet ex) is refused, not measured',
    sv.wear.status === 'abstained' && /no plain printed border/.test(sv.wear.reasons.join(' ')), fmt(sv.wear));
  s.check('and centering refuses it too instead of quoting a ±25 figure',
    /wanders by about/.test(sv.centeringNotes) && sv.ceilingHidden, sv.centeringNotes.slice(0, 90));
  const soft = await report(await photo('base1-4', { source: clean, fill: 0.55, blur: 2.5 }));
  s.check('a soft photo is refused with the reason', soft.wear.status === 'abstained' && /too soft/.test(soft.panel), fmt(soft.wear));
  // Glare is bright and colourless, exactly like bare paper at a chip. Wherever
  // it lands, an undamaged card must not be accused: either the photo's glare
  // test refuses it, or the washed-out stretch is marked unreadable — and the
  // panel says which.
  for (const [where, g] of [
    ['over the top-left', { x: 0.12, y: 0.08, r: 0.22, strength: 0.95 }],
    ['across the middle of the left edge', { x: 0.02, y: 0.5, r: 0.12, strength: 0.95 }],
    ['along the top edge', { x: 0.5, y: 0.01, r: 0.16, strength: 0.9 }],
    ['on the bottom-right corner tip', { x: 0.98, y: 0.985, r: 0.07, strength: 0.95 }],
  ]) {
    const r = await report(await photo('base1-4', { source: clean, fill: 0.55, glare: g }));
    const w = r.wear || {};
    const quiet = w.status === 'abstained' || (w.status === 'ok' && w.notable.length === 0);
    const said = /Glare|washed out/.test(r.panel);
    s.check('glare ' + where + ' never reads as whitening, and the panel says why', quiet && said, fmt(w));
  }

  /* ---------- wear no longer hangs off centering --------------------------- */
  s.section('independence');
  const close = await report(await photo('base1-4', { source: (await wornCard('base1-4', { grade: 'lp', seed: 1 })).path,
    width: 3024, height: 4032, fill: 0.88 }));
  s.check('when centering steps aside for a card filling the frame, wear is still measured',
    /frame/.test(close.centeringNotes) && close.shown && close.wear.status === 'ok' && close.rows.length === 8,
    'centering: ' + close.centeringNotes.slice(0, 50) + ' | wear: ' + fmt(close.wear || {}));

  /* ---------- the panel's honesty ----------------------------------------- */
  s.section('what the panel claims');
  s.check('nothing in the wear panel predicts a grade', ![lp, hp, pika].some((r) => /PSA\s*\d|grade of|will grade/i.test(r.panel)),
    'checked three panels');
  s.check('it says the back was not measured', /Front only/.test(lp.panel));
  s.check('the limits name what a rig measures that this cannot', /Not measured here:.*creases/.test(lp.limits), lp.limits.slice(0, 70));
  s.check('and correct the intuition that it is about resolution', /not a resolution problem/.test(lp.limits));
  s.check('the measurement takes under a second here', [lp, hp, pika].every((r) => r.ms < 1000),
    [lp, hp, pika].map((r) => Math.round(r.ms) + 'ms').join(' '));
  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
