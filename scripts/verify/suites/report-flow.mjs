/**
 * The report as the owner asked for it: the price chart and the authenticity,
 * on screen, without hunting — and a way to scan the next card.
 *
 * Every check here was a fault found on an iPad viewport: after a confident
 * scan the chart stayed behind a closed fold and a tap; the summary told the
 * reader to "tap it below" with nothing below to tap; a tapped card's price
 * opened thousands of pixels off-screen; after any photo there was no control
 * that started another scan; an absent card was listed as its nearest stranger
 * at "99% sure"; two quick taps drew one card's history under the other's.
 */
import { launch, openApp, scan, serve, suite, textOf } from '../lib.mjs';
import { photo, wornCard } from '../fixtures.mjs';

const s = suite('report-flow');
const server = await serve();
const browser = await launch();

const vis = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q);
  if (!el || el.closest('[hidden]')) return false;
  const d = el.closest('details');
  if (d && !d.open && !el.matches('summary')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}, sel);
const topOf = (page, sel) => page.evaluate((q) => { const el = document.querySelector(q); return el ? el.getBoundingClientRect().top + scrollY : null; }, sel);
const inDetails = (page, sel) => page.evaluate((q) => !!document.querySelector(q).closest('#report-details'), sel);

try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;

  /* ---------- a confident scan: price and chart, no tap ------------------- */
  s.section('a confident scan');
  const r1 = await scan(page, await photo('base1-4'));
  await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
  await page.waitForFunction(() => !document.getElementById('sec-history').hidden, null, { timeout: 30000 }).catch(() => {});
  s.check('the card is named at once', r1.summary && r1.summary.top[0].id === 'base1-4' &&
    /Charizard/.test(await textOf(page, '#sum-worth')), r1.summary && r1.summary.top[0].probability);
  s.check('its price opens by itself, without a tap', await vis(page, '#sec-price'), await textOf(page, '#price-as-card'));
  s.check('and so does its price chart', await vis(page, '#sec-history') && await page.evaluate(() => !!document.querySelector('#history-panel svg')),
    (await textOf(page, '#history-panel') || '').slice(0, 60));
  const order = { summary: await topOf(page, '#sec-summary'), price: await topOf(page, '#sec-price'),
    history: await topOf(page, '#sec-history'), verdict: await topOf(page, '#sec-verdict') };
  s.check('in the order asked for: summary, price, chart, then authenticity',
    order.summary < order.price && order.price < order.history && order.history < order.verdict, JSON.stringify(order));
  const worth = await textOf(page, '#sum-worth');
  s.check('the summary no longer points at a tap that is not there', !/Tap it below/.test(worth), worth.slice(0, 90));
  // Base and Shadowless are the same picture, so this card is named and its
  // printing asked: the printings to choose between are the next thing to do,
  // and sit right under the summary rather than folded away.
  const placed = await page.evaluate(() => ({
    afterSummary: document.getElementById('sec-summary').nextElementSibling === document.getElementById('sec-identify'),
    asks: /not which PRINTING/.test(document.getElementById('sum-worth').textContent),
  }));
  s.check('a printing in doubt puts the printings to choose between right under the summary',
    placed.asks && placed.afterSummary && !(await inDetails(page, '#candidates')), JSON.stringify(placed));
  const settledScan = await scan(page, await photo('swsh45-18'));
  await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
  s.check('a card settled outright keeps the candidate list folded away as working',
    settledScan.summary && settledScan.summary.top[0].id === 'swsh45-18' && await inDetails(page, '#candidates') &&
      !(await page.evaluate(() => document.getElementById('report-details').open)),
    settledScan.summary && settledScan.summary.top[0].id + ' ' + settledScan.summary.top[0].probability.toFixed(3));
  await scan(page, await photo('base1-4'));
  s.check('the frame offer is not shown once the official image confirmed it',
    await page.evaluate(() => {
      const ok = (LAST_RESULT.report.signals || []).some((x) => x.id === 'reference' && x.status === 'ok');
      return !ok || document.getElementById('sec-reframe').hidden;
    }));

  /* ---------- the next card ------------------------------------------------ */
  s.section('scanning another');
  s.check('after a photo there is a visible way to scan another card', await vis(page, '#btn-reset'), await textOf(page, '#btn-reset'));
  await page.click('#btn-reset');
  await page.waitForTimeout(300);
  s.check('and it brings back the ways to pick a photo', await vis(page, '#btn-library'));

  /* ---------- a card absent from the build ---------------------------------- */
  s.section('a card that is not in the build');
  const absent = await wornCard('sm12-241');   // Cosmic Eclipse is not baked in
  await scan(page, await photo('sm12-241', { source: absent.path }));
  const rowsSure = await page.evaluate(() => [...document.querySelectorAll('#candidates .cand')].map((b) => b.textContent.replace(/\s+/g, ' ')));
  s.check('its nearest strangers are not listed as "% sure"', rowsSure.length > 0 && rowsSure.every((t) => !/sure/.test(t)), rowsSure[0]);
  const scale = await textOf(page, '#id-scale');
  s.check('and the page says the ranking is by resemblance only', /resemblance only/.test(scale) && !/means what it sounds like/.test(scale), scale.slice(0, 80));
  s.check('no price is quoted for it', !(await vis(page, '#sec-price')) && /could not settle/.test(await textOf(page, '#sum-worth')));
  s.check('the list to pick from sits right under the summary, outside the fold',
    !(await inDetails(page, '#candidates')) && await vis(page, '#candidates') &&
    (await topOf(page, '#sec-identify')) < (await topOf(page, '#sec-verdict')));
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.click('#candidates .cand');
  await page.waitForTimeout(900);
  const priceTop = await page.evaluate(() => document.getElementById('sec-price').getBoundingClientRect().top);
  const vh = await page.evaluate(() => innerHeight);
  s.check('tapping one opens its price ON SCREEN', await vis(page, '#sec-price') && priceTop > -40 && priceTop < vh * 0.6, 'price top ' + Math.round(priceTop) + ' of ' + vh);

  /* ---------- two quick taps: only the second draws ---------------------- */
  s.section('two quick taps');
  // Hold the FIRST tapped card's history bucket back, so it lands last.
  const first = await page.evaluate(() => [...document.querySelectorAll('#candidates .cand')].length);
  const ids = await page.evaluate(() => LAST_RESULT.candidates.slice(0, 2).map((c) => c.card.id));
  const bucketOf = (id) => page.evaluate((x) => (typeof historyBucket === 'function' ? historyBucket(x) : null), id);
  let delayed = 0;
  await app.ctx.route('**/history/hist-*.json', async (route) => {
    delayed++;
    if (delayed === 1) await new Promise((r) => setTimeout(r, 2500));
    route.continue();
  });
  await page.evaluate(() => { HISTORY_CACHE.clear(); });
  const cands = await page.$$('#candidates .cand');
  if (first >= 2 && cands.length >= 2) {
    await cands[0].click();
    await page.waitForTimeout(100);
    await cands[1].click();
    await page.waitForTimeout(4000);
    const charts = await page.evaluate(() => document.querySelectorAll('#history-panel svg').length);
    const asCard = await textOf(page, '#price-as-card');
    const pressed = await page.evaluate(() => [...document.querySelectorAll('#candidates .cand')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'));
    s.check('a slow history for the first tap never draws under the second', charts <= 1, charts + ' chart(s); ' + ids.join(' then '));
    s.check('and the price shown is for the card tapped last', pressed === 1, 'pressed #' + pressed + ' — ' + asCard);
  } else {
    s.skip('a slow history for the first tap never draws under the second', 'fewer than two candidates');
    s.skip('and the price shown is for the card tapped last', 'fewer than two candidates');
  }
  await app.ctx.unroute('**/history/hist-*.json');
  void bucketOf;

  /* ---------- a single photo through the pile button --------------------- */
  s.section('one photo through the pile button');
  await page.click('#btn-reset').catch(() => {});
  await scan(page, await photo('base1-4'));
  const before = await page.evaluate(() => LAST_RESULT.candidates[0].card.id);
  await page.evaluate(() => { window.__prev = LAST_RESULT; });
  await page.setInputFiles('#file-bulk', await photo('base1-58'));
  await page.waitForFunction(() => {
    const sh = (id) => !document.getElementById(id).hidden;
    return sh('sec-error') || sh('sec-align') || (sh('results') && LAST_RESULT !== window.__prev);
  }, null, { timeout: 120000 });
  if (await vis(page, '#sec-align')) { await page.click('#btn-analyse'); await page.waitForFunction(() => LAST_RESULT !== window.__prev, null, { timeout: 120000 }); }
  const after = await page.evaluate(() => ({ id: LAST_RESULT.candidates[0].card.id, w: ALIGN.source && ALIGN.source.width, h: ALIGN.source && ALIGN.source.height }));
  s.check('it reports the photo picked, not the one before', before === 'base1-4' && after.id === 'base1-58', before + ' then ' + after.id);
  s.check('and the frame on offer belongs to that photo', !!after.w, after.w + 'x' + after.h);

  /* ---------- a detector failure is not a hang ---------------------------- */
  s.section('a detector failure');
  // A top-level function declaration is a property of the global object, so
  // replacing it on window replaces what the page calls.
  await page.evaluate(() => {
    window.__realDetect = detectCard; window.__throws = 0;
    window.detectCard = () => { window.__throws++; throw new Error('forced'); };
  });
  await page.setInputFiles('#file-library', await photo('base1-2'));
  const settled = await page.waitForFunction(() => {
    const sh = (id) => !document.getElementById(id).hidden;
    return (sh('sec-align') || sh('sec-error') || (sh('results') && document.getElementById('sec-progress').hidden)) ? true : false;
  }, null, { timeout: 30000 }).then(() => true).catch(() => false);
  const throws = await page.evaluate(() => window.__throws);
  s.check('if detection throws, the page offers the frame or an error instead of hanging',
    throws > 0 && settled && (await page.evaluate(() => document.getElementById('sec-progress').hidden)),
    'detector threw ' + throws + ' time(s); aligner shown ' + (await vis(page, '#sec-align')));
  await page.evaluate(() => { window.detectCard = window.__realDetect; });

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
