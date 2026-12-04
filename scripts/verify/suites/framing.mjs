/**
 * Which part of a photo gets read as the card.
 *
 *  - A card that FILLS the image — a tight crop, a screenshot, a scan — was
 *    framed on its artwork window or an inner panel and read as some other
 *    card, and the reader was never shown the frame. Now an automatic frame
 *    that yields an unsettled match is tried against the other frames there
 *    are, and the matcher's confidence decides (rescueFrame).
 *  - The pile path threw away a correct detection of any off-centre card and
 *    analysed the centred live-camera guide instead, so the same photo was
 *    right through one button and wrong through the other.
 */
import { CARDS_DIR, launch, openApp, scan, serve, suite } from '../lib.mjs';
import { photo } from '../fixtures.mjs';
import { join } from 'node:path';

const s = suite('framing');
const server = await serve();
const browser = await launch();

try {
  const app = await openApp(browser, server, { shards: true });
  const { page } = app;

  s.section('a card that fills the whole image');
  for (const id of ['base1-2', 'base1-4', 'base1-58']) {
    const r = await scan(page, join(CARDS_DIR, id + '.png'));
    const top = r.summary && r.summary.top[0];
    s.check(id + ' scanned as a bare card image is read as itself, with a score that settles it',
      top && top.id === id && top.score >= 0.8, top ? top.id + ' score ' + top.score.toFixed(3) + ' p ' + top.probability.toFixed(3) : r.outcome);
  }

  s.section('the pile reads an off-centre card the way the library button does');
  /** The pile's own pipeline on one photo, read directly. */
  const pile = (url) => page.evaluate(async (u) => {
    const blob = await (await fetch(u)).blob();
    const r = await analyzePhoto(new File([blob], 'p.jpg', { type: blob.type }));
    return { id: r.candidates[0] && r.candidates[0].card.id, score: r.candidates[0] && r.candidates[0].score,
      method: r.detection && r.detection.method };
  }, url);
  for (const [label, opts] of [['a quarter of the frame to the right', { dx: 0.25 }], ['up and to the left', { dx: -0.22, dy: -0.18 }]]) {
    const file = await photo('base1-4', { fill: 0.5, ...opts });
    const lib = await scan(page, file);
    const p = await pile(server.fixtureUrl(file));
    s.check('off-centre ' + label + ': the pile names the card the library button names',
      p.id === 'base1-4' && lib.summary && lib.summary.top[0].id === 'base1-4',
      'pile ' + p.id + ' (' + p.method + ', ' + (p.score || 0).toFixed(3) + ') vs library ' + (lib.summary && lib.summary.top[0].id));
  }
  const centred = await pile(server.fixtureUrl(await photo('base1-2')));
  s.check('a centred card is unchanged on the pile path', centred.id === 'base1-2', centred.id + ' ' + (centred.score || 0).toFixed(3));

  s.section('a card absent from the build is not "rescued" into another card');
  const absent = await scan(page, join(CARDS_DIR, 'sm12-241.png'));
  const at = absent.summary && absent.summary.top[0];
  s.check('nothing clears the confidence bar for a card that is not there', at && at.score < 0.8, at && at.id + ' ' + at.score.toFixed(3));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
