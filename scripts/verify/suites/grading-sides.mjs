/**
 * Which back goes with which front, and what a photo of a back is still good
 * for when half of it cannot be read.
 *
 * A grade is read off a card's back, so a back that ends up with the wrong card
 * grades the wrong card, and nothing on the page looks amiss. This went wrong
 * three ways:
 *
 *  - a back scanned with the main button, right after its front, was reported
 *    on by itself, and then passed on to the next card;
 *  - a worn back with a lamp on two of its corners was put aside without a word
 *    that mattered, and its front alone was called a 9;
 *  - a second photo that came out worse took away what the first had shown.
 */
import { launch, openApp, serve, suite } from '../lib.mjs';
import { cachedPicture, graded, photo } from '../fixtures.mjs';
import { grades, made, whites } from '../grades.mjs';

const s = suite('grading-sides');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app, { settled, state, turned, look } = grades(page);
const until = (fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const level = (r) => (r.est ? r.est.level.toFixed(1) : 'no grade');

try {
  const zard = await made('base1-4'), pika = await made('base1-58', { bg: 'cloth' });
  const worn = await made('back', { grade: 'hp', seed: 3 }), mint = await made('back');

  /* ---------- the same card, front and then back ----------------------------------- */
  s.section('the back scanned next, with the main button');
  const alone = await look(zard);
  s.check('a front by itself has no grade, and asks for its back', !alone.est && alone.ask === 'Scan its back' && alone.top === 'base1-4', alone.sum);
  await page.evaluate(() => { window.__report = LAST_RESULT; });
  const both = await look(worn);
  s.check('it is taken for the back of the card just scanned: that report comes back, with its name, its price and now a grade',
    await page.evaluate(() => LAST_RESULT === window.__report) && both.name === 'Charizard' && /\$/.test(both.worth) && !!both.est && both.est.level < 5 && both.from === 'after', both.name + ', ' + both.now + ', ' + both.worth.slice(0, 40));
  s.check('which is said, with a way to scan another if it is not', /Its back is the photo you just took/.test(both.sum) && /Its back is the photo you just took/.test(both.backSay) && both.ask === 'Not its back? Scan it', both.sum + ' [' + both.ask + ']');
  s.check('the check of its print has the back in it too', await page.evaluate(() => [...document.querySelectorAll('#checks li b')].some((b) => b.textContent === 'Back of the card')), both.real);
  s.check('and the frame, which is the back\'s now, is not offered for the front', !both.reframe);
  const next = await look(pika);
  s.check('the next card does not get it: no grade, and its own back is asked for', next.top === 'base1-58' && !next.est && !next.back && !next.from && next.ask === 'Scan its back' && next.backAsked, next.name + ': ' + next.sum);
  const own = await turned(mint);
  s.check('until that is scanned', !!own.est && own.est.level > both.est.level + 3 && own.from === '' && own.ask === '' && !own.backAsked, own.now + ' ' + own.side);
  const third = await look(worn);
  s.check('a back scanned when the last card has its own already is another card\'s', /back of a card/i.test(third.name), third.name);

  s.section('the back first, and then the front');
  const carried = await look(zard);
  s.check('it goes with the front scanned next, and that is said', !!carried.est && carried.from === 'before' && carried.name === 'Charizard' && Math.abs(carried.est.level - both.est.level) < 1.5 && /Its back is the photo before this one/.test(carried.sum) &&
    carried.ask === 'Not its back? Scan it' && carried.backAsked, carried.now + ' ' + carried.sum);
  const unread = await turned(await made('back', { blur: 4.4 }));
  s.check('not its back after all: the one scanned in its place takes over, even one too soft to say anything', !unread.est && unread.from === '' && /too soft|could not|does not look/.test(unread.none) && unread.backAsked, unread.none);
  const right = await turned(mint);
  s.check('and the next one that can be read is the one it is graded by', !!right.est && right.est.level > carried.est.level + 3 && right.ask === '' && right.backSay === '', right.now);
  const later = await look(pika);
  s.check('the card after that starts afresh', !later.est && !later.back && later.ask === 'Scan its back', later.sum);

  s.section('a stack gone through back first');
  await page.evaluate(() => { LAST_RESULT.shownAt = 0; });          // begun some time after the card above, which has no back yet
  const order = [];
  for (const file of [worn, zard, mint, pika]) order.push(await look(file));
  s.check('each front gets the back scanned before it, and each back starts the next card', order.map((r) => (/back of a card/i.test(r.name) ? 'back' : r.name + ' ' + r.from)).join(', ') === 'back, Charizard before, back, Pikachu before' &&
    order[1].est.level < 5 && order[3].est.level > order[1].est.level + 3, order.map((r) => r.name + ' ' + level(r)).join(', '));

  s.section('on a small screen, the back scanned as the next card would be');
  await page.setViewportSize({ width: 390, height: 664 });
  await look(zard);
  await page.click('#btn-reset');
  await look(worn);
  await page.waitForTimeout(2600);
  const gradeAt = await page.evaluate(() => { const g = document.getElementById('sum-grade').getBoundingClientRect(); return { top: Math.round(g.top), foot: Math.round(g.bottom), screen: innerHeight }; });
  s.check('the page ends at the grade it brought, and does not slide away from it to the top of the report', gradeAt.top >= 0 && gradeAt.foot <= gradeAt.screen, JSON.stringify(gradeAt));
  await page.setViewportSize({ width: 834, height: 1194 });

  s.section('a front left alone for a while');
  await look(zard);
  await page.evaluate(() => { LAST_RESULT.shownAt -= 25 * 60 * 1000; });
  const stale = await look(worn);
  s.check('a back scanned 25 minutes later is somebody else\'s', /back of a card/i.test(stale.name), stale.name);

  /* ---------- a second photo of the back ---------------------------------------------- */
  s.section('a second photo that shows less');
  await look(zard);
  const good = await turned(worn);
  const blurred = await turned(await made('back', { grade: 'hp', seed: 3, blur: 4.4 }));
  s.check('one too soft to read does not take away what the first showed, and that is said', !!blurred.est && Math.abs(blurred.est.level - good.est.level) < 0.01 && /The last photo of its back is not used here\. /.test(blurred.backSay) && /too soft|does not look/.test(blurred.backSay), blurred.now + ' | ' + blurred.backSay);
  const notBack = await turned(await made('base1-58'));
  s.check('nor does one that is no back at all', !!notBack.est && Math.abs(notBack.est.level - good.est.level) < 0.01 && /does not look like the back/.test(notBack.backSay), notBack.backSay);
  const better = await turned(await made('back', { grade: 'hp', seed: 3, bg: 'desk' }));
  s.check('one that can be read replaces it, and nothing more is said of the others', !!better.est && Math.abs(better.est.level - good.est.level) < 0.8 && better.backSay === '', level(better) + ' beside ' + level(good));

  /* ---------- half a back ------------------------------------------------------------------ */
  s.section('a lamp over part of a worn back');
  const lampAt = { 'the top of it': { x: 0.5, y: 0.0, r: 0.75, strength: 0.97 }, 'one corner': { x: 0.98, y: 0.98, r: 0.3, strength: 0.97 } };
  for (const [where, glare] of Object.entries(lampAt)) {
    const lit = await turned(await made('back', { grade: 'hp', seed: 3, glare })), read = lit.back && lit.back.corners ? Object.keys(lit.back.corners).length : 0;
    s.check('over ' + where + ': the corners that can be read still make the grade, and it is not a good one', !!lit.est && read < 4 && lit.est.level < 6 && !/Nothing shows|Hardly any/.test(lit.side), read + ' corners, ' + lit.now + ', ' + lit.side + ' | ' + whites(lit.back));
  }
  const cut = await page.evaluate(() => {
    // The same back with corners taken from it, one by one, as a lamp would: what is asked of the reader, and whether a grade is still given.
    const R = LAST_RESULT, back = R.back, rim = back.rim, out = {};
    const say = (n, edges) => { R.back = { ...back, from: undefined, rim: { ...rim, corners: rim.corners.slice(0, n), edges: edges ? rim.edges : [] } }; R.backLast = R.back; renderGrade(R); renderSummary(R, chosenCard(R)); const e = gradeOf(R); return { fit: e && e.name, level: e && e.level, wanted: backWanted(R), say: document.getElementById('grade-back-say').textContent || document.getElementById('grade-none').textContent, ask: document.getElementById('btn-sum-back').textContent }; };
    for (const n of [2, 1, 0]) out[n] = say(n, true);
    out.nothing = say(0, false);
    R.back = back; R.backLast = null; renderGrade(R); renderSummary(R, chosenCard(R));
    return out;
  });
  s.check('two corners are enough and no more is asked for; with one, or the edges alone, there is a grade and the back is asked for again', cut[2].fit === 'back' && !cut[2].wanted && cut[1].fit === 'back' && cut[1].wanted && /Only one corner of its back could be read/.test(cut[1].say) && cut[1].ask === 'Scan its back again' &&
    cut[0].fit === 'edgesBack' && cut[0].wanted && /No corner of its back could be read/.test(cut[0].say), [2, 1, 0].map((n) => n + ': ' + cut[n].level.toFixed(1) + ' ' + cut[n].say.slice(0, 60)).join(' | '));
  s.check('with nothing read of it there is none, and why is said', !cut.nothing.fit && cut.nothing.wanted && /No corner of its back could be read/.test(cut.nothing.say), cut.nothing.say);

  /* ---------- what is said beside the price ------------------------------------------------ */
  s.section('the price, for the shape the photos show');
  await until(() => !document.getElementById('sec-price').hidden && document.getElementById('sec-price').dataset.state !== 'pending');
  const seen = await state();
  s.check('a worn card: white is said to show, where, and what that makes it, which is the shape the price is for', /^Your photos show white at (one corner|two corners|three corners|all four corners)/.test(seen.wear) && /That makes it (Lightly|Moderately|Heavily) Played\./.test(seen.wear) && seen.worth.includes((seen.wear.match(/makes it (\w+ Played)/) || [])[1]), seen.wear + ' | ' + seen.worth.slice(0, 50));
  await look(zard);
  const fine = await turned(mint);
  s.check('an untouched one: none', /^No white shows at its edges/.test(fine.wear), fine.wear);
  const nicked = await page.evaluate(() => {
    const R = LAST_RESULT, back = R.back;
    R.back = { ...back, rim: { ...back.rim, corners: back.rim.corners.map((c, i) => ({ ...c, white: i ? c.white : 0.1 })) } };
    renderWear(R);
    const say = document.getElementById('price-wear').textContent;
    R.back = back; renderWear(R);
    return say;
  });
  s.check('and one nick is a little, which Near Mint allows', /^A little white shows at one corner of its back, no more than Near Mint allows/.test(nicked), nicked);

  /* ---------- copies sold -------------------------------------------------------------------- */
  s.section('copies sold in that grade');
  const link = () => page.evaluate(() => { const a = document.getElementById('grade-sold'); return a && a.getClientRects().length ? decodeURIComponent(a.href.replace(/\+/g, ' ')) + ' | ' + a.textContent : ''; });
  const sold = await link();
  // The picture these cards are made from is of a 1st Edition, stamp and all, and is priced as one.
  s.check('the link is there once the price is, for this card, this printing and this grade', /ebay\.com/.test(sold) && /Charizard/.test(sold) && sold.includes('PSA ' + fine.est.grades.psa) && /1st edition/.test(sold), sold);
  await page.click('#price-printings .chip:has-text("Unlimited")');
  const other = await link();
  s.check('and it follows the printing chosen', other !== '' && !/1st edition/.test(other) && other.includes('PSA ' + fine.est.grades.psa), other);

  /* ---------- no grade to give ------------------------------------------------------------------ */
  s.section('cards that are not for grading');
  await look(await made('back'));
  const holder = await look(await photo('base1-4', { source: await graded('base1-4'), fill: 0.8 }));
  s.check('one in a graded holder has its number on the label, whatever back was scanned before it', !holder.est && /graded already/i.test(holder.sum) && !holder.backAsked, holder.sum);
  await look(zard);
  const foreign = await page.evaluate(() => {
    const R = LAST_RESULT, t = (id) => document.getElementById(id).textContent, shown = () => [document.getElementById('sec-grade'), document.getElementById('sum-grade-box')].map((e) => !e.hidden).join();
    R.foreign = { name: 'Charizard' }; renderGrade(R); renderSummary(R, chosenCard(R));
    const out = { shown: shown(), est: gradeOf(R), sum: t('sum-grade'), none: t('grade-none'), asked: !document.getElementById('btn-sum-back').hidden };
    R.slab = true; renderGrade(R); renderSummary(R, chosenCard(R));
    out.slab = t('sum-grade') + ' ' + document.getElementById('btn-sum-back').hidden;
    R.slab = false; R.foreign = null; renderGrade(R); renderSummary(R, chosenCard(R));
    return out;
  });
  s.check('one in another language gets none from its front, and is told what its back would settle; and none at all in a holder', foreign.shown === 'true,true' && foreign.est === null && foreign.asked && [foreign.sum, foreign.none].every((t) => /with the usual blue one it is graded like any other/.test(t)) && /graded already.* true$/i.test(foreign.slab), foreign.sum + ' | ' + foreign.slab);

  /* ---------- the pile ---------------------------------------------------------------------------- */
  s.section('a card of a pile, left and looked at again');
  const french = await photo('fr-base1-16', { source: await cachedPicture('https://assets.tcgdex.net/fr/base/base1/16/high.png'), bg: 'dark', fill: 0.62 });
  await page.setInputFiles('#file-bulk', [zard.file, pika.file, french]);
  await until(() => !document.getElementById('sec-bulk').hidden, null, 120000);
  const open = async (name) => {
    await page.evaluate(() => { window.__prev = LAST_RESULT; });
    await page.locator('#bulk-list li').filter({ has: page.locator('.nm', { hasText: new RegExp('^' + name + '$') }) }).first().locator('button').click();
    await until(() => LAST_RESULT !== window.__prev && !document.getElementById('results').hidden, null, 60000);
    await settled();
    return state();
  };
  await open('Charizard');
  await turned(worn);
  await page.click('#grade-flaws [data-key="creases-1"]');
  await page.click('#hands [data-key="light-good"]');
  const left = await state();
  await page.click('#btn-pile');
  await until(() => !document.getElementById('sec-bulk').hidden);
  const pikachu = await open('Pikachu');
  s.check('the next card of the pile has nothing of it', !pikachu.est && !pikachu.back && pikachu.ask === 'Scan its back', pikachu.sum);
  await page.click('#btn-pile');
  await until(() => !document.getElementById('sec-bulk').hidden);
  const back = await open('Charizard'), pressed = await page.evaluate(() => [...document.querySelectorAll('#grade-flaws [aria-pressed=true], #hands [aria-pressed=true]')].map((b) => b.dataset.key).join());
  s.check('and it has its back, its grade and the answers given', !!back.est && back.now === left.now && back.side === left.side && pressed === 'light-good,creases-1', back.now + ' for ' + left.now + ', ' + pressed);
  await page.click('#btn-pile');
  await until(() => !document.getElementById('sec-bulk').hidden);
  // The English card's price came with it, and into the total, once that had been tapped to compare.
  const pile = () => page.evaluate(() => ({ rows: [...document.querySelectorAll('#bulk-list li')].map((li) => [li.querySelector('.nm').textContent, li.querySelector('.val').textContent]), foot: document.getElementById('bulk-foot').textContent, intro: document.getElementById('bulk-intro').textContent })), was = await pile();
  await open('Zapdos, in another language');
  await page.locator('#candidates .cand').first().click();
  await until(() => !WORTH.pending && !!worthOffer());
  const compared = await state();
  await page.click('#btn-pile');
  await until(() => !document.getElementById('sec-bulk').hidden);
  const now = await pile();
  s.check('a card in another language is called that in the pile, and keeps no price there, though the English one was tapped beside it', /for comparison/.test(compared.worth) && now.rows.length === 3 && now.rows[2][0] === 'Zapdos, in another language' && now.rows[2][1] === '—' && JSON.stringify(now) === JSON.stringify(was), now.rows.map((r) => r.join(' ')).join(' | ') + ' | ' + now.foot.slice(0, 40));

  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
