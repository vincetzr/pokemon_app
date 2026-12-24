/**
 * The top of the report: what the card is, what it is worth, is it real — and
 * the one thing to do next.
 *
 * Someone holding a card asked two questions, what is it worth and is it real,
 * and the answers are given before any of the machinery that found them. Every
 * serious fault this part of the page has had was an answer more confident
 * than what stood under it, or about something else:
 *
 *  - a price at the top for a card the matcher had only guessed at, or for a
 *    printing the list below called unsettled;
 *  - "tap the card below" still there after the card had been tapped, and a
 *    tapped card's own price never replacing the guess;
 *  - "Nothing looks wrong" over a check that had run and scored 20;
 *  - one scan's answers still standing under the next one's photo.
 *
 * So the answers are read here for every kind of card a photo can turn out to
 * be: one the page settles, one it can name but not the printing of, one it
 * does not know, one in another language, one in a grader's holder, and one
 * the reader picked. And every reading, whatever else it is for, can be put to
 * one more question: do the answers and the panels under them say the same
 * things (contradictions, below)? That judge reads only what is on the page,
 * and is itself tried on planted disagreements before it is believed.
 *
 * No sentence may say that a card is genuine, or that it is a fake. The page
 * says "Consistent with genuine" and "not proof that it is fake" on purpose,
 * so that is judged by the sentence and as an assertion, with the judge proven
 * on planted ones.
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_DIR, cachePathFor, download, launch, liveRecord, openApp, openDetails, scan, serve, setAside, suite } from '../lib.mjs';
import { background, cachedPicture, counterfeit, covered, graded, photo, priceToday, readings, usual, wornCard } from '../fixtures.mjs';

const s = suite('summary');

/* ------------------------------------------------------------------------ */
/* Photographs only this suite needs, made the way fixtures.mjs makes its own */
/* ------------------------------------------------------------------------ */

/** A photograph of the table with no card on it at all. */
async function noCardPhoto(bg = 'cloth') {
  const p = { bg, width: 4032, height: 3024, seed: 7, quality: 90, v: 1 };
  mkdirSync(GENERATED_DIR, { recursive: true });
  const file = join(GENERATED_DIR, 'photo-nocard-' + createHash('sha1').update(JSON.stringify(p)).digest('hex').slice(0, 10) + '.jpg');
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

/** The Japanese 151 Charizard ex: the English card's picture under other words, photographed from the shop's own, cached like any reference. */
const JAPANESE = { id: 'tcg-566351', url: 'https://tcgplayer-cdn.tcgplayer.com/product/566351_in_1000x1000.jpg' };
let japanese = cachePathFor(JAPANESE.url);
if (!existsSync(japanese)) japanese = await download(JAPANESE.url, japanese);

/* ------------------------------------------------------------------------ */
/* Reading the page                                                           */
/* ------------------------------------------------------------------------ */

/** The answers and the panels under them, as they stand on the page. Nothing here is asked of the code behind it. */
const read = (page) => page.evaluate(() => {
  const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const el = (id) => document.getElementById(id), all = (q) => [...document.querySelectorAll(q)];
  const shown = (x) => !!x && !x.closest('[hidden]') && x.getClientRects().length > 0;
  const text = (id) => (shown(el(id)) ? t(el(id)) : '');
  const tone = (x) => ((x && /tone-(\w+)/.exec(x.className)) || [])[1] || '';
  const chips = (id) => (shown(el(id)) ? [...el(id).children].map((b) => ({
    name: t(b.querySelector('span')), price: t(b.querySelector('small')), on: b.getAttribute('aria-pressed') === 'true' })) : []);
  const verdict = document.querySelector('#sum-real b');
  let under = el('sec-summary').nextElementSibling;
  while (under && !shown(under)) under = under.nextElementSibling;
  return {
    name: t(el('sum-name')), set: t(el('sum-set')), what: t(el('sum-what')), settled: el('sum-what').dataset.sure === 'true',
    official: shown(el('btn-inspect-official')) ? el('official-shot').alt : '',
    worth: t(el('sum-worth')), big: t(document.querySelector('#sum-worth .big')),
    real: t(el('sum-real')), label: t(verdict).replace(/\.$/, ''), tone: tone(verdict), next: text('sum-next'),
    price: { shown: shown(el('sec-price')), state: el('sec-price').dataset.state, now: text('price-now'), move: text('price-move'), note: text('price-note'),
      caveat: text('price-as'), why: text('price-why'), wear: text('price-wear'), printings: chips('price-printings'), conditions: chips('price-conditions') },
    verdict: { label: t(el('verdict-pill')), tone: tone(el('verdict-pill')), says: t(el('verdict-blurb')) },
    checks: Object.fromEntries(all('#checks li').map((li) => [t(li.querySelector('b')), li.dataset.state])),
    compare: shown(el('btn-compare')), label_: text('by-label'), hands: { shown: shown(el('hands')), done: all('#hands .hand[aria-pressed="true"]').length },
    list: all('#candidates .cand').map((b) => {
      const score = t(b.querySelector('.score'));
      return { name: t(b.querySelector('.nm')), meta: t(b.querySelector('.mt')).replace(/^JP\b/, 'Japanese'), score,
        sure: score ? parseInt(score.replace('<1', '0'), 10) : null, on: b.getAttribute('aria-pressed') === 'true' };
    }),
    under: under && under.id,
  };
});
/** What a scan that gave no report reads as, so that the checks that needed one fail on it instead of the suite falling over. */
const NOTHING = { name: '', set: '', what: '', settled: false, official: '', worth: '', big: '', real: '', label: '', tone: '', next: '',
  price: { shown: false, state: '', now: '', move: '', note: '', caveat: '', why: '', wear: '', printings: [], conditions: [] },
  verdict: { label: 'no report', tone: '', says: '' }, checks: {}, compare: false, label_: '', hands: { shown: false, done: 0 }, list: [], under: '' };

const figures = (text) => text.match(/[$€]\s?[\d,]*\d(?:\.\d+)?/g) || [];
const amount = (text) => Number(((/[$€]\s?([\d,]*\d(?:\.\d+)?)/.exec(text) || [])[1] || 'x').replace(/,/g, ''));
/** Is the figure in this text that amount, as the page rounds it: whole dollars from $100, cents below? */
const reads = (text, want) => Math.abs(amount(text) - want) <= (want >= 100 ? 0.5 : 0.005) + 1e-6;
/** What a card's holofoil has been selling for, by the archive with today's frozen figure on the end of it. */
const selling = (id, live = id) =>
  usual([...readings(id, 'Holofoil'), ...(liveRecord(live) ? [{ amount: liveRecord(live).pricing.tcgplayer.holofoil.marketPrice }] : [])]);
/** The page leaving it open which printing this is, and the page asking for the card to be tapped. */
const OPEN = /which printing|does not show which|printed more than once/i, ASKED = /\btap (?:yours|the (?:one|card|printing|right one))\b/i;

/**
 * Where the answers at the top and the panels under them say different things,
 * in words; an empty list when they agree. The same price, for the same
 * printing in the same shape, with the same warning; the same card; the same
 * verdict, and a "what it is" that the checks bear out; and a next step that
 * can be taken from where the reader is.
 */
function contradictions(r) {
  const out = [], must = (ok, words) => { if (!ok) out.push(words); };
  const p = r.price, top = r.worth.toLowerCase(), on = (chips) => (chips.find((c) => c.on) || { name: 'nothing' }).name;
  const quoted = (pattern) => (pattern.exec(r.worth) || [])[1];

  // What it is worth.
  if (p.now) {
    must(r.big === p.now, 'the top says ' + (r.big || 'no price') + ', the panel ' + p.now);
    must(top.includes(on(p.conditions).toLowerCase()), 'the top does not say it is for ' + on(p.conditions));
    if (p.printings.length) must(top.includes(on(p.printings).toLowerCase()), 'the top does not say it is for ' + on(p.printings));
    const beside = [[quoted(/lightly played copy is nearer (\S+?)\.(?:\s|$)/i), p.conditions.find((c) => c.name === 'Lightly Played')],
      [quoted(/near mint it is (\S+?)\.(?:\s|$)/i), p.conditions.find((c) => c.name === 'Near Mint')],
      [quoted(/1st edition stamp, about (\S+?)\.(?:\s|$)/i), p.printings.find((c) => c.name === '1st Edition')]];
    for (const [said, chip] of beside) {
      if (said) must(!!chip && chip.price.replace(/^≈ /, '') === said, 'the top says ' + said + ' where the panel says ' + (chip ? chip.price : 'nothing'));
    }
    const day = quoted(/as of (\d+ \w+ \d+)/i), moved = quoted(/([▲▼] \d+% in 30 days)/);
    if (day) must(p.note.includes(day), 'the top is dated ' + day + ', the panel is not');
    must((/[▲▼] \d+% in 30 days/.exec(p.move) || [])[0] === moved, 'the top says ' + moved + ', the panel ' + p.move);
    if (/comparison/i.test(p.caveat)) must(/comparison|english|language/i.test(r.worth), 'the panel prices it for comparison only, the top does not say so');
    if (/graded/i.test(p.caveat)) must(/graded|holder/i.test(r.worth), 'the panel prices the card out of its holder, the top does not say so');
  } else must(figures(r.worth).length === 0, 'a price at the top and none on the panel');

  // Which card.
  const picked = r.list.find((c) => c.on), sure = Math.max(...r.list.map((c) => c.sure || 0));
  if (picked) {
    must(picked.name === r.name && r.set.startsWith(picked.meta),
      'the top is about ' + r.name + ', ' + r.set + '; the list has ' + picked.name + ', ' + picked.meta + ' picked');
    must(!ASKED.test(r.what + ' ' + r.next), 'the top asks for a tap, the list has ' + picked.name + ', ' + picked.meta + ' tapped');
  }
  if (p.shown && /closest match/i.test(p.caveat)) {
    must(p.caveat.includes(r.name) && p.caveat.includes(r.set.split(' · ')[0]), 'the panel prices another card than the one at the top');
  }
  if (r.official) must(r.official.includes(r.name), 'the picture beside it is of another card');
  if (OPEN.test(r.what)) must(sure < 90, 'the top says that the printing is open, the list is ' + sure + '% sure of one');
  if (r.settled) must(!!picked && picked.sure >= 90, 'the top is sure of a card, the list is not');

  // Is it real, and what the checks bear out of "what it is".
  must(r.label === r.verdict.label && r.tone === r.verdict.tone, 'the top says "' + r.label + '", the panel "' + r.verdict.label + '"');
  const reason = r.real.slice(r.label.length + 1).trim().split(/[,.](?:\s|$)/)[0];
  must(r.verdict.says.startsWith(reason), 'the top gives "' + reason + '" for it, the panel "' + r.verdict.says.slice(0, 60) + '"');
  const number = r.checks['Number and set symbol'], text = r.checks['Attacks and text'], states = Object.values(r.checks);
  if (/number[^.]*(?:does not|is not)|does not show which/i.test(r.what)) {
    must(number !== 'good', 'the top cannot tell by the number, the checks say that the number matches');
  }
  if (/number are this card/i.test(r.what)) must(!!number && number !== 'warn', 'the top says that the number is this card\'s, the checks do not');
  if (/attack text is not/i.test(r.what)) must(text === 'warn', 'the top says that the text is not this card\'s, the checks do not');
  if (/matches its official picture/i.test(r.what)) {
    must(r.checks.Artwork === 'good' && !states.includes('warn') && !states.includes('bad'), 'the top says that the photo matches, the checks do not');
  }

  // What to do next.
  if (/compare with the official/i.test(r.next)) must(r.compare, 'the next step is a button that is not there');
  if (ASKED.test(r.next)) must(r.under === 'sec-identify', 'the next step is a list that is not next');
  if (/tests by hand/i.test(r.next)) must(r.hands.shown && r.hands.done < 4, 'the next step is tests that are not there, or done');
  return out;
}

/** Does a sentence ASSERT that a card is genuine, or that it is a fake? One inside a negation or a "whether" does not. */
function asserts(sentence) {
  const t = sentence.toLowerCase();
  if (/\b100\s*%\s*(genuine|authentic|real|fake)\b/.test(t)) return true;
  if (/\b(is|it's|are)\s+not\s+(a\s+)?(fake|counterfeit)\b/.test(t) && !/\b(cannot|can't|never|whether|no way)\b/.test(t)) return true;
  const claim = /\b(is|it's|are|looks|appears)\s+(definitely\s+|certainly\s+|confirmed\s+|verified\s+|almost certainly\s+)?(a\s+)?(genuine|authentic|real|legit|fake|counterfeit|forgery)\b/;
  return claim.test(t) && !/\b(never|not|no|cannot|can't|isn't|nothing|whether|if)\b/.test(t);
}

/* ------------------------------------------------------------------------ */
/* Working it                                                                 */
/* ------------------------------------------------------------------------ */

/** Everything read below, for what has to hold of all of it. */
const everything = [];
const keep = (label, r) => { everything.push({ label, r }); return r; };

const priced = (page) => page.waitForFunction(() => {
  const sec = document.getElementById('sec-price');
  return sec.hidden || (sec.dataset.state && sec.dataset.state !== 'pending');
}, null, { timeout: 30000 });

/** Scan a photo and read the report, once every price on its way has landed unless told not to wait. */
async function look(page, label, file, { wait = true } = {}) {
  const out = await scan(page, file);
  if (out.outcome !== 'report') return { ...NOTHING, what: 'no report, but ' + out.outcome };
  if (wait) await priced(page);
  return keep(label, await read(page));
}

/**
 * Tap a card, and wait until its price and the comparison with its official
 * picture are both in. The comparison is only made again for a card that it
 * was not already made for. A row that is not there leaves the report as it
 * was, for the check to fail on.
 */
async function tap(page, row, { wait = true } = {}) {
  if (!await row.waitFor({ state: 'attached', timeout: 5000 }).then(() => true, () => false)) return read(page);
  await page.evaluate(() => { window.__before = { report: LAST_RESULT.report, about: (LAST_RESULT.referenceCard || {}).id }; });
  await row.evaluate((b) => b.click());
  if (wait) await landed(page);
  return read(page);
}
async function landed(page) {
  await priced(page);
  // A new report is up at once, saying that the comparison is still being made: what is waited for is what came of it.
  await page.waitForFunction(() => (LAST_RESULT.report !== __before.report || CHOSEN.card.id === __before.about) &&
    !LAST_RESULT.report.signals.some((x) => x.id === 'reference' && x.pending), null, { timeout: 30000 });
}
const listed = (page, words) => page.locator('#candidates .cand').filter({ hasText: words }).first();
async function searched(page, query, words) {
  await openDetails(page);
  await page.fill('#search', query);
  return page.locator('#search-results .cand').filter({ hasText: words }).first();
}
const agree = (what, r) => {
  const bad = contradictions(r);
  return s.check(what, bad.length === 0, bad.join('; ') || r.name + ' | ' + (r.big || 'no price') + ' | ' + r.label);
};
/** An answer held back until it is let go. */
const hold = () => { const h = {}; h.until = new Promise((r) => { h.letGo = r; }); return h; };

const server = await serve();
const browser = await launch();
try {
  // What the price service, the archive and the picture servers answer. A check that needs something else swaps these.
  const usually = { live: (id) => priceToday(id), archive: () => null, pictures: () => null };
  const answers = { ...usually };
  const source = { prices: (id) => answers.live(id), references: (url) => answers.pictures(url) };
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11', ...source });
  const { page } = app;
  await app.ctx.route(/\/history\/(?:hist|cat)-\d+\.json/, async (route) => {
    await answers.archive();
    return route.continue().catch(() => {});
  });
  const nothingRemembered = () => page.evaluate(() => { LIVE_ANSWERS.clear(); HISTORY_CACHE.clear(); });
  // Two cards this build is not to know, whatever it was baked with.
  const gone = await setAside(page, ['sm12-241', JAPANESE.id]);

  /* ---------- a card it settles ----------------------------------------------- */
  s.section('a card it settles: the Base Set Charizard');
  // The common print, from TCGplayer's own picture of it. The fixture is a scan
  // of a stamped 1st Edition, and is read as one further down.
  const common = await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/42382_in_1000x1000.jpg');
  const zard = await look(page, 'the Charizard', await photo('base1-4', { source: common }));
  s.check('what it is: by name, set, number and year, borne out by the official picture beside it',
    zard.settled && zard.name === 'Charizard' && ['Base Set', '4/102', '1999'].every((x) => zard.set.includes(x)) &&
      /official picture/i.test(zard.what) && /Charizard/.test(zard.official), zard.name + ' | ' + zard.set + ' | ' + zard.what.slice(0, 60));
  s.check('what it is worth: today\'s price for the common printing, near mint, with a played copy\'s beside it, and no stamped one\'s, for it has no stamp',
    reads(zard.big, selling('base1-4')) && /near mint, unlimited/i.test(zard.worth) && /played/i.test(zard.worth) && !/1st edition/i.test(zard.worth) &&
      figures(zard.worth).length === 2, zard.worth);
  s.check('is it real: nothing wrong was seen, and a good copy could look the same',
    /nothing looks wrong/i.test(zard.label) && /copy/i.test(zard.real) && !asserts(zard.real), zard.real);
  agree('none of it is contradicted by the panels under it', zard);
  // Planted: one thing wrong at a time, each of which the judge has to find.
  const planted = {
    'another price': (r) => { r.big = '$999'; },
    'another printing': (r) => { r.price.printings.forEach((c, i) => { c.on = i === 1; }); },
    'another shape': (r) => { r.price.conditions.forEach((c, i) => { c.on = i === 2; }); },
    'another played price': (r) => { r.price.conditions[1].price = '≈ $1'; },
    'another stamped price': (r) => { r.worth += ' With the 1st Edition stamp, about $1.'; },
    'another month': (r) => { r.price.move = '▼ 99% in 30 days'; },
    'an older day': (r) => { r.worth += ' As of 1 Jan 2020.'; },
    'a price over an empty panel': (r) => { r.price.now = ''; },
    'an unsaid holder': (r) => { r.price.caveat = 'This looks like a graded card in its holder.'; },
    'an unsaid language': (r) => { r.price.caveat = 'For comparison only: this is the English card.'; },
    'another card in the list': (r) => { r.list[0].on = false; r.list[1].on = true; },
    'a tap already made': (r) => { r.what = 'Tap yours below.'; },
    'a list that is not sure': (r) => { r.list[0].sure = 40; },
    'a list that is, of an open printing': (r) => { r.what = 'The name is sure; which printing it is, is not.'; r.settled = false; },
    'another picture': (r) => { r.official = 'The official picture of Blastoise'; },
    'another verdict': (r) => { r.verdict.label = 'Look closer'; },
    'another reason': (r) => { r.verdict.says = 'The attack text does not match.'; },
    'a number that is not its own': (r) => { r.checks['Number and set symbol'] = 'warn'; },
    'a number it cannot see': (r) => { r.what = 'The photo does not show which.'; r.settled = false; r.list[0].sure = 40; },
    'a button that is not there': (r) => { r.next = 'Next: tap “Compare with the official card” below.'; r.compare = false; },
    'tests already done': (r) => { r.next = 'Next: do the tests by hand below.'; r.hands.done = 4; },
  };
  const missed = Object.keys(planted).filter((k) => {
    const r = structuredClone(zard);
    try { planted[k](r); return contradictions(r).length === 0; } catch { return true; }
  });
  s.check('guard: the judge of that finds every one of a list of planted disagreements', missed.length === 0,
    missed.length ? 'missed ' + missed.join(', ') : Object.keys(planted).length + ' planted');
  const shares = await page.evaluate(() => LAST_RESULT.candidates.map((x) => x.probability * 100));
  s.check('how sure it is of each card on the list is said as a share, rounded down, and never as a certainty', zard.list.length === shares.length &&
    zard.list.every((x, i) => /^(?:<1|\d+)% ?sure$/.test(x.score) && x.sure <= 99 && x.sure <= shares[i] + 0.01 && x.sure > shares[i] - 1.01),
    zard.list.map((x) => x.score).join(', '));

  // The report scrolls to its top as it lands; measured once it is there, and again as wide as a phone.
  await page.waitForFunction(() => Math.abs(document.getElementById('sec-summary').getBoundingClientRect().top) < 1, null, { timeout: 5000 }).catch(() => {});
  const layout = () => page.evaluate(() => {
    const at = (id) => document.getElementById(id).getBoundingClientRect(), top = at('sec-summary').top;
    return { opens: [...document.getElementById('results').children].find((x) => x.getClientRects().length).id, top, tall: innerHeight,
      from: ['sum-name', 'sum-real', 'sum-worth'].map((id) => Math.round(at(id).top - top)), ends: Math.round(at('sum-worth').bottom - top), chart: Math.round(at('history-panel').top - top), drawn: Math.round(at('history-panel').bottom - top) };
  });
  const tablet = await layout();
  await page.setViewportSize({ width: 390, height: 844 });
  const phone = await layout();
  await page.setViewportSize({ width: 834, height: 1194 });
  const inOrder = (l) => l.opens === 'sec-summary' && l.from[0] < l.from[1] && l.from[1] < l.from[2] && l.ends <= l.tall;
  s.check('what it is, whether it is real and what it is worth open the report in that order, together on the first screen of a tablet and of a phone',
    inOrder(tablet) && Math.abs(tablet.top) < 2 && inOrder(phone),
    'on a phone they start at ' + phone.from.join(', ') + ' and end at ' + phone.ends + ' of ' + phone.tall + 'px');
  s.check('and the price\'s chart is under the price: all of it on a tablet\'s first screen, begun on a phone\'s',
    tablet.chart >= tablet.ends && tablet.drawn <= tablet.tall && phone.chart >= phone.ends && phone.chart < phone.tall, 'to ' + tablet.drawn + ' of ' + tablet.tall + 'px, from ' + phone.chart + ' of ' + phone.tall + 'px');

  /* ---------- what the reader settles below is what the top says --------------- */
  s.section('the answers follow what is settled under them');
  const apart = [];
  for (const printing of ['Unlimited', 'Shadowless', '1st Edition']) {
    for (const shape of ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged']) {
      for (const [group, name] of [['price-printings', printing], ['price-conditions', shape]]) {
        const chip = page.locator('#' + group + ' .chip').filter({ has: page.getByText(name, { exact: true }) });
        if (await chip.count()) await chip.first().evaluate((b) => b.click());
      }
      const r = keep('the Charizard, ' + printing + ', ' + shape, await read(page));
      const on = [...r.price.printings, ...r.price.conditions].filter((c) => c.on).map((c) => c.name);
      if (on.join() !== printing + ',' + shape) apart.push('tapped ' + printing + ' and ' + shape + ', got ' + on.join(' and '));
      apart.push(...contradictions(r).map((x) => printing + ', ' + shape + ': ' + x));
    }
  }
  s.check('whichever printing and shape is tapped on the panel, the top gives that one\'s price', apart.length === 0,
    apart.slice(0, 3).join('; ') || 'three printings in five shapes');
  await page.evaluate(() => { for (const id of ['price-printings', 'price-conditions']) document.getElementById(id).firstElementChild.click(); });

  const byHand = async (test, answer) => {
    await page.locator('#hands .hand[data-key="' + test + '-' + answer + '"]').evaluate((b) => b.click(), null, { timeout: 5000 }).catch(() => {});
    return keep('by hand: ' + test + ' ' + answer, await read(page));
  };
  const bad = await byHand('light', 'bad');
  s.check('a test by hand that came out wrong outranks the photo, at the top as on the panel, in the reader\'s own finding',
    bad.tone === 'bad' && /light/i.test(bad.real) && contradictions(bad).length === 0, bad.real + ' ' + contradictions(bad).join('; '));
  const undone = await byHand('light', 'bad');
  s.check('and tapped again it is taken back, in both', undone.real === zard.real && undone.next === zard.next && contradictions(undone).length === 0,
    undone.real.slice(0, 80));
  let good;
  for (const test of ['light', 'edge', 'feel', 'beside']) good = await byHand(test, 'good');
  s.check('all four coming out right is said in both, and they are no longer the next step',
    good.tone === 'good' && /hand/i.test(good.real) && !/by hand/i.test(good.next) && contradictions(good).length === 0,
    good.real + ' ' + contradictions(good).join('; '));
  for (const test of ['light', 'edge', 'feel', 'beside']) await byHand(test, 'good');

  /* ---------- the printing and the shape, as the photo shows them ---------------- */
  s.section('what the photo shows of its printing and its shape');
  // Another copy, not the one above photographed again: that would keep the printing tapped for it (pairing.mjs).
  await page.evaluate(() => startAfresh());
  const stamped = await look(page, 'the stamped Charizard', await photo('base1-4'));
  const chosen = (r, group) => (r.price[group].find((c) => c.on) || { name: '', price: '' });
  s.check('a card with the 1st Edition stamp opens on that printing, and the panel says that it is the stamp',
    chosen(stamped, 'printings').name === '1st Edition' && /near mint, 1st edition/i.test(stamped.worth) && /stamp/i.test(stamped.price.why) &&
      amount(stamped.big) > 5 * amount(zard.big), stamped.big + ' | ' + stamped.price.why);
  s.check('one without it is said to have none, beside the common printing', /no 1st edition stamp/i.test(zard.price.why) && chosen(zard, 'printings').name === 'Unlimited', zard.price.why);
  s.check('a price that has swung is written as about, with the range it has been in, at the top and on the panel',
    /^≈/.test(stamped.big) && /from (\$[\d,.]+) to \$[\d,.]+/.test(stamped.worth) && stamped.price.note.includes(/from (\$[\d,.]+) to/.exec(stamped.worth)[1]) &&
      !/30 days/.test(stamped.worth + stamped.price.move) && !/^≈/.test(zard.big), stamped.worth);
  s.check('and at such a price, the next step is the tests by hand, and an expert', amount(stamped.big) >= 50 && /by hand/i.test(stamped.next) && /expert/i.test(stamped.next), stamped.next);
  agree('and nothing under it says otherwise', stamped);
  const shape = async (label, grade, seed) => look(page, label, await photo('xy7-54', { fill: 0.62, width: 2400, height: 3200, source: (await wornCard('xy7-54', { grade, seed })).path }));
  const mint = await shape('the Gardevoir, unworn', null, 1), played = await shape('the Gardevoir, played', 'mp', 2);
  s.check('white along the edges of a played card is pointed out beside the choice of shape, and a played price at the top',
    /white/i.test(played.price.wear) && /if the card has it/i.test(played.price.wear) && /white at its corners and edges/i.test(played.worth) &&
      played.worth.includes(played.price.conditions.find((c) => c.name === 'Moderately Played').price.replace('≈ ', '')), played.price.wear + ' | ' + played.worth);
  s.check('but the card is not marked down for it: near mint stays chosen until the reader says otherwise', chosen(played, 'conditions').name === 'Near Mint' && played.big === mint.big, played.big);
  s.check('an unworn one is not said to be near mint for that, only to show no white', /no white/i.test(mint.price.wear) && /scratches/i.test(mint.price.wear) && !/white/i.test(mint.worth), mint.price.wear);
  // Back to the first card, for what follows.
  await look(page, 'the Charizard again', await photo('base1-4', { source: common }));

  /* ---------- a card the reader picks instead ----------------------------------- */
  s.section('a card the reader picked');
  await page.click('#btn-not-this', { timeout: 5000 }).catch(() => {});       // the list is folded away under a settled card
  await listed(page, 'Base Set 2').waitFor({ timeout: 5000 }).catch(() => {});
  // First one that nothing has been compared with yet, and both its price and its picture slow to come.
  const price = hold(), picture = hold();
  Object.assign(answers, { live: (id) => price.until.then(() => priceToday(id)), archive: () => price.until, pictures: () => picture.until });
  await nothingRemembered();
  const atOnce = keep('Evolutions picked, nothing of its own in yet', await tap(page, await searched(page, 'charizard 11/108', 'Evolutions'), { wait: false }));
  s.check('at once it is about the card picked, and until that one\'s price is in, none of the last one\'s is shown for it',
    atOnce.set.includes('Evolutions') && atOnce.worth !== '' && figures(atOnce.worth).length === 0 && atOnce.price.now === '',
    atOnce.set + ' | ' + atOnce.worth);
  price.letGo();
  await priced(page);
  const unseen = keep('Evolutions picked, its picture still on the way', await read(page));
  s.check('until the photo has been held against that card\'s own picture, nothing is said to match or not to',
    unseen.set.includes('Evolutions') && !/match/i.test(unseen.what + unseen.real) && !['good', 'warn'].includes(unseen.checks.Artwork),
    unseen.what + ' | ' + unseen.real);
  picture.letGo();
  Object.assign(answers, usually);
  await landed(page);
  const compared = keep('Evolutions picked, and compared', await read(page));
  s.check('and once it has been, it says what came of it: that is not the same picture',
    !/matches/i.test(compared.what) && !/nothing looks wrong/i.test(compared.label) && contradictions(compared).length === 0,
    compared.real + ' ' + contradictions(compared).join('; '));
  const second = keep('Base Set 2 picked', await tap(page, listed(page, 'Base Set 2')));
  s.check('it answers for the card tapped: its set and number, its own price, and that the reader said so',
    second.name === 'Charizard' && second.set.includes('Base Set 2') && second.set.includes('4/130') && /you picked/i.test(second.what) &&
    reads(second.big, selling('base4-4')),
    second.set + ' | ' + second.what + ' | ' + second.worth.slice(0, 40));
  s.check('with nothing left of the card before',
    figures(zard.worth).every((x) => !second.worth.includes(x)) && !/1st edition/i.test(second.worth), second.worth);
  agree('and it is what the panels under it are about', second);
  const again = keep('back to the Base Set', await tap(page, listed(page, '4/102')));
  s.check('tapping back gives the first card\'s answers again, whole, and borne out by its picture',
    ['name', 'set', 'worth', 'real', 'next'].every((k) => again[k] === zard[k]) && /official picture/i.test(again.what) && contradictions(again).length === 0,
    again.set + ' | ' + again.what);

  /* ---------- checks a photo cannot make here ----------------------------------- */
  s.section('a check that lands late, or came out badly');
  // Put into the report the way the page folds in a check that answers after
  // the report is up; what it says is then on the panel and at the top.
  const fold = async (label, signal) => {
    await page.evaluate((x) => {
      window.__was = LAST_RESULT.report.signals.find((y) => y.id === x.id);
      replaceSignal(LAST_RESULT, { ...__was, ...x });
    }, signal);
    const r = keep(label, await read(page));
    await page.evaluate(() => replaceSignal(LAST_RESULT, __was));
    return r;
  };
  const cut = 'Proportions are 11.0% off a standard 63x88mm card', font = 'The font of the attack text is too heavy (text box)';
  const vision = { id: 'vision', status: 'ok', needsKey: false, identityConfirmed: true };
  const low = [await fold('a shape that is wrong', { id: 'geometry', status: 'ok', score: 20, summary: cut + '. This can indicate a trimmed card.' }),
    await fold('a font that is wrong', { ...vision, score: 12, summary: font + '. Could also be: a reprint.' })];
  s.check('a check that ran and scored low is what the top says, in its own words, and never that nothing looks wrong',
    low.every((r, i) => r.real.includes([cut, font][i]) && !/nothing looks wrong/i.test(r.label) && r.tone !== 'good' && contradictions(r).length === 0),
    low.map((r) => r.real).join(' | ') + ' ' + low.flatMap(contradictions).join('; '));
  const clear = await fold('every check content', { ...vision, score: 94, summary: 'Nothing visually inconsistent with a genuine card of this era.' });
  s.check('an all-clear from every check, the fine print included, is still not said to make it genuine, and says what is left to test',
    clear.tone === 'good' && !asserts(clear.real) && !asserts(clear.verdict.says) && /paper/i.test(clear.verdict.says) && /by hand/i.test(clear.verdict.says) &&
      contradictions(clear).length === 0, clear.real + ' ' + contradictions(clear).join('; '));
  const noId = await page.evaluate(async () => {
    const card = { ...LAST_RESULT.candidates[0].card, id: undefined };
    try { await selectCard(card, null); } catch (err) { return { error: String(err) }; }
    return { name: document.getElementById('sum-name').textContent, is: card.name };
  });
  s.check('a record that came without an id is still answered for, and does not take the report down',
    !noId.error && noId.name === noId.is, noId.error || noId.name);

  /* ---------- the next scan, and a cheap card ------------------------------------- */
  s.section('the next scan');
  const slowly = hold();
  Object.assign(answers, { live: (id) => slowly.until.then(() => priceToday(id)), archive: () => slowly.until });
  await nothingRemembered();
  const landing = await look(page, 'Cinderace V, before its price', await photo('swsh45-18'), { wait: false });
  s.check('until the next card\'s price is in it says that it is looking, and shows none of the last one\'s',
    landing.name === 'Cinderace V' && landing.price.state === 'pending' && landing.worth !== '' && figures(landing.worth + landing.next).length === 0 &&
    landing.price.now === '', landing.worth);
  slowly.letGo();
  Object.assign(answers, usually);
  await priced(page);
  const cinder = keep('Cinderace V', await read(page)), said = [cinder.name, cinder.set, cinder.what, cinder.worth, cinder.real, cinder.next].join(' ');
  const traces = ['Charizard', 'Base Set', 'expert', ...figures(zard.worth)].filter((x) => said.includes(x));
  s.check('then its own, with nothing left of the first scan',
    cinder.settled && cinder.set.includes('Shining Fates') && reads(cinder.big, selling('swsh45-18', 'swsh4.5-18')) && traces.length === 0,
    cinder.worth + (traces.length ? ' | left over: ' + traces.join(', ') : ''));
  s.check('a card worth cents, with nothing wrong, is given no next step',
    amount(cinder.big) < 50 && cinder.next === '' && contradictions(cinder).length === 0,
    cinder.big + ' | next: "' + cinder.next + '" ' + contradictions(cinder).join('; '));

  /* ---------- the next step -------------------------------------------------------- */
  s.section('what it says to do next');
  const soft = await look(page, 'the Charizard, soft', await photo('base1-4', { blur: 3 }));
  s.check('a soft photo is to be taken again before anything else, even of a card worth an expert\'s time',
    amount(soft.big) >= 50 && /photo again|retake/i.test(soft.next) && !/expert/i.test(soft.next), soft.big + ' | ' + soft.next.slice(0, 90));
  const reset = await look(page, 'the Charizard, its text moved', await photo('base1-4', { source: await counterfeit('base1-4', 'shifttext', { dy: 0.03 }) }));
  s.check('a card whose text is not the official one: "what it is" says so, and the next step is to look at it beside the official card',
    reset.name === 'Charizard' && /text is not/i.test(reset.what) && /look closer/i.test(reset.label) && /text/i.test(reset.real) &&
    /compare with the official/i.test(reset.next),
    reset.what + ' | ' + reset.real + ' | ' + reset.next);
  agree('which is there to be tapped, over checks that say the same', reset);
  let enlarged = false;
  if (reset.compare) {
    await page.click('#btn-compare');
    enlarged = await page.evaluate(() => !document.getElementById('inspector').hidden);
    await page.click('#btn-inspect-close');
    await page.waitForFunction(() => document.getElementById('inspector').hidden);
  }
  s.check('and tapping it opens the two to be compared', enlarged, enlarged ? 'opened' : 'nothing to tap, or nothing opened');
  const green = await look(page, 'the Charizard, its colours turned', await photo('base1-4', { source: await counterfeit('base1-4', 'hue', { deg: 60 }) }));
  s.check('colours that are not the card\'s are to be looked at by daylight, since a lamp can do that',
    /look closer/i.test(green.label) && /colours/i.test(green.real) && /daylight/i.test(green.next) && contradictions(green).length === 0,
    green.real + ' | ' + green.next + ' ' + contradictions(green).join('; '));

  /* ---------- the name, and not the printing ----------------------------------------- */
  s.section('a card it can name, and not the printing of: Cinderace V with its number covered');
  const open = await look(page, 'Cinderace V, its bottom line under paper', await photo('swsh45-18', { source: await covered('swsh45-18', 'strip') }));
  s.check('it is named, said to have been printed more than once, and both printings are given to choose from',
    open.name === 'Cinderace V' && !open.settled && OPEN.test(open.what) &&
      ['Shining Fates', 'Rebel Clash'].every((x) => open.what.includes(x) && open.list.some((c) => c.meta.includes(x))), open.what);
  s.check('the closest one\'s price is given, and called that on the panel, with nothing picked for the reader',
    open.big !== '' && /not settled|closest/i.test(open.price.caveat) && !open.list.some((c) => c.on), open.big + ' | ' + open.price.caveat.slice(0, 80));
  s.check('the next step is to tap the printing, which the price depends on, in the list right under the answers',
    ASKED.test(open.next) && /price/i.test(open.next) && open.under === 'sec-identify', open.next);
  agree('and nothing under it says otherwise', open);
  const other = keep('Rebel Clash picked', await tap(page, listed(page, 'Rebel Clash')));
  s.check('tapping the other printing answers with that one\'s own card and price, and asks for no tap',
    other.name === 'Cinderace V' && other.set.includes('Rebel Clash') && other.set.includes('35/192') && reads(other.big, selling('swsh2-35')) &&
      other.big !== open.big && !OPEN.test(other.what) && contradictions(other).length === 0,
    other.set + ' | ' + other.worth.slice(0, 40) + ' ' + contradictions(other).join('; '));
  const first = keep('Shining Fates picked', await tap(page, listed(page, 'Shining Fates')));
  s.check('and tapping the one it had put first, with that one\'s, and nothing of the other',
    first.set.includes('Shining Fates') && first.big === open.big && !first.worth.includes(other.big), first.set + ' | ' + first.big);
  agree('which settles it as much as the other tap did: nothing goes on asking for one', first);
  // The same card held by its corner, as a card is held: the thumb is on the number.
  agree('a number under the thumb that holds the card is not one that matches',
    await look(page, 'Cinderace V, a thumb on its number', await photo('swsh45-18', { source: await covered('swsh45-18', 'thumb') })));

  /* ---------- a card it does not know -------------------------------------------------- */
  s.section('a card it does not know');
  const stranger = await look(page, 'a card taken out of the build', await photo('sm12-241')), nearest = stranger.list[0] || NOTHING;
  const guessed = keep('the nearest of them tapped', await tap(page, page.locator('#candidates .cand').first()));
  // The comparison is what is waited for here, and the page may not make one.
  await page.waitForFunction(() => !/not settled/i.test(document.getElementById('sum-real').textContent), null, { timeout: 4000 }).catch(() => {});
  const held = keep('and held against its picture', await read(page));
  const bare = await look(page, 'a table with no card on it', await noCardPhoto());
  const unknown = [stranger, bare], both = (f) => unknown.every(f);
  s.check('it names none, and asks for a tap or another photo', gone === 2 && !stranger.settled && stranger.set === '' && stranger.list.length > 0 &&
    stranger.list.every((c) => !stranger.name.includes(c.name)) && ASKED.test(stranger.what) && /photo/i.test(stranger.what), stranger.name + ': ' + stranger.what.slice(0, 180));
  s.check('of an empty table it says that there is no card, and offers none to tap', bare.name === 'No card found' && bare.set === '' && !bare.settled && bare.list.length === 0 &&
    /photo/i.test(bare.what) && /edges/.test(bare.what), bare.name + ': ' + bare.what.slice(0, 180));
  s.check('gives no price, at the top or under it, and says what it would take',
    both((r) => figures(r.worth + r.next).length === 0 && !r.price.shown && /settle/i.test(r.worth)), unknown.map((r) => r.worth).join(' | '));
  s.check('says nothing either way about whether it is real', both((r) => /not checked/i.test(r.label) && !/match|genuine/i.test(r.real)), stranger.real);
  s.check('and has the nearest cards next, with no figure for how sure it is of any',
    both((r) => r.under === 'sec-identify' && r.list.every((c) => c.sure === null)), unknown.map((r) => r.list.length + ' listed, ' + r.under).join('; '));
  s.check('nothing under either says otherwise', both((r) => contradictions(r).length === 0), unknown.flatMap(contradictions).join('; '));
  s.check('the nearest tapped, it is answered for as the reader\'s pick, with its price, and no tap is asked for any more',
    guessed.name === nearest.name && guessed.set.startsWith(nearest.meta) && guessed.big !== '' && /you picked/i.test(guessed.what) &&
    contradictions(guessed).length === 0,
    guessed.set + ' | ' + guessed.what + ' ' + contradictions(guessed).join('; '));
  s.check('and the photo is held against its picture, now that it is settled which that is', !/not settled/i.test(held.real), held.real);

  /* ---------- a grader's holder, scanned while a price for another card is on its way ------- */
  s.section('a graded card in its holder, scanned while the last card\'s price is still on its way');
  // Looked up by hand, and its price answered only once the next report is up.
  // The page gives a price eight seconds, which on a busy machine a scan can
  // outlast; its patience is stretched for that one, so that the answer comes.
  const slow = hold(), left = await page.evaluate(() => { const c = CARDS.find((x) => x.name === 'Lugia V' && x.setName === 'Silver Tempest'); return { name: c.name, asked: family(c) }; });
  const lugia = await searched(page, 'lugia v silver tempest', 'Silver Tempest');
  answers.live = (id) => (id === left.asked ? slow.until.then(() => priceToday('base4-4')) : priceToday(id));
  await page.evaluate(() => { window.__timer = setTimeout; window.setTimeout = (f, ms, ...rest) => __timer(f, ms >= LIVE_TIMEOUT_MS ? 120000 : ms, ...rest); });
  await tap(page, lugia, { wait: false });
  await page.evaluate(() => { window.setTimeout = __timer; });
  const slab = await look(page, 'the Charizard in a holder', await photo('base1-4', { source: await graded('base1-4'), fill: 0.8 }));
  slow.letGo();
  const cameLate = await page.evaluate(async (id) => {
    const asked = LIVE_ANSWERS.get(id), answer = asked && await asked.answer;
    await new Promise((r) => setTimeout(r, 0));
    return !!answer;
  }, left.asked);
  Object.assign(answers, usually);
  const after = keep('the Charizard in a holder, after the slow price', await read(page));
  s.check('a price that comes once another card has been scanned is not put to that one',
    cameLate && after.big !== '' && JSON.stringify(after) === JSON.stringify(slab) && !JSON.stringify(after).includes(left.name),
    left.name + '\'s came late; ' + after.name + ' is on screen, ' + after.big);
  s.check('the card in it is named, and the price is said to be for the card without it, at the top and on the panel',
    slab.name === 'Charizard' && slab.set.includes('4/102') && slab.big === stamped.big && /graded|holder/i.test(slab.worth) &&
    /graded|holder/i.test(slab.price.caveat), slab.worth.slice(-110));
  agree('and nothing under it says otherwise', slab);
  // The four tests want the bare card: a light behind it, its edge, how it bends.
  s.check('the next step is not one that means breaking the holder', !/by hand/i.test(slab.next + slab.real) && /label/i.test(slab.next), slab.next);
  s.check('and the tests by hand give way to the one there is: the number on its label', !slab.hands.shown && /number on the label/i.test(slab.label_), slab.label_.slice(0, 90));

  /* ---------- another language ------------------------------------------------------------- */
  s.section('a card in another language: the Japanese Charizard ex, which this build is not to know');
  const foreign = await look(page, 'the Japanese Charizard ex', await photo(JAPANESE.id, { source: japanese }));
  s.check('it is said which card it is, and that the words are another language\'s',
    foreign.name.includes('Charizard ex') && /language/i.test(foreign.name + foreign.what) && !foreign.settled && foreign.set === '',
      foreign.name + ' | ' + foreign.what.slice(0, 90));
  s.check('no price is put to it, and why: the English card\'s is not its own',
    figures(foreign.worth).length === 0 && !foreign.price.shown && /english/i.test(foreign.worth), foreign.worth);
  s.check('nor is the English print held against it',
    /not checked/i.test(foreign.label) && !Object.values(foreign.checks).some((x) => x === 'warn' || x === 'bad'), foreign.real);
  s.check('only its namesakes are listed under it',
    foreign.under === 'sec-identify' && foreign.list.length > 0 && foreign.list.every((c) => c.name === 'Charizard ex'),
      foreign.list.map((c) => c.name + ' ' + c.meta).join('; '));
  agree('and nothing under it says otherwise', foreign);
  agree('tapping the English one shows its price, and the top says as the panel does that it is for comparison',
    keep('the English Charizard ex picked for it', await tap(page, page.locator('#candidates .cand').first())));

  /* ---------- official pictures out of reach ------------------------------------------------------ */
  s.section('with the official pictures out of reach');
  const offline = await openApp(browser, server, { shards: true, device: 'iPad Pro 11', ...source });
  answers.pictures = () => ({ status: 404, body: '' });
  const once = await look(offline.page, 'Gardevoir, no pictures', await photo('xy7-54'));
  s.check('a card printed once is settled by its artwork, and is said not to have been held against anything', once.settled && once.name === 'Gardevoir' &&
    once.set.includes('Ancient Origins') && /artwork/i.test(once.what) && /could not/i.test(once.what) && /not checked/i.test(once.label) &&
    contradictions(once).length === 0,
    once.what + ' | ' + once.real + ' ' + contradictions(once).join('; '));
  const reprinted = await look(offline.page, 'the Charizard, no pictures', await photo('base1-4'));
  s.check('of one printed again and again only the name is sure, and the printing is asked for',
    reprinted.name === 'Charizard' && !reprinted.settled && OPEN.test(reprinted.what) && ASKED.test(reprinted.next), reprinted.what);
  agree('and the list under it is no surer than that', reprinted);
  // One picture of the two: what it says of the number, which it can still read.
  const theirs = await offline.page.evaluate(() => officialPictures(CARDS.find((c) => c.id === 'swsh2-35')));
  answers.pictures = (url) => (theirs.includes(url) ? { status: 404, body: '' } : null);
  const half = await look(offline.page, 'Cinderace V, the other printing\'s picture missing', await photo('swsh45-18'));
  s.check('with only the other printing\'s missing, the one that is left is not taken for settled',
    theirs.length > 0 && half.name === 'Cinderace V' && !half.settled && ASKED.test(half.next), half.what);
  agree('nor is the number, which it did read, called wrong', half);
  Object.assign(answers, usually);
  s.check('no uncaught errors there', offline.errors.length === 0, offline.errors[0]);
  await offline.close();

  /* ---------- a photo that cannot be read ----------------------------------------------------------- */
  s.section('a photo that cannot be read');
  const unread = await scan(page, notAPhoto());
  const still = await page.evaluate(() => document.getElementById('sum-worth').getClientRects().length > 0);
  s.check('leaves nothing of the report before on the screen',
    unread.outcome === 'error' && !!unread.error && !still,
    unread.outcome + ': ' + (unread.error || '').slice(0, 60) + (still ? ', over the last report' : ''));

  /* ---------- across every reading above ---------------------------------------------------------------- */
  s.section('across every report above');
  const claims = ['This card is genuine.', 'It is authentic.', 'Your Charizard looks real.', 'Verdict: 100% genuine.', 'It is a fake.',
    'This is definitely counterfeit.'];
  const fair = ['That is a reason to have the card looked at in person, not proof that it is fake.', 'Consistent with genuine.',
    'Genuine cards do not do that.', 'It cannot show that a card is genuine, and this page never says so.',
    'A good copy can match too: the tests by hand below tell them apart.', 'Treat it as a copy until an expert says otherwise.'];
  const judged = claims.every(asserts) && !fair.some(asserts);
  const sentences = everything.flatMap(({ label, r }) => [r.what, r.worth, r.real, r.next, r.verdict.says].join(' ')
    .split(/(?<=[.!?])\s+/).filter(Boolean).map((t) => ({ label, t })));
  const made = sentences.filter((x) => asserts(x.t));
  s.check('no sentence says that a card is genuine, or that it is a fake', judged && everything.length > 40 && made.length === 0,
    sentences.length + ' sentences from ' + everything.length + ' reports' + (judged ? '' : '; the judge fails on its planted sentences') +
      (made.length ? '; ' + made[0].label + ': "' + made[0].t + '"' : ''));
  const holes = sentences.filter((x) => /NaN|undefined|null|\[object/.test(x.t));
  s.check('and none has a hole in it where a word or a figure should be', holes.length === 0,
    holes.length ? holes[0].label + ': "' + holes[0].t + '"' : 'no NaN, undefined or null');

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
