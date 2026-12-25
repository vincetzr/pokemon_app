/**
 * The harness itself works: the page loads from the local server, the lazy
 * corpus arrives, a photo goes in through the real file input and a report
 * comes out naming the right card — with nothing leaving the machine.
 *
 * If this suite fails, every other suite's result is suspect.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS, launch, openApp, scan, serve, suite, waitForApp } from '../lib.mjs';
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
  const old = async (answer, touch) => {
    const loads = [];
    let letGo;
    const gate = new Promise((ok) => { letGo = ok; });
    const a = await openApp(browser, server, { beforeLoad: async (page, ctx) => {
      page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads.push(new URL(f.url()).search); });
      await ctx.route(/\/version\.json/, async (route) => { await gate; await route.fulfill({ status: 200, contentType: 'application/json', body: answer }); });
    } });
    if (touch) await a.page.mouse.click(4, 4);
    letGo();
    if (!touch) await a.page.waitForURL(/[?]v=/, { timeout: 4000 }).catch(() => {});
    await waitForApp(a.page);
    await a.page.waitForTimeout(700);
    const offered = await a.page.evaluate(() => { const b = document.getElementById('btn-newer').getBoundingClientRect(); return b.width > 0 && b.height >= 44; }), before = loads.slice();
    if (offered) { await Promise.all([a.page.waitForURL(/[?]v=/, { timeout: 8000 }).catch(() => {}), a.page.click('#btn-newer')]); await waitForApp(a.page); }
    const out = { before, offered, after: loads.slice(), errors: a.errors.slice() };
    await a.close();
    return out;
  };
  const stale = await old('{"build":"0123456789"}', false), busy = await old('{"build":"0123456789"}', true), none = await old('<!doctype html>not found', false);
  s.check('one that finds another number there loads the new page, past any copy, and does not go on doing so when that is an old one too', stale.after.join() === ',?v=0123456789' && !stale.offered && !stale.errors.length, stale.after.map((q) => q || 'plain').join(' then '));
  s.check('one that is in use by then is left alone, and offers it', busy.before.join() === '' && busy.before.length === 1 && busy.offered && busy.after.join() === ',?v=0123456789', JSON.stringify(busy));
  s.check('and where there is no number beside it, nothing happens', none.after.length === 1 && !none.offered && !none.errors.length, JSON.stringify(none));

  s.section('isolation');
  s.check('no request left the machine', app.net.blocked.length === 0, app.net.blocked.slice(0, 3).join(' '));
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
