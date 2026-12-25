/**
 * What was found about a card stays with that card, whatever is scanned next.
 *
 * A back says nothing of whose it is, so the page goes by the order things are
 * scanned in, and people do not keep to one: they start with the back, go
 * through a whole stack, take a blurred photo again, stop at a card in its
 * holder, leave for the pile in the middle. Each scene here once ended with a
 * card graded by another card's back, or with what the reader had found by hand
 * forgotten, and nothing on the page looked amiss.
 *
 * (grading-sides.mjs has the plain cases, and what is said of the photos;
 * retakes.mjs a photo that is taken again.)
 */
import { launch, openApp, openDetails, scan, serve, setAside, suite } from '../lib.mjs';
import { bareTable, cachedPicture, cardBack, graded, japaneseBack, lamp, lit, photo, scanOf } from '../fixtures.mjs';
import { grades, made } from '../grades.mjs';

const s = suite('pairing');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app, { settled, state, turned, look } = grades(page);
const until = (fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const fresh = () => page.evaluate(() => startAfresh());
const tapped = () => page.evaluate(() => [...document.querySelectorAll('#grade-flaws [aria-pressed=true], #hands [aria-pressed=true]')].filter((b) => b.getClientRects().length).map((b) => b.dataset.key).join());
const psa = (r) => (r.est ? 'PSA ' + r.est.grades.psa : 'no grade');

try {
  const zard = await made('base1-4'), pika = await made('base1-58'), worn = await made('back', { grade: 'hp', seed: 3 }), mint = await made('back'), soft = await made('back', { blur: 4.4 });
  const cinder = await photo('swsh45-18', { bg: 'dark', fill: 0.62 });

  s.section('the back first, and something found on it by hand');
  await look(mint);
  await page.click('#grade-flaws [data-key="creases-2"]');
  await page.click('#hands [data-key="light-bad"]');
  const alone = await state(), front = await look(zard);
  s.check('the front scanned next has the back, and the answers given about the same card', front.from === 'before' && await tapped() === 'light-bad,creases-2' && front.est.grades.psa <= 3 && /Red flags/.test(front.real) && /Red flags/.test(alone.real), psa(front) + ', ' + front.real);
  const other = await look(pika);
  s.check('and the card after that has none of it', !other.back && !other.est && await tapped() === '' && !/Red flags/.test(other.real), other.sum);

  s.section('a stack gone through back first, the first back out of focus');
  await fresh();
  const order = [];
  for (const file of [soft, zard, mint, pika, worn, cinder]) order.push(await look(file));
  const [, one, , two, , three] = order;
  s.check('every other card still gets its own back, and not the next one\'s', !one.est && two.from === 'before' && two.est.level > 8 && three.from === 'before' && three.est.level < 5,
    [one, two, three].map((r) => r.name + ' ' + psa(r)).join(', '));
  s.check('and the first is asked for its back again', one.ask === 'Scan its back again' && /its back is too soft|does not look like the back/.test(one.sum), one.sum + ' [' + one.ask + ']');

  s.section('a back doubted, and photographed again as the page asks');
  await fresh();
  await look(zard);
  const label = await look(await photo('back', { source: await cardBack({ covered: '#e8e2d0' }), bg: 'dark', fill: 0.62 }));
  const clear = await look(mint), next = await look(pika);
  s.check('the second photo takes the place of the first on the same card, and the doubt goes', label.name === 'Charizard' && /Look closer/.test(label.real) && clear.name === 'Charizard' && !/Look closer/.test(clear.real) && !!clear.est, label.real + ' | then ' + clear.real);
  s.check('and the next card does not get either', !next.back && !next.est, next.sum);

  s.section('a card that is not graded, and the backs before and after it');
  await fresh();
  const japanese = await photo('tcg-566351', { source: await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/566351_in_1000x1000.jpg'), bg: 'dark', fill: 0.62 });
  await look(worn);
  const japan = await look(japanese);
  s.check('a Japanese card is not given the English back scanned before it', japan.top === 'tcg-566351' && !japan.back && !/front and back/.test(japan.real), japan.real);
  await look(worn);
  const after = await look(pika);
  s.check('and the back scanned after it is not passed on to the next card', !after.back && !after.est, after.sum);

  s.section('cards in other languages');
  await fresh();
  const FRENCH = await cachedPicture('https://assets.tcgdex.net/fr/base/base1/33/high.png'), frOne = await photo('fr-base1-33', { source: FRENCH, bg: 'dark', fill: 0.62 }), frTwo = await photo('fr-base1-33', { source: FRENCH, bg: 'desk', fill: 0.7, angle: 3 });
  // The English one, with a lamp on its text: its name and its number are read, and its text could be read on a better photo.
  const kakuna = await look(await photo('base1-33', { source: await lit('base1-33-text-lamp', await scanOf('base1-33'), lamp('text')), bg: 'dark', fill: 0.62 })), its = await turned(mint), abroad = await look(frOne);
  s.check('a French copy scanned after the English card is not that card photographed again: it has neither its name, nor its price, nor its back', kakuna.name === 'Kakuna' && !!its.est && /in another language/.test(abroad.name) && /^No price/.test(abroad.worth) && !abroad.back && !abroad.est && abroad.ask === 'Scan its back',
    kakuna.name + ' ' + psa(its) + ' then ' + abroad.name + ': ' + abroad.worth.slice(0, 40) + ' ' + abroad.sum);
  const openThen = await page.evaluate(() => leftOpen(LAST_RESULT)), frWorn = await turned(worn), copy = await look(frTwo);
  s.check('and a second French copy does not get the back of the first, whose photo had left nothing open', !openThen && !!frWorn.est && frWorn.est.level < 5 && /in another language/.test(copy.name) && !copy.back && !copy.est && copy.ask === 'Scan its back', psa(frWorn) + ' then ' + psa(copy) + ': ' + copy.sum);
  // Out of focus a French Zapdos is not known to be in another language, and its text is as good as the English one.
  const frBird = async (blur) => photo('fr-base1-16', { source: await cachedPicture('https://assets.tcgdex.net/fr/base/base1/16/high.png'), bg: 'dark', fill: 0.62, blur });
  await look(await frBird(5));
  await turned(worn);
  const softly = await page.evaluate(() => ({ open: leftOpen(LAST_RESULT), foreign: !!LAST_RESULT.foreign, blurry: LAST_RESULT.quality.tooBlurry })), clearly = await look(await frBird(0));
  s.check('while one that was out of focus keeps its back when it is photographed again', softly.open && softly.blurry && !softly.foreign && /in another language/.test(clearly.name) && !!clearly.est && clearly.from === 'kept', JSON.stringify(softly) + ' then ' + clearly.name + ' ' + psa(clearly) + ' ' + clearly.from);

  // Half the cards of a collector may be Japanese. Their back of today has the logos of the English one, and every one was told "Look closer. Something covers part of the back".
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

  s.section('a photo of the front taken again');
  await fresh();
  await look(await made('base1-4', { blur: 3 }));
  await turned(worn);
  await page.click('#grade-flaws [data-key="creases-1"]');
  const blurred = await state(), again = await look(zard);
  s.check('the page asks for it again, and the back, the grade and the answers are still there after it', await page.evaluate(() => LAST_RESULT.back.from === 'kept') && !!again.est && again.est.grades.psa <= 4 && await tapped() === 'creases-1' && /Its back is the one you scanned earlier\./.test(again.sum) && again.ask === 'Not its back? Scan it',
    psa(blurred) + ' then ' + psa(again) + ': ' + again.sum);
  const another = await look(pika);
  s.check('another card scanned after that starts afresh', !another.back && !another.est && await tapped() === '', another.sum);

  s.section('a front nobody could name, and its back');
  await fresh();
  const gone = unlisted;       // the card is off the page's list already
  await scan(page, await photo('sm12-241', { bg: 'dark', fill: 0.62 }));
  const nobody = await page.evaluate(() => ({ name: document.getElementById('sum-name').textContent, reframe: document.getElementById('sec-reframe').getClientRects().length > 0 }));
  const joined = await look(mint);
  s.check('that a back was read is said, and what is missing for a grade; the frame can still be adjusted, on the front\'s photo', gone > 0 && nobody.name === 'Not settled' && joined.name === 'Not settled' && /Its back is the photo you just took\. Settle which card it is, and its grade opens here\./.test(joined.sum) && joined.reframe === nobody.reframe &&
    await page.evaluate(() => !LAST_RESULT.frame || ALIGN.source === LAST_RESULT.frame.source), joined.sum);

  s.section('the pile');
  await fresh();
  await look(worn);
  const pile = async () => { await page.setInputFiles('#file-bulk', [zard.file, pika.file]); await until(() => !document.getElementById('sec-bulk').hidden, null, 120000); };
  await pile();
  const clean = await look(cinder);
  s.check('a back scanned before a pile is not given to the card scanned after it', !clean.back && !clean.est, clean.sum);
  await pile();
  const open = async (name) => {
    await page.evaluate(() => { window.__prev = LAST_RESULT; });
    await page.locator('#bulk-list li').filter({ has: page.locator('.nm', { hasText: new RegExp('^' + name + '$') }) }).first().locator('button').click();
    await until(() => LAST_RESULT !== window.__prev && !document.getElementById('results').hidden, null, 60000);
    await settled();
    return state();
  };
  await open('Charizard');
  // Left for the pile while the back is still being read.
  await page.setInputFiles('#file-back', (await photo('back', { source: await cardBack({ hue: 90 }), bg: 'dark', fill: 0.62 })));
  await page.click('#btn-pile');
  const kept = await until(() => PILE.rows.some((r) => r.had && r.had.back)), row = await page.evaluate(() => { const r = PILE.rows.find((r) => r.had && r.had.back); return r && { name: r.name, state: r.had.back.state, doubt: r.doubt, line: [...document.querySelectorAll('#bulk-list li')].map((li) => li.textContent).find((t) => t.includes(r.name)) }; });
  s.check('a back that finishes reading after its card was left for the pile is kept with it, and so is its doubt', kept && row.name === 'Charizard' && row.state === 'differs' && row.doubt === 'Look closer' && /Look closer/.test(row.line), JSON.stringify(row));

  s.section('the shape chosen for the card in the photo');
  await fresh();
  await look(zard);
  const shape = await page.evaluate(async () => {
    const R = LAST_RESULT, card = CARDS.find((c) => c.id === 'base4-4'), out = [];
    const tap = (label) => [...document.querySelectorAll('#price-conditions .chip')].find((b) => b.textContent.startsWith(label)).click();
    tap('Moderately Played');
    await showWorth(card, R); out.push(WORTH.condition);
    await showWorth(CARDS.find((c) => c.id === 'base1-4'), { ...R, sourceImage: null }); out.push(WORTH.condition);
    // Not chosen, but what was found on the card in the photo: that is the card's too, whichever printing it is taken for.
    Object.assign(WORTH, { condition: 'NM', shaped: false, photo: R.sourceImage });
    R.flaws = { creases: 2 };
    await showWorth(card, R); out.push(WORTH.condition);
    R.flaws = undefined;
    await showWorth(CARDS.find((c) => c.id === 'base1-4'), R); out.push(WORTH.condition);
    return out;
  });
  s.check('it stays when another printing is tapped for the same photo, and not for another; and so does what was found on it', shape.join() === 'MP,NM,HP,NM', shape.join(' then '));

  s.section('a clean front beside a clean back, on four tables');
  const said = [];
  for (const bg of ['cloth', 'pale', 'desk', 'dark']) { await fresh(); await look(await made('base1-58', { bg })); said.push([bg, await turned(mint)]); }
  s.check('no table makes a front without white look worse than its back', said.every(([, r]) => r.est && !r.est.torn && !/looks far worse/.test(r.side)), said.map(([bg, r]) => bg + ' ' + r.est.level.toFixed(1)).join(', '));

  s.section('a photo no card is found in, and the card looked up by hand');
  await fresh();
  await look(zard);
  await scan(page, await bareTable('dark'));
  const bare = await page.evaluate(() => document.getElementById('sum-name').textContent);
  await openDetails(page);
  await page.fill('#search', 'pikachu 58');
  await page.locator('#search-results .cand').filter({ hasText: /Base Set · 58\/102/ }).first().click();
  await until(() => namedCard(LAST_RESULT, chosenCard(LAST_RESULT)) && !WORTH.pending);
  await settled();
  const byHand = await state(), itsBack = await look(worn), nextOne = await look(cinder);
  s.check('it is a card like any other: the back scanned next is its own, not the card\'s before it', bare === 'No card found' && byHand.name === 'Pikachu' && itsBack.name === 'Pikachu' && itsBack.from === 'after' && !!itsBack.est && itsBack.est.level < 5,
    bare + ', then ' + byHand.name + ': ' + itsBack.name + ' ' + psa(itsBack));
  s.check('and the card after that does not get it', nextOne.name === 'Cinderace V' && !nextOne.back && !nextOne.est, nextOne.name + ' ' + psa(nextOne));

  s.section('a back lying to one side');
  await fresh();
  await look(zard);
  const aside = [];
  for (const [dx, dy, angle] of [[0.16, 0, 4], [-0.18, 0.04, -6], [0.14, -0.06, 9]]) aside.push(await turned(await made('back', { bg: 'desk', fill: 0.5, dx, dy, angle })));
  s.check('is known for one from its own button too', aside.every((r) => r.back && r.back.corners && !/does not look like the back/.test(r.backSay)), aside.map((r) => (r.back && r.back.corners ? Object.keys(r.back.corners).length + ' corners' : r.backSay)).join(', '));

  s.section('on a phone');
  const phone = await openApp(browser, server, { shards: true, device: 'iPhone 14' }), small = grades(phone.page);
  const seen = (id) => phone.page.waitForFunction((id) => { const b = document.getElementById(id).getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight; }, id, { timeout: 8000 }).then(() => true, () => false);
  await scan(phone.page, zard.file); await small.settled();
  await scan(phone.page, worn.file); await small.settled();
  s.check('after the back is scanned with the main button, its grade is on the screen', await seen('sum-grade-box'), await phone.page.evaluate(() => Math.round(document.getElementById('sum-grade-box').getBoundingClientRect().top) + ' of ' + innerHeight));
  await phone.page.evaluate(() => { LAST_RESULT.back = null; LAST_RESULT.backLast = null; showGrade(LAST_RESULT); document.getElementById('report-details').open = true; document.getElementById('btn-grade-back').scrollIntoView({ block: 'center' }); });
  const [chooser] = await Promise.all([phone.page.waitForEvent('filechooser'), phone.page.click('#btn-grade-back')]);
  await chooser.setFiles(worn.file);
  await phone.page.waitForFunction(() => LAST_RESULT.back && !document.getElementById('btn-back').disabled, null, { timeout: 60000 });
  s.check('and with the button in its own section, the grade there is', await seen('grade-now'), await phone.page.evaluate(() => Math.round(document.getElementById('grade-now').getBoundingClientRect().top) + ' of ' + innerHeight));

  s.check('no page errors', app.errors.length + phone.errors.length === 0, app.errors[0] || phone.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
