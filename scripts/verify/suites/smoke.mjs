/**
 * The harness itself works: the page loads from the local server, the lazy
 * corpus arrives, a photo goes in through the real file input and a report
 * comes out naming the right card — with nothing leaving the machine.
 *
 * If this suite fails, every other suite's result is suspect.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS, launch, openApp, scan, serve, serveAt, suite, waitForApp } from '../lib.mjs';
import { photo } from '../fixtures.mjs';

const s = suite('smoke');
const server = await serve();
const browser = await launch();
try {
  const app = await openApp(browser, server, { shards: true });
  const info = await app.page.evaluate(() => ({
    own: CORPUS.cards0, extra: CORPUS.extraLoaded, catalogue: CATALOGUE.cards, cards: CARDS.length,
  }));
  s.section('the page');
  s.check('the corpus island parses', info.own > 2000, info.own + ' cards');
  s.check('the lazy shards load from the served folder', info.extra > 0, '+' + info.extra);
  s.check('and so does the rest of the English catalogue', info.catalogue > 15000 && info.cards === info.own + info.extra + info.catalogue,
    '+' + info.catalogue + ', ' + info.cards + ' in all');

  s.section('a scan, end to end');
  const r = await scan(app.page, await photo('base1-4'));
  const top = r.summary && r.summary.top[0];
  s.check('a clean photo produces a report', r.outcome === 'report', r.outcome + (r.error ? ': ' + r.error : ''));
  s.check('without asking the reader to frame it', !r.asked, 'autoFramed=' + r.autoFramed);
  s.check('and names the card', top && top.id === 'base1-4',
    r.summary ? r.summary.top.map((c) => c.id + ' ' + (c.probability ?? 0).toFixed(3)).join(', ') : 'no summary');
  s.check('with a probability no higher than the display cap',
    top && top.probability > 0.5 && top.probability <= 0.99, top && top.probability);

  // Its host answers with the copy it has, however old, and fetches the new one behind it: opened after a change, the page shown was the one of the day before.
  s.section('an old copy of the page');
  const own = await app.page.evaluate(() => ({ build: BUILD, offered: !document.getElementById('newer').hidden, at: location.search })), beside = JSON.parse(readFileSync(join(DOCS, 'version.json'), 'utf8')).build;
  s.check('the page carries the number that stands beside it, asks for that, and stays', own.build === beside && /^[0-9a-f]{10}$/.test(beside) && server.requests.includes('/version.json') && !own.offered && own.at === '', own.build + ' and ' + beside);
  // What the host answers under the address with the number in it: the page of that number, or the old one still. `late` holds it back until the reader has begun.
  const NEW = '0123456789', renumbered = readFileSync(join(DOCS, 'index.html'), 'utf8').replace("'" + own.build + "'", "'" + NEW + "'");
  const old = async (answer, { got = true, touch = false } = {}) => {
    const loads = [];
    let letGo;
    const gate = new Promise((ok) => { letGo = ok; });
    const a = await openApp(browser, server, { beforeLoad: async (page, ctx) => {
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads.push(new URL(f.url()).search); });
      await ctx.route(/\/version\.json/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: answer }));
      await ctx.route(/\/index\.html[?]v=/, async (route) => { if (!route.request().isNavigationRequest()) await gate; return got ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: renumbered }) : route.continue(); });
    } });
    if (touch) await a.page.mouse.click(4, 4);
    letGo();
    if (!touch) await a.page.waitForURL(/[?]v=/, { timeout: 4000 }).catch(() => {});
    await waitForApp(a.page);
    await a.page.waitForTimeout(700);
    const offered = await a.page.evaluate(() => { const b = document.getElementById('btn-newer').getBoundingClientRect(); return b.width > 0 && b.height >= 44; }), before = loads.slice();
    if (offered) { await Promise.all([a.page.waitForURL(/[?]v=/, { timeout: 8000 }).catch(() => {}), a.page.click('#btn-newer')]); await waitForApp(a.page); }
    const out = { before, offered, after: loads.slice(), build: await a.page.evaluate(() => BUILD), errors: a.errors.slice() };
    await a.close();
    return out;
  };
  const other = JSON.stringify({ build: NEW }), stale = await old(other), notYet = await old(other, { got: false }), busy = await old(other, { touch: true }), none = await old('<!doctype html>not found');
  s.check('one that finds another number there fetches that page and then loads it, once', stale.after.join() === ',?v=' + NEW && stale.build === NEW && !stale.offered && !stale.errors.length, stale.after.map((q) => q || 'plain').join(' then ') + ', now ' + stale.build);
  s.check('but not while the host still answers with an old one', notYet.after.join() === '' && notYet.after.length === 1 && !notYet.offered && !notYet.errors.length, JSON.stringify(notYet));
  s.check('one that is in use by the time it has come is left alone, and offers it', busy.before.join() === '' && busy.before.length === 1 && busy.offered && busy.after.join() === ',?v=' + NEW && busy.build === NEW, JSON.stringify(busy));
  s.check('and where there is no number beside it, nothing happens', none.after.length === 1 && !none.offered && !none.errors.length, JSON.stringify(none));

  // Where this page is served, whatever is added to an address changes nothing: the number beside the page was as old a copy as the page, and so was the page asked for by it.
  const COMMIT = 'c0ffee'.padEnd(40, '0'), HOST = 'https://raw.githack.com/someone/pokemon_app/', PLAIN = HOST + 'claude/a-branch/docs/', open = { 'access-control-allow-origin': '*' };
  const hosted = async ({ from = PLAIN, number = NEW, commit = COMMIT, got = true } = {}) => {
    const asked = [], loads = [], files = [], fetched = [];
    const a = await openApp(browser, server, { origin: from, shards: true, beforeLoad: async (page, ctx) => {
      await serveAt(ctx, HOST + COMMIT + '/docs/', server);
      await ctx.route((url) => url.href.startsWith(HOST) && url.pathname.endsWith('/docs/index.html') && /[?](at|v)=/.test(url.search), (route) => { fetched.push(route.request().url().replace(HOST, '') + (route.request().isNavigationRequest() ? ' loaded' : ' fetched'));
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: got ? renumbered : '<!doctype html><title>External Content Notice</title>One more step' }); });
      page.on('request', (r) => (r.isNavigationRequest() ? loads : files).push(r.url()));
      await ctx.route(/^https:\/\/raw\.githubusercontent\.com\//, (route) => { asked.push(route.request().url().split('?')[0]); return route.fulfill({ status: 200, headers: open, contentType: 'application/json', body: JSON.stringify({ build: number }) }); });
      await ctx.route(/^https:\/\/api\.github\.com\//, (route) => { asked.push(route.request().url()); return route.fulfill({ status: commit ? 200 : 403, headers: open, contentType: 'text/plain', body: commit || '{"message":"API rate limit exceeded"}' }); });
    } });
    await a.page.waitForTimeout(900);
    await waitForApp(a.page);
    const out = { asked, fetched, build: await a.page.evaluate(() => BUILD), loads: loads.map((u) => u.replace(HOST, '')), files: files.filter((u) => /githack/.test(u)), at: a.page.url(), errors: a.errors.slice() };
    await a.close();
    return out;
  };
  const passed = await hosted(), current = await hosted({ number: own.build }), pinned = await hosted({ from: HOST + COMMIT + '/docs/' }), refused = await hosted({ commit: '' }), noticed = await hosted({ got: false });
  const page = 'claude/a-branch/docs/index.html', number = 'https://raw.githubusercontent.com/someone/pokemon_app/claude/a-branch/docs/version.json';
  s.check('on that host it asks GitHub for the newest number, fetches the new page by its commit, and then loads it', passed.build === NEW && passed.fetched.length === 2 && / fetched$/.test(passed.fetched[0]) && / loaded$/.test(passed.fetched[1]) && passed.asked.join() === number + ',https://api.github.com/repos/someone/pokemon_app/commits/claude/a-branch' && passed.loads.join() === page + ',' + COMMIT + '/docs/index.html?at=' + encodeURIComponent('/someone/pokemon_app/' + page) && !passed.errors.length, JSON.stringify([passed.asked, passed.loads, passed.errors]));
  s.check('which goes by the plain address from then on, and asks for the files beside it there', passed.at === PLAIN + 'index.html' && passed.files.length > 0 && passed.files.filter((u) => !/[?]at=/.test(u)).every((u) => u.startsWith(PLAIN)), passed.at + ', ' + passed.files.length + ' files');
  s.check('the newest one stays, and so does one opened by its commit, without asking', current.loads.join() === page && current.asked.join() === number && pinned.loads.join() === COMMIT + '/docs/index.html' && !pinned.asked.length, JSON.stringify([current.loads, current.asked, pinned.loads, pinned.asked]));
  s.check('where GitHub does not say which commit that is, it is asked for by its number, once', refused.loads.join() === page + ',' + page + '?v=' + NEW && refused.build === NEW && !refused.errors.length, JSON.stringify(refused.loads));
  s.check('and where something else comes in its place, as the notice of the host, the page stays as it is', noticed.loads.join() === page && noticed.build === own.build && noticed.fetched.length === 1 && !noticed.errors.length, JSON.stringify([noticed.loads, noticed.fetched]));

  s.section('isolation');
  s.check('no request left the machine', app.net.blocked.length === 0, app.net.blocked.slice(0, 3).join(' '));
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
