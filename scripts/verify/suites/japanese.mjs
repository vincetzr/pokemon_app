/**
 * Cards with another back: Japanese ones, and what a stack of cards makes of them.
 *
 * The back of a Japanese card has had the two logos of the English one since
 * 2001, with a ball between them. So it passed for the English one with something
 * lying over it, and every genuine card of today that came from Japan was told
 * "Look closer". And because a stack is put together by the order of its photos,
 * one card whose back was not known for one had each card after it graded by the
 * back of the next.
 *
 * The two designs are drawn (fixtures.japaneseBack). How well the page knows real
 * ones was measured on scans that are not in this repository (BACK_OTHER in the
 * template has the figures).
 */
import { launch, openApp, scan, serve, setAside, suite } from '../lib.mjs';
import { bareTable, cachedPicture, graded, japaneseBack, photo } from '../fixtures.mjs';
import { grades, made } from '../grades.mjs';

const s = suite('japanese');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app, { turned, look } = grades(page);
const fresh = () => page.evaluate(() => startAfresh());
const psa = (r) => (r.est ? 'PSA ' + r.est.grades.psa : 'no grade');

try {
  const zard = await made('base1-4'), pika = await made('base1-58'), worn = await made('back', { grade: 'hp', seed: 3 }), mint = await made('back');
  const cinder = await photo('swsh45-18', { bg: 'dark', fill: 0.62 });
  const FRENCH = await cachedPicture('https://assets.tcgdex.net/fr/base/base1/33/high.png'), frOne = await photo('fr-base1-33', { source: FRENCH, bg: 'dark', fill: 0.62 }), frTwo = await photo('fr-base1-33', { source: FRENCH, bg: 'desk', fill: 0.7, angle: 3 });

  s.section('a Japanese back');
  const theirs = {};
  for (const era of ['now', 'old']) theirs[era] = await photo('japanese-back-' + era, { source: await japaneseBack(era), bg: 'dark', fill: 0.62 });
  for (const [era, opts] of [['now', { bg: 'desk', fill: 0.55, angle: 8 }], ['now', { bg: 'pale', fill: 0.6, angle: 180, blur: 2.5 }], ['old', { bg: 'cloth', fill: 0.6, angle: -7 }]]) theirs[era + ' ' + opts.bg] = await photo('japanese-back-' + era, { source: await japaneseBack(era), ...opts });
  const lone = {};
  for (const [k, file] of Object.entries(theirs)) { await fresh(); lone[k] = { ...await look(file), what: await page.evaluate(() => document.getElementById('sum-what').textContent) }; }
  s.check('is known for one, in either design, on any table, askew, soft or upside down, and nothing is held against it', Object.values(lone).every((r) => r.name === 'The back of a card' && /^It is the one Japanese cards have/.test(r.what) && /^Not checked\. There is no official picture of a Japanese back here/.test(r.real) && !/closer/i.test(r.real) && /^None: Japanese cards have a back this page cannot read\./.test(r.sum)),
    Object.entries(lone).map(([k, r]) => k + ': ' + r.real.slice(0, 40)).join(' | '));
  await fresh();
  const own = await look(frOne), theirsAfter = await look(theirs.now), blueNext = await look(worn), pikaNext = await look(pika);
  s.check('it goes to the card in another language before it, casts no doubt on that, and takes the grade off the list: the blue one scanned next is not its own', own.ask === 'Scan its back' && /in another language/.test(theirsAfter.name) && /^None: Japanese cards have a back this page cannot read\. Its back is the photo you just took\./.test(theirsAfter.sum) &&
    theirsAfter.ask === 'Not its back? Scan it' && !/closer/i.test(theirsAfter.real) && blueNext.name === 'The back of a card' && pikaNext.name === 'Pikachu' && pikaNext.from === 'before' && pikaNext.est.level < 5, theirsAfter.sum + ' | then ' + blueNext.name + ', ' + pikaNext.name + ' ' + psa(pikaNext));
  await fresh();
  const english = await look(pika), stray = await look(theirs.now), stillPika = await look(cinder);
  s.check('an English card does not take it for its own: it is a report by itself', english.ask === 'Scan its back' && stray.name === 'The back of a card' && !stillPika.back, stray.name + ', then ' + stillPika.name + ' ' + psa(stillPika));
  await fresh();
  await look(pika);
  const claimed = await turned(theirs.now);
  s.check('unless the reader says that it is: an English card with a Japanese back is a doubt', /^Look closer\. This is the back Japanese cards have, and this card is in English\.$/.test(claimed.real) && !claimed.est && claimed.ask === 'Scan its back again', claimed.real);

  // Back first, with cards among them that are not graded: from there on every card was graded by the back of the next.
  s.section('a stack gone through back first, with cards in it that are not graded');
  const tableTop = await bareTable('dark'), slabbed = await photo('base1-4', { source: await graded('base1-4'), fill: 0.8 }), tell = (r) => r.name + ' ' + psa(r);
  for (const [name, order] of [['a Japanese card whose front is taken twice', [theirs.now, frOne, frTwo]], ['a photo of the bare table between its back and its front', [theirs.old, tableTop, frOne]], ['a graded one of which only the front is scanned', [slabbed]]]) {
    await fresh();
    await look(mint); const first = await look(zard), among = [];
    for (const f of order) { if (f === tableTop) await scan(page, f); else among.push(await look(f)); }
    const nextBack = await look(worn), next = await look(pika);
    s.check(name + ': it gets no grade, and the next card has its own back', first.from === 'before' && !among[among.length - 1].est && nextBack.name === 'The back of a card' && next.name === 'Pikachu' && next.from === 'before' && next.est.level < 5, tell(first) + ', ' + among.map(tell).join(', ') + ', ' + tell(next));
  }
  // One pair back first, and then a card nobody can name before a French one, front first.
  await fresh();
  await look(mint); await look(zard);
  const unlisted = await setAside(page, ['sm12-241']);
  await scan(page, await photo('sm12-241', { bg: 'dark', fill: 0.62 }));
  const nameless = await page.evaluate(() => document.getElementById('sum-name').textContent);
  await look(frOne);
  const frBack = await look(worn), afterIt = await look(pika);
  s.check('a French card after one that nobody could name takes the blue back that follows it, and the next card does not', unlisted > 0 && nameless === 'Not settled' && /in another language/.test(frBack.name) && frBack.est && frBack.est.level < 5 && !afterIt.back && !afterIt.est, tell(frBack) + ', then ' + tell(afterIt));

  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
