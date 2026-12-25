/**
 * The page as a page: what stands where, what a finger or a keyboard can
 * reach, and what the reader is told is going on.
 *
 * What the answers say is checked elsewhere (summary, pricing, authenticity);
 * here it is whether they can be got at. Every check is about a fault this
 * page has had, or one that would cost the reader the same:
 *
 *  - the enlarged view was see-through, and the report scrolled on under it;
 *  - Back, or the iPad's edge swipe, left the scanner instead of closing what
 *    was open, and Forward came back to an empty page;
 *  - "Not this card?" was 82 by 20 pixels, and four other controls under 40;
 *  - the frame offer pointed below to a list that had moved above it;
 *  - the header said nothing reached the network while the page fetched a
 *    picture and a price for every card;
 *  - a search typed on one card was still listed under the next;
 *  - after a live capture the report and the button for the next card were both
 *    below the screen.
 *
 * Layout is measured, never compared with a screenshot. It is measured at the
 * two widths the page is used at, a 390px phone and an 834px iPad, on the same
 * report, by resizing the page it is on.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_DIR, launch, liveRecord, openApp, scan, serve, setAside, suite, textOf } from '../lib.mjs';
import { cardBack, counterfeit, feed, photo, readings } from '../fixtures.mjs';

const s = suite('report-ui');
const server = await serve();
const browser = await launch();

const TOUCH = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SIZES = [{ width: 390, height: 844 }, { width: 834, height: 1194 }];
const PHONE = { viewport: SIZES[0], contextOptions: TOUCH };

/* ------------------------------------------------------------------------ */
/* Reading the page                                                           */
/* ------------------------------------------------------------------------ */

/** Wait for a smooth scroll to come to rest: five frames in a row in the same place. */
const scrollRest = (page) => page.evaluate(() => new Promise((done) => {
  let last = -1, same = 0, left = 300;
  const look = () => {
    same = scrollY === last ? same + 1 : 0;
    last = scrollY;
    if (same >= 5 || !left--) done(Math.round(scrollY)); else requestAnimationFrame(look);
  };
  look();
}));

/** The price panel has its last figure, or there is none for this card. */
const priced = (page) => page.waitForFunction(() => {
  const p = document.getElementById('sec-price');
  return p.hidden || p.dataset.state !== 'pending';
}, null, { timeout: 30000 });

/** Scan a photo and wait until nothing on the report is still to come. */
async function report(page, file, opts) {
  const r = await scan(page, file, opts);
  if (r.outcome === 'report') await priced(page);
  await scrollRest(page);
  return r;
}

const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true).catch(() => false);
const shownNow = (page, id) => page.evaluate((x) => !document.getElementById(x).hidden, id);
const unfold = (page, open = true) => page.evaluate((o) => document.querySelectorAll('#results details').forEach((d) => { d.open = o; }), open);

/** Is a computed background fully opaque? */
const opaque = (bg) => {
  const parts = ((/rgba?\(([^)]+)\)/.exec(bg) || [])[1] || '0,0,0,0').split(',').map(parseFloat);
  return parts.length === 3 || parts[3] === 1;
};

/**
 * What sticks out of the screen at this width. Something inside a box of its
 * own that scrolls sideways is not sticking out; that is what the box is for.
 */
const tooWide = (page) => page.evaluate((limit) => {
  const out = [];
  if (document.documentElement.scrollWidth > limit) out.push('the page is ' + document.documentElement.scrollWidth + ' wide');
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.getClientRects().length || el.closest('svg') !== null && el.tagName !== 'svg') continue;
    const r = el.getBoundingClientRect();
    if (r.right <= limit + 0.5 && r.left >= -0.5) continue;
    let box = el.parentElement;
    while (box && !['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(box).overflowX)) box = box.parentElement;
    if (!box || box === document.body || box === document.documentElement) out.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.left) + ' to ' + Math.round(r.right));
  }
  return out;
}, page.viewportSize().width);

/**
 * Every control on screen that is smaller than a finger, 44 by 44 (small), and
 * every one whose area is partly something else's (lost): each is asked for at
 * its four edges, where a neighbour could otherwise take the tap. A link in the
 * middle of a sentence is as tall as the sentence, and is left out, and so is
 * what the enlarged view covers while it is open.
 */
const smallTargets = (page) => page.evaluate(() => {
  const small = [], lost = [], big = document.getElementById('inspector');
  let looked = 0;
  for (const el of (big.hidden ? document : big).querySelectorAll('button, a[href], summary, input, select')) {
    if (!el.getClientRects().length || !el.checkVisibility() || el.disabled) continue;
    const words = [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && words) continue;
    looked++;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect(), name = (el.id || el.className || el.tagName) + ' "' + el.textContent.replace(/\s+/g, ' ').trim().slice(0, 24) + '"';
    if (r.width < 43.5 || r.height < 43.5) small.push(name + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const gone = [['top', cx, r.top + 3], ['bottom', cx, r.bottom - 3], ['left', r.left + 3, cy], ['right', r.right - 3, cy]].filter(([, x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return !(hit && (hit === el || el.contains(hit)));
    });
    if (gone.length) lost.push(name + ' covered at its ' + gone.map((l) => l[0]).join(', '));
  }
  return { looked, small, lost };
});

/** The sections on screen, top to bottom, and which fold each is in. */
const layout = (page) => page.evaluate(() => {
  const seen = [...document.querySelectorAll('#results section, #results details#report-details')].filter((el) => !el.closest('[hidden]'));
  return {
    order: [...document.getElementById('results').children].filter((el) => !el.hidden).map((el) => el.id),
    tops: [...document.getElementById('results').children].filter((el) => !el.hidden).map((el) => Math.round(el.getBoundingClientRect().top + scrollY)),
    folded: Object.fromEntries(seen.map((el) => [el.id, (el.parentElement.closest('details') || { id: '' }).id])),
    open: [...document.querySelectorAll('#results details')].filter((d) => d.open).map((d) => d.id || d.textContent.trim().slice(0, 20)),
  };
});

/** The enlarged view as it stands. The picture is told by a few of its own pixels, since two of the three are the same size. */
const inspector = (page) => page.evaluate(() => {
  const c = document.getElementById('inspect-canvas'), views = ['card', 'official', 'photo'];
  const px = c.width ? c.getContext('2d').getImageData(0, 0, c.width, c.height).data : [];
  let sum = 0;
  for (let i = 0; i < px.length; i += 4 * 997) sum = (sum * 31 + px[i] + px[i + 1] * 3 + px[i + 2] * 7) % 1000000007;
  return {
    open: !document.getElementById('inspector').hidden, w: c.width, h: c.height, picture: sum,
    at: c.style.transform, zoom: document.getElementById('zoom-label').textContent, note: document.getElementById('inspect-note').textContent,
    on: views.filter((v) => document.getElementById('btn-view-' + v).getAttribute('aria-pressed') === 'true').join(),
    can: views.filter((v) => !document.getElementById('btn-view-' + v).disabled),
  };
});

const chart = (page) => page.evaluate(() => {
  const box = document.querySelector('#history-panel .price-chart'), t = (el) => el.textContent.replace(/\s+/g, ' ').trim();
  if (!box) return null;
  const svg = box.querySelector('svg');
  return {
    ranges: [...box.querySelectorAll('.seg button')].map((b) => t(b)), on: [...box.querySelectorAll('.seg button[aria-pressed=true]')].map((b) => t(b)),
    points: (box.querySelector('path.line').getAttribute('d').match(/[ML]/g) || []).length,
    amount: t(box.querySelector('.chart-read b')), day: t(box.querySelector('.chart-read span')), label: svg.getAttribute('aria-label'),
    levels: [...box.querySelectorAll('text.tick[text-anchor=end]')].map(t), drawn: svg.viewBox.baseVal.width, wide: Math.round(svg.getBoundingClientRect().width),
    rows: [...box.querySelectorAll('table.readings tr')].map((r) => [...r.children].map(t)), now: t(document.getElementById('price-now')),
  };
});

const pile = (page) => page.evaluate(() => {
  const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  return {
    shown: !document.getElementById('sec-bulk').hidden, intro: t(document.getElementById('bulk-intro')), foot: t(document.getElementById('bulk-foot')),
    rows: [...document.querySelectorAll('#bulk-list li')].map((li) => ({ rank: t(li.querySelector('.rank')), name: t(li.querySelector('.nm')), line: t(li.querySelector('.mt')),
      warn: [...li.querySelectorAll('.mt.warn')].map(t).join(' | '), price: t(li.querySelector('.val span')) || t(li.querySelector('.val')), basis: t(li.querySelector('.val small')),
      focus: li.contains(document.activeElement), top: li.getBoundingClientRect().top })),
  };
});
const amount = (text) => Number(((/\$([\d,]*\d(?:\.\d+)?)/.exec(text) || [])[1] || 'x').replace(/,/g, ''));
const day = (text) => Date.parse(text + ' UTC') / 86400000;

/** Which side of the frame offer something on the page is. */
const sides = (page) => page.evaluate(() => {
  const offer = document.getElementById('sec-reframe');
  const side = (id) => (offer.compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_PRECEDING ? 'above' : 'below');
  return { shown: !offer.hidden, says: document.getElementById('reframe-note').textContent.replace(/\s+/g, ' ').trim(), list: side('candidates'), card: side('rectified'),
    edges: !!ALIGN.detected };
});
const points = (says, what) => (new RegExp(what + ' (above|below)').exec(says) || [])[1];

/* ------------------------------------------------------------------------ */
/* What the page asks of the network, over the whole suite                    */
/* ------------------------------------------------------------------------ */

const asked = [];
/** Open the app with every request it makes to anybody else written down. */
const open = (opts) => openApp(browser, server, { shards: true, ...opts, beforeLoad: (page) => page.on('request', (q) => {
  const url = new URL(q.url());
  if (/^https?:$/.test(url.protocol) && url.origin !== server.base) asked.push({ host: url.hostname, method: q.method(), sent: (q.postDataBuffer() || '').length });
}) });
const errors = [];

try {
  /* ====================================================================== */
  /* One page, a settled card, at both widths                                 */
  /* ====================================================================== */
  {
    const app = await open(PHONE), { page } = app;
    const atBoth = async (what, look) => {
      const out = [];
      for (const size of SIZES) {
        await page.setViewportSize(size);
        await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
        for (const f of await look(size)) out.push(what + ' at ' + size.width + ': ' + f);
      }
      await page.setViewportSize(SIZES[0]);
      return out;
    };
    const wide = [], small = [], covered = [];
    let looked = 0;
    const measure = async (what) => {
      wide.push(...await atBoth(what, () => tooWide(page)));
      small.push(...await atBoth(what, async () => { const m = await smallTargets(page); looked += m.looked; covered.push(...m.lost.map((x) => what + ': ' + x)); return m.small; }));
    };
    await measure('the first screen');

    s.section('a settled card: the sections, and what is folded away');
    const first = await report(page, await photo('swsh45-18'));
    const at = await layout(page);
    s.check('the answers come first, then the worth, whether it is real and what grade it would get, then the working',
      at.order.join() === 'sec-summary,sec-price,sec-verdict,sec-grade,report-details' && at.tops.every((y, i) => !i || y > at.tops[i - 1]), at.order.join(' ') + ' at ' + at.tops.join(' '));
    s.check('every fold is closed when the report opens', first.outcome === 'report' && at.open.length === 0, at.open.join() || 'none open');
    const inWorking = ['sec-quality', 'sec-identify', 'sec-signals', 'sec-limits'].filter((id) => at.folded[id] !== 'report-details');
    s.check('the working is in its fold, the list of cards with it, and the foil and the fine print in theirs',
      inWorking.length === 0 && at.folded['sec-surface'] === 'deeper' && at.folded['sec-vision'] === 'deeper', JSON.stringify(at.folded));

    // Two of the checks said "below" of something that is above them, in a fold of its own.
    const led = await page.evaluate(() => {
      const say = (id) => { const x = LAST_RESULT.report.signals.find((q) => q.id === id); return x ? JSON.stringify(x) : ''; }, fold = document.getElementById('deeper');
      return { surface: say('surface'), vision: say('vision'), fold: fold.querySelector('summary').textContent, under: fold.closest('section').querySelector('.eyebrow').textContent, button: document.getElementById('btn-surface-start').textContent, title: document.querySelector('#sec-vision h3').textContent,
        quality: document.getElementById('quality-intro').textContent };
    });
    s.check('the two checks that want something of the reader say where to find them, by the names that stand there', [led.surface, led.vision].every((t) => /open \\"Go deeper\\" under \\"Is it real\?\\"/.test(t)) && led.fold.startsWith('Go deeper') && led.under === 'Is it real?' &&
      led.surface.includes(led.button) && led.vision.includes(led.title), led.fold + ' | ' + led.under + ' | ' + led.surface.slice(0, 80));
    s.check('and the photo is said to be good enough for the checks that go by it, not that nothing was limited by it', /^As a whole the photo is sharp, free of glare and large enough\. Where a part of the card could not be read all the same, its check says so\.$/.test(led.quality), led.quality);

    s.section('the chart: its ranges, its readings and its table');
    const c = await chart(page);
    const archive = readings('swsh45-18', 'Holofoil');
    const table = c.rows.map(([d, a]) => ({ day: day(d), amount: amount(a) }));
    const today = liveRecord('swsh45-18') || liveRecord('swsh4.5-18');
    const missing = archive.filter((p) => !table.some((r) => r.day === Date.parse(p.date) / 86400000 && Math.abs(r.amount - p.amount) < 0.006));
    s.check('its table holds every reading in the archive, and the last row is the first', archive.length > 20 && missing.length === 0 &&
      table.every((r, i) => !i || r.day < table[i - 1].day), archive.length + ' in the archive, ' + table.length + ' rows, ' + missing.length + ' missing');
    s.check('and today\'s price on top of them', Math.abs(table[0].amount - today.pricing.tcgplayer.holofoil.marketPrice) < 0.006 && table.length <= archive.length + 1,
      c.rows[0].join(' ') + '; the live price is ' + today.pricing.tcgplayer.holofoil.marketPrice);
    const newest = table[0].day, faults = [], drawn = [];
    for (const [name, span] of [['6 months', 183], ['1 year', 366], ['All', Infinity]]) {
      await page.click('#history-panel .seg button:text-is("' + name + '")');
      const now = await chart(page), want = table.filter((r) => newest - r.day <= span);
      drawn.push(name + ' ' + now.points);
      if (now.on.join() !== name) faults.push(name + ' pressed, ' + (now.on.join() || 'none') + ' lit');
      if (now.points !== want.length) faults.push(name + ' draws ' + now.points + ' of ' + want.length);
      if (!now.label.includes(c.rows[want.length - 1][0])) faults.push(name + ' is not said to start on ' + c.rows[want.length - 1][0]);
    }
    s.check('each range draws the readings inside it, is lit alone, and says the day it starts', faults.length === 0, faults.join('; ') || drawn.join(', '));
    const rest = await chart(page);
    s.check('left alone it reads the last day, at the price the panel gives', rest.amount === rest.now && rest.day === rest.rows[0][0], rest.amount + ' ' + rest.day + '; the panel says ' + rest.now);
    await page.focus('#history-panel svg');
    await page.keyboard.press('ArrowLeft');
    const left = await chart(page);
    await page.keyboard.press('ArrowRight');
    const right = await chart(page);
    s.check('the arrow keys read it a day at a time', left.day === rest.rows[1][0] && right.day === rest.rows[0][0], left.day + ', then ' + right.day);
    const plot = await page.locator('#history-panel svg').boundingBox();
    await page.mouse.move(plot.x + 54, plot.y + plot.height / 2);
    const start = await chart(page);
    await page.mouse.move(plot.x + 54, plot.y - 200);
    const gone = await chart(page);
    s.check('pointing at its left end reads the first day, and leaving it reads today again', start.day === rest.rows[rest.rows.length - 1][0] && gone.day === rest.day,
      start.day + ', then ' + gone.day);
    const scale = await atBoth('drawn', async () => {
      await until(page, () => { const v = document.querySelector('#history-panel svg'); return Math.abs(v.viewBox.baseVal.width - v.getBoundingClientRect().width) < 2; });
      const now = await chart(page);
      return Math.abs(now.drawn - now.wide) < 2 && now.wide > 300 ? [] : [now.drawn + ' shown ' + now.wide];
    });
    s.check('it is drawn at the size it is shown at, so its lettering is not scaled', scale.length === 0, scale.join('; ') || 'at 390 and at 834');

    s.section('the keyboard, and what one card leaves behind for the next');
    await page.focus('#price-conditions .chip:nth-child(2)');
    await page.keyboard.press('Enter');
    const chipFocus = await page.evaluate(() => { const a = document.activeElement; return { on: a.getAttribute('aria-pressed'), at: [...document.getElementById('price-conditions').children].indexOf(a) }; });
    s.check('choosing a condition leaves the keyboard on it', chipFocus.at === 1 && chipFocus.on === 'true', JSON.stringify(chipFocus));
    const ring = await page.evaluate(() => { const st = getComputedStyle(document.activeElement); return st.outlineStyle + ' ' + st.outlineWidth; });
    s.check('and where the keyboard is can be seen', /^solid [1-9]/.test(ring), ring);
    await page.evaluate(() => { document.getElementById('report-details').open = true; });
    await page.fill('#search', 'pikachu');
    const typed = await until(page, () => document.querySelectorAll('#search-results .cand').length > 0);
    await measure('a report with its folds open, before');
    const second = await report(page, await photo('base1-4'));
    const next = await page.evaluate(() => ({ value: document.getElementById('search').value, listed: document.querySelectorAll('#search-results .cand').length }));
    s.check('a search typed on one card is gone from the next card\'s report', typed && second.outcome === 'report' && next.value === '' && next.listed === 0, JSON.stringify(next));
    s.check('and the folds opened on it are closed again', !(await page.evaluate(() => document.getElementById('report-details').open || document.getElementById('price-asked').open)));
    const kept = await chart(page);
    s.check('but how far back the chart looks is kept', kept.on.join() === 'All', kept.on.join());
    s.check('no line of the chart\'s scale is below nothing, and no two read the same',
      kept.levels.length > 1 && kept.levels.every((l) => !/-|−/.test(l)) && new Set(kept.levels).size === kept.levels.length, kept.levels.join(' '));

    await unfold(page);
    await measure('a report with every fold open');
    await unfold(page, false);

    /* -------------------------------------------------------------------- */
    s.section('the card enlarged');
    const back0 = await page.evaluate(() => { window.__sameDocument = true; window.__report = LAST_RESULT; scrollTo({ top: 0, behavior: 'instant' }); return document.getElementById('sum-worth').textContent; });
    await page.focus('#btn-inspect');
    await page.keyboard.press('Enter');
    const own = await inspector(page);
    const inside = await page.evaluate(() => document.getElementById('inspector').contains(document.activeElement));
    const strays = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const stray = await page.evaluate(() => { const a = document.activeElement; return a === document.body || document.getElementById('inspector').contains(a) ? '' : a.id || a.tagName; });
      if (stray) strays.push(stray);
    }
    s.check('opening it puts the keyboard in it, and Tab never reaches what it covers', inside && strays.length === 0,
      (inside ? 'in it' : 'still behind it') + (strays.length ? '; Tab reached ' + [...new Set(strays)].join(' ') : ''));
    const cover = await page.evaluate(() => {
      const box = document.getElementById('inspector'), missed = [];
      for (const x of [2, innerWidth / 2, innerWidth - 2]) for (let y = 2; y < innerHeight; y += 40) if (!box.contains(document.elementFromPoint(x, y))) missed.push(Math.round(x) + ',' + y);
      return { missed, paint: ['inspector', 'inspect-bar', 'inspect-stage', 'inspect-note'].map((id) => getComputedStyle(document.getElementById(id)).backgroundColor) };
    });
    s.check('it covers the whole screen, and nothing shows through it', cover.missed.length === 0 && cover.paint.every(opaque), (cover.missed.join(' ') || 'every point') + '; ' + cover.paint.join(' '));

    const zoomed = [];
    await page.click('#btn-zoom-in');
    await page.click('#btn-zoom-in');
    const stage = await page.locator('#inspect-stage').boundingBox();
    await page.mouse.move(stage.x + 150, stage.y + 200);
    await page.mouse.down();
    await page.mouse.move(stage.x + 110, stage.y + 260, { steps: 3 });
    await page.mouse.up();
    zoomed.push(await inspector(page));
    await page.click('#btn-view-official');
    zoomed.push(await inspector(page));
    await page.click('#btn-view-card');
    zoomed.push(await inspector(page));
    await page.click('#btn-view-photo');
    const whole = await inspector(page);
    const source = await page.evaluate(() => ({ w: LAST_RESULT.sourceImage.width, h: LAST_RESULT.sourceImage.height }));
    s.check('it has three pictures, your card, the official one and your photo, and says which is on',
      own.can.length === 3 && [zoomed[0], zoomed[1], whole].map((v) => v.on).join() === 'card,official,photo' && new Set([zoomed[0].picture, zoomed[1].picture, whole.picture]).size === 3 &&
        whole.w === source.w && whole.h === source.h && new Set([zoomed[0].note, zoomed[1].note, whole.note]).size === 3,
      [zoomed[0], zoomed[1], whole].map((v) => v.on + ' ' + v.w + 'x' + v.h).join(', '));
    s.check('the zoom and the place stay put between your card and the official one', parseInt(zoomed[0].zoom, 10) > 150 && zoomed[0].at !== own.at &&
      zoomed.every((v) => v.at === zoomed[0].at && v.zoom === zoomed[0].zoom) && zoomed[2].picture === zoomed[0].picture, zoomed.map((v) => v.on + ' ' + v.zoom + ' ' + v.at.replace(/(\.\d)\d+/g, '$1')).join(' | '));
    s.check('your photo, which is another size, is shown whole', whole.zoom === '100%', whole.zoom);
    await page.click('#btn-view-official');
    await page.click('#btn-zoom-fit');
    await measure('the card enlarged');

    await page.click('#btn-inspect-close');
    await page.locator('#price-conditions').scrollIntoViewIfNeeded();
    const y0 = await scrollRest(page);
    await page.evaluate(() => openInspector('card'));
    for (const sel of ['#inspect-bar', '#inspect-note', '#inspect-stage']) {
      const b = await page.locator(sel).boundingBox();
      await page.mouse.move(b.x + b.width - 12, b.y + b.height - 5);
      await page.mouse.wheel(0, 700);
    }
    await page.keyboard.press('End');
    const y1 = await scrollRest(page);
    s.check('the page behind it holds still, whatever is scrolled or pressed', y0 > 100 && y1 === y0, 'at ' + y0 + ', then ' + y1);

    /* -------------------------------------------------------------------- */
    s.section('Back closes what was opened, and never leaves the scanner');
    const state = () => page.evaluate(() => ({ same: window.__sameDocument === true, big: !document.getElementById('inspector').hidden, report: !document.getElementById('results').hidden,
      start: !document.getElementById('capture-target').hidden, kept: LAST_RESULT === window.__report, worth: document.getElementById('sum-worth').textContent,
      y: Math.round(scrollY), held: getComputedStyle(document.documentElement).overflowY })).catch((e) => ({ error: e.message.split('\n')[0] }));
    // Caught: where Back leaves the page, the evaluate's own context goes with it.
    const go = (n, fn) => page.evaluate((k) => history.go(k), n).catch(() => {}).then(() => until(page, fn));
    await go(-1, () => document.getElementById('inspector').hidden);
    const b1 = await state();
    s.check('Back closes the enlarged card, on the report where it was left', b1.same && !b1.big && b1.report && b1.y === y0 && b1.held !== 'hidden', JSON.stringify({ ...b1, worth: '' }));
    // Where Back did not close it, the checks after this one still get their turn.
    if (b1.big) await page.evaluate(() => hideInspector());
    const dead = [];
    for (const how of ['Close', 'Escape']) {
      await page.click('#btn-compare');
      if (!(await shownNow(page, 'inspector'))) dead.push('it did not open for ' + how);
      if (how === 'Close') await page.click('#btn-inspect-close'); else await page.keyboard.press('Escape');
      if (!(await until(page, () => document.getElementById('inspector').hidden && navView() === 'report'))) dead.push(how + ' left a step behind');
    }
    const home = await page.evaluate(() => document.activeElement.id);
    s.check('closing it leaves the keyboard on the button that opened it', home === 'btn-compare', home || 'nowhere');
    await go(-1, () => document.getElementById('results').hidden);
    const b2 = await state();
    s.check('closed by its button or Escape it leaves no step behind: one Back is the scanner, with the report kept',
      dead.length === 0 && b2.same && !b2.report && b2.start && b2.kept, dead.join('; ') || JSON.stringify({ ...b2, worth: '' }));
    await go(1, () => !document.getElementById('results').hidden);
    const b3 = await state();
    s.check('and Forward puts the same report back', b3.same && b3.report && b3.kept && b3.worth === back0, JSON.stringify({ ...b3, worth: b3.worth && b3.worth.slice(0, 20) }));

    /* -------------------------------------------------------------------- */
    s.section('a pile, card by card');
    const notAPhoto = join(GENERATED_DIR, 'not-a-photo-v1.jpg');
    mkdirSync(GENERATED_DIR, { recursive: true });
    if (!existsSync(notAPhoto)) writeFileSync(notAPhoto, 'This is a text file, not a photograph.\n');
    await page.setInputFiles('#file-bulk', [await photo('xy7-54', { source: await cardBack() }), await photo('swsh45-18'), notAPhoto,
      await photo('base1-58', { source: await counterfeit('base1-58', 'hue', { deg: 100 }) }), await photo('xy7-54')]);
    await page.waitForFunction(() => !document.getElementById('sec-bulk').hidden, null, { timeout: 120000 });
    await scrollRest(page);
    const p0 = await pile(page), row = (p, name) => p.rows.find((r) => r.name === name) || {};
    s.check('every photo has a row, with the card\'s name, set and number', p0.rows.length === 5 && /Shining Fates · 18\/72/.test(row(p0, 'Cinderace V').line) &&
      /Ancient Origins · 54\/98/.test(row(p0, 'Gardevoir').line) && /Base Set · 58\/102/.test(row(p0, 'Pikachu').line), p0.rows.map((r) => r.name + ' (' + r.line + ')').join(', '));
    const worths = p0.rows.map((r) => amount(r.price)), n = worths.filter((v) => v > 0).length;
    s.check('the dearest first, and what has no price last, with no price made up for it', n === 3 && worths.slice(0, n).every((v, i) => !i || v <= worths[i - 1]) &&
      p0.rows.slice(n).every((r) => !/\d/.test(r.price)) && p0.rows.every((r, i) => r.rank === String(i + 1)), p0.rows.map((r) => r.price).join(' '));
    s.check('the counts and the total are those of the rows', new RegExp('^5 photos, 3 ').test(p0.intro) && Math.abs(amount(p0.foot) - worths.slice(0, n).reduce((a, b) => a + b, 0)) < 1,
      p0.intro.slice(0, 40) + ' | ' + p0.foot.slice(0, 40));
    s.check('the copy in it says to look closer, and the good ones say nothing', /look closer|red flags/i.test(row(p0, 'Pikachu').warn) && !row(p0, 'Cinderace V').warn && !row(p0, 'Gardevoir').warn,
      p0.rows.map((r) => r.name + ': ' + (r.warn || 'nothing')).join(', '));
    s.check('a card\'s back is called that, and a file that is no photo is not identified', !!row(p0, 'The back of a card').name && !!row(p0, 'Not identified').name);
    await measure('the pile');

    const openRow = async (name) => {
      await page.evaluate(() => { window.__prev = LAST_RESULT; });
      await page.click('#bulk-list li:has(.nm:text-is("' + name + '")) button');
      return page.waitForFunction(() => !document.getElementById('sec-error').hidden || (LAST_RESULT !== window.__prev && !document.getElementById('results').hidden), null, { timeout: 60000 })
        .then(() => priced(page)).then(() => scrollRest(page)).then(() => true).catch(() => false);
    };
    await openRow('Cinderace V');
    const full = { name: await textOf(page, '#sum-name'), price: await textOf(page, '#price-now'), back: await shownNow(page, 'btn-pile') };
    s.check('a row opens that card\'s own report, at the same price', full.name === 'Cinderace V' && full.price === row(p0, 'Cinderace V').price && full.back, JSON.stringify(full));
    await page.click('#price-conditions .chip:nth-child(3)');
    const worn = await page.evaluate(() => ({ name: document.querySelector('#price-conditions .chip[aria-pressed=true] span').textContent, price: document.getElementById('price-now').textContent.trim() }));
    await page.click('#btn-pile');
    await until(page, () => !document.getElementById('sec-bulk').hidden);
    const p1 = await pile(page), mine = row(p1, 'Cinderace V');
    s.check('the button back to the pile brings along the condition chosen there', p1.shown && worn.price !== full.price && mine.price === worn.price && mine.basis.includes(worn.name),
      worn.name + ' at ' + worn.price + '; the row says ' + mine.price + ' ' + mine.basis);
    s.check('and the keyboard and the screen are on that row', mine.focus === true && mine.top > 0 && mine.top < SIZES[0].height, 'at ' + Math.round(mine.top) + ', focused: ' + mine.focus);
    await openRow('The back of a card');
    const other = await textOf(page, '#sum-name');
    await go(-1, () => !document.getElementById('sec-bulk').hidden);
    s.check('Back from a card\'s report is the pile again', other === 'The back of a card' && (await pile(page)).shown && !(await shownNow(page, 'results')), other);
    await openRow('Not identified');
    const wrong = { error: await textOf(page, '#error-text'), way: await page.evaluate(() => document.getElementById('btn-pile').getClientRects().length > 0) };
    if (wrong.way) await page.click('#btn-pile');
    s.check('a row that is no photo says so, with the way back to the pile beside it', wrong.error.length > 10 && wrong.way && (await until(page, () => !document.getElementById('sec-bulk').hidden && document.getElementById('sec-error').hidden)), JSON.stringify(wrong));
    await go(-1, () => document.getElementById('sec-bulk').hidden);
    const end = await state();
    s.check('and Back from the pile is the scanner', end.same && end.start && !end.report && !(await pile(page)).shown, JSON.stringify({ ...end, worth: '' }));

    /* -------------------------------------------------------------------- */
    s.section('every screen above, at 390 and at 834 wide');
    s.check('nothing is wider than the screen', wide.length === 0, wide.join('; ') || 'first screen, report, enlarged card and pile');
    s.check('every control is 44 pixels each way', looked > 150 && small.length === 0, small.join('; ') || looked + ' looked at');
    s.check('and the whole of it is its own: no neighbour lies over its edges', looked > 150 && covered.length === 0, covered.join('; ') || looked + ' looked at');
    errors.push(...app.errors);
    await app.close();
  }

  /* ====================================================================== */
  s.section('a card that is not settled, and the offer to fix the frame');
  {
    const app = await open(PHONE), { page } = app;
    await setAside(page, ['sm12-241', 'sm12-101']);
    await report(page, await photo('sm12-241'));
    const at = await layout(page), offer = await sides(page);
    s.check('the list of cards stands right under the answers, out of the fold', at.order.slice(0, 2).join() === 'sec-summary,sec-identify' && at.folded['sec-identify'] === '', at.order.join(' '));
    s.check('the offer says the edges were found, and points to the list and to the card where they are', offer.shown && offer.edges && /found automatically/i.test(offer.says) &&
      points(offer.says, 'matches') === offer.list && points(offer.says, 'card') === offer.card, 'the list is ' + offer.list + ', the card ' + offer.card + ' | ' + offer.says);
    const wide = await tooWide(page);
    s.check('and that report fits the screen too', wide.length === 0, wide.join('; '));
    await page.evaluate(() => { window.__sameDocument = true; window.__report = LAST_RESULT; });
    await page.click('#btn-reframe');
    const align = await page.evaluate(() => ({ shown: !document.getElementById('sec-align').hidden, report: !document.getElementById('results').hidden }));
    const fits = await tooWide(page), fingers = await smallTargets(page);
    s.check('it opens the photo with the frame on it, and that fits as well', align.shown && !align.report && fits.length === 0 && !fingers.small.length && !fingers.lost.length, [...fits, ...fingers.small, ...fingers.lost].join('; ') || JSON.stringify(align));
    await page.evaluate(() => history.back()).catch(() => {});
    await until(page, () => document.getElementById('sec-align').hidden);
    const st = await page.evaluate(() => ({ same: window.__sameDocument === true, align: !document.getElementById('sec-align').hidden,
      start: !document.getElementById('capture-target').hidden, kept: LAST_RESULT === window.__report })).catch((e) => ({ error: e.message }));
    s.check('Back from there is the scanner, with the report kept', st.same && !st.align && st.start && st.kept, JSON.stringify(st));

    // A small card in a big photo, whose edges nothing found: the frame is only a guess.
    await page.evaluate(() => { window.detectCard = () => null; window.frameByCard = async () => null; });
    const guess = await report(page, await photo('sm12-241', { fill: 0.3 })), blind = await sides(page);
    s.check('where no edges were found, and nothing like a card between them, it says so and asks for the frame', guess.asked && blind.shown && !blind.edges && /nothing with the edges of a card/i.test(blind.says) &&
      /put the frame/i.test(blind.says) && !/found automatically|matches/i.test(blind.says) && await page.locator('#candidates .cand').count() === 0, blind.says);
    // The same, had the guess landed near enough to the card for the list to be worth reading.
    await page.evaluate(() => { LAST_RESULT.empty = false; writeReframeNote(LAST_RESULT); });
    const near = await sides(page);
    s.check('where the guess found something, it says that it was a guess, and points to the list', /not found/i.test(near.says) && !/found automatically/i.test(near.says) && points(near.says, 'matches') === near.list, near.says);
    errors.push(...app.errors);
    await app.close();
  }
  {
    // Every picture refused, so that the page has to try each place it knows,
    // and no picture confirms the card.
    const app = await open({ ...PHONE, references: 'missing' }), { page } = app;
    await report(page, await photo('swsh45-18'));       // two printings of one drawing: every address of both is tried
    await report(page, await photo('swsh4-188'));
    const offer = await sides(page), where = await layout(page);
    s.check('a card settled without its picture is offered it in one plain line, not sent to a list that is folded away', where.folded['sec-identify'] === 'report-details' && offer.shown && /found automatically/i.test(offer.says) && !/above|below/.test(offer.says), offer.says);
    errors.push(...app.errors);
    await app.close();

    const sure = await open(PHONE);
    await report(sure.page, await photo('swsh45-18'));
    s.check('and one its picture confirmed is not offered it at all', (await textOf(sure.page, '#sum-name')) === 'Cinderace V' && !(await sides(sure.page)).shown);

    /* -------------------------------------------------------------------- */
    s.section('what the header and the footer say reaches the network');
    const header = await textOf(sure.page, 'header'), footer = await textOf(sure.page, 'footer');
    errors.push(...sure.errors);
    await sure.close();
    const hosts = [...new Set(asked.map((q) => q.host))].sort();
    // The name in front of the ending is how a reader knows a company: tcgdex, tcgplayer, pokemontcg.
    const unnamed = hosts.filter((h) => !footer.toLowerCase().includes(h.split('.').slice(-2)[0].replace(/-cdn$/, '')));
    s.check('every host the page asked in this suite is named in the footer', hosts.length >= 4 && unnamed.length === 0, hosts.join(', ') + (unnamed.length ? '; not named: ' + unnamed.join(', ') : ''));
    s.check('the header says that the picture and the price are looked up, and the footer that they can tell which card it was',
      /picture/i.test(header) && /price/i.test(header) && /look(ed|s)? (it |them )?up/i.test(header) && /which (one|card)/i.test(footer), header.slice(-150));
    s.check('and, as both say, no photo left the device: nothing was sent, only asked for', asked.length > 20 && asked.every((q) => q.method === 'GET' && !q.sent), asked.length + ' requests');

    const keyed = await open({ ...PHONE, storage: { 'pcs.anthropic.key': 'sk-ant-verify-0000', 'pcs.vision.model': 'claude-verify' } });
    const before = asked.length;
    await report(keyed.page, await photo('swsh45-18'));
    await until(keyed.page, () => !LAST_RESULT.report.signals.some((x) => x.id === 'vision' && x.pending));
    const sent = asked.slice(before).filter((q) => q.sent > 10000), panel = await textOf(keyed.page, '#sec-vision');
    s.check('with a key saved the photo goes to that key\'s provider and nobody else, as the panel says', sent.length > 0 && sent.every((q) => q.host === 'api.anthropic.com') &&
      /Anthropic/.test(panel) && /sent to the provider/i.test(panel), [...new Set(sent.map((q) => q.host + ' ' + q.sent + ' bytes'))].join(', '));
    // Said without a condition, it is untrue from the moment a key is saved.
    const promises = (await textOf(keyed.page, 'header') + ' ' + await textOf(keyed.page, 'footer')).split(/(?<=[.;])\s/).filter((x) => /stays on this device/i.test(x));
    s.check('and then nothing on the page promises, without exception, that the photo stays here', promises.length > 0 && promises.every((x) => /unless/i.test(x)), promises.join(' | '));
    errors.push(...keyed.errors);
    await keyed.close();
  }

  /* ====================================================================== */
  for (const [label, view, feedOpts] of [['an iPad, upright', { device: 'iPad Pro 11' }, {}], ['an iPad on its side', { device: 'iPad Pro 11 landscape' }, { width: 1440, height: 1080 }],
    ['a phone', PHONE, {}]]) {
    s.section('straight after a live capture, on ' + label);
    const live = await launch({ video: await feed('base1-4', feedOpts) });
    try {
      const app = await openApp(live, server, { shards: true, ...view, contextOptions: { ...(view.contextOptions || {}), permissions: ['camera'] } }), { page } = app;
      if (!(await until(page, () => CAM.running))) await page.click('#capture-target').catch(() => {});
      const got = await page.waitForFunction(() => LAST_RESULT && !document.getElementById('results').hidden, null, { timeout: 60000 }).then(() => true).catch(() => false);
      await scrollRest(page);
      const at = await page.evaluate(() => {
        const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; }, h = document.getElementById('cam-hint');
        return { vh: innerHeight, next: r('btn-scan-next'), name: r('sum-name'), hint: { text: h.textContent, needs: h.scrollWidth, has: h.clientWidth,
          out: h.getBoundingClientRect().right > document.getElementById('viewfinder').getBoundingClientRect().right } };
      });
      s.check('the card\'s name and the button for the next card are both on screen', got && at.next.bottom > at.next.top && at.next.top >= 0 && at.next.bottom <= at.vh && at.name.top >= 0 && at.name.bottom <= at.vh,
        'button ' + at.next.top + ' to ' + at.next.bottom + ', name ' + at.name.top + ' to ' + at.name.bottom + ', of ' + at.vh);
      if (label === 'a phone') {
        s.check('the words over the viewfinder are shown whole', at.hint.text.length > 0 && at.hint.needs <= at.hint.has + 1 && !at.hint.out, '"' + at.hint.text + '" ' + at.hint.needs + ' of ' + at.hint.has);
        await page.evaluate(() => { window.__sameDocument = true; history.back(); }).catch(() => {});
        await until(page, () => document.getElementById('results').hidden);
        const back = await page.evaluate(() => ({ same: window.__sameDocument === true, report: !document.getElementById('results').hidden, armed: CAM.armed,
          camera: !document.getElementById('sec-camera').hidden })).catch((e) => ({ error: e.message }));
        s.check('Back is the viewfinder, ready for the next card', back.same && !back.report && back.armed && back.camera, JSON.stringify(back));
      }
      errors.push(...app.errors);
      await app.close();
    } finally {
      await live.close();
    }
  }

  s.section('isolation');
  s.check('no page threw anything in any of this', errors.length === 0, errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
