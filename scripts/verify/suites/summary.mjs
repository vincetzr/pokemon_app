/**
 * The report's summary — #sec-summary, the three sentences at the top — as the
 * owner asked for it.
 *
 * Someone holding a card asked two questions: what is it worth, and is it
 * real. The summary is where those are answered, in that order, before any of
 * the machinery, and every serious fault it has had was a sentence that read
 * more confident than the page under it:
 *  - a price quoted at the top for a card the matcher had only guessed at, or
 *    for a printing the list below called unsettled;
 *  - "tap the card below" still printed after the card had been tapped, and a
 *    tapped card's own price never replacing the guess;
 *  - "Nothing looks wrong" over a check that had run and scored 20;
 *  - a summary that took the whole report down over a card with no id;
 *  - text from one scan still on screen under the next.
 *
 * So this suite reads what the summary SAYS — on several real fixture photos,
 * before and after a tap, across a second scan — and holds each sentence to
 * the panels it summarises: the price table, the price chart, the candidate
 * list's "% sure" figures and the authenticity panel's count of checks. It
 * never accepts a sentence that asserts a card is genuine; the copy says
 * "we never claim a card is genuine" on purpose, so that is judged per
 * sentence and as an assertion, with the judge proven on planted sentences.
 *
 * Three reports a photo cannot yet produce here (a check that ran and found a
 * problem, a full all-clear with the detailed inspection, a chosen card with no
 * id) are made by rebuilding a real report through the page's own
 * buildReport() and drawing it with its own renderSummary().
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_DIR, launch, openApp, scan, serve, suite } from '../lib.mjs';
import { background, photo, wornCard } from '../fixtures.mjs';

const s = suite('summary');

/* ------------------------------------------------------------------------ */
/* Fixtures this suite needs beyond fixtures.mjs, generated the same way:    */
/* deterministic, named by a hash of their parameters, kept in generated/.   */
/* ------------------------------------------------------------------------ */

const hashName = (kind, params, ext) => kind + '-' +
  createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 10) + ext;

/** A photograph of the surface with no card on it at all. */
async function noCardPhoto(bg = 'cloth') {
  const p = { bg, width: 4032, height: 3024, seed: 7, quality: 90, v: 1 };
  mkdirSync(GENERATED_DIR, { recursive: true });
  const file = join(GENERATED_DIR, hashName('photo-nocard', p, '.jpg'));
  if (!existsSync(file)) {
    await sharp(background(p.bg, p.width, p.height, p.seed), { raw: { width: p.width, height: p.height, channels: 3 } })
      .jpeg({ quality: p.quality }).toFile(file + '.part');
    renameSync(file + '.part', file);
  }
  return file;
}

/** A file picked as a photo that is not an image. */
function notAPhoto() {
  mkdirSync(GENERATED_DIR, { recursive: true });
  const file = join(GENERATED_DIR, 'not-a-photo-v1.jpg');
  if (!existsSync(file)) writeFileSync(file, 'This is a text file, not a photograph.\n');
  return file;
}

/* ------------------------------------------------------------------------ */
/* Reading the page                                                           */
/* ------------------------------------------------------------------------ */

const PRICE = /[$€£]\s?\d/;
const prices = (t) => t.match(/[$€£]\s?[\d,]+(?:\.\d+)?/g) || [];
const sentences = (t) => String(t || '').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

/** Everything the summary says, with the state it is answering for. */
const readSummary = (page) => page.evaluate(() => {
  const t = (id) => { const el = document.getElementById(id); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; };
  const R = typeof LAST_RESULT === 'undefined' ? null : LAST_RESULT;
  const rep = R && R.report;
  const ranSigs = rep ? rep.signals.filter((x) => x.status === 'ok' && x.score !== null) : [];
  const rows = [...document.querySelectorAll('#candidates .cand')].map((b) => {
    const sc = b.querySelector('.score');
    return { text: b.textContent.replace(/\s+/g, ' ').trim(), score: sc ? sc.textContent.replace(/\s+/g, ' ').trim() : null };
  });
  return {
    worth: t('sum-worth'), real: t('sum-real'), next: t('sum-next'),
    results: !document.getElementById('results').hidden,
    error: !document.getElementById('sec-error').hidden ? t('error-text') : null,
    price: !document.getElementById('sec-price').hidden,
    history: !document.getElementById('sec-history').hidden,
    historyText: t('history-panel'),
    rows, scale: t('id-scale'),
    panelRan: t('fig-ran'),
    top: R && R.candidates[0] ? { id: R.candidates[0].card.id, name: R.candidates[0].card.name,
      score: R.candidates[0].score, p: R.candidates[0].probability } : null,
    report: rep ? { ran: rep.ranCount, total: rep.totalCount, verdict: rep.verdict,
      ranLabels: ranSigs.map((x) => x.label) } : null,
  };
});

/** What the page itself would quote for a card: its value and its last sale, as money(). */
const quoteFor = (page, index) => page.evaluate((i) => {
  const c = LAST_RESULT.candidates[i] && LAST_RESULT.candidates[i].card;
  if (!c) return null;
  const v = bestValue(c);
  const p = latestPaid(c);
  return { id: c.id, name: c.name, set: c.setName || null,
    value: v ? money(v.amount, v.currency) : null, valueAmount: v ? v.amount : null, basis: v ? v.basis : null,
    paid: p ? money(p.amount, p.currency) : null, paidAmount: p ? p.amount : null };
}, index);

/** Wait until the summary has stopped changing — it is redrawn when history and late checks land. */
async function settled(page, { quiet = 900, max = 12000 } = {}) {
  const start = Date.now();
  let last = null, since = Date.now();
  while (Date.now() - start < max) {
    const now = await page.evaluate(() => ['sum-worth', 'sum-real', 'sum-next', 'sec-history']
      .map((id) => { const el = document.getElementById(id); return el ? (el.hidden ? 'H' : '') + el.textContent : ''; }).join('|'));
    if (now !== last) { last = now; since = Date.now(); }
    else if (Date.now() - since >= quiet) return;
    await page.waitForTimeout(150);
  }
}

/**
 * Tap the n-th candidate the way a reader does, wait for its sales history and
 * the redraw that follows it, and return what the page would quote for it —
 * read afterwards, because the last sale is only known once the history is in.
 */
async function tap(page, index) {
  const { id } = await quoteFor(page, index);
  await page.locator('#candidates .cand').nth(index).click();
  await page.waitForFunction((cid) => HISTORY_READY.has(historyBucket(String(cid))), id, { timeout: 30000 }).catch(() => {});
  await settled(page);
  return quoteFor(page, index);
}

/** Sales-history buckets as the page asks for them: versioned, hist-NN.json?v=… */
const HISTORY_URL = /\/history\/hist-\d+\.json/;

/**
 * Hold every sales-history request until release(), so the page can be read
 * while a history fetch is still in flight and the test decides when it lands.
 */
function holdHistory(ctx) {
  let open;
  const gate = new Promise((r) => { open = r; });
  const pending = [];
  const handler = (route) => {
    const p = gate.then(() => route.continue()).catch(() => {});
    pending.push(p);
    return p;
  };
  const ready = ctx.route(HISTORY_URL, handler);
  return {
    ready,
    count: () => pending.length,
    async release() { open(); await Promise.all(pending); await ctx.unroute(HISTORY_URL, handler); },
  };
}

/** A settled scan picks its card by itself; wait for that card's history as a tap would. */
const autoPickLanded = (page) => page.waitForFunction(() => {
  const b = document.querySelector('#candidates .cand[aria-pressed="true"]');
  if (!b) return true;
  const i = [...document.querySelectorAll('#candidates .cand')].indexOf(b);
  const c = LAST_RESULT.candidates[i] && LAST_RESULT.candidates[i].card;
  return !c || HISTORY_READY.has(historyBucket(String(c.id)));
}, null, { timeout: 30000 }).catch(() => {});

/** The "% sure" figure a candidate row shows, as a number (<1% reads as 0), or null. */
const shownPct = (row) => {
  if (!row || !row.score) return null;
  const m = row.score.match(/^(<1|\d+)%\s*sure$/);
  return m ? (m[1] === '<1' ? 0 : Number(m[1])) : null;
};

/**
 * Does a sentence ASSERT that a card is genuine? A claim inside a negation or
 * a "whether" is not one: the copy says "we never claim a card is genuine" on
 * purpose, and a substring match would flag the disclaimer as the violation it
 * exists to prevent.
 */
function assertsGenuine(sentence) {
  const t = sentence.toLowerCase();
  if (/\b100\s*%\s*(genuine|authentic|real)\b/.test(t)) return true;
  if (/\b(is|it's|are)\s+not\s+(a\s+)?(fake|counterfeit)\b/.test(t) && !/\b(cannot|can't|never|whether|no way)\b/.test(t)) return true;
  const claim = /\b(is|it's|are|looks|appears)\s+(definitely\s+|certainly\s+|confirmed\s+|verified\s+|almost certainly\s+)?(genuine|authentic|real|legit)\b/;
  if (!claim.test(t)) return false;
  return !/\b(never|not|no|cannot|can't|isn't|nothing|whether|if)\b/.test(t);
}

const corpus = [];        // every summary read, for the claims checked across all of them
const countCases = [];    // the genuineness answer beside the report it answers for
const printingCases = []; // fresh scans only: the top "% sure" shown, and whether the printing was left open
const keep = (label, r) => {
  corpus.push({ label, text: [r.worth, r.real, r.next].join(' ') });
  if (r.report) countCases.push({ label, real: r.real, report: r.report, panelRan: r.panelRan });
  return r;
};

/** Scan a photo and read the summary once everything it waits on has landed. */
async function scanAndRead(page, label, file) {
  const out = await scan(page, file);
  // Anything but a report reads as an empty summary, so the checks that needed
  // one fail on it instead of the suite crashing.
  if (out.outcome !== 'report') {
    return { outcome: out.outcome, error: out.error, worth: '', real: '', next: '', rows: [], scale: '',
      top: null, report: null, price: false, history: false, historyText: '', panelRan: '' };
  }
  await autoPickLanded(page);
  await settled(page);
  const r = keep(label, await readSummary(page));
  // Before any tap: where the list shows a share and the summary names the
  // card, does the summary leave the printing open?
  if (r.rows.length && shownPct(r.rows[0]) != null && !/could not settle which card/i.test(r.worth)) {
    printingCases.push({ label, shown: shownPct(r.rows[0]), p: r.top && r.top.p, open: /not which printing/i.test(r.worth) });
  }
  return Object.assign(r, { outcome: out.outcome, asked: out.asked });
}

const server = await serve();
const browser = await launch();
try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;

  /* ---------- a confident scan: what it leads with ------------------------- */
  s.section('what it leads with — Base Set Charizard: named at once, its printing settled by a tap');
  // Base and Base Set (Shadowless) are the same picture and the camera cannot
  // reliably tell them apart (scripts/verify/suites/matching.mjs), and they are
  // several times apart in price — so the card is NAMED as the scan lands, the
  // closest printing's prices are shown labelled as not settled, and one tap on
  // the printing settles it. The checks below that hold the summary to the
  // price table and chart are made once it has.
  const unsettled = await scanAndRead(page, 'Charizard, as it lands', await photo('base1-4'));
  const preview = await page.evaluate(() => ({
    shown: !document.getElementById('sec-price').hidden,
    as: document.getElementById('price-as-card').textContent,
    pressed: [...document.querySelectorAll('#candidates .cand')].some((b) => b.getAttribute('aria-pressed') === 'true'),
  }));
  s.check('as it lands, the summary names the card and asks which printing, with that printing\'s price',
    /This is Charizard, but not which PRINTING/.test(unsettled.worth) && PRICE.test(unsettled.worth), unsettled.worth.slice(0, 110));
  s.check('and the closest printing\'s prices are on screen, said to be unsettled, with nothing selected for the reader',
    preview.shown && /^Not settled/.test(preview.as) && !preview.pressed, JSON.stringify(preview).slice(0, 160));

  // The scan lands with a smooth scroll to the report; read once it has stopped.
  let lastY = -1;
  for (let i = 0; i < 40; i++) {
    const y = await page.evaluate(() => scrollY);
    if (y === lastY) break;
    lastY = y;
    await page.waitForTimeout(150);
  }
  const layout = await page.evaluate(() => {
    const vis = (el) => !!el && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
    const first = [...document.getElementById('results').children].find(vis);
    const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
    return { first: first && first.id, worth: box('sum-worth'), real: box('sum-real'), next: box('sum-next'), vh: innerHeight };
  });
  s.check('the summary opens the report: worth, then genuineness, both on screen as the scan lands',
    layout.first === 'sec-summary' && layout.worth.top >= 0 && layout.worth.bottom < layout.real.top &&
      layout.real.bottom <= layout.vh && layout.real.bottom < layout.next.top + 1,
    'first ' + layout.first + '; worth ' + layout.worth.top + '-' + layout.worth.bottom + ', real ' +
      layout.real.top + '-' + layout.real.bottom + ' of ' + layout.vh + 'px');
  // Now settle the printing with a tap, and hold the summary to the panels.
  await tap(page, 0);
  const zard = await readSummary(page);
  const zq = await quoteFor(page, 0);
  const lead = sentences(zard.worth)[0] || '';
  s.check('its first sentence says what the card is worth: the card by name, and a price',
    lead.includes(zq.name) && PRICE.test(lead), lead.slice(0, 110));
  const nmRow = await page.evaluate(() => {
    const tr = [...document.querySelectorAll('#price-table tbody tr')].find((r) => /^Near Mint/.test(r.cells[0].textContent.trim()));
    return tr ? [...tr.cells].map((c) => c.textContent.trim()) : null;
  });
  s.check('the price it leads with is the Near Mint figure the price table shows',
    !!nmRow && prices(zard.worth)[0] === nmRow[2] && zq.value === nmRow[2],
    'summary ' + prices(zard.worth)[0] + ' | table Near Mint typical ' + (nmRow && nmRow[2]) + ' | bestValue ' + zq.value);
  s.check('and the sales figure beside it is the one the price chart ends on',
    !!zq.paid && zard.worth.includes(zq.paid) && zard.history && zard.historyText.includes(' — ' + zq.paid),
    'summary "' + (zard.worth.match(/selling for about [$€£][\d,]+(?:\.\d+)?/) || [''])[0] + '" | latestPaid ' + zq.paid +
      ' | chart legend "' + ((zard.historyText.match(/[A-Z][A-Za-z0-9 ]* — [$€£][\d,]+(?:\.\d+)?/) || [''])[0]) + '"');

  s.section('what it says to do next');
  s.check('a card worth real money is sent to an expert, at the figure quoted above it',
    zq.valueAmount >= 50 && /expert/i.test(zard.next) && zard.next.includes(prices(zard.worth)[0]),
    zard.next.slice(0, 90));
  const cinder = await scanAndRead(page, 'Cinderace V', await photo('swsh45-18'));
  s.check('a cheap card is not sent to an expert; it is pointed at the free inspection it has not had',
    PRICE.test(cinder.worth) && !/expert/i.test(cinder.next) && /^Next: .*detailed inspection/i.test(cinder.next),
    prices(cinder.worth)[0] + ' → ' + cinder.next.slice(0, 80));
  const soft = await scanAndRead(page, 'Charizard, soft', await photo('base1-4', { blur: 3 }));
  const softQ = await quoteFor(page, 0);
  s.check('a soft photo is told to retake it before anything else, even on a card worth an expert\'s time',
    softQ.valueAmount >= 50 && /retake/i.test(soft.next) && !/expert/i.test(soft.next),
    softQ.name + ' at ' + softQ.value + ' | ' + soft.next.slice(0, 80));

  /* ---------- confidence, stated as "% sure" --------------------------------- */
  s.section('confidence, stated as "% sure"');
  const zrows = zard.rows;
  s.check('every candidate\'s confidence is stated as "% sure", never as a match score',
    zrows.length >= 2 && zrows.every((r) => shownPct(r) != null) && !zrows.some((r) => /match/i.test(r.score || '')),
    zrows.map((r) => r.score).join(' · '));
  const topShown = (r) => shownPct(r.rows[0]);
  const capOk = (r) => topShown(r) === Math.round(Math.min(0.99, r.top.p) * 100) && topShown(r) <= 99;
  s.check('the top figure is the calibrated share, and never above 99%',
    capOk(zard) && capOk(cinder),
    zard.top.name + ' p=' + zard.top.p.toFixed(3) + ' shows ' + topShown(zard) + '%; ' +
      cinder.top.name + ' p=' + cinder.top.p.toFixed(3) + ' shows ' + topShown(cinder) + '%');
  const scaleSays = (zard.scale.match(/so (\d+)% beside ([^.]+?) means/) || []);
  s.check('the note under the list quotes the same figure for the same card',
    Number(scaleSays[1]) === topShown(zard) && scaleSays[2] === zard.top.name,
    '"' + (scaleSays[0] || zard.scale.slice(0, 60)) + '" vs row ' + zrows[0].score);

  // The summary asserts a printing exactly when the list's figure clears 90%:
  // "using the displayed number as the threshold ... is what stops the panel
  // saying 98% sure while the summary says the printing is unsettled".
  await scanAndRead(page, 'Blastoise', await photo('base1-2'));
  await scanAndRead(page, 'Pikachu', await photo('base1-58'));
  await scanAndRead(page, 'Blastoise, turned 4°', await photo('base1-2', { angle: 4 }));
  // And at the line itself, whatever the matcher's drift: the same report with
  // the top share at 0.897, which the list shows as 90%.
  const edge = await page.evaluate(() => {
    const R = LAST_RESULT;
    const clone = Object.assign({}, R, {
      candidates: R.candidates.map((c, i) => Object.assign({}, c, { probability: i === 0 ? 0.897 : i === 1 ? 0.101 : c.probability })),
    });
    renderSingle(clone);
    const b = document.querySelector('#candidates .cand .score');
    const out = { score: b ? b.textContent.replace(/\s+/g, ' ').trim() : null, worth: document.getElementById('sum-worth').textContent };
    renderSingle(R);
    return out;
  });
  printingCases.push({ label: 'at the line (p=0.897)', shown: shownPct(edge), p: 0.897, open: /not which printing/i.test(edge.worth) });
  const wrong = printingCases.filter((c) => c.open !== (c.shown < 90));
  s.check('the summary leaves the printing open exactly when the list shows the top card under 90% sure',
    printingCases.length >= 5 && wrong.length === 0,
    printingCases.map((c) => (c.open !== (c.shown < 90) ? '✗ ' : '') + c.label + ' ' + c.shown + '% (p=' +
      (c.p == null ? '?' : c.p.toFixed(3)) + ') ' + (c.open ? 'open' : 'asserted')).join('; '));

  /* ---------- before the tap, and after it: a card not in this build --------- */
  s.section('before the tap, and after it — a card this build does not carry');
  const absentPhoto = await photo('sm12-241', { source: (await wornCard('sm12-241')).path });
  const before = await scanAndRead(page, 'Cosmic Eclipse secret rare, before the tap', absentPhoto);
  s.check('before a card is chosen, it says it cannot tell which card, and asks for the tap',
    /could not settle which card/i.test(before.worth) && /tap the one you are holding/i.test(before.worth) &&
      /^Next: tap the card you are holding/.test(before.next),
    before.worth.slice(0, 60) + ' … ' + before.next.slice(0, 50));
  const below = await page.evaluate(() => {
    const vis = (el) => !!el && !el.closest('[hidden]') && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
    let el = document.getElementById('sec-summary').nextElementSibling;
    while (el && !vis(el)) el = el.nextElementSibling;
    return { next: el && el.id, inFold: !!document.getElementById('candidates').closest('details:not([open])'),
      cands: document.querySelectorAll('#candidates .cand').length };
  });
  s.check('and what it points at — "listed just below" — is the next thing on the page, outside the fold',
    below.next === 'sec-identify' && !below.inFold && below.cands > 0,
    'next section ' + below.next + ', folded ' + below.inFold + ', ' + below.cands + ' candidates');
  // The tap's sales history is held back, so what is read first is what the
  // reader sees the instant they tap — on a phone network that can be seconds.
  const hold = holdHistory(app.ctx);
  await hold.ready;
  await page.evaluate(() => { HISTORY_CACHE.clear(); HISTORY_READY.clear(); });
  const pick = await quoteFor(page, 0);
  await page.locator('#candidates .cand').nth(0).click();
  await page.waitForTimeout(400);
  const instant = keep('Cosmic Eclipse secret rare, the instant ' + pick.name + ' is tapped', await readSummary(page));
  s.check('the instant a card is tapped it answers instead: that card by name, with its price',
    hold.count() >= 1 && instant.worth.includes(pick.name) && !!pick.value && instant.worth.includes(pick.value) &&
      !/could not settle|tap the one/i.test(instant.worth),
    'history held (' + hold.count() + ' request) | ' + instant.worth.slice(0, 90));
  await hold.release();
  await page.waitForFunction((id) => HISTORY_READY.has(historyBucket(String(id))), pick.id, { timeout: 30000 }).catch(() => {});
  await settled(page);
  const koffing = await quoteFor(page, 0);
  const after = keep('Cosmic Eclipse secret rare, after tapping ' + koffing.name, await readSummary(page));
  const quoted = koffing.basis === 'asking' ? koffing.value : (koffing.paid || koffing.value);
  s.check('and when it is redrawn after the history lands, it still answers for the card tapped, at that card\'s price',
    after.worth.includes(koffing.name) && !!quoted && after.worth.includes(quoted) &&
      !/could not settle|tap the one/i.test(after.worth),
    koffing.name + ' ' + quoted + ' | ' + after.worth.slice(0, 90));
  const differs = koffing.paidAmount != null && koffing.valueAmount != null &&
    Math.abs(koffing.paidAmount - koffing.valueAmount) / Math.max(0.01, koffing.valueAmount) > 0.1;
  s.check('once its sales history lands, it adds what the card has been selling for',
    koffing.paid != null && (differs ? after.worth.includes(koffing.paid) : after.worth.includes(koffing.value)),
    'asking ' + koffing.value + ', last paid ' + koffing.paid + ' | "' + (after.worth.match(/selling for about [$€£][\d,]+(?:\.\d+)?/) || ['—'])[0] + '"');
  s.check('and the next step no longer asks for the tap',
    /^Next: \S/.test(after.next) && !/tap the card|from the list below/i.test(after.next), after.next.slice(0, 90));

  /* ---------- before the tap, and after it: a printing in doubt -------------- */
  s.section('before the tap, and after it — a printing in doubt');
  const bl = await scanAndRead(page, 'Blastoise, turned 4°, before the tap', await photo('base1-2', { angle: 4 }));
  const blTop = await quoteFor(page, 0);
  s.check('before the tap it names the card but not the printing, prices it only conditionally, and asks to settle it',
    bl.worth.includes(blTop.name) && /not which printing/i.test(bl.worth) && /\bIf it is the\b/.test(bl.worth) &&
      /settle which printing/i.test(bl.next),
    'top ' + topShown(bl) + '% | ' + bl.worth.slice(0, 80) + ' … ' + bl.next.slice(0, 40));
  const blOther = await tap(page, 1);
  const blTapped = keep('Blastoise, after tapping ' + blOther.set, await readSummary(page));
  const otherQuoted = blOther.basis === 'asking' ? blOther.value : (blOther.paid || blOther.value);
  s.check('tapping the other printing answers with that printing\'s own price',
    !!otherQuoted && blOther.id !== blTop.id && blTapped.worth.includes(otherQuoted) && !blTapped.worth.includes(blTop.value) &&
      !/not which printing/i.test(blTapped.worth) && !/settle which printing/i.test(blTapped.next),
    blOther.set + ' ' + otherQuoted + ' (' + blOther.basis + ') vs ' + blTop.set + ' ' + blTop.value + ' | ' + blTapped.worth.slice(0, 70));
  const blBase = await tap(page, 0);
  const blBack = keep('Blastoise, after tapping back to ' + blBase.set, await readSummary(page));
  const otherFigures = [blOther.value, blOther.paid].filter((x) => x && x !== blBase.value && x !== blBase.paid);
  const baseQuoted = blBase.basis === 'asking' ? blBase.value : (blBase.paid || blBase.value);
  s.check('tapping back answers with the first printing\'s price, with nothing left of the other',
    blBack.worth.includes(baseQuoted) && otherFigures.length > 0 && otherFigures.every((x) => !blBack.worth.includes(x)),
    blBase.set + ' ' + baseQuoted + ', ' + blOther.set + ' ' + otherFigures.join('/') + ' | ' + blBack.worth.slice(0, 70));

  /* ---------- an unidentifiable photo ---------------------------------------- */
  s.section('an unidentifiable photo');
  const unknown = [['the Cosmic Eclipse secret rare', before]];
  for (const [label, file] of [
    ['an XY Ancient Origins card', await photo('xy7-54')],
    ['a rainbow Pikachu VMAX', await photo('swsh4-188')],
    ['a photo with no card in it', await noCardPhoto('cloth')],
  ]) {
    const r = await scanAndRead(page, label, file);
    unknown.push([label, r]);
  }
  const described = unknown.map(([label, r]) => label + ': top ' + (r.top ? r.top.name + ' score ' + r.top.score.toFixed(3) +
    ' share ' + Math.round(r.top.p * 100) + '%' : '—') + ', ' + (prices(r.worth).join(' ') || 'no price'));
  s.check('none is given a price, however high its nearest match\'s share',
    unknown.every(([, r]) => r.outcome === 'report' && !PRICE.test(r.worth + ' ' + r.next) && !r.price),
    described.join('; '));
  s.check('each says in words that it could not tell which card, rather than offering a guess',
    unknown.every(([, r]) => /could not settle which card/i.test(r.worth)),
    unknown.map(([label, r]) => label + ': "' + (sentences(r.worth)[0] || r.outcome).slice(0, 50) + '"').join('; '));
  s.check('and none shows a "% sure" figure beside its nearest matches',
    unknown.every(([, r]) => r.rows.length > 0 && r.rows.every((row) => !/sure/.test(row.text))),
    unknown.map(([label, r]) => label + ': ' + (r.rows[0] ? r.rows[0].text.slice(0, 40) : '—')).join('; '));
  const empty = unknown[unknown.length - 1][1];
  s.check('with nothing measured at all, it says nothing is known about whether the card is genuine',
    empty.report && empty.report.ran === 0 && /nothing is known/i.test(empty.real) && !/consistent with a genuine/i.test(empty.real),
    'checks run ' + (empty.report && empty.report.ran) + ' | ' + empty.real.slice(0, 90));

  /* ---------- reports a photo here cannot yet produce ------------------------- */
  s.section('the genuineness answer on reports a photo cannot produce here');
  await scanAndRead(page, 'Charizard, again', await photo('base1-4'));
  const made = await page.evaluate(() => {
    const R = LAST_RESULT;
    const chosen = typeof chosenCard === 'function' ? chosenCard(R) : R.candidates[0].card;
    const text = () => ({
      worth: document.getElementById('sum-worth').textContent.replace(/\s+/g, ' ').trim(),
      real: document.getElementById('sum-real').textContent.replace(/\s+/g, ' ').trim(),
      next: document.getElementById('sum-next').textContent.replace(/\s+/g, ' ').trim(),
    });
    const remake = (patch) => {
      const signals = R.report.signals.map((x) => (patch[x.id] ? Object.assign({}, x, patch[x.id]) : x));
      return Object.assign({}, R, { report: buildReport(signals, R.contextLimitations || []) });
    };
    const out = {};
    const finding = 'Proportions are 11.0% off a standard 63x88mm card.';
    const low = remake({ geometry: { status: 'ok', score: 20,
      summary: finding + ' This can indicate a trimmed or wrongly-cut card, but a steep camera angle produces the same reading.' } });
    renderSummary(low, chosen);
    out.low = Object.assign(text(), { verdict: low.report.verdict, ran: low.report.ranCount, total: low.report.totalCount, finding });
    const clear = remake({ vision: { status: 'ok', score: 94, needsKey: false, whyShort: undefined, identityConfirmed: true,
      summary: 'Nothing visually inconsistent with a genuine card of this era.' } });
    renderSummary(clear, chosen);
    out.clear = Object.assign(text(), { verdict: clear.report.verdict, ran: clear.report.ranCount, total: clear.report.totalCount,
      ranLabels: clear.report.signals.filter((x) => x.status === 'ok' && x.score !== null).map((x) => x.label) });
    const card = Object.assign({}, R.candidates[0].card);
    delete card.id;
    try {
      renderSummary(R, card);
      out.noid = Object.assign(text(), { ok: true, name: card.name });
    } catch (e) {
      out.noid = { ok: false, error: String((e && e.message) || e) };
    }
    renderSummary(R, chosen);   // the real summary back
    return out;
  });
  s.check('a check that ran and scored low is said at the top, never under "nothing looks wrong"',
    /shape and proportions/i.test(made.low.real) && made.low.real.includes(made.low.finding) &&
      !/nothing looks wrong|nothing measured contradicts/i.test(made.low.real),
    made.low.verdict + ' | ' + made.low.real.slice(0, 100));
  corpus.push({ label: 'a check that found a problem', text: [made.low.worth, made.low.real, made.low.next].join(' ') });
  s.check('an all-clear from every check, the detailed inspection included, still says it is not proof',
    made.clear.verdict === 'consistent_with_genuine' && /not proof|never claim/i.test(made.clear.real),
    made.clear.verdict + ' | ' + made.clear.real.slice(0, 100));
  corpus.push({ label: 'an all-clear', text: [made.clear.worth, made.clear.real, made.clear.next].join(' ') });
  countCases.push({ label: 'an all-clear', real: made.clear.real,
    report: { ran: made.clear.ran, total: made.clear.total, ranLabels: made.clear.ranLabels }, panelRan: null });
  s.check('a chosen card with no id still gets a summary, not an exception',
    made.noid.ok && made.noid.worth.includes(made.noid.name),
    made.noid.ok ? made.noid.worth.slice(0, 90) : made.noid.error);

  /* ---------- a second scan --------------------------------------------------- */
  s.section('a second scan');
  // The report on screen is the Charizard's.
  const firstWords = [zq.name, zq.value, zq.paid, 'expert'].filter(Boolean);
  const second = await scanAndRead(page, 'second scan: the Cosmic Eclipse card', absentPhoto);
  const leftover = (r, words) => words.filter((w) => (r.worth + ' ' + r.real + ' ' + r.next).includes(w));
  s.check('a second scan\'s summary carries nothing of the first',
    leftover(second, firstWords).length === 0 && /could not settle which card/i.test(second.worth),
    'looked for ' + firstWords.join(', ') + ' — found ' + (leftover(second, firstWords).join(', ') || 'none'));
  const picked = await tap(page, 0);
  const pickedWords = [picked.name, picked.value, picked.paid].filter(Boolean);
  const third = await scanAndRead(page, 'third scan: Pikachu', await photo('base1-58'));
  s.check('nor of a card tapped in the scan before',
    leftover(third, pickedWords).length === 0 && third.top && third.worth.includes(third.top.name),
    'tapped ' + pickedWords.join(' ') + ', then scanned ' + (third.top && third.top.name) + ' — found ' +
      (leftover(third, pickedWords).join(', ') || 'none'));

  // A tap whose sales history is slow to arrive, then a second scan that lands
  // first. The history is held back until the second report is on screen.
  await scanAndRead(page, 'race: the Cosmic Eclipse card', absentPhoto);
  const slowHold = holdHistory(app.ctx);
  await slowHold.ready;
  await page.evaluate(() => { HISTORY_CACHE.clear(); HISTORY_READY.clear(); });
  const slow = await quoteFor(page, 0);
  await page.locator('#candidates .cand').nth(0).click();
  const raced = await scan(page, await photo('xy7-54'));
  await settled(page);
  const holding = slowHold.count();
  await slowHold.release();
  await page.waitForFunction((id) => HISTORY_READY.has(historyBucket(String(id))), slow.id, { timeout: 30000 }).catch(() => {});
  await settled(page);
  const afterRace = keep('race: the XY card, after the slow history landed', await readSummary(page));
  s.check('a slow sales history from a card tapped in the first scan does not rewrite the second\'s summary',
    raced.outcome === 'report' && holding >= 1 && !afterRace.worth.includes(slow.name) &&
      /could not settle which card/i.test(afterRace.worth),
    'held ' + holding + ' history request(s) for ' + slow.name + ' | ' + afterRace.worth.slice(0, 70));
  s.check('nor does its price chart appear under the second scan\'s summary',
    holding >= 1 && !(afterRace.history && afterRace.historyText.includes(slow.name)),
    'price history ' + (afterRace.history ? 'shown: "' + afterRace.historyText.slice(0, 60) + '"' : 'hidden') +
      ' | summary: "' + (sentences(afterRace.worth)[0] || '').slice(0, 60) + '"');

  await scanAndRead(page, 'Charizard, before an unreadable file', await photo('base1-4'));
  const bad = await scan(page, notAPhoto());
  const afterBad = await readSummary(page);
  const summaryShown = await page.evaluate(() => {
    const el = document.getElementById('sum-worth');
    return !el.closest('[hidden]') && el.getBoundingClientRect().height > 0;
  });
  s.check('a second photo that cannot be read leaves no summary of the first on screen',
    bad.outcome === 'error' && !summaryShown && !!afterBad.error,
    'outcome ' + bad.outcome + ', summary ' + (summaryShown ? 'still shown' : 'hidden') + ' | ' + (afterBad.error || '').slice(0, 60));

  /* ---------- across every summary read here ---------------------------------- */
  s.section('across every summary above');
  const countFails = countCases.filter((c) => {
    const rep = c.report;
    if (c.panelRan && Number((c.panelRan.match(/^\d+/) || [])[0]) !== rep.ran) return true;
    if (rep.ran === 0) return !/nothing is known|could not check anything/i.test(c.real);
    const m = c.real.match(/(\d+) checks? of (\d+)/);
    if (m) return Number(m[1]) !== rep.ran || Number(m[2]) !== rep.total;
    return !rep.ranLabels.every((l) => c.real.toLowerCase().includes(l.toLowerCase()));
  });
  s.check('the genuineness answer counts the same checks the authenticity panel ran',
    countCases.length >= 10 && countFails.length === 0,
    countCases.length + ' reports' + (countFails.length ? '; wrong on ' + countFails.map((c) => c.label + ' (panel ' +
      c.panelRan + ': "' + c.real.slice(0, 50) + '")').join('; ') : ', e.g. "' +
      (countCases[0].real.match(/\d+ checks? of \d+|what ran — [^—]+—/) || [''])[0] + '"'));
  const planted = ['This card is genuine.', 'It is authentic.', 'Your Charizard looks real.', 'Verdict: 100% genuine.'];
  const disclaimers = [
    'That is not proof: nothing here can tell a careful fake from the real card, so we never claim a card is genuine.',
    'We could not check anything about this photo, so nothing is known either way about whether the card is genuine.',
    'Every check that ran — 3 checks of 5 — is consistent with a genuine card.',
  ];
  const judgeOk = planted.every(assertsGenuine) && !disclaimers.some(assertsGenuine);
  const all = corpus.flatMap((c) => sentences(c.text).map((t) => ({ label: c.label, t })));
  const claims = all.filter((x) => assertsGenuine(x.t));
  s.check('no sentence in any summary asserts that a card is genuine',
    judgeOk && corpus.length >= 15 && claims.length === 0,
    all.length + ' sentences from ' + corpus.length + ' summaries; judge flags ' + planted.filter(assertsGenuine).length + '/' +
      planted.length + ' planted claims and ' + disclaimers.filter(assertsGenuine).length + '/' + disclaimers.length +
      ' disclaimers' + (claims.length ? '; CLAIM in ' + claims[0].label + ': "' + claims[0].t + '"' : ''));

  s.section('isolation');
  s.check('no page errors', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
