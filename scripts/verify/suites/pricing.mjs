/**
 * What a card is worth, as the page says it: the figure, the printing it is
 * for, the day it is from, the estimates for worn copies, and the chart.
 *
 * Prices come from two places. Today's are asked of the card database, here a
 * copy frozen in scripts/verify/live and handed out by the harness; the archive
 * beside the page (docs/history) draws the chart, and stands in when the
 * database does not answer. Almost every fault this suite exists for was a
 * true number under the wrong words:
 *
 *  - one printing quoted beside another's sales: Hitmonlee (151, priced as its
 *    Normal printing) beside the Reverse Holofoil's, Gust of Wind (Shadowless)
 *    beside the 1st Edition's;
 *  - Jungle Jigglypuff quoted at its 1st Edition price, when most copies have
 *    no stamp and sell for a tenth of it;
 *  - the Legendary Collection Charizard headlined at $22,000 on the strength of
 *    two listings;
 *  - one odd sale taken for the price: a Charizard that went from $299.95 to
 *    $0.53 overnight;
 *  - prices months old, with nothing saying so.
 *
 * So the figures expected here are never read back from the page. They are
 * worked out from the archive's own files and from the frozen records, and the
 * page is read the way its reader does: cards are looked up in its search box
 * and tapped, and what comes back is the panel, its choices, the chart and the
 * sentence at the top.
 *
 * The frozen records are handed out dated the day after the archive ends, so
 * that "today" stays later than the archive however often that is refreshed.
 * Where a check needs a price that did something in particular — jumped, stood
 * still, held a new level — it is given one, rather than a card that happened
 * to do it the week the check was written.
 */
import { launch, liveRecord, openApp, openDetails, scan, serve, suite } from '../lib.mjs';
import { archiveEnds, dayAfter, photo, priceArchive, priceToday, readings, usual } from '../fixtures.mjs';

const s = suite('pricing');

/* ------------------------------------------------------------------------ */
/* What the files say, worked out here and not by the page                    */
/* ------------------------------------------------------------------------ */

const ARCHIVE = priceArchive();
const LAST_DAY = archiveEnds(), TODAY = dayAfter(LAST_DAY);
const last = (list) => list[list.length - 1];
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A day as the page writes it: 22 Dec 2026. */
const said = (iso) => Number(iso.slice(8, 10)) + ' ' + MONTHS[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
const DATED = /\b\d{1,2} [A-Z][a-z]{2} \d{4}\b/;
/** The page owning up that something could not be had, rather than calling it missing. */
const UNREACHED = /could not|couldn't|cannot|can't|unreachable|did not answer|no answer/i;

/** What TCGplayer's figure for a printing was when the record was frozen. */
const market = (id, key) => liveRecord(id).pricing.tcgplayer[key].marketPrice;
/** What a printing has been selling for, with today's figure on the end of its readings. */
const withToday = (id, printing, amount) => usual([...readings(id, printing), { date: TODAY, amount }]);

/** The first amount in a text, as a number: "$1,020", "≈ $640", "€6.92", "$10K". */
function amount(text) {
  const m = /[$€]([\d,]+(?:\.\d+)?)([KM]?)/.exec(text || '');
  return m ? Number(m[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6 }[m[2]] || 1) : NaN;
}
/**
 * Is the figure in this text that amount, as the page rounds it: whole dollars
 * from $100, cents below, and more roughly where it says itself that it is rough?
 */
const reads = (text, want) => Math.abs(amount(text) - want) <= (/≈/.test(text) ? want * 0.03 : want >= 100 ? 0.5 : 0.005) + 1e-6;

/** An archive file's answer with one printing's readings changed: `change` is given them as [{ date, amount }]. */
function rewritten(id, printing, change) {
  const { file, dates, printings } = ARCHIVE.get(id), cards = {};
  if (!file.startsWith('hist-')) throw new Error('only the files that hold a day beside each price can be rewritten here');
  for (const [other, c] of ARCHIVE) if (c.file === file) cards[other] = c.printings;
  cards[id] = { ...printings, [printing]: change(readings(id, printing)).map((p) => [dates.indexOf(p.date), Math.round(p.amount * 100), null, null]) };
  return { file, answer: { status: 200, contentType: 'application/json', body: JSON.stringify({ dates, cards }) } };
}

/* ------------------------------------------------------------------------ */
/* Reading and working the page                                               */
/* ------------------------------------------------------------------------ */

const server = await serve();
const browser = await launch();

try {
  // What the two sources answer. A check that needs something else swaps these.
  const AS_FROZEN = (id) => priceToday(id), DOWN = () => ({ status: 503, body: { title: 'down for this check' } });
  let live = AS_FROZEN;
  let archive = () => null;
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11', prices: (id) => live(id) });
  const { page } = app;
  await app.ctx.route(/\/history\/(?:hist|cat)-\d+\.json/, async (route) => {
    const other = await archive(/((?:hist|cat)-\d+\.json)/.exec(route.request().url())[1]);
    return (other ? route.fulfill(other) : route.continue()).catch(() => {});
  });

  const everyPanel = [];
  /** The panel and the sentence at the top, as they stand. */
  const panel = async () => {
    const p = await page.evaluate(() => {
      const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
      const el = (id) => document.getElementById(id), all = (q) => [...document.querySelectorAll(q)];
      const sec = el('sec-price'), figures = !sec.hidden && !el('price-body').hidden;
      const chips = (id) => (!figures || el(id).hidden ? [] : [...el(id).children].map((b) => ({
        name: t(b.querySelector('span')), price: t(b.querySelector('small')), on: b.getAttribute('aria-pressed') === 'true' })));
      return {
        state: sec.hidden ? 'hidden' : sec.dataset.state,
        now: figures ? t(el('price-now')) : '', what: figures ? t(el('price-what')) : '', move: figures ? t(el('price-move')) : '',
        note: figures ? t(el('price-note')) : '', looks: figures ? t(el('price-looks')) : '', empty: figures ? '' : t(el('price-empty')),
        printings: chips('price-printings'), conditions: chips('price-conditions'),
        facts: figures ? all('#price-facts li').map((li) => ({ label: t(li.querySelector('span')), value: t(li.querySelector('b')) })) : [],
        link: figures ? (document.querySelector('#price-foot a') || { href: '' }).href : '',
        name: t(el('sum-name')), set: t(el('sum-set')), worth: t(el('sum-worth')), top: t(document.querySelector('#sum-worth .big')),
      };
    });
    everyPanel.push(p);
    return p;
  };
  const priced = () => page.waitForFunction(() => {
    const sec = document.getElementById('sec-price');
    return !sec.hidden && sec.dataset.state !== 'pending';
  }, null, { timeout: 20000 });

  /**
   * Look a card up the way a reader does — type it, tap the row — and read the
   * panel once the last figure that is coming is in. The state goes to
   * 'pending' within the tap itself, so there is no older one to be fooled by;
   * the rows of the search before stay up until this one is run, and those are
   * marked, so that none of them is tapped. A row that never comes leaves the
   * card before on the panel, for the check to fail on.
   */
  async function pick(query, row, { wait = true } = {}) {
    await openDetails(page);
    // The shape chosen for the card in a photo stays with it (pairing.mjs). The cards priced here share one photo and are to be taken for as many cards.
    await page.evaluate(() => { WORTH.photo = null; for (const el of document.querySelectorAll('#search-results > *')) el.dataset.before = ''; });
    await page.fill('#search', query);
    const hit = page.locator('#search-results .cand:not([data-before])').filter({ hasText: row }).first();
    if (await hit.waitFor({ timeout: 5000 }).then(() => true, () => false)) await hit.evaluate((b) => b.click());
    if (wait) await priced();
    return panel();
  }
  const charizard = (opts) => pick('charizard 4/102', 'Base Set', opts);
  /** Tap one of the choices on the panel, by its name; one that is not offered leaves the panel as it was. */
  async function choose(group, name) {
    const it = page.locator('#' + group + ' .chip').filter({ has: page.getByText(name, { exact: true }) });
    if (await it.count()) await it.first().evaluate((b) => b.click());
    return panel();
  }
  /** The next visit: nothing either source has answered so far is remembered. `prices` is what they answer then. */
  async function nextVisit(prices) {
    if (prices) live = prices;
    await page.evaluate(() => { LIVE_ANSWERS.clear(); HISTORY_CACHE.clear(); });
  }
  /** An answer held back until it is let go; `asked` once the page has asked for it. */
  function hold() {
    const h = { asked: false };
    h.until = new Promise((r) => { h.letGo = r; });
    h.wait = () => { h.asked = true; return h.until; };
    h.isAsked = async () => { for (let i = 0; i < 250 && !h.asked; i++) await new Promise((r) => setTimeout(r, 20)); return h.asked; };
    return h;
  }
  const on = (chips) => (chips.find((c) => c.on) || {}).name;
  const names = (chips) => chips.map((c) => c.name + ' ' + c.price).join(' / ');
  const chip = (chips, name) => (chips.find((c) => c.name === name) || { price: '' }).price;

  // A report to hang the prices on. Of none of the cards priced below, so that
  // what is shown first for one of them is never what this photo showed.
  await scan(page, await photo('swsh45-18'));
  await priced();

  const zard = readings('base1-4', 'Holofoil'), LAST = usual(zard);
  /** A figure for today unlike any in the archive, and near enough to them to be believed. */
  const FRESH = Math.round(LAST * 1.2) + 0.56;

  /* ---------- today's price, and the archive behind it ---------------------- */
  s.section('today\'s price, and the archive that stands in for it');
  await nextVisit((id) => priceToday(id, { holofoil: FRESH }));
  let p = await charizard();
  s.check('today\'s price is the one given, not the archive\'s last', p.state === 'live' && reads(p.now, FRESH) && reads(p.top, FRESH),
    p.now + ', ' + p.top + ' at the top; today $' + FRESH + ', the archive $' + LAST);
  s.check('and it is dated today', p.note.includes(said(TODAY)), p.note.slice(0, 90));
  await nextVisit((id) => priceToday(id, { holofoil: FRESH }, LAST_DAY));
  p = await charizard();
  const sameDay = await page.evaluate(() => [...document.querySelectorAll('#history-panel table.readings tr')].slice(0, 2).map((tr) => tr.textContent));
  s.check('where the archive has a figure for the same day, today\'s takes its place rather than standing beside it',
    reads(p.now, FRESH) && sameDay[0].startsWith(said(LAST_DAY)) && reads(sameDay[0], FRESH) && !sameDay[1].startsWith(said(LAST_DAY)), sameDay.join(', '));

  await nextVisit(DOWN);
  p = await charizard();
  s.check('with the price service down, the archive\'s last figure stands in',
    p.state === 'archive' && reads(p.now, LAST) && reads(p.top, LAST), p.now + ', the archive $' + LAST);
  s.check('and the page says so, with the day it is from, on the panel and at the top',
    /archive/i.test(p.note) && UNREACHED.test(p.note) && p.note.includes(said(last(zard).date)) && p.worth.includes(said(last(zard).date)),
    p.note.slice(0, 110) + ' | ' + p.worth.slice(-24));
  live = (id) => priceToday(id, { holofoil: FRESH });
  p = await charizard();
  s.check('a failure is not remembered: the next look asks again, and gets today\'s',
    p.state === 'live' && reads(p.now, FRESH) && !DATED.test(p.worth), p.state + ' ' + p.now);

  // The service takes its time. The archive's figure is there meanwhile, and
  // whatever the reader settles meanwhile is theirs to keep.
  const late = hold();
  await nextVisit((id) => late.wait().then(() => priceToday(id, { holofoil: FRESH })));
  await charizard({ wait: false });
  await page.waitForFunction(() => !document.getElementById('price-body').hidden);
  p = await panel();
  s.check('while today\'s is on its way the archive\'s is on screen, and said to be that',
    p.state === 'pending' && reads(p.now, LAST) && /archive/i.test(p.note) && !UNREACHED.test(p.note), p.state + ' ' + p.now + ' | ' + p.note.slice(0, 110));
  await choose('price-printings', 'Shadowless');
  await choose('price-conditions', 'Moderately Played');
  late.letGo();
  await priced();
  p = await panel();
  s.check('and a printing and a shape picked in that time are still picked when it lands',
    on(p.printings) === 'Shadowless' && on(p.conditions) === 'Moderately Played' && reads(chip(p.printings, 'Unlimited'), FRESH),
    p.what + ' | ' + names(p.printings));

  // The database can fall behind. Its price is then the older of the two, and
  // the archive's day is not its day.
  const STALE = Math.round(LAST * 0.7), OLD = dayAfter(LAST_DAY, -80);
  await nextVisit((id) => priceToday(id, { holofoil: STALE }, OLD));
  p = await charizard();
  s.check('a price from the service older than the archive\'s last is not given a later day than its own',
    reads(p.now, LAST) ? p.note.includes(said(last(zard).date)) : reads(p.now, STALE) && p.note.includes(said(OLD)) && !p.note.includes(said(LAST_DAY)),
    'the service: $' + STALE + ' on ' + said(OLD) + ', the archive: $' + LAST + ' on ' + said(last(zard).date) + ' | the page: ' + p.now + ', ' + p.note.slice(0, 80));

  // Neither to be had: a fault of the line, from which nothing is known about the card.
  archive = () => ({ status: 503, body: '' });
  await nextVisit(DOWN);
  p = await pick('pikachu 241/236', 'Cosmic Eclipse');
  s.check('with neither to be had, it says that, and not that the card has no price or hardly ever sells',
    p.now === '' && UNREACHED.test(p.empty) && UNREACHED.test(p.worth) && !/hardly ever sells/i.test(p.empty), p.empty + ' | ' + p.worth);
  p = await pick('charizard legendary collection', 'Legendary Collection');
  s.check('where there is a record of what sellers asked, that stands in, dated and said to be that',
    p.state === 'asking' && /ask/i.test(p.note) && DATED.test(p.note) && DATED.test(p.worth), p.now + ' | ' + p.note.slice(0, 90));
  s.check('and two listings at $22,000 are not a price', amount(p.now) < 5000 && amount(p.top) < 5000 && !/22,000/.test(p.note + p.worth), p.now);
  const asking = await page.evaluate(() => {
    const fold = document.getElementById('price-asked'), sellers = CARDS.find((c) => c.id === 'base6-3').conditions;
    return { hidden: fold.hidden, open: fold.open, when: fold.querySelector('summary').textContent, listings: sellers.rows.map((r) => r.listingCount),
      rows: [...fold.querySelectorAll('tbody tr')].map((tr) => ({ words: [...tr.cells].map((td) => td.textContent), few: !!tr.querySelector('.thin') })) };
  });
  s.check('what they asked, shape by shape, is folded away under it: dated, with how few listings each figure rests on',
    !asking.hidden && !asking.open && DATED.test(asking.when) && asking.rows.length === asking.listings.length && /22,000/.test(asking.rows[0].words[2]) &&
      asking.rows.every((r, i) => r.words[3] === String(asking.listings[i]) && r.few === asking.listings[i] < 5),
      asking.when + ': ' + asking.rows.map((r) => r.words.join(' ') + (r.few ? ' (few)' : '')).join(', '));
  p = await pick('jigglypuff jungle', 'Jungle');
  s.check('where the only price to be had is the 1st Edition\'s, the top says that it is',
    amount(p.now) > 0 && p.top === p.now && /1st Edition/.test(p.what) && /1st Edition/.test(p.worth),
    'the panel: ' + p.now + ' ' + p.what + ' | the top: ' + p.worth);

  archive = () => null;
  const jungle = ARCHIVE.get('base2-54').file, asked = () => server.requests.filter((r) => r.endsWith('/' + jungle)).length, before = asked();
  p = await pick('jigglypuff jungle', 'Jungle');
  s.check('an archive file that failed is asked for again on the next look, and its prices are there',
    asked() === before + 1 && p.state === 'archive' && reads(p.now, usual(readings('base2-54', 'Unlimited'))),
    jungle + ' asked for again, ' + p.state + ' ' + p.now);
  s.check('Jungle Jigglypuff is priced as the copy with no stamp, the stamped one\'s price beside it',
    on(p.printings) === 'Unlimited' && reads(chip(p.printings, '1st Edition'), usual(readings('base2-54', '1st Edition'))), names(p.printings));

  /* ---------- which printing ------------------------------------------------ */
  s.section('every printing, each at its own price');
  const plain = withToday('base1-4', 'Holofoil', market('base1-4', 'holofoil')), stamped = usual(readings('tcg-106999', '1st Edition Holofoil'));
  const shadowless = usual(readings('tcg-106999', 'Unlimited Holofoil'));
  await nextVisit(AS_FROZEN);
  p = await charizard();
  s.check('the Base Set Charizard is offered as all three of its printings, the common one first',
    p.printings.map((c) => c.name).join() === 'Unlimited,Shadowless,1st Edition', names(p.printings));
  s.check('each at its own figure',
    reads(chip(p.printings, 'Unlimited'), plain) && reads(chip(p.printings, 'Shadowless'), shadowless) && reads(chip(p.printings, '1st Edition'), stamped),
    names(p.printings) + ' | from the files: $' + [plain, shadowless, stamped].join(' / $'));
  s.check('the common one is shown until the reader says otherwise', on(p.printings) === 'Unlimited' && reads(p.now, plain), p.what + ' ' + p.now);
  s.check('and what the 1st Edition stamp would make of it is said at the top, at that printing\'s own figure',
    reads((/1st Edition stamp[^$]*(\$[\d,.]*\d)/.exec(p.worth) || [])[1], stamped), p.worth.slice(-62));
  const products = [p.link];
  p = await choose('price-printings', '1st Edition');
  s.check('a printing tapped on the panel is the one priced, there and at the top',
    reads(p.now, stamped) && p.top === p.now && /1st Edition/.test(p.what) && /1st Edition/.test(p.worth), p.now + ' ' + p.what + ' | ' + p.worth.slice(0, 40));
  products.push(p.link);
  s.check('and the way to its listings goes to that printing\'s, not the other\'s',
    products[0].endsWith('/' + liveRecord('base1-4').pricing.tcgplayer.holofoil.productId) && products[1].endsWith('/106999'), products.join(' and '));

  p = await pick('ampharos 1/111', 'Neo Genesis');
  s.check('with both prices in from today, the unstamped copy is still the one shown first', on(p.printings) === 'Unlimited' && p.printings.length === 2 &&
    reads(p.now, withToday('neo1-1', 'Unlimited Holofoil', market('neo1-1', 'unlimited-holofoil'))) &&
    reads(chip(p.printings, '1st Edition'), withToday('neo1-1', '1st Edition Holofoil', market('neo1-1', '1st-edition-holofoil'))), names(p.printings));
  // The same question put to every card there is with a stamped printing.
  const stampable = [...ARCHIVE].filter(([, c]) => Object.keys(c.printings).some((n) => /^1st Edition/.test(n))).map(([id]) => id);
  const opened = await page.evaluate(async (ids) => {
    const wrong = [], always = [];
    let seen = 0;
    for (const id of ids) {
      const record = CARDS.find((c) => c.id === id);
      if (!record) continue;
      const versions = versionsOf(record), card = versions[0];
      const offers = buildOffers(card, versions, await Promise.all(versions.map(archivedPrices)), null);
      if (offers.length < 2) continue;
      if (offers.every((o) => /^1st Edition/.test(o.printing))) { always.push(id); continue; }
      seen++;
      if (/^1st Edition/.test(offers[firstOffer(offers, card)].printing)) wrong.push(id + ' ' + card.name);
    }
    return { seen, wrong, always };
  }, stampable);
  s.check('no card in the build opens on its 1st Edition price', opened.seen > 700 && opened.wrong.length === 0,
    opened.seen + ' cards with both' + (opened.wrong.length ? ', wrong on ' + opened.wrong.slice(0, 5).join(', ') : ''));
  // Machamp came in the starter deck and nowhere else, every copy with the stamp. It had no price of its own but 113 euros, in July; it sells for 24 dollars.
  p = await pick('machamp 8/102', 'Base Set');
  const starter = usual(readings('base1-8', '1st Edition Holofoil')), sooner = usual(readings('tcg-107004', '1st Edition Holofoil'));
  s.check('the starter deck\'s Machamp, which only ever had the stamp, has its own price and opens on the common print', opened.always.sort().join() === 'base1-8,tcg-107004' &&
    on(p.printings) === '1st Edition' && names(p.printings).includes('Shadowless') && p.printings.length === 2 && reads(p.now, starter) && p.link.endsWith('/42425'), p.now + ' | ' + names(p.printings) + ' | ' + opened.always.join());
  p = await choose('price-printings', 'Shadowless');
  s.check('and its Shadowless print is priced apart, and looked for by name among the copies sold', reads(p.now, sooner) && sooner > 2 * starter && p.link.endsWith('/107004') &&
    /shadowless 1st edition/i.test(await page.evaluate(() => decodeURIComponent([...document.querySelectorAll('#price-foot a')].find((a) => /ebay/.test(a.href)).href))), p.now + ' ' + p.what);

  // Cardmarket's trend is of the copies without the stamp, and this card has none: there it is the stamped one's. The database had 12.56 for it.
  const trend8 = await page.evaluate(() => {
    const was = [WORTH.europe, WORTH.at], said = WORTH.offers.map((o, i) => { Object.assign(WORTH, { europe: { plain: 12.56, foil: null }, at: i }); renderWorth(LAST_RESULT); return (o.label || o.printing) + ' ' + (/€12\.56/.test(document.getElementById('price-facts').textContent) ? 'euros' : 'none'); });
    [WORTH.europe, WORTH.at] = was;
    renderWorth(LAST_RESULT);
    return { said: said.sort(), rarities: [...new Set(CARDS.filter((c) => c.setName === 'Base Set (Shadowless)' && parseInt(c.number, 10) <= 16).map((c) => c.rarity))] };
  });
  s.check('the euros are given for its common print, though that has the stamp, and not for the Shadowless one; and both are holos', trend8.said.join() === '1st Edition Holofoil euros,Shadowless none' && trend8.rarities.join() === 'Holo Rare', trend8.said.join(', ') + ' | ' + trend8.rarities.join());

  p = await pick('charizard shadowless', 'Shadowless');
  s.check('a version the reader picked is the one shown first: Shadowless, and not its 1st Edition',
    on(p.printings) === 'Shadowless' && reads(p.now, shadowless) && p.top === p.now, names(p.printings) + ' | ' + p.what);
  const eggs = liveRecord('sv08.5-001');
  p = await pick('exeggcute poke ball', 'Prismatic Evolutions');
  s.check('and the Poké Ball pattern of an Exeggcute, at that foil\'s own price and not the plain card\'s', /Poké Ball/.test(on(p.printings)) &&
    reads(p.now, eggs.variants_detailed.find((v) => v.foil === 'pokeball').pricing.tcgplayer.holofoil.marketPrice) &&
    amount(chip(p.printings, 'Normal')) < amount(p.now), names(p.printings));
  p = await pick('pikachu 58/102', 'Base Set');
  s.check('no two printings are offered under one name', new Set(p.printings.map((c) => c.name)).size === p.printings.length, names(p.printings));

  p = await pick('hitmonlee 106/165', '151');
  const reverse = usual(readings('sv3pt5-106', 'Reverse Holofoil'));
  s.check('Hitmonlee (151) is priced as the plain card, and its Reverse holo\'s figure stays with the Reverse holo',
    on(p.printings) === 'Normal' && reads(p.now, usual(readings('sv3pt5-106', 'Normal'))) && reads(chip(p.printings, 'Reverse holo'), reverse) &&
      /near mint, normal/i.test(p.worth) && !p.worth.split(' ').some((w) => reads(w, reverse)), names(p.printings) + ' | ' + p.worth.slice(0, 80));
  p = await pick('gust of wind shadowless', 'Shadowless');
  s.check('Gust of Wind (Shadowless) is not quoted at its 1st Edition\'s price', on(p.printings) === 'Shadowless' &&
    reads(p.now, usual(readings('tcg-107090', 'Unlimited'))) && reads(chip(p.printings, '1st Edition'), usual(readings('tcg-107090', '1st Edition'))),
    names(p.printings));

  // Thirteen: the plain card, its reverse holo, and a stamp for each of eleven tournament decks.
  const many = Object.keys(ARCHIVE.get('ex5-92').printings).length;
  p = await pick('stevens advice 92/101', 'Hidden Legends');
  const few = p.printings, rest = /^(\d+) more$/.exec((last(few) || {}).name);
  if (rest) p = await choose('price-printings', rest[0]);
  s.check('a card with more printings than fit says how many more there are, and gives them all when asked',
    many > 8 && few.length < many && few[0].name === 'Normal' && !!rest && few.length - 1 + Number(rest[1]) === many && p.printings.length === many &&
      p.printings.every((x) => amount(x.price) > 0), names(few) + ', then all ' + p.printings.length + ' of ' + many);

  // Pikachu's Shadowless print was made with red cheeks and with yellow, and the red ones sell for more.
  const cheeks = await page.evaluate(async () => {
    const card = CARDS.find((c) => c.id === 'base1-58'), offers = (await appraise(card)).offers, look = { confirmed: true, words: true, card, print: printsOf(card)[1], stamp: 'yes' };
    const o = offers[firstOffer(offers, card, look)], red = offers.find((x) => x.said === '1st Edition, red cheeks');
    const named = CARDS.find((c) => c.id === 'tcg-147229'), less = { ...look, stamp: 'no' }, theirs = (await appraise(named)).offers;
    return { said: o.said, amount: o.amount, red: red && red.amount, why: whyThisPrinting(offers, card, look), other: whyThisPrinting(offers, card, { ...look, print: printsOf(card)[0], stamp: 'no' }),
      less: offers[firstOffer(offers, card, less)].said, named: theirs[firstOffer(theirs, named, less)].said };
  });
  s.check('of two printings alike but for a detail the commoner is shown, and the dearer one is mentioned', cheeks.said === '1st Edition' && cheeks.red > cheeks.amount && /red cheeks/.test(cheeks.why) && !/cheeks/.test(cheeks.other),
    cheeks.said + ' $' + cheeks.amount + ', with red cheeks $' + cheeks.red);
  // The frame without a shadow was taken for red cheeks, at twice the price, beside the words "tap that one if it has them".
  s.check('without the stamp as well, by the frame alone; but the one a reader has named is shown', cheeks.less === 'Shadowless' && cheeks.named === 'Shadowless, red cheeks', cheeks.less + ' | ' + cheeks.named);

  s.section('a printing the service has no price for today');
  const mirror = readings('base6-3', 'Reverse Holofoil');
  await pick('charizard legendary collection', 'Legendary Collection');
  p = await choose('price-printings', 'Reverse holo');
  s.check('the Legendary Collection Charizard\'s reverse holo falls back on the archive, dated by its own last reading',
    market('lc-3', 'reverse-holofoil') === null && p.state === 'archive' && reads(p.now, usual(mirror)) &&
      p.note.includes(said(last(mirror).date)) && p.worth.includes(said(last(mirror).date)), p.now + ' | ' + p.note.slice(0, 80));
  s.check('and a reading from the archive is not called today\'s', !/\$[\d,.]+ today/.test(p.note),
    'last read ' + said(last(mirror).date) + ' | ' + p.note.slice(80, 220));
  p = await choose('price-printings', 'Holo');
  s.check('while its plain holo has today\'s',
    p.state === 'live' && reads(p.now, withToday('base6-3', 'Holofoil', market('lc-3', 'holofoil'))) && p.note.includes(said(TODAY)), p.state + ' ' + p.now);

  const vault = readings('swsh4.5sv-SV107', 'Holofoil');
  p = await pick('charizard vmax sv107', 'SV107');
  s.check('the Shiny Vault Charizard, which the service has no dollar price for at all, has the archive\'s, dated',
    !liveRecord('swsh4.5sv-SV107').pricing.tcgplayer && p.state === 'archive' && reads(p.now, usual(vault)) && p.worth.includes(said(last(vault).date)),
    p.now + ' | ' + p.worth.slice(-24));
  s.check('and as the service did answer, the page does not say that it could not be reached',
    p.facts.some((f) => /€/.test(f.value)) && !UNREACHED.test(p.note), p.note.slice(0, 130));

  // No card in the build is left with nothing else, so this one is made up.
  await page.evaluate(() => CARDS.push({ ...CARDS.find((c) => c.id === 'base1-44'), id: 'none-1', name: 'Nobodys Bulbasaur', number: '1', headline: { amount: 112.85, currency: 'EUR', source: 'cardmarket', asOf: '2026-07-01' }, conditions: null }));
  p = await pick('nobodys bulbasaur', 'Nobodys');
  s.check('a card with only a Cardmarket figure is priced in euros, as that, with its day',
    p.state === 'trend' && /^(≈ )?€\d/.test(p.now) && p.top === p.now && /Cardmarket/.test(p.note) && DATED.test(p.note), p.now + ' | ' + p.note.slice(0, 70));
  await page.evaluate(() => { CARDS.splice(CARDS.findIndex((c) => c.id === 'none-1'), 1); });
  p = await pick('abra expansion pack no rarity', 'Abra');
  s.check('a card nobody was offering near mint still has a price', reads(p.now, usual(readings('tcg-576996', 'Normal'))), p.state + ' ' + p.now);

  /* ---------- what shape it is in ------------------------------------------- */
  s.section('worn copies are estimates');
  const falls = (chips) => chips.length === 5 && chips.every((c, i) => amount(c.price) > 0 && (i === 0 || amount(c.price) <= amount(chips[i - 1].price)));
  p = await charizard();
  s.check('from Near Mint to Damaged, each is worth no more than the one before',
    falls(p.conditions) && amount(p.conditions[4].price) < amount(p.conditions[0].price) * 0.6, names(p.conditions));
  s.check('Near Mint is a price; every other shape is marked as an estimate',
    p.conditions.every((c, i) => /≈/.test(c.price) === i > 0) && !/≈/.test(p.now) && /estimate/i.test(p.note), names(p.conditions));
  const mint = p;
  p = await choose('price-conditions', 'Heavily Played');
  s.check('the shape tapped is the one priced, marked as an estimate at the top too, beside the near mint price it was worked from',
    p.now === chip(p.conditions, 'Heavily Played') && p.top === p.now && /≈/.test(p.top) && /estimate/i.test(p.worth) && p.worth.includes(mint.now), p.worth);
  s.check('and what a copy in that shape looks like is described', p.looks !== '' && p.looks !== mint.looks, p.looks);
  // Its own listings in August rose as the shape fell: 10, 14, 25 and 30 cents.
  p = await pick('hitmonlee 106/165', '151');
  s.check('a card whose worn copies were listed for more than its clean ones is still worth less worn', falls(p.conditions), names(p.conditions));
  const sweep = await page.evaluate(() => {
    const wrong = [];
    let seen = 0, inverted = 0;
    for (const card of CARDS) {
      if (!card.conditions || !card.conditions.rows.length) continue;
      const o = buildOffers(card, [card], [[]], null)[0];
      if (!o) continue;
      seen++;
      const listed = CONDITIONS.map((c) => (card.conditions.rows.find((r) => r.condition === c) || {}).median).filter((v) => v > 0);
      if (listed.some((v, i) => i > 0 && v > listed[i - 1])) inverted++;
      const worth = CONDITIONS.map((c) => worthIn(o, c));
      if (worth.some((v, i) => !(v > 0) || (i > 0 && v > worth[i - 1] + 1e-9))) wrong.push(card.id + ' ' + worth.map((v) => v.toFixed(2)).join('>'));
    }
    return { seen, inverted, wrong };
  });
  s.check('nor does any card in the build gain by being worn, whatever its sellers asked',
    sweep.seen > 4000 && sweep.inverted > 100 && sweep.wrong.length === 0,
    sweep.seen + ' cards, ' + sweep.inverted + ' of them listed the wrong way round somewhere' +
      (sweep.wrong.length ? '; ' + sweep.wrong.slice(0, 3).join(', ') : ''));

  /* ---------- a figure that cannot be right --------------------------------- */
  s.section('a jump, a rise and a price that stands still');
  /** The middle of the last four readings and one more. */
  const calm = (x) => middle([...zard.slice(-4).map((q) => q.amount), x]);
  await nextVisit((id) => priceToday(id, { holofoil: 0.53 }));
  p = await charizard();
  s.check('a price that fell to $0.53 overnight is not believed: the middle of the last five readings is given',
    calm(0.53) > 100 && reads(p.now, calm(0.53)) && p.top === p.now, p.now + ', the middle of five is $' + calm(0.53));
  s.check('and the page says what the service shows, and that it is far from the usual',
    /\$0\.53/.test(p.note) && /usual/i.test(p.note), p.note.replace(/^.*?sales\. /, '').slice(0, 110));
  s.check('with no fall worked out from a figure nobody believes', !/in 30 days|in a year/.test(p.move + p.worth), p.move || 'none');
  const odd = await page.evaluate(() => ({ end: document.querySelector('#history-panel .chart-read b').textContent,
    newest: document.querySelector('#history-panel table.readings tr').textContent }));
  s.check('the chart ends on the figure given, and the odd reading is still in its table',
    reads(odd.end, calm(0.53)) && reads(odd.newest, 0.53), 'the chart ends on ' + odd.end + ', the table starts with ' + odd.newest);
  await nextVisit((id) => priceToday(id, { holofoil: LAST * 10 }));
  p = await charizard();
  s.check('nor one that went up tenfold', reads(p.now, calm(LAST * 10)) && /usual/i.test(p.note), p.now);
  await nextVisit((id) => priceToday(id, { holofoil: Math.round(LAST * 1.4) }));
  p = await charizard();
  s.check('a rise of four tenths is a rise, and is believed',
    reads(p.now, Math.round(LAST * 1.4)) && !/usual/i.test(p.note), p.now + ' from $' + LAST);
  // Two readings in the archive at three times the price, and today's beside them.
  const NEW = Math.round(LAST * 3);
  const held = rewritten('base1-4', 'Holofoil', (list) => list.map((q, i) => (i < list.length - 2 ? q : { ...q, amount: NEW })));
  archive = (file) => (file === held.file ? held.answer : null);
  await nextVisit((id) => priceToday(id, { holofoil: NEW + 50 }));
  p = await charizard();
  s.check('and so is a new level once it has held for three readings', reads(p.now, NEW + 50) && !/usual/i.test(p.note), p.now + ', twice before at $' + NEW);

  const stood = rewritten('base6-3', 'Holofoil', (list) => list.map((q, i) => ({ ...q, amount: i < list.length - 9 ? 700 + i : market('lc-3', 'holofoil') })));
  archive = (file) => (file === stood.file ? stood.answer : null);
  await nextVisit(AS_FROZEN);
  p = await pick('charizard legendary collection', 'Legendary Collection');
  const since = said(readings('base6-3', 'Holofoil').slice(-9)[0].date);
  s.check('a price no sale has moved for months is said to have stood still, and since when',
    reads(p.now, market('lc-3', 'holofoil')) && p.note.includes('since ' + since),
    'the same since ' + since + ' | ' + p.note.replace(/^.*?sales\. /, '').slice(0, 90));
  s.check('and marked as rough where it is large, with the reason beside it', /^≈ /.test(p.now) && p.top === p.now && p.worth.includes('it has not moved since ' + since), p.worth.slice(0, 120));
  archive = () => null;
  await nextVisit();
  p = await charizard();
  s.check('and one that moves every week is not', !/not moved|since \d/.test(p.note), p.note.slice(0, 130));
  // "≈ $270" stood beside "anywhere from $64.58 to $266": the one was rounded and the other was not.
  const swung = [...ARCHIVE].filter(([id, c]) => Object.keys(c.printings).some((n) => {
    const w = readings(id, n).slice(-13).map((q) => q.amount).sort((a, b) => a - b);
    return w.length >= 8 && w[w.length - 1] >= 60 && w[Math.floor(0.8 * w.length)] >= w[Math.floor(0.2 * w.length)] * 1.8;
  })).map(([id]) => id).slice(0, 80);
  const ranged = await page.evaluate(async (ids) => {
    const out = [];
    for (const id of ids) {
      const card = CARDS.find((c) => c.id === id);
      if (card) for (const o of buildOffers(card, [card], [await archivedPrices(card)], null)) if (o.swing) out.push({ id, now: worthSaid(o, 'NM'), range: swingSaid(o) });
    }
    return out;
  }, swung);
  const figures = (t) => [...t.matchAll(/\$([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  const outside = ranged.filter((o) => { const [low, high] = figures(o.range), [now] = figures(o.now); return !(low <= now && now <= high); });
  s.check('a rough price lies within the range given beside it, in the same round figures', ranged.length >= 30 && !outside.length,
    ranged.length + ' printings' + (outside.length ? ', outside: ' + outside.slice(0, 3).map((o) => o.id + ' ' + o.now + ' in ' + o.range).join('; ') : ', e.g. ' + (ranged[0] || {}).now + ' in ' + (ranged[0] || {}).range));
  const away = (q) => Math.abs(Date.parse(q.date) - Date.parse(dayAfter(TODAY, -30)));
  const month = zard.reduce((best, q) => (away(q) < away(best) ? q : best));
  const rose = Math.round((market('base1-4', 'holofoil') / month.amount - 1) * 100), shown = /([▲▼]) (\d+)% in 30 days/.exec(p.move);
  s.check('how far it has moved in a month is worked out from the reading a month back',
    rose === 0 ? !shown : !!shown && Number(shown[2]) === Math.abs(rose) && (shown[1] === '▲') === rose > 0 && p.worth.includes(shown[0]),
    p.move + ' | $' + month.amount + ' on ' + said(month.date) + ' to $' + market('base1-4', 'holofoil') + ' is ' + rose + '%');

  /* ---------- the chart ------------------------------------------------------ */
  s.section('the chart');
  const chart = () => page.evaluate(() => {
    const box = document.getElementById('history-panel'), svg = box.querySelector('svg.chart'), n = (el, a) => Number(el.getAttribute(a));
    const amounts = [...svg.querySelectorAll('text.tick')].filter((t) => t.getAttribute('text-anchor') === 'end'),
      lines = [...svg.querySelectorAll('line.grid')];
    const dot = svg.querySelector('circle.dot'), read = box.querySelector('.chart-read');
    return {
      label: svg.getAttribute('aria-label'), width: svg.viewBox.baseVal.width, onScreen: svg.getBoundingClientRect().width,
      axis: amounts.map((t, i) => ({ text: t.textContent, y: n(lines[i], 'y1') })), right: n(lines[0], 'x2'), dot: { x: n(dot, 'cx'), y: n(dot, 'cy') },
      amount: read.querySelector('b').textContent, date: read.querySelector('span').textContent,
      spans: [...box.querySelectorAll('.seg button')].map((b) => ({ name: b.textContent, on: b.getAttribute('aria-pressed') === 'true' })),
      rows: [...box.querySelectorAll('table.readings tr')].map((tr) => [...tr.cells].map((td) => td.textContent)),
    };
  });
  const points = [...zard, { date: TODAY, amount: market('base1-4', 'holofoil') }];
  const within = (days) => points.filter((q) => (Date.parse(TODAY) - Date.parse(q.date)) / 86400000 <= days);
  let c = await chart();
  s.check('it ends on the figure shown, on the day it is from, at the right-hand edge',
    c.amount === p.now && c.date === said(TODAY) && Math.abs(c.dot.x - c.right) < 1, c.amount + ' on ' + c.date + ', panel ' + p.now);

  /** What is wrong with a chart's amounts as a scale; `endsAt` is the figure its line ends on, `y` where that was drawn. */
  const faults = (axis, endsAt, y) => {
    const v = axis.map((a) => amount(a.text)), steps = v.slice(1).map((x, i) => x - v[i]);
    if (new Set(axis.map((a) => a.text)).size !== axis.length) return 'one amount twice';
    if (!steps.length) return '';
    const digit = steps[0] / 10 ** Math.floor(Math.log10(steps[0]) + 1e-9);
    if (steps.some((x) => Math.abs(x - steps[0]) > steps[0] * 0.01) || ![1, 2, 5, 10].some((k) => Math.abs(digit - k) < 0.01)) return 'uneven or odd steps';
    if (endsAt === undefined) return '';
    // It is only a scale if the line is drawn to it.
    const z = v.length - 1, there = axis[0].y + (endsAt - v[0]) / (v[z] - v[0]) * (axis[z].y - axis[0].y);
    return Math.abs(there - y) > 2 ? 'the line is ' + Math.abs(there - y).toFixed(0) + 'px off its own scale' : '';
  };
  const seen = [];
  for (const [query, row, printing] of [['charizard 4/102', 'Base Set', 'Unlimited'], ['charizard 4/102', 'Base Set', '1st Edition'],
    ['pikachu 58/102', 'Base Set', 'Unlimited'], ['hitmonlee 106/165', '151', 'Normal']]) {
    await pick(query, row);
    const at = await choose('price-printings', printing), drawn = await chart();
    seen.push({ name: at.name + ', ' + printing, axis: drawn.axis, wrong: faults(drawn.axis, amount(at.now), drawn.dot.y) });
  }
  const told = (list) => list.map((x) => (x.wrong ? x.wrong + ': ' : '') + x.name + ' ' + x.axis.map((a) => a.text).join(' ')).join('; ');
  s.check('the amounts beside it are distinct, evenly spaced round ones, and the line is drawn to them, on cards from cents to thousands',
    seen.every((x) => !x.wrong && x.axis.length > 0), told(seen));
  // And at every level a price can stand at, drawn by the page from a year of weekly readings made up for it.
  const shapes = {
    'nine or ten cents': (i) => (i % 9 < 5 ? 0.09 : 0.1), 'five cents, always': () => 0.05, '$5, always': () => 5,
    '$1,600 to $2,400': (i) => 1600 + (i % 9) * 100,
    '$9,800 to $10,400': (i) => 9800 + (i % 13) * 50, 'about $25,000': (i) => 24800 + (i % 5) * 100, 'over a million': (i) => 1.1e6 + i * 2000,
  };
  const drawn = await page.evaluate((list) => list.map(([name, amounts]) => {
    const at = (i) => new Date(Date.UTC(2026, 0, 6 + i * 7)).toISOString().slice(0, 10);
    const box = priceChart({ points: amounts.map((a, i) => ({ date: at(i), amount: a })), amount: amounts[amounts.length - 1],
      currency: 'USD', card: { name }, said: '' });
    return { name, axis: [...box.querySelectorAll('text.tick')].filter((t) => t.getAttribute('text-anchor') === 'end').map((t) => ({ text: t.textContent })) };
  }), Object.entries(shapes).map(([name, f]) => [name, Array.from({ length: 52 }, (_, i) => Math.round(f(i) * 100) / 100)]));
  for (const x of drawn) x.wrong = faults(x.axis);
  s.check('at any price level, no amount is written twice beside the chart', drawn.every((x) => !x.wrong), told(drawn.filter((x) => x.wrong)) || told(drawn));
  const bare = drawn.filter((x) => x.axis.length < 2);
  s.check('and there are at least two of them, or there is no scale to read it by', bare.length === 0, told(bare) || told(drawn));

  p = await charizard();
  const svg = page.locator('#history-panel svg.chart');
  await svg.scrollIntoViewIfNeeded();
  await svg.hover({ position: { x: 54, y: 60 } });
  c = await chart();
  s.check('pointing at its left-hand end reads the first day shown',
    c.date === said(within(366)[0].date) && amount(c.amount) > 0, c.amount + ' on ' + c.date + ', a year back is ' + said(within(366)[0].date));
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  const mid = await chart();
  await page.mouse.move(box.x + box.width / 2, box.y - 40);
  const left = await chart();
  s.check('pointing at the middle reads a day in the middle, and leaving it goes back to the last',
    points.some((q) => said(q.date) === mid.date) && mid.dot.x > c.dot.x + 50 && mid.dot.x < left.dot.x - 50 && left.date === said(TODAY) &&
    left.amount === p.now,
    c.date + ', then ' + mid.amount + ' on ' + mid.date + ', then ' + left.date);

  await svg.focus();
  const press = async (key) => { await page.keyboard.press(key); return chart(); };
  const steps = [await press('ArrowLeft'), await press('ArrowLeft'), await press('ArrowRight')];
  s.check('the arrow keys step through it a reading at a time',
    steps.map((x) => x.date).join() === [2, 3, 2].map((n) => said(points[points.length - n].date)).join(), steps.map((x) => x.date).join(', '));
  await press('ArrowRight');
  const end = await press('ArrowRight');
  for (let i = 0; i < within(366).length + 5; i++) await page.keyboard.press('ArrowLeft');
  const start = await chart();
  s.check('and stop at both ends', end.date === said(TODAY) && start.date === said(within(366)[0].date), start.date + ' to ' + end.date);

  const span = (name) => page.locator('#history-panel .seg button', { hasText: name }).evaluate((b) => b.click());
  const spans = {};
  for (const name of ['6 months', 'All', '1 year']) {
    await span(name);
    await svg.hover({ position: { x: 54, y: 60 } });
    spans[name] = await chart();
  }
  const first = { '6 months': within(183)[0].date, '1 year': within(366)[0].date, All: points[0].date };
  s.check('six months, a year and all of it are three different stretches, each from its own first day',
    new Set(Object.values(first)).size === 3 &&
    Object.keys(first).every((n) => spans[n].date === said(first[n]) && spans[n].spans.filter((b) => b.on).map((b) => b.name).join() === n),
    Object.keys(first).map((n) => n + ' from ' + spans[n].date).join(', '));
  s.check('and each says in words what it runs from and to, and for which card',
    Object.keys(first).every((n) => spans[n].label.includes(said(first[n])) && spans[n].label.includes(p.now) && /Charizard, Unlimited/.test(spans[n].label)),
    spans.All.label.slice(0, 110));
  await span('All');
  await pick('hitmonlee 106/165', '151');
  c = await chart();
  s.check('the stretch chosen is kept for the next card', c.spans.find((b) => b.on).name === 'All',
    c.spans.map((b) => (b.on ? '[' + b.name + ']' : b.name)).join(' '));
  await span('1 year');
  await charizard();
  c = await chart();
  s.check('every reading is in the table under it, newest first, as it was read', c.rows.length === points.length &&
    points.every((q, i) => c.rows[points.length - 1 - i][0] === said(q.date) && reads(c.rows[points.length - 1 - i][1], q.amount)),
    c.rows.length + ' rows for ' + points.length + ' readings');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('#history-panel svg.chart').viewBox.baseVal.width < 400, null, { timeout: 5000 }).catch(() => {});
  const phone = await chart();
  await page.setViewportSize({ width: 834, height: 1194 });
  s.check('on a phone it is drawn again at that width, so its lettering is not shrunk with it',
    phone.width < 400 && c.width > 400 && Math.abs(phone.width - phone.onScreen) < 2, 'drawn ' + phone.width + ' wide, shown ' + phone.onScreen.toFixed(0));

  /* ---------- Cardmarket, and the cheapest copy ------------------------------- */
  s.section('Cardmarket\'s euros, and the cheapest copy on sale');
  const fact = (q, label) => (q.facts.find((f) => label.test(f.label)) || { value: '' }).value;
  const beside = {};
  for (const name of ['Unlimited', 'Shadowless', '1st Edition']) beside[name] = await choose('price-printings', name);
  const euros = Object.fromEntries(Object.entries(beside).map(([name, q]) => [name, fact(q, /Cardmarket/)]));
  s.check('the euros are given for the plain card', /^€/.test(euros.Unlimited) && reads(euros.Unlimited, liveRecord('base1-4').pricing.cardmarket.trend),
    euros.Unlimited);
  s.check('and not beside a printing they are not for', euros.Shadowless === '' && euros['1st Edition'] === '', JSON.stringify(euros));
  s.check('the cheapest copy on sale is the one TCGplayer has of that printing',
    reads(fact(beside.Unlimited, /cheapest/i), liveRecord('base1-4').pricing.tcgplayer.holofoil.lowPrice), fact(beside.Unlimited, /cheapest/i));

  /* ---------- records that are not what they should be ------------------------ */
  s.section('a broken or hostile answer');
  const HTML = '<img src=x onerror="window.__ran=1"><b class="hostile">x</b>';
  const block = (holofoil, more = {}) => ({ ...priceToday('base1-4'), variants_detailed: [],
    pricing: { cardmarket: null, tcgplayer: { unit: 'USD', updated: TODAY, holofoil, ...more } } });
  const raw = (body) => ({ status: 200, body });
  const useless = {
    'null': raw('null'), 'a list': raw('[]'), 'a word': raw('"hello"'), 'a number': raw('42'), 'a web page': raw('<!doctype html>' + HTML),
    'half an answer': raw('{"pricing":{"tcgplayer":{"unit":"USD"'),
    'pricing that is a number': { ...priceToday('base1-4'), pricing: 5, variants_detailed: 7 },
    'pricing that is a list': { ...priceToday('base1-4'), pricing: { tcgplayer: [1, 2], cardmarket: [3] }, variants_detailed: { a: 1 } },
    'a price in quotes': block({ productId: 42382, marketPrice: String(FRESH), lowPrice: '3' }),
    'a price below nothing': block({ productId: 42382, marketPrice: -FRESH, lowPrice: -1 }),
    'a price of nothing': block({ productId: 42382, marketPrice: 0, lowPrice: 0 }),
    'a price that is a list': block({ productId: 42382, marketPrice: [FRESH], lowPrice: { a: 1 } }),
    'a price that is markup': block({ productId: HTML, marketPrice: HTML, lowPrice: HTML }),
    'a price in yen': block({ productId: 42382, marketPrice: FRESH }, { unit: 'JPY' }),
    'printings nobody sells': block(null, { [HTML]: { productId: 3, marketPrice: FRESH }, foilish: { productId: 4, marketPrice: FRESH } }),
  };
  const stumbled = [];
  for (const [what, record] of Object.entries(useless)) {
    await nextVisit(() => record);
    p = await charizard();
    const stood = p.state === 'archive' && reads(p.now, LAST) && p.printings.length === 3;
    if (!stood) stumbled.push(what + ': ' + p.state + ' ' + p.now + ', ' + names(p.printings));
  }
  s.check('one with no usable price in it is no price: the archive\'s stands, whatever is wrong with it',
    stumbled.length === 0, stumbled.join('; ') || Object.keys(useless).join(', '));
  await nextVisit(() => ({ ...priceToday('base1-4', { holofoil: FRESH }), variants_detailed: [null, 5, 'x', { pricing: null }, { pricing: { tcgplayer: 'x' } }],
    pricing: { ...priceToday('base1-4', { holofoil: FRESH }).pricing, cardmarket: { unit: 'EUR', updated: HTML, trend: HTML } } }));
  p = await charizard();
  s.check('a good price beside rubbish is still today\'s price', p.state === 'live' && reads(p.now, FRESH) && fact(p, /Cardmarket/) === '',
    p.state + ' ' + p.now);
  // Its names are somebody else's words, and the one tapped is written into the
  // answer at the top, which is put together as markup.
  await nextVisit(() => ({ ...priceToday('base1-4'), name: HTML, variants_detailed: [{ type: HTML, foil: HTML, subtype: HTML, stamp: [HTML], size: 'standard',
    pricing: { tcgplayer: { unit: 'USD', updated: TODAY, holofoil: { productId: '1"' + HTML, marketPrice: 77.7, lowPrice: 5 } } } }] }));
  p = await charizard();
  const hostile = p.printings.findIndex((x) => /onerror/.test(x.name));
  if (hostile >= 0) await page.locator('#price-printings .chip').nth(hostile).evaluate((b) => b.click());
  p = await panel();
  const markup = await page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 60));      // a picture that does not exist takes a moment to say so
    return { elements: document.querySelectorAll('.hostile, img[src="x"]').length, ran: !!window.__ran };
  });
  s.check('markup in its names is shown as the letters it is made of, on the panel and at the top, and none of it runs',
    hostile >= 0 && reads(p.now, 77.7) && /onerror/.test(p.what) && /onerror/.test(p.worth) && markup.elements === 0 && !markup.ran && !/onerror/.test(p.link),
    JSON.stringify(markup) + ' | ' + p.worth.slice(0, 60));

  await nextVisit(() => { const r = block({ productId: 42382, marketPrice: FRESH }); delete r.pricing.tcgplayer.updated; return r; });
  p = await charizard();
  s.check('a price with no day to it is not used, nor the archive\'s called today\'s in its place',
    reads(p.now, LAST) && p.state === 'archive' && p.worth.includes(said(last(zard).date)), p.state + ' ' + p.now + ' | ' + p.worth.slice(-40));
  await nextVisit(() => raw(JSON.stringify(block({ productId: 42382, marketPrice: FRESH }))
    .replace('"holofoil"', '"constructor":{"productId":7,"marketPrice":3},"toString":{"productId":8,"marketPrice":4},"holofoil"')));
  p = await charizard();
  s.check('a printing nobody sells is not offered, though its name be a word the language knows', p.printings.length === 3, names(p.printings));
  // The database gave 26 cards the product of their namesake in the same set,
  // and so its price: a $189 Reshiram stood at the $37 of the plain one.
  const others = await page.evaluate(() => Number(productOf(CARDS.find((c) => c.id === 'base1-2'))));
  await nextVisit(() => block({ productId: others, marketPrice: 77.7 }));
  p = await charizard();
  s.check('a price filed under this card that is another card\'s product is not taken for this one\'s',
    others > 0 && reads(p.now, LAST) && p.state === 'archive' && p.printings.length === 3 && !/77\.7|\$78/.test(names(p.printings) + p.now), p.state + ' ' + p.now + ' | ' + names(p.printings));

  /* ---------- slow answers ---------------------------------------------------- */
  s.section('an answer that comes late');
  const blastoise = () => pick('blastoise 2/102', 'Base Set');
  const slow = hold();
  await nextVisit((id) => (id === 'base4-4' ? slow.wait().then(() => priceToday(id)) : priceToday(id)));
  await pick('charizard 4/130', 'Base Set 2', { wait: false });
  const wasAsked = await slow.isAsked();
  const settled = await blastoise();
  slow.letGo();
  await page.evaluate(async () => { await LIVE_ANSWERS.get('base4-4').answer; await new Promise((r) => setTimeout(r, 0)); });
  p = await panel();
  s.check('today\'s price for a card tapped and left does not land on the next one',
    wasAsked && settled.state === 'live' && p.name === 'Blastoise' && JSON.stringify(p) === JSON.stringify(settled),
    p.name + ' ' + p.now + ', before and after');

  const dragon = ARCHIVE.get('ex3-100').file, slowFile = hold();
  archive = (file) => (file === dragon ? slowFile.wait().then(() => null) : null);
  await nextVisit(AS_FROZEN);
  await pick('charizard 100/97', 'Dragon', { wait: false });
  const fileAsked = await slowFile.isAsked();
  const then = JSON.stringify([await blastoise(), await chart()]);
  slowFile.letGo();
  await page.evaluate(async (f) => { await HISTORY_CACHE.get(f); await new Promise((r) => setTimeout(r, 0)); }, dragon);
  c = await chart();
  s.check('nor does its archive, or its chart', dragon !== ARCHIVE.get('base1-2').file && fileAsked && JSON.stringify([await panel(), c]) === then &&
    /Blastoise/.test(c.label), c.label.slice(0, 60));

  // Today's price is what the reader came for, and the page puts a limit on how
  // long it waits for it; a stalled archive file must not take its place.
  const arcanine = ARCHIVE.get('hgss1-1').file, stuck = hold();
  archive = (file) => (file === arcanine ? stuck.wait().then(() => null) : null);
  await nextVisit();
  await pick('arcanine 1/123', 'HeartGold', { wait: false });
  const limit = 2000 + await page.evaluate(() => LIVE_TIMEOUT_MS);
  const came = await page.waitForFunction(() => (worthOffer() || {}).basis === 'live' && document.getElementById('price-now').getClientRects().length > 0, null, { timeout: limit })
    .then(() => true, () => false);
  p = await panel();
  s.check('an archive file that never comes does not hold today\'s price back',
    stuck.asked && came && reads(p.now, market('hgss1-1', 'holofoil')), 'after ' + limit / 1000 + 's: ' + p.state + ' ' + (p.now || p.empty));
  stuck.letGo();

  // Only the archive knows what one with the 1st Edition stamp sells for, and on a first visit it can come last. What the page had chosen from the half
  // that was there it kept when the rest came: a Pikachu with the stamp in plain sight stayed at $113, and not $209.
  const pikaFile = ARCHIVE.get('base1-58').file;
  const withStamp = async ({ tap, kept, stamp = 'yes' } = {}) => {
    const late = hold();
    archive = (file) => (file === pikaFile ? late.wait().then(() => null) : null);
    await nextVisit(AS_FROZEN);
    await pick('pikachu 58/102', 'Base Set', { wait: false });
    await page.evaluate(([stamp, kept]) => {
      const card = CARDS.find((c) => c.id === 'base1-58');
      window.__look = window.__look || LAST_RESULT.look;
      LAST_RESULT.look = { ...window.__look, card, print: printsOf(card)[1], stamp, words: true, confirmed: true, ties: [], rivals: [] };
      showWorth(card, LAST_RESULT, kept || undefined);
    }, [stamp, kept || null]);
    await page.waitForFunction(() => WORTH.pending && WORTH.offers.length > 0, null, { timeout: 20000 });
    const half = tap ? await choose('price-printings', tap) : await panel(), left = await page.evaluate(() => leftAt(LAST_RESULT).printing);
    late.letGo();
    await page.waitForFunction(() => !WORTH.pending, null, { timeout: 20000 });
    return [half, await panel(), left];
  };
  const [half, whole] = await withStamp(), [, tapped] = await withStamp({ tap: 'Unlimited' });
  const [, reopened, leaving] = await withStamp({ stamp: 'no', kept: { printing: '1st Edition', label: 'Shadowless', condition: 'NM' } });
  // One that fails: asked for again by the page itself, and not for ever.
  let there = false, times = 0;
  archive = (file) => { if (file === pikaFile) times++; return there ? null : { status: 503, body: '' }; };
  await page.evaluate(() => { PRICE_AGAIN_MS.splice(0, 9, 700, 700); });
  const reopen = async () => {
    await nextVisit(AS_FROZEN);
    times = 0;
    await page.evaluate(() => { LAST_RESULT.look.stamp = 'yes'; showWorth(CARDS.find((c) => c.id === 'base1-58'), LAST_RESULT); });
    await page.waitForFunction(() => !WORTH.pending, null, { timeout: 20000 });
    return panel();
  };
  const without = await reopen();
  await page.waitForTimeout(2600);
  const askedFor = times;
  await reopen();
  there = true;
  await page.waitForFunction(() => /^1st Edition/.test((worthOffer() || {}).printing || ''), null, { timeout: 6000 }).catch(() => {});
  const cameLate = await panel();
  // Of the two stamped prints only the dearer one's file came: $330 for red cheeks nobody had seen, without a word that the other was missing.
  const plainFile = ARCHIVE.get('tcg-107055').file;
  let lost = true;
  archive = (file) => (lost && file === plainFile ? { status: 503, body: '' } : null);
  const dearer = await reopen();
  lost = false;
  await page.waitForFunction(() => !WORTH.partial, null, { timeout: 6000 }).catch(() => {});
  const complete = await panel(), whyNow = await page.evaluate(() => WORTH.why);
  await page.evaluate(() => { PRICE_AGAIN_MS.splice(0, 9, 3000, 10000); LAST_RESULT.look = window.__look; });
  s.check('while only half the printings are in, a card with the stamp is said to be shown at the price of one without', on(half.printings) === 'Shadowless' && !half.printings.some((c) => /1st/.test(c.name)) && /That is for one without the 1st Edition stamp yours has\./.test(half.worth), half.worth);
  s.check('and when the rest comes the printing is chosen again, unless the reader has tapped one', on(whole.printings) === '1st Edition' && /1st Edition/.test(whole.worth) && !/without/.test(whole.worth) && on(tapped.printings) === 'Unlimited', whole.worth + ' | tapped: ' + on(tapped.printings));
  s.check('nor is the one chosen when this card of a pile was open before forgotten because it was not in the first half, though the card is left by then', on(reopened.printings) === '1st Edition' && leaving === '1st Edition', on(reopened.printings) + ', left with ' + leaving);
  s.check('a file that did not come is asked for twice more, and the price put right when it does', /for one without the 1st Edition stamp/.test(without.worth) && askedFor === 3 && on(cameLate.printings) === '1st Edition' && !/without/.test(cameLate.worth), askedFor + ' times; ' + cameLate.worth);
  s.check('and while one is missing the page says that what it shows may be another printing\'s', on(dearer.printings) === '1st Edition, red cheeks' && /Some of its prices did not arrive: this may be another printing's\./.test(dearer.worth) &&
    on(complete.printings) === '1st Edition' && !/did not arrive/.test(complete.worth) && !/Not every price/.test(whyNow), dearer.worth + ' | ' + complete.worth);
  archive = () => null;

  /* ---------- the last sale months ago, and versions with names ---------------- */
  s.section('a price that is months old, and versions by the names people give them');
  // Whichever card of the archive is in that state today, so that a fresh archive does not break the check.
  const age = (q) => (Date.now() - Date.parse(q.date)) / 86400000;
  const [stale, itsPrinting] = [...priceArchive()].map(([id, a]) => [id, Object.keys(a.printings)]).find(([id, keys]) => keys.length === 1 && readings(id, keys[0]).length > 5 &&
    age(last(readings(id, keys[0]))) > 75 && last(readings(id, keys[0])).amount > 20) || [];
  const byId = async (id) => { await page.evaluate((x) => selectCard(CARDS.find((c) => c.id === x), null), id); await priced(); return panel(); };
  await nextVisit();
  p = await byId(stale);
  const day = said(last(readings(stale, itsPrinting[0])).date);
  s.check('a price whose last sale is months ago is rough, and says so first', reads(p.now, last(readings(stale, itsPrinting[0])).amount) && /^≈ /.test(p.now) &&
    p.worth.includes('the last one is from ' + day) && /No newer figure/.test(p.note) && !/in 30 days/.test(p.worth), stale + ' ' + p.now + ' | ' + p.worth.slice(0, 90));

  const champion = [...priceArchive()].filter(([, a]) => a.printings['Kevin nguyen stamp'] && a.printings.Normal)
    .sort(([, a], [, b]) => Object.keys(a.printings).length - Object.keys(b.printings).length)[0][0];
  p = await byId(champion);
  const deck = p.printings.findIndex((x) => x.name === 'World Championship deck, Kevin Nguyen');
  s.check('a copy from a World Championship deck is called that, and is not the one shown first', deck > 0 && !p.printings.some((x) => /nguyen stamp/i.test(x.name)), champion + ': ' + p.printings.map((x) => x.name).join(', '));
  await page.locator('#price-printings .chip').nth(deck).evaluate((b) => b.click());
  p = await panel();
  const sold = await page.evaluate(() => decodeURIComponent([...document.querySelectorAll('#price-foot a')].map((a) => a.href).find((h) => /ebay/.test(h)) || ''));
  s.check('chosen, it has its own price, and the link to sold copies asks for that version', reads(p.now, usual(readings(champion, 'Kevin nguyen stamp'))) && /world championship kevin nguyen/.test(sold),
    p.now + ' | ' + sold.slice(-90));

  /* ---------- across every panel read here ------------------------------------ */
  s.section('across every panel above');
  const words = (q) => [q.now, q.what, q.move, q.note, q.empty, q.worth, ...q.printings.flatMap((x) => [x.name, x.price]), ...q.conditions.map((x) => x.price),
    ...q.facts.flatMap((f) => [f.label, f.value])].join(' ');
  const NOT_WORDS = /NaN|undefined|null|Infinity|\[object/;
  const broken = everyPanel.filter((q) => NOT_WORDS.test(words(q)));
  s.check('nothing on one is NaN, undefined or null', everyPanel.length > 60 && broken.length === 0, everyPanel.length + ' read' +
    (broken.length ? '; ' + broken[0].name + ', ' + broken[0].set + ': ' + broken[0].note.split('. ').find((x) => NOT_WORDS.test(x)) : ''));
  const keys = everyPanel.filter((q) => /holofoil|reverse-|1stEdition|1st-edition/i.test(words(q).replace(/<img.*/s, '')));
  const called = [...new Set(everyPanel.flatMap((q) => q.printings.map((x) => x.name)))].filter((n) => !/onerror/.test(n));
  s.check('the printings are named as people say them, never by the database\'s keys', keys.length === 0,
    keys.length ? words(keys[0]).slice(0, 100) : called.join(', '));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
