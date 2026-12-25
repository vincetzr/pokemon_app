/**
 * What follows what: a card picked, a photo after a photo, Back and Forward,
 * and a pile gone through card by card.
 *
 * What one report says is checked elsewhere (summary, pricing, authenticity),
 * and how it is laid out in report-ui. Here it is the way from one thing to the
 * next, where this page has gone wrong before:
 *
 *  - two quick taps drew one card's history under the other's name, and a
 *    tapped card's price opened thousands of pixels off the screen;
 *  - after any photo there was no control that started another scan;
 *  - a button that closed a report left its step in the history, so that the
 *    next press of Back did nothing;
 *  - one photo picked through the pile button reported the card before it;
 *  - a detector that threw left the page on its progress panel for good.
 *
 * Nothing that is slow here is slow by a clock. An answer is held back until
 * the check lets it go, and is then waited for, so that "it never landed" is
 * said of an answer that did come.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_DIR, isVisible, launch, liveRecord, openApp, openDetails, scan, serve, setAside, suite, textOf } from '../lib.mjs';
import { bareTable, cardBack, covered, photo, priceArchive, priceToday, wornCard } from '../fixtures.mjs';

const s = suite('report-flow');

/** A picture of one pixel by one: it opens, and there is nowhere in it to look for a card. */
function onePixel() {
  const file = join(GENERATED_DIR, 'one-pixel-v1.png');
  if (!existsSync(file)) writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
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

/** The three answers, and everything under them that is about one card, as they stand on the page. */
const read = (page) => page.evaluate(() => {
  const el = (id) => document.getElementById(id), t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : '');
  const row = [...document.querySelectorAll('#checks li')].find((li) => /^Back of the card/.test(t(li.querySelector('b'))));
  const on = (id) => t(document.querySelector('#' + id + ' .chip[aria-pressed=true] span'));
  const svg = document.querySelector('#history-panel svg');
  return {
    name: t(el('sum-name')), set: t(el('sum-set')), what: t(el('sum-what')), worth: t(el('sum-worth')), real: t(el('sum-real')), next: t(el('sum-next')),
    big: t(document.querySelector('#sum-worth .big')), state: el('sec-price').hidden ? 'hidden' : el('sec-price').dataset.state, now: el('price-now').getClientRects().length ? t(el('price-now')) : '',
    printing: on('price-printings'), condition: on('price-conditions'), chart: svg ? svg.getAttribute('aria-label') : '',
    verdict: t(el('verdict-blurb')), checks: [...document.querySelectorAll('#checks li')].map((li) => t(li) + ' ' + li.dataset.state).join(' | '),
    back: row ? { state: row.dataset.state, says: t(row) } : null,
    list: [...document.querySelectorAll('#candidates .cand')].map((b) => t(b.querySelector('.nm')) + ' · ' + t(b.querySelector('.mt'))),
    picked: [...document.querySelectorAll('.cand[aria-pressed=true]')].map((b) => t(b.querySelector('.nm')) + ' · ' + t(b.querySelector('.mt'))),
  };
});

const pile = (page) => page.evaluate(() => {
  const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : '');
  return { intro: t(document.getElementById('bulk-intro')), foot: t(document.getElementById('bulk-foot')),
    rows: [...document.querySelectorAll('#bulk-list li')].map((li) => ({ name: t(li.querySelector('.nm')), line: t(li.querySelector('.mt')),
      warn: [...li.querySelectorAll('.mt.warn')].map(t).join(' | '), price: t(li.querySelector('.val span')), basis: t(li.querySelector('.val small')) })) };
});

const amount = (text) => Number(((/\$\s?([\d,]*\d(?:\.\d+)?)/.exec(text) || [])[1] || 'x').replace(/,/g, ''));
/** Is the figure in this text that amount, as the page rounds it: whole dollars from $100, cents below? */
const reads = (text, want) => Math.abs(amount(text) - want) <= (want >= 100 ? 0.5 : 0.005) + 1e-6;
const market = (id, printing) => liveRecord(id).pricing.tcgplayer[printing].marketPrice;

const until = (page, fn, arg, timeout = 5000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const priced = (page) => until(page, () => {
  const p = document.getElementById('sec-price');
  return p.hidden || (p.dataset.state && p.dataset.state !== 'pending');
}, null, 30000);
/** Wait for a smooth scroll to come to rest: five frames in a row in the same place. */
const scrollRest = (page) => page.evaluate(() => new Promise((done) => {
  let last = -1, same = 0, left = 300;
  const look = () => {
    same = scrollY === last ? same + 1 : 0;
    last = scrollY;
    if (same >= 5 || !left--) done(); else requestAnimationFrame(look);
  };
  look();
}));

/**
 * Where the three answers have come to rest: { top, on } with `on` true once
 * all of them are on the screen, which is waited for, because the page scrolls
 * to them smoothly and at its own pace.
 */
async function answersAt(page) {
  const on = await until(page, () => {
    const r = document.getElementById('sec-summary').getBoundingClientRect();
    return r.top > -8 && r.bottom <= innerHeight;      // a few pixels of a scroll that has not quite come to rest are on the screen all the same
  });
  await scrollRest(page);
  return page.evaluate((on) => { const r = document.getElementById('sec-summary').getBoundingClientRect(); return { on: on && r.top > -8 && r.bottom <= innerHeight, top: Math.round(r.top) }; }, on);
}

/** Scan a photo and read the report once its price is in; null where there was no report. */
async function report(page, file) {
  const r = await scan(page, file);
  if (r.outcome !== 'report') return null;
  await priced(page);
  return read(page);
}

/* ------------------------------------------------------------------------ */
/* Where the reader is, and Back                                              */
/* ------------------------------------------------------------------------ */

/**
 * What is on the screen: 'inspector', 'aligner', 'error', 'report', 'pile' or
 * 'scanner'; 'left' once Back has gone past the page (see mark).
 */
const place = (page) => page.evaluate(() => {
  if (history.state && history.state.before) return 'left';
  const on = (id) => document.getElementById(id).getClientRects().length > 0;
  return on('inspector') ? 'inspector' : on('sec-align') ? 'aligner' : on('sec-error') ? 'error' : on('results') ? 'report' : on('sec-bulk') ? 'pile'
    : on('capture-target') ? 'scanner' : 'nothing';
});

/**
 * Start a history of its own for what follows. An entry of ours stands for the
 * page the reader came from, so that a Back that leaves the scanner can be told
 * from one that does nothing, without loading the page again to find out.
 */
const mark = (page) => page.evaluate(() => { history.pushState({ before: true }, ''); history.pushState(null, ''); });

/** Go through the history by one step, and say where that led. */
async function step(page, by) {
  await page.evaluate((n) => new Promise((done) => {
    const late = setTimeout(done, 2000);
    addEventListener('popstate', () => { clearTimeout(late); setTimeout(done, 0); }, { once: true });
    history.go(n);
  }), by);
  return place(page);
}
/** Press Back until the scanner is left, and list what each press led to. A press that changes nothing shows as the same place twice. */
async function backOut(page) {
  const trail = [await place(page)];
  while (trail[trail.length - 1] !== 'left' && trail.length < 8) trail.push(await step(page, -1));
  return trail.join(' > ');
}
const same = (what, got, want) => s.check(what, got === want, got);

/** "Scan another card", and the step it retires with it: that lands a moment after the press. */
async function another(page) {
  if (!await isVisible(page, '#btn-reset')) return 'no button';
  await page.click('#btn-reset');
  await until(page, () => history.state === null, null, 2000);
  return place(page);
}

/* ------------------------------------------------------------------------ */
/* Working it                                                                 */
/* ------------------------------------------------------------------------ */

/** An answer held back until it is let go, which knows whether it was asked for. */
function hold() {
  const h = { asked: false };
  const gate = new Promise((r) => { h.letGo = r; });
  h.wait = () => { h.asked = true; return gate; };
  return h;
}

/** Tap a card in the list, or one looked up by name and number. */
const inList = (page, words) => page.locator('#candidates .cand').filter({ hasText: words }).first();
async function lookUp(page, query, words) {
  await openDetails(page);
  await page.fill('#search', query);
  return page.locator('#search-results .cand').filter({ hasText: words }).first();
}
/** Wait until the comparison with the official picture of the card picked last has landed. */
const compared = (page) => until(page, () => {
  const r = LAST_RESULT.report.signals.find((x) => x.id === 'reference');
  return !!r && !r.pending;
}, null, 30000);

const row = (p, name) => p.rows.find((r) => r.name === name) || { name: 'no such row', line: '', warn: '', price: '', basis: '' };
async function openRow(page, name) {
  await page.evaluate(() => { window.__prev = LAST_RESULT; });
  await page.locator('#bulk-list li').filter({ has: page.locator('.nm', { hasText: new RegExp('^' + name + '$') }) }).first().locator('button').click();
  await until(page, () => !document.getElementById('sec-error').hidden || (LAST_RESULT !== __prev && !document.getElementById('results').hidden), null, 60000);
  await priced(page);
  return read(page);
}
async function scanPile(page, files) {
  await page.setInputFiles('#file-bulk', files);
  await until(page, () => !document.getElementById('sec-bulk').hidden, null, 120000);
  return pile(page);
}

const server = await serve();
const browser = await launch();
try {
  // What the price service, the archive and the picture servers wait for before they answer. Nothing, unless a check says so.
  const slow = { price: () => null, archive: () => null, picture: () => null };
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11',
    prices: async (id) => { await slow.price(id); return priceToday(id); },
    references: async (url) => { await slow.picture(url); return null; } });
  const { page } = app;
  await app.ctx.route(/\/history\/(?:hist|cat)-\d+\.json/, async (route) => {
    await slow.archive(/((?:hist|cat)-\d+\.json)/.exec(route.request().url())[1]);
    return route.continue().catch(() => {});
  });
  await mark(page);

  const zard = await photo('base1-4'), cinder = await photo('swsh45-18'), pika = await photo('base1-58');
  const theBack = await photo('xy7-54', { source: await cardBack() }), wrongPhoto = await photo('xy7-54', { source: await cardBack({ hue: -60 }) });

  /* ---------- picking a card ------------------------------------------------- */
  s.section('a card picked');
  const first = await report(page, zard);
  s.check('a card it settles is named and priced, with its chart, and nothing has been tapped',
    !!first && first.name === 'Charizard' && first.set.includes('Base Set') && amount(first.big) > 0 && first.big === first.now && /Charizard/.test(first.chart),
    first && first.big + ' | ' + first.chart.slice(0, 50));
  await page.click('#btn-not-this');
  await scrollRest(page);
  const far = await page.evaluate(() => Math.round(document.getElementById('sec-summary').getBoundingClientRect().bottom));
  await inList(page, 'Base Set 2').click();
  await priced(page);
  await compared(page);
  const second = await read(page), at2 = await answersAt(page);
  s.check('picking one in the list answers what it is and what it is worth for that card',
    second.set.includes('Base Set 2') && second.set.includes('4/130') && /you picked/i.test(second.what) && reads(second.big, market('base4-4', 'holofoil')) &&
    second.now === second.big && second.picked.length === 1 && second.picked[0].includes('Base Set 2'), second.set + ' | ' + second.big);
  s.check('and it brings the answers back onto the screen, from below them', far < 0 && at2.on, 'they ended at ' + far + ', now at ' + at2.top);
  // The page is shorter for a moment while one card's report makes way for the next one's, and browsers cut a scroll short for that: the name of the card tapped was left up to 241
  // pixels off the screen, one time in several. Cut short here on purpose, as a browser does it: by a scroll to where it has got to.
  const cutShort = async (words, hand) => {
    await page.click('#btn-not-this');
    await scrollRest(page);
    const from = await page.evaluate(() => scrollY);
    await inList(page, words).click();
    const cut = await page.evaluate(({ from, hand }) => new Promise((done) => {
      const look = () => {
        if (from - scrollY < 300) { requestAnimationFrame(look); return; }
        if (hand) window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
        window.scrollTo({ top: scrollY, behavior: 'instant' });
        done(scrollY);
      };
      setTimeout(() => done(-1), 6000);
      look();
    }), { from, hand });
    await priced(page);
    await compared(page);
    const at = await answersAt(page);
    return { cut, on: at.on, top: at.top, set: (await read(page)).set };
  };
  const cut1 = await cutShort('Legendary Collection', false), cut2 = await cutShort('Base Set 2', true);
  s.check('also when the browser cuts that scroll short, as it does where the page gets shorter meanwhile', cut1.cut > 300 && cut1.on && cut1.set.includes('Legendary Collection'), 'cut short at ' + Math.round(cut1.cut) + ', now at ' + cut1.top);
  // A slow phone, where every one of its scrolls is cut short.
  await page.click('#btn-not-this');
  await scrollRest(page);
  await page.evaluate(() => { window.__cut = setInterval(() => window.scrollTo({ top: scrollY, behavior: 'instant' }), 90); });
  await inList(page, 'Legendary Collection').click();
  await page.waitForTimeout(2600);
  await page.evaluate(() => clearInterval(window.__cut));
  await priced(page);
  await compared(page);
  const cut3 = await answersAt(page);
  s.check('and when it is cut short every time, it is there all the same', cut3.on, 'now at ' + cut3.top);
  s.check('but not when the reader has taken over: then it is not pulled back there', cut2.cut > 300 && !cut2.on && cut2.top < -100, 'the answers are ' + -cut2.top + ' above the screen');

  await (await lookUp(page, 'blastoise 2/102', 'Base Set')).click();
  await priced(page);
  await compared(page);
  const third = await read(page), at3 = await answersAt(page);
  s.check('one looked up by name does the same, down to whether it is real: the photo is not that card',
    third.name === 'Blastoise' && reads(third.big, market('base1-2', 'holofoil')) && /Blastoise/.test(third.chart) &&
    /nothing looks wrong/i.test(first.real) && !/nothing looks wrong/i.test(third.real) && !/Charizard/.test(JSON.stringify({ ...third, list: 0 })),
    third.big + ' | ' + third.real);
  s.check('and it, too, is answered on the screen', at3.on, 'at ' + at3.top);

  /* ---------- two picks, the first one slow ---------------------------------- */
  s.section('a slow answer for a card left behind');
  // Everything about the first is held back: its price, its archive file and its official picture.
  const fileOf = (id) => priceArchive().get(id).file, late = { price: hold(), archive: hold(), picture: hold() };
  await page.evaluate(() => {
    LIVE_ANSWERS.clear(); HISTORY_CACHE.clear(); PICTURES.clear();
    window.__compared = [];
    window.__referenceSignal = referenceSignal;
    window.referenceSignal = async (readings, candidate, ctx) => { const r = await __referenceSignal(readings, candidate, ctx); __compared.push(candidate.card.id); return r; };
  });
  const picturesOf = await page.evaluate(() => officialPictures(CARDS.find((c) => c.id === 'base4-4')));
  slow.price = (id) => (id === 'base4-4' ? late.price.wait() : null);
  slow.archive = (file) => (file === fileOf('base4-4') ? late.archive.wait() : null);
  slow.picture = (url) => (picturesOf.includes(url) ? late.picture.wait() : null);
  await inList(page, 'Base Set 2').click();
  const between = await read(page);
  await (await lookUp(page, 'blastoise 2/102', 'Base Set')).click();
  await priced(page);
  await compared(page);
  const before = await read(page);
  s.check('until its own price is in, a card just picked shows none of the last one\'s', between.set.includes('Base Set 2') && !/\$/.test(between.worth) && between.now === '' && between.state === 'pending',
    between.worth);
  const letGo = async () => {
    for (const h of Object.values(late)) h.letGo();
    const all = await until(page, () => __compared.includes('base4-4'), null, 20000);
    await page.evaluate(async (file) => { await Promise.all([(LIVE_ANSWERS.get('base4-4') || {}).answer, HISTORY_CACHE.get(file)]); await new Promise((r) => setTimeout(r, 0)); }, fileOf('base4-4'));
    return all;
  };
  const landed = await letGo(), after = await read(page);
  s.check('its price, its chart and its comparison all come, and none of them lands on the card picked after it',
    fileOf('base4-4') !== fileOf('base1-2') && late.price.asked && late.archive.asked && late.picture.asked && landed &&
    before.name === 'Blastoise' && before.state === 'live' && JSON.stringify(after) === JSON.stringify(before), 'asked ' + Object.keys(late).filter((k) => late[k].asked) + '; ' + after.name + ' ' + after.now);

  // The same again, and this time what is left behind is a whole report.
  Object.assign(late, { price: hold(), archive: hold(), picture: hold() });
  await page.evaluate(() => { LIVE_ANSWERS.clear(); HISTORY_CACHE.clear(); PICTURES.clear(); __compared.length = 0; });
  await inList(page, 'Base Set 2').click();
  // And the photo of a back, still being read when the next card is scanned.
  await page.evaluate(() => {
    window.__checkBack = checkBack;
    window.checkBack = () => new Promise((r) => { window.__backIs = r; });
  });
  await page.setInputFiles('#file-back', theBack);
  const reading = await until(page, () => !!window.__backIs, null, 20000);
  const next = await report(page, cinder);
  await compared(page);
  const settled = await read(page);
  const landed2 = await letGo();
  await page.evaluate(async () => { window.checkBack = __checkBack; __backIs({ state: 'differs', say: 'The back of the card before.' }); await new Promise((r) => setTimeout(r, 0)); });
  s.check('nor on the next card scanned, and nor does a back photographed for the last one',
    reading && landed2 && !!next && settled.name === 'Cinderace V' && settled.back === null && JSON.stringify(await read(page)) === JSON.stringify(settled), settled.name + ' ' + settled.now);
  Object.assign(slow, { price: () => null, archive: () => null, picture: () => null });
  await page.evaluate(() => { window.referenceSignal = __referenceSignal; });

  /* ---------- Back, Forward and the next card --------------------------------- */
  s.section('Back, Forward and the next card');
  same('however many cards have been scanned, one Back is the scanner and the next leaves it', await backOut(page), 'report > scanner > left');
  const kept = [await step(page, 1), await step(page, 1)].join(' > ');
  s.check('and Forward brings the last report back, whole', kept === 'scanner > report' && JSON.stringify(await read(page)) === JSON.stringify(settled), kept);
  // A swipe from the edge is Back, and many a one is not meant.
  await scrollRest(page);
  const placeWas = await page.evaluate(() => { window.scrollTo({ top: document.getElementById('sec-price').getBoundingClientRect().top + scrollY - 60, behavior: 'instant' }); return new Promise((ok) => setTimeout(() => ok(scrollY), 300)); });
  await step(page, -1);
  await step(page, 1);
  await page.waitForTimeout(2000);
  const placeNow = await page.evaluate(() => scrollY);
  s.check('and the reader where they were in it', placeWas > 500 && Math.abs(placeNow - placeWas) < 3, 'at ' + placeWas + ', then ' + placeNow);

  s.check('a report has a button for the next card', await isVisible(page, '#btn-reset'), await textOf(page, '#btn-reset'));
  const cleared = await another(page), ways = [await isVisible(page, '#btn-library'), await isVisible(page, '#btn-bulk')];
  s.check('which clears the report and brings back every way to take one', cleared === 'scanner' && ways.every(Boolean), cleared + ' ' + ways);
  same('and leaves no step behind for Back to spend', await backOut(page), 'scanner > left');

  await mark(page);
  await report(page, cinder);
  await page.click('#btn-inspect-official');
  same('Back from the enlarged card is the report, then the scanner', await backOut(page), 'inspector > report > scanner > left');
  const forward = [await step(page, 1), await step(page, 1), await step(page, 1)].join(' > ');
  const view = await page.evaluate(() => document.getElementById('btn-view-official').getAttribute('aria-pressed'));
  s.check('and Forward opens each of them again, on the picture that was open', forward === 'scanner > report > inspector' && view === 'true', forward + ', official: ' + view);
  await page.keyboard.press('Escape');
  await until(page, () => navView() === 'report', null, 2000);
  await page.click('#btn-inspect');
  await page.click('#btn-inspect-close');
  await until(page, () => navView() === 'report', null, 2000);
  same('enlarged, closed twice over and on to the next card, there is still nothing for Back to do but leave', await another(page) + ' > ' + (await backOut(page)), 'scanner > scanner > left');

  /* ---------- a card it does not know ------------------------------------------ */
  s.section('a card that is not in the build');
  await mark(page);
  const gone = await setAside(page, ['sm12-241']);
  const stranger = await report(page, await photo('sm12-241', { source: (await wornCard('sm12-241')).path }));
  const under = await page.evaluate(() => document.getElementById('sec-summary').nextElementSibling.id === 'sec-identify' && !document.getElementById('candidates').closest('details'));
  s.check('it is not named and not priced, and the nearest are listed under the answers, none of them said to be likely',
    gone > 0 && !!stranger && stranger.name === 'Not settled' && stranger.state === 'hidden' && !/\$/.test(stranger.worth) && stranger.list.length > 1 && under &&
    !/%|sure/.test(await textOf(page, '#candidates') + await textOf(page, '#id-scale')), stranger && stranger.name + ' | ' + stranger.list.length + ' listed');
  await answersAt(page);
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.evaluate(() => document.querySelector('#candidates .cand:last-child').click());
  await priced(page);
  const one = await read(page), atOne = await answersAt(page);
  s.check('picking one of them from the foot of the page names it, looks its price up, and shows both on the screen',
    !!stranger && one.name !== 'Not settled' && stranger.list[stranger.list.length - 1].startsWith(one.name + ' · ') && one.state !== 'hidden' && one.state !== 'pending' && atOne.on,
    one.name + ' ' + (one.big || one.worth) + ', at ' + atOne.top);
  const offered = await isVisible(page, '#btn-reframe');
  if (offered) await page.click('#btn-reframe');
  same('Back from the frame reopened on it is the scanner, not a press that does nothing', await backOut(page), 'aligner > scanner > left');
  await step(page, 1);

  /* ---------- a pile ------------------------------------------------------------ */
  s.section('a pile');
  await mark(page);
  const half = await photo('swsh45-18', { source: await covered('swsh45-18', 'strip') });
  const p0 = await scanPile(page, [zard, half, pika, wrongPhoto, notAPhoto()]);
  const total = (p) => p.rows.reduce((sum, r) => sum + (r.price ? amount(r.price) : 0), 0), order = (p) => p.rows.map((r) => r.name).join(', ');
  const back = async () => { await page.click('#btn-pile'); await until(page, () => !document.getElementById('sec-bulk').hidden); return pile(page); };

  // Its printing and its condition.
  await openRow(page, 'Charizard');
  await page.locator('#price-printings .chip', { hasText: 'Unlimited' }).click();
  await page.locator('#price-conditions .chip', { hasText: 'Damaged' }).click();
  const chosen = await read(page), p1 = await back(), mine = row(p1, 'Charizard');
  s.check('the printing and the condition chosen on a card\'s report are the ones its row has after it',
    row(p0, 'Charizard').price !== chosen.now && amount(chosen.now) > 0 && mine.price === chosen.now && /Damaged/.test(mine.basis) && /Unlimited/i.test(mine.basis),
    row(p0, 'Charizard').price + ' before; now ' + mine.price + ', ' + mine.basis);
  await openRow(page, 'Charizard');
  const p2 = await back();
  s.check('looked at again and left as it was, it keeps what was chosen for it', row(p2, 'Charizard').price === mine.price && row(p2, 'Charizard').basis === mine.basis,
    mine.price + ' ' + mine.basis + ' became ' + row(p2, 'Charizard').price + ' ' + row(p2, 'Charizard').basis);

  // Another printing takes one card past the other.
  await openRow(page, 'Pikachu');
  await page.locator('#price-printings .chip', { hasText: '1st Edition, red cheeks' }).click();
  const dearer = await read(page), over = await back();
  s.check('and the pile is put in order and added up again by them', order(p0).startsWith('Charizard, Pikachu') && order(p1).startsWith('Charizard, Pikachu') &&
    order(over).startsWith('Pikachu, Charizard') && row(over, 'Pikachu').price === dearer.now && [p1, over].every((p) => Math.abs(amount(p.foot) - total(p)) < 1) &&
    amount(p1.foot) < amount(p0.foot) && amount(over.foot) > amount(p1.foot), order(over) + ' | ' + over.foot.slice(0, 30));

  // Which card it is.
  const unsure = await openRow(page, 'Cinderace V');
  await inList(page, 'Rebel Clash').click();
  await priced(page);
  const settledOn = await read(page), p3 = await back(), told = row(p3, 'Cinderace V');
  s.check('a card whose printing was uncertain is, once picked on its report, that card in the pile, at its price and uncertain no more',
    /uncertain/i.test(row(p0, 'Cinderace V').warn) && /more than once/.test(p0.intro) && unsure.set.includes('Shining Fates') && settledOn.set.includes('Rebel Clash') &&
    told.line.includes('Rebel Clash') && told.price === settledOn.now && told.warn === '' && !/more than once/.test(p3.intro),
    row(p0, 'Cinderace V').line + ' (' + row(p0, 'Cinderace V').warn + ') became ' + told.line + ' ' + told.price + ' (' + told.warn + ')');

  // A back is a photo like any other here, and says nothing of the row opened next.
  const lone = await openRow(page, 'The back of a card');
  await back();
  const pikachu = await openRow(page, 'Pikachu');
  s.check('a back opened in the pile is not held against whichever card is opened after it',
    lone.name === 'The back of a card' && lone.back !== null && lone.back.state === 'warn' && pikachu.name === 'Pikachu' && pikachu.back === null, pikachu.back ? pikachu.back.says : 'nothing said');

  // Back and Forward through all of it.
  await page.click('#btn-inspect');
  same('Back goes up one floor at a time: the enlarged card, its report, the pile, the scanner', await backOut(page), 'inspector > report > pile > scanner > left');
  const down = [];
  for (let i = 0; i < 3; i++) down.push(await step(page, 1));
  await priced(page);
  s.check('and Forward goes down again, to the same report', down.join(' > ') === 'scanner > pile > report' && (await read(page)).name === 'Pikachu', down.join(' > '));
  const way = await isVisible(page, '#btn-pile');
  await page.locator('#price-conditions .chip', { hasText: 'Heavily Played' }).click();
  const worn = await read(page), up = await step(page, -1), p4 = await pile(page);
  s.check('which is still a card of the pile: the button back is there, and what is chosen on it is taken over',
    way && up === 'pile' && row(p4, 'Pikachu').price === worn.now && /Heavily/.test(row(p4, 'Pikachu').basis), 'button: ' + way + '; ' + worn.now + ' chosen, the row says ' + row(p4, 'Pikachu').price);

  // The next card, from the pile and from a report on top of it.
  same('"Scan another card" from the pile leaves no step behind', await another(page) + ' > ' + (await backOut(page)), 'scanner > scanner > left');
  for (let i = 0; i < 2; i++) await step(page, 1);
  await openRow(page, 'Cinderace V');
  same('nor does it from a report opened from the pile, which leaves two', await another(page) + ' > ' + (await backOut(page)), 'scanner > scanner > left');
  for (let i = 0; i < 2; i++) await step(page, 1);
  await openRow(page, 'Not identified');
  same('Back from a photo of the pile that cannot be read is the pile, as it is from one that can', await backOut(page), 'error > pile > scanner > left');

  /* ---------- the back first ------------------------------------------------------ */
  s.section('the back first');
  await mark(page);
  const shown = await report(page, theBack);
  s.check('a back scanned first is said to be one, and what comes next is its front',
    !!shown && shown.name === 'The back of a card' && /front/i.test(shown.next) && shown.state === 'hidden' && !/\$/.test(shown.worth), shown && shown.next);
  await another(page);
  const failed = await scan(page, notAPhoto());
  const at = await place(page), quiet = !await isVisible(page, '#sec-progress');
  s.check('a file that is no photo says so, with nothing still turning and no report under it', failed.outcome === 'error' && failed.error.length > 10 && at === 'error' && quiet && !await isVisible(page, '#results'), failed.error);
  const dot = await scan(page, onePixel());
  s.check('nor does a picture of a single pixel, which has nowhere to look for a card, keep it turning', dot.outcome === 'error' && /1 by 1 pixels/.test(dot.error) && !await isVisible(page, '#sec-progress'), dot.outcome + ': ' + dot.error);
  await page.evaluate(() => { window.__byCard = frameByCard; frameByCard = async () => { throw new Error('no such luck'); }; });
  const bare = await scan(page, await bareTable('dark'), { frame: 'stop' });
  s.check('and when looking for the frame fails, the reader is given it to set', bare.outcome === 'aligner' && !await isVisible(page, '#sec-progress'), bare.outcome);
  await page.evaluate(() => { frameByCard = window.__byCard; closeAligner(); });
  const front = await report(page, pika);
  s.check('and the scan after it is a report like any other', !!front && front.name === 'Pikachu' && await place(page) === 'report', front && front.name);
  s.check('the back is carried over to the card scanned next, and said to be from the photo before',
    !!front && !!front.back && front.back.state === 'good' && /photo before/i.test(front.back.says), front && front.back && front.back.says);
  const later = await report(page, cinder);
  s.check('and no further', !!later && later.name === 'Cinderace V' && later.back === null, later && later.back && later.back.says);
  const doubted = await report(page, wrongPhoto);
  s.check('a back scanned after its front goes with it, and one in the wrong colours is the doubt it is, up to the answer at the top',
    !!doubted && doubted.name === 'Cinderace V' && !!doubted.back && doubted.back.state === 'warn' && /look closer/i.test(doubted.real) && /nothing looks wrong/i.test(later.real), doubted && doubted.real);
  s.check('with the price where it was, and said to be a genuine one\'s', !!doubted && doubted.worth.replace('That is what a genuine one sells for. ', '') === later.worth && doubted.worth !== later.worth && doubted.state === later.state, doubted && doubted.worth.slice(0, 90));
  // A back that looks wrong is worth a second photo, and that is what the next one is taken for.
  const better = await report(page, theBack);
  s.check('the next one scanned is another photo of that back, and one that matches ends the doubt', !!better && better.name === 'Cinderace V' && !!better.back && better.back.state === 'good' &&
    /nothing looks wrong/i.test(better.real), better && better.name + ' | ' + better.real);
  const alone = await report(page, theBack);
  s.check('and the one after it is another card\'s, for that one has its back', !!alone && alone.name === 'The back of a card', alone && alone.name);
  await page.evaluate(() => { BACK_BEFORE.at -= 6 * 60 * 1000; });
  const cold = await report(page, pika);
  s.check('one scanned six minutes ago is somebody else\'s', !!cold && cold.name === 'Pikachu' && cold.back === null, cold && cold.back && cold.back.says);
  same('and however it went, there is one step to take back', await backOut(page), 'report > scanner > left');

  /* ---------- one photo through the pile button ------------------------------------- */
  s.section('one photo through the pile button');
  await mark(page);
  await report(page, zard);
  await another(page);
  await page.evaluate(() => { window.__prev = LAST_RESULT; });
  await page.setInputFiles('#file-bulk', await photo('base1-58', { width: 3024, height: 4032 }));
  await until(page, () => LAST_RESULT !== __prev && !document.getElementById('results').hidden, null, 60000);
  await priced(page);
  const single = await read(page), frame = await page.evaluate(() => ({ tall: ALIGN.source.height > ALIGN.source.width, pile: !document.getElementById('sec-bulk').hidden || !document.getElementById('btn-pile').hidden }));
  s.check('it is a report of the photo picked, not a pile of one, and not of the photo before', single.name === 'Pikachu' && !frame.pile, single.name);
  s.check('and the frame that can be adjusted is on that photo', frame.tall, frame.tall ? 'the upright one' : 'the one before');
  same('with one step for Back', await backOut(page), 'report > scanner > left');

  /* ---------- Forward while a pile is being read ------------------------------------- */
  s.section('Forward while a pile is being read');
  await mark(page);
  await report(page, zard);
  await step(page, -1);
  await page.setInputFiles('#file-bulk', [pika, cinder]);
  await until(page, () => !document.getElementById('sec-progress').hidden, null, 10000);
  const brought = await step(page, 1);
  await until(page, () => !document.getElementById('sec-bulk').hidden, null, 120000);
  const both = [await isVisible(page, '#sec-bulk'), await isVisible(page, '#results')], tapped = await openRow(page, 'Pikachu');
  s.check('brings the last report back, and the pile takes its place when it has been read: not both on one page', brought === 'report' && both[0] && !both[1], brought + ', then ' + (both[0] ? 'the pile' : 'no pile') + (both[1] ? ' over the report' : ''));
  s.check('and its cards open as they should, with a way back to it', tapped.name === 'Pikachu' && await isVisible(page, '#btn-pile'), tapped.name);
  same('with one step for the pile and one for its card', await backOut(page), 'report > pile > scanner > left');

  /* ---------- a detector failure is not a hang --------------------------------------- */
  s.section('a detector failure');
  await mark(page);
  // A top-level function declaration is a property of the global object, so
  // replacing it on window replaces what the page calls.
  await page.evaluate(() => {
    window.__realDetect = detectCard; window.__throws = 0;
    window.detectCard = () => { window.__throws++; throw new Error('forced'); };
  });
  const forced = await scan(page, await photo('base1-2'), { frame: 'stop', timeout: 30000 }).catch(() => ({ outcome: 'nothing' }));
  const threw = await page.evaluate(() => { window.detectCard = window.__realDetect; return window.__throws; });
  s.check('if detection throws, the page comes to a report, the frame or an error instead of hanging', threw > 0 && forced.outcome !== 'nothing' && !await isVisible(page, '#sec-progress'),
    'it threw ' + threw + ' time(s), and the page came to: ' + forced.outcome);

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
