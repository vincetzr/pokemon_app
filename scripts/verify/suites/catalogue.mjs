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
  const pids = await page.evaluate(() => LAST_RESULT.candidates.slice(0, 2).map((c) => c.card.conditions && c.card.conditions.productId));
  s.check('confidently — no second copy of the same product beside it',
    top && top[0].probability >= 0.9 && pids[0] !== pids[1],
    top && top[0].probability.toFixed(3) + ' then ' + (top[1] && top[1].id) + ' (products ' + pids.join(' / ') + ')');
  await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
  const worth = await textOf(page, '#sum-worth');
  s.check('so its price opens without asking which printing', !/not which PRINTING/.test(worth) && /\$/.test(worth), worth.slice(0, 100));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
