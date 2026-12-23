/**
 * The catalogue the matcher searches, as the page assembles it.
 *
 * 546 TCGplayer products were in it twice — once under the page's own
 * pokemontcg.io id, once in a shard under a TCGplayer id — and every match on
 * one of them split between the two copies, so no card in 151, Prismatic
 * Evolutions or Crown Zenith could ever read as settled. And the lazily loaded
 * files were cached forever under URLs that never changed, so a fixed shard
 * could not reach a browser that had the old one.
 */
import { launch, openApp, scan, serve, suite, textOf } from '../lib.mjs';
import { photo } from '../fixtures.mjs';

const s = suite('catalogue');
const server = await serve();
const browser = await launch();

try {
  const app = await openApp(browser, server, { shards: true });
  const { page } = app;

  s.section('one entry per product');
  const cat = await page.evaluate(() => {
    const seen = new Map(), dup = [];
    for (const c of CARDS) {
      const pid = c.conditions && c.conditions.productId;
      if (pid == null) continue;
      if (seen.has(String(pid))) dup.push(seen.get(String(pid)) + ' / ' + c.id);
      else seen.set(String(pid), c.id);
    }
    return { total: CARDS.length, extra: CORPUS.extraLoaded, dup, note: (document.getElementById('corpus-extra') || {}).textContent || '' };
  });
  s.check('no TCGplayer product appears twice once the shards have loaded', cat.dup.length === 0,
    cat.total + ' cards; ' + (cat.dup.slice(0, 3).join(', ') || 'no duplicates'));
  s.check('the shards still add the sets the page does not carry', cat.extra > 2500, '+' + cat.extra);
  const setsInNote = Number((cat.note.match(/covering (\d+) further set/) || [])[1]);
  const setsAdded = await page.evaluate(() => new Set(CARDS.slice(CARDS.length - CORPUS.extraLoaded).map((c) => c.setName)).size);
  s.check('and the note counts the sets actually added', setsInNote === setsAdded, cat.note);

  s.section('what each card is sold as');
  const sold = await page.evaluate(() => {
    const by = new Map(), of = (id) => { const c = CARDS.find((k) => k.id === id); return c ? productOf(c) : 'no such card'; };
    for (const c of CARDS) { const p = productOf(c); if (p) by.set(p, (by.get(p) || new Set()).add(family(c))); }
    return { shared: [...by].filter(([, f]) => f.size > 1).map(([p, f]) => p + ': ' + [...f].join(' = ')), none: CARDS.filter((c) => !productOf(c)).length,
      radiant: of('bw11-RC22'), plain: of('bw11-28'), vault: of('sma-SV49'), promo: of('xyp-XY124') };
  });
  // Checked against TCGplayer's own lists by scripts/match-products.mjs. A card
  // with another's product has another's price, and one with none has no price.
  s.check('no two cards are one TCGplayer product, but for the Trainer Kits, which are sold that way',
    sold.shared.length <= 4 && sold.shared.every((x) => /: tk-/.test(x) && x.split(' = ').every((f, i) => i === 0 || f.startsWith('tk-'))), sold.shared.join('; ') || 'none');
  s.check('and all but a handful have one, the promos and the Shiny Vault among them', sold.none <= 20 && [sold.vault, sold.promo].every((p) => /^\d+$/.test(p)), sold.none + ' without');
  s.check('the two Reshirams of one set are two products', sold.radiant === '88712' && sold.plain === '88709', 'RC22 ' + sold.radiant + ', 28 ' + sold.plain);

  s.section('versioned, so a fix reaches a browser that cached the old files');
  const shardReq = server.requests.filter((p) => p.startsWith('/corpus/'));
  s.check('the shard index and shards are requested', shardReq.length >= 2, shardReq.length + ' requests');
  const urls = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\/corpus\/|\/history\//.test(u)));
  s.check('every shard URL carries the shard version', urls.filter((u) => /\/corpus\//.test(u)).every((u) => /\?v=/.test(u)),
    urls.find((u) => /\/corpus\//.test(u)) || 'none');

  s.section('a card from 151 now reads as settled');
  const r = await scan(page, await photo('sv3pt5-6'));
  const top = r.summary && r.summary.top;
  s.check('Charizard ex (151) is named', top && top[0].id === 'sv3pt5-6', top && top.slice(0, 3).map((c) => c.id + ' ' + c.probability.toFixed(3)).join(', '));
  // The runner-up may share the name and number (the Japanese 151 Charizard ex
  // is #6/165 too) — what must not happen is the SAME product twice.
  const pair = await page.evaluate(() => LAST_RESULT.candidates.slice(0, 2).map((c) => ({
    pid: c.card.conditions && c.card.conditions.productId, lang: c.card.language || 'English', name: c.card.name,
    name90: c.nameProbability })));
  // Confident about the CARD, with no second copy of the same product beside
  // it. Which of its two printings — the English 151 or the Japanese SV2a,
  // the same picture with different words — is a separate question the camera
  // cannot settle (scripts/verify/suites/matching.mjs), so it is not held to
  // a 90% printing share: the duplicate split this guards was a different thing.
  s.check('confidently — no second copy of the same product beside it',
    top && pair[0].name90 >= 0.9 && pair[0].pid !== pair[1].pid,
    top && 'card ' + (pair[0].name90 || 0).toFixed(3) + '; printing ' + top[0].probability.toFixed(3) + ' then ' +
      (top[1] && top[1].id) + ' (products ' + pair.map((x) => x.pid).join(' / ') + ')');
  await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
  const worth = await textOf(page, '#sum-worth');
  const priceOpen = await page.evaluate(() => !document.getElementById('sec-price').hidden);
  s.check('so its price opens at once — asking which printing only between real printings',
    priceOpen && /\$/.test(worth) && (!/not which PRINTING/.test(worth) || (pair[1].name === pair[0].name && pair[1].lang !== pair[0].lang)),
    worth.slice(0, 100));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
