/**
 * The harness itself works: the page loads from the local server, the lazy
 * corpus arrives, a photo goes in through the real file input and a report
 * comes out naming the right card — with nothing leaving the machine.
 *
 * If this suite fails, every other suite's result is suspect.
 */
import { launch, openApp, scan, serve, suite } from '../lib.mjs';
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

  s.section('isolation');
  s.check('no request left the machine', app.net.blocked.length === 0, app.net.blocked.slice(0, 3).join(' '));
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
