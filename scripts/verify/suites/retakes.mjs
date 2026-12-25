/**
 * A photo taken again, and what is still true after it.
 *
 * One of the same front keeps the back, the answers given and the shape chosen;
 * one of the next card keeps nothing, however alike the two are by name. For a
 * while the page went by the name alone, and by there being none: after a card
 * nobody could name the next in the stack was graded by its back, and called a
 * copy for what had been found on the other one by hand.
 *
 * And a photo that shows no card, or one too blurred to say, is nobody's: what
 * comes after it belongs to the card before it. The same for a pile: what was
 * found and chosen stays with its card, also when that was left half read.
 */
import { readFileSync } from 'node:fs';
import { launch, openApp, scan, serve, setAside, suite } from '../lib.mjs';
import { bareTable, cardImage, lamp, lit, photo, scanOf } from '../fixtures.mjs';
import { grades, made } from '../grades.mjs';

const s = suite('retakes');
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
  const cinder = await photo('swsh45-18', { bg: 'dark', fill: 0.62 }), unknown = await photo('sm12-241', { bg: 'dark', fill: 0.62 });

  s.section('the card after one that nobody could name');
  const gone = await setAside(page, ['sm12-241']);
  await scan(page, unknown);
  const joined = await look(worn);
  await page.click('#hands [data-key="light-bad"]');
  const accused = await state(), nextCard = await look(zard), itsOwn = await look(worn), afterIt = await look(pika);
  s.check('it is not taken for the same card: neither its back nor what was found by hand is passed on', gone > 0 && joined.name === 'Not settled' && joined.from === 'after' && /Red flags/.test(accused.real) && nextCard.name === 'Charizard' && !nextCard.back && !nextCard.est && /Nothing looks wrong/.test(nextCard.real), nextCard.real + ' | ' + nextCard.sum);
  s.check('and every card after it is graded by its own back', itsOwn.name === 'Charizard' && itsOwn.from === 'after' && itsOwn.est.level < 5 && !afterIt.back && !afterIt.est, psa(itsOwn) + ', then ' + psa(afterIt));
  await fresh();
  await look(mint);
  await scan(page, unknown);
  const unnamed = await until(() => /Settle which card it is, and its grade opens here/.test(document.getElementById('sum-grade').textContent), null, 15000), said6 = await page.evaluate(() => document.getElementById('sum-grade-box').textContent.replace(/\s+/g, ' '));
  s.check('scanned after its back it says what is missing for a grade, and does not go on reading', unnamed && /Its back is the photo before this one\./.test(said6), said6);

  s.section('a photo with no card in it, or too blurred to say');
  await fresh();
  const nothing = await bareTable('dark'), lost = await made('back', { blur: 26 });
  await look(zard);
  await page.click('#price-conditions .chip:has-text("Heavily Played")');
  await scan(page, nothing);
  const missed = await page.evaluate(() => document.getElementById('sum-name').textContent), found = await look(worn);
  const asLeft = await page.evaluate(() => WORTH.condition + ' ' + chosenCard(LAST_RESULT).id), clean2 = await look(pika);
  s.check('between a front and its back it is passed over: the back goes to that card, whose report comes back as it was left', missed === 'No card found' && found.name === 'Charizard' && found.from === 'after' && found.est.level < 5 && asLeft === 'HP base1-4', found.name + ' ' + psa(found) + ', ' + asLeft);
  s.check('and not to the card after', !clean2.back && !clean2.est, clean2.sum);
  await fresh();
  await look(mint);
  await scan(page, nothing);
  const still = await look(zard);
  s.check('between a back and its front as well', still.from === 'before' && !!still.est && still.est.level > 8, still.sum);
  await fresh();
  await look(zard);
  await scan(page, lost.file);
  const blur = await page.evaluate(() => document.getElementById('sum-name').textContent), whole = await look(worn), clean3 = await look(pika);
  s.check('a back too blurred to be known for one is not a card of its own: the next photo of it goes to the card before', blur === 'Not settled' && whole.name === 'Charizard' && whole.est.level < 5 && !clean3.back, blur + ', then ' + whole.name + ' ' + psa(whole));

  // The camera's own way in, where nobody has framed anything: of a bare dark table it had an outline, 252 pixels by 3,016, and that was taken for a card.
  await fresh();
  const live = (file) => page.evaluate(async (b64) => {
    Object.assign(ALIGN, { source: null, detected: null, corners: null, moved: false, autoFramed: false });
    const source = imageDataFromImg(await __verify.image('data:image/jpeg;base64,' + b64)), result = await analyzeSource(source, undefined, { ...captureRegion(source), discardIf: null });
    result.capture = { how: 'manual', trackWidth: source.width, retries: 0 };
    showScan(result);
    return document.getElementById('sum-name').textContent;
  }, readFileSync(file.file || file).toString('base64'));
  const seen5 = [await live(zard), await live(nothing), await live(worn)], live5 = await settled().then(() => state(), () => state());
  s.check('nor does a shot of the bare table with the live camera', seen5[0] === 'Charizard' && seen5[1] === 'No card found' && live5.name === 'Charizard' && live5.from === 'after' && !!live5.est && live5.est.level < 5, seen5.join(', ') + ' ' + psa(live5));

  s.section('a front photographed again');
  await fresh();
  const again1 = [];
  for (const file of [soft, await made('base1-4', { blur: 3 }), zard, worn, pika, mint, cinder]) again1.push(await look(file));
  const [, , one7, , two7, , three7] = again1;
  s.check('in a stack gone through back first the cards after it still get their own backs', one7.name === 'Charizard' && one7.back && !one7.est && two7.from === 'before' && two7.est.level < 5 && three7.from === 'before' && three7.est.level > 8, [one7, two7, three7].map((r) => r.name + ' ' + psa(r)).join(', '));
  await fresh();
  await look(await photo('base1-4', { source: await lit('base1-4-number', cardImage('base1-4'), lamp('number')), bg: 'dark', fill: 0.62 }));
  await turned(worn);
  await page.click('#grade-flaws [data-key="creases-1"]');
  await page.click('#price-conditions .chip:has-text("Heavily Played")');
  const clearer = await look(zard), kept8 = await page.evaluate(() => LAST_RESULT.back && LAST_RESULT.back.from + ' ' + WORTH.condition);
  const said8 = await page.evaluate(() => { const p = document.getElementById('sum-taken'); return p.hidden ? '' : p.textContent; }), answers8 = await tapped();
  await page.click('#btn-other-copy');
  const after8 = await page.evaluate(() => WORTH.condition + ' ' + !!LAST_RESULT.back + ' ' + document.getElementById('sum-taken').hidden), none8 = await tapped(), mine8 = await look(mint);
  s.check('and says so, for another copy of the card looks the same: with a tap it starts afresh, and gets its own back', /Taken for the card in the photo before: what you said of that one is kept\./.test(said8) && answers8 === 'creases-1' && after8 === 'NM false true' && none8 === '' &&
    mine8.name === 'Charizard' && mine8.from === 'after' && mine8.est.level > 8, said8 + ' | ' + after8 + ', then ' + psa(mine8));
  s.check('without the lamp that lay on its number, it keeps the back, the answers and the shape chosen for the price', kept8 === 'kept HP' && !!clearer.est && answers8 === 'creases-1' && /Its back is the one you scanned earlier/.test(clearer.sum), kept8 + ', ' + psa(clearer));
  await fresh();
  await look(zard);
  await turned(worn);
  await page.click('#grade-flaws [data-key="creases-1"]');
  const copy = await look(zard), copyBack = await look(mint);
  s.check('after a photo that left nothing open the same picture is another copy, with nothing of the first one\'s', !copy.back && !copy.est && await tapped() === '' && copyBack.name === 'Charizard' && copyBack.est.level > 8, copy.sum + ' | then ' + psa(copyBack));
  await fresh();
  // Its two printings differ by the number alone. A soft photo that shows it, and then a sharp one with a lamp on it.
  await look(await photo('swsh45-18', { bg: 'dark', fill: 0.62, blur: 2.6 }));
  await look(worn);
  const sureOnce = await page.evaluate(() => settledMatch(LAST_RESULT) + ' ' + !!LAST_RESULT.quality.tooBlurry), hidden = await look(await photo('swsh45-18', { source: await lit('swsh45-18-foot', cardImage('swsh45-18'), lamp('number')), bg: 'dark', fill: 0.62 }));
  const which = await page.evaluate(() => ({ settled: settledMatch(LAST_RESULT), chosen: (chosenCard(LAST_RESULT) || {}).id, what: document.getElementById('sum-what').textContent, next: document.getElementById('sum-next').textContent }));
  s.check('and which printing it is, where only the first of the two photos shows that', sureOnce === 'true true' && !which.settled && which.chosen === 'swsh45-18' && hidden.est && /the last photo of it showed/.test(which.what) && !/tap/i.test(which.what + which.next), sureOnce + ' | ' + which.chosen + ' ' + which.what);
  await fresh();
  // The printing of two that the reader tapped, and the shape, are the first copy's. On the next, with its number hidden as well, neither is known: the price is that of the one on top, near mint, and that is the one it is held against.
  const foot = await lit('swsh45-18-foot', cardImage('swsh45-18'), lamp('number')), next12 = await photo('swsh45-18', { source: foot, bg: 'dark', fill: 0.62, angle: 3 });
  await look(next12);
  const top12 = await page.evaluate(() => LAST_RESULT.candidates[0].card.id);      // what the second photo by itself is put down as
  await fresh();
  await look(await photo('swsh45-18', { source: foot, bg: 'dark', fill: 0.62 }));
  await page.evaluate((id) => { const other = LAST_RESULT.candidates.find((c) => c.card.name === 'Cinderace V' && c.card.id !== id).card; [...document.querySelectorAll('#candidates .cand')].find((b) => b.textContent.includes(other.setName)).click(); }, top12);
  await until(() => !referenceOf(LAST_RESULT).pending && !WORTH.pending);
  await page.click('#price-conditions .chip:has-text("Heavily Played")');
  const second12 = await look(next12);
  const now12 = () => page.evaluate(() => { const r = referenceOf(LAST_RESULT); return { chosen: (chosenCard(LAST_RESULT) || {}).id || '', top: LAST_RESULT.candidates[0].card.id, held: r.laid ? r.laid.picture.src : '', shape: WORTH.condition, priced: WORTH.card && WORTH.card.id, taken: !document.getElementById('sum-taken').hidden, worth: document.getElementById('sum-worth').textContent }; });
  const kept12 = await now12();
  await page.click('#btn-other-copy');
  await until(() => !referenceOf(LAST_RESULT).pending && !WORTH.pending);
  const other12 = await now12();
  s.check('another copy with its number hidden goes back to the printing it looks most like, near mint, and is held against that one\'s picture', second12.outcome === 'report' && kept12.taken && kept12.shape === 'HP' && kept12.chosen && kept12.chosen !== kept12.top && !other12.taken && !other12.chosen && other12.shape === 'NM' && other12.priced === other12.top &&
    /Near Mint/.test(other12.worth) && other12.held.replace(/[^a-z0-9]/g, '').includes({ 'swsh45-18': 'swsh4518', 'swsh2-35': 'swsh235' }[other12.top]), JSON.stringify(kept12) + ' | ' + JSON.stringify(other12));
  await fresh();
  await look(await made('base1-58', { blur: 3 }));
  await page.click('#price-printings .chip:has-text("Unlimited")');
  await page.click('#price-conditions .chip:has-text("Heavily Played")');
  await look(pika);
  const stamped9 = await page.evaluate(() => LAST_RESULT.look.stamp + ' ' + WORTH.condition + ' ' + ((worthOffer() || {}).printing || '') + ' ' + document.getElementById('sum-taken').hidden);
  s.check('one said to have no 1st Edition stamp and one that shows it are two copies', /^yes NM 1st Edition.* true$/.test(stamped9), stamped9);
  await fresh();
  await look(await made('base1-58', { blur: 3 }));
  await look(worn);
  const other3 = await look(await photo('sv3pt5-25', { source: await scanOf('sv3pt5-25'), bg: 'dark', fill: 0.6 }));
  s.check('nor is another Pikachu the last one again, however soft the photo of that was', other3.top === 'sv3pt5-25' && !other3.back && !other3.est, other3.top + ' ' + psa(other3));

  s.section('a back that is not its own');
  await fresh();
  await look(zard);
  const wrong4 = await look(worn), rejected = await turned(soft);
  s.check('"Not its back? Scan it" takes it away, even if the photo of the right one is too soft to say anything', wrong4.ask === 'Not its back? Scan it' && wrong4.est.level < 5 && !rejected.est && !/not used here/.test(rejected.sum) && /too soft|does not look like the back/.test(rejected.sum), rejected.sum);

  s.section('a card of the pile, left and opened again');
  const open = async (name) => {
    await page.evaluate(() => { window.__prev = LAST_RESULT; });
    await page.locator('#bulk-list li').filter({ has: page.locator('.nm', { hasText: new RegExp('^' + name + '$') }) }).first().locator('button').click();
    await until(() => LAST_RESULT !== window.__prev && !document.getElementById('results').hidden, null, 60000);
    await settled();
    return state();
  };
  // Two printings of one picture, the number under a lamp: which of them it is stays open.
  const half = await photo('swsh45-18', { source: await lit('swsh45-18-foot', cardImage('swsh45-18'), lamp('number')), bg: 'dark', fill: 0.62 });
  const rowOf = (name) => page.evaluate((name) => { const li = [...document.querySelectorAll('#bulk-list li')].find((x) => (x.querySelector('.nm') || {}).textContent === name); return li ? li.textContent.replace(/\s+/g, ' ') : ''; }, name);
  await page.setInputFiles('#file-bulk', [zard.file, pika.file, half]);
  await until(() => !document.getElementById('sec-progress').hidden, null, 5000);
  await until(() => !document.getElementById('sec-bulk').hidden, null, 120000);
  await open('Cinderace V');
  await page.click('#price-conditions .chip:has-text("Heavily Played")');
  await page.click('#btn-pile');
  const left8 = await rowOf('Cinderace V');
  await open('Cinderace V');
  const back8 = await page.evaluate(() => WORTH.condition + ' ' + (chosenCard(LAST_RESULT) ? 'picked' : 'open'));
  s.check('the shape chosen for a card whose printing is still open is kept in its row, and is there when it is opened again', /Heavily Played/.test(left8) && back8 === 'HP open', left8 + ' | ' + back8);
  const twin = await page.evaluate(async () => {
    // Whatever the comparison with the card tapped finds, found after the pile is back on the screen.
    const was = referenceSignal, R = LAST_RESULT;
    let go;
    referenceSignal = async (...a) => { const r = await was(...a); await new Promise((ok) => { go = ok; }); return { ...r, status: 'ok', score: 50, flag: 'print', summary: 'The number line does not match the official card.' }; };
    // The other printing of the two: the one on top has been compared already.
    const other = R.candidates.find((c) => c.card.name === 'Cinderace V' && c.card.id !== (R.referenceCard || R.candidates[0].card).id).card;
    [...document.querySelectorAll('#candidates .cand')].find((b) => b.textContent.includes(other.setName)).click();
    document.getElementById('btn-pile').click();
    for (let i = 0; i < 400 && !go; i++) await new Promise((ok) => setTimeout(ok, 50));
    const before = R.pileRow.doubt;
    if (go) go();
    await new Promise((ok) => setTimeout(ok, 300));
    referenceSignal = was;
    return { before, after: R.pileRow.doubt };
  });
  s.check('a doubt found after its card was left for the pile is in its row too', twin.after === 'Look closer' && /Look closer/.test(await rowOf('Cinderace V')), JSON.stringify(twin) + ' ' + await rowOf('Cinderace V'));
  // The card is opened again and something is found on it; then a check from the time before lands.
  await page.evaluate(() => { window.__old = LAST_RESULT; });
  await open('Cinderace V');
  await page.click('#grade-flaws [data-key="stains-2"]').catch(() => {});
  await page.click('#hands [data-key="light-bad"]');
  await page.click('#btn-pile');
  const late10 = await page.evaluate(() => { const row = __old.pileRow, was = JSON.stringify(row.had.hands) + row.doubt; replaceSignal(__old, referenceOf(__old)); return [was, JSON.stringify(row.had.hands) + row.doubt]; });
  s.check('a check that was still on its way from the time before does not undo what was found since', late10[0] === late10[1] && /light/.test(late10[0]) && /Red flags/.test(late10[0]), late10.join(' then '));
  const rows9 = () => page.evaluate(() => PILE.rows.map((r) => r.name).join()), before9 = await rows9();
  await page.evaluate(() => {
    const tap = (name) => [...document.querySelectorAll('#bulk-list li')].find((x) => (x.querySelector('.nm') || {}).textContent === name).querySelector('button').click();
    tap('Charizard');
    document.getElementById('btn-pile').click();       // while its photo is still being read
    tap('Pikachu');
  });
  await until(() => !document.getElementById('results').hidden, null, 60000);
  const drawn9 = await page.evaluate(() => document.getElementById('sum-name').textContent);
  await page.click('#btn-pile');
  await page.waitForTimeout(6000);
  const calm = await page.evaluate(() => document.getElementById('results').hidden && !document.getElementById('sec-bulk').hidden);
  s.check('a card left while its photo is still being read gives no report later, and is not written over another\'s row', drawn9 === 'Pikachu' && calm && await rows9() === before9, drawn9 + ' | ' + await rows9());

  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
