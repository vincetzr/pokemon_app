/**
 * What grade would it get: the companies' printed rules, the reading of a
 * card's rim on its front and back, and the estimate made of the two.
 *
 * The controls matter more than the cases. The worst thing the reading can do
 * is tell someone an intact card is worn, which stops them submitting a card
 * worth submitting; so undamaged cards on every kind of table, tilted, small in
 * the frame, badly compressed and under a lamp all have to read clean. And
 * where white cannot be read (foil, a soft photo, a holder) the page has to say
 * so and say what to do, not give a number.
 *
 * The cards here are cut to size from the official pictures, off centre by a
 * known amount, with nicks and frayed corners drawn on and their area counted
 * (fixtures.cutCard, wornCard). They test the ruler. What so much white is
 * worth was fitted to real cards PSA had graded, which are not in this
 * repository; the README says how, and how well it does on cards kept aside.
 */
import { launch, openApp, openDetails, scan, serve, suite } from '../lib.mjs';
import { cutCard, graded, photo, wornCard } from '../fixtures.mjs';

const s = suite('grading');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app;

const CORNERS = { tl: 'top left', tr: 'top right', bl: 'bottom left', br: 'bottom right' };
/** What the two borders add up to, across and down, in mm. */
const BORDERS = { 'base1-4': [6.55, 7.5], back: [6.35, 7.33] };
/** A card as it was cut and handled, lying on a table: { file, truth, share }, share being the left and the top border's part of the two. */
async function made(id, { off = [0, 0], grade = null, seed = 1, ...scene } = {}) {
  const card = await wornCard(id, { source: await cutCard(id, { off }), radius: 3.12, grade, seed }), [w, h] = BORDERS[id] || [1, 1];
  return { file: await photo(id, { source: card.path, fill: 0.6, bg: 'dark', ...scene }), truth: card.truth, share: { across: 50 + 100 * off[0] / w, down: 50 + 100 * off[1] / h } };
}

/** Until the section has read what there is to read. */
const settled = () => page.waitForFunction(() => LAST_RESULT && LAST_RESULT.rim && !document.getElementById('grade-none').textContent.startsWith('Reading') &&
  !document.getElementById('sum-grade').textContent.startsWith('Reading'), null, { timeout: 60000 });
/** Everything the section says, and what it was made of. */
const state = () => page.evaluate(() => {
  const R = LAST_RESULT, t = (id) => (document.getElementById(id).textContent || '').replace(/\s+/g, ' ').trim(), shown = (id) => document.getElementById(id).getClientRects().length > 0;
  const rim = (r) => (!r ? null : r.why ? { why: r.why } : {
    centre: r.centre && { across: r.centre.across && r.centre.across.first, down: r.centre.down && r.centre.down.first, worst: r.centre.worst },
    corners: Object.fromEntries(r.corners.map((c) => [c.where, c.white])), edges: Object.fromEntries(r.edges.map((e) => [e.where, e.deep])), plain: r.plain, pale: r.pale });
  const est = gradeOf(R);
  return {
    top: R.candidates[0] && R.candidates[0].card.id, front: rim(R.rim.front), back: rim(R.back && R.back.rim),
    est: est && { fit: est.name, level: est.level, low: est.low, high: est.high, odds: Array.from(est.odds), grades: Object.fromEntries(est.all.map((g) => [g.grader.id, g.grade])), subs: est.all[1].subs },
    none: shown('grade-none') ? t('grade-none') : '', now: shown('grade-now') ? t('grade-now') : '', side: shown('grade-side') ? t('grade-side') : '',
    tiles: [...document.querySelectorAll('#grade-tiles .chip')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()),
    company: t('grade-company'), links: [...document.querySelectorAll('#grade-company a')].map((a) => a.href),
    parts: Object.fromEntries([...document.querySelectorAll('#grade-parts li')].map((li) => [li.querySelector('b').textContent, { state: li.dataset.state, say: li.lastElementChild.textContent }])),
    captions: [...document.querySelectorAll('#grade-shots figcaption')].map((c) => c.textContent), table: shown('grade-table') ? t('grade-table') : '',
    backAsked: shown('btn-grade-back') && shown('btn-sum-back'), backSay: t('grade-back-say'), bars: document.querySelectorAll('#grade-odds .odds').length, oddsSay: t('grade-odds-say'), facts: t('grade-borders'),
    sum: document.getElementById('sum-grade-box').hidden ? '' : t('sum-grade'),
  };
});
/** Lay the card face down: scan its back. */
async function turned(back) {
  await page.setInputFiles('#file-back', back.file || back);
  await page.waitForFunction(() => LAST_RESULT.back && !document.getElementById('btn-back').disabled, null, { timeout: 60000 });
  await settled();
  return state();
}
/** Scan a front, and a back after it. */
async function look(front, back) {
  const r = await scan(page, front.file || front);
  if (r.outcome !== 'report') return { outcome: r.outcome, error: r.error, none: '', sum: '', side: '', parts: {} };
  await settled();
  await openDetails(page);
  return { outcome: 'report', ...(back ? await turned(back) : await state()) };
}
const whites = (r) => (r && r.corners ? 'corners ' + Object.values(r.corners).map((v) => v.toFixed(2)).join(' ') + ', edges ' + Object.values(r.edges).map((v) => v.toFixed(2)).join(' ') : r ? r.why : 'none');
/** No corner and no edge of a side shows white, and they were read. Yellow is nearer to white than blue is, so a front is allowed more. */
const clean = (r, front) => !!(r && r.corners) && Object.keys(r.corners).length === 4 && Object.keys(r.edges).length >= 3 && Object.values(r.corners).every((v) => v < (front ? 0.15 : 0.05)) && Object.values(r.edges).every((v) => v < 0.08);
const row = (o) => Object.entries(o).map(([k, v]) => k + ' ' + v).join(', ');

try {
  /* ---------- what the companies print ------------------------------------- */
  s.section('the companies\' own rules');
  const rules = await page.evaluate(() => {
    const wide = (v) => (Array.isArray(v) ? v[0] : v), faults = [];
    for (const g of GRADERS) {
      let front = 0, back = 0, last = 11;
      for (const [grade, name, f, b] of g.steps) {
        if (!(grade < last)) faults.push(g.name + ' ' + grade + ' is out of order');
        if (!name) faults.push(g.name + ' ' + grade + ' has no name');
        if (wide(f) !== null && wide(f) < front) faults.push(g.name + ' ' + grade + ' asks more of the front than a better grade');
        if (b !== null && b < back) faults.push(g.name + ' ' + grade + ' asks more of the back than a better grade');
        last = grade; front = wide(f) === null ? front : wide(f); back = b === null ? back : b;
      }
      if (last !== 1) faults.push(g.name + ' does not go down to 1');
    }
    for (const f of FLAWS) f.caps.forEach((caps, i) => caps && caps.forEach((cap, at) => { if (!GRADERS[at].steps.some(([v]) => v === cap)) faults.push(f.id + ' ' + i + ' at ' + GRADERS[at].name + ' is not a grade it gives'); }));
    const at = (front, other, back) => Object.fromEntries(GRADERS.map((g) => [g.id, centreGrade(g, { front: { off: front - 50, other: other - 50 }, back: { off: back - 50 } }, false)]));
    const loose = (front, back) => centreGrade(GRADERS[0], { front: { off: front - 50, other: 0 }, back: { off: back - 50 } }, true);
    return { n: GRADERS.map((g) => g.name).join(), faults, even: at(50, 50, 50), ten: at(55, 51, 60), both: at(55, 55, 60), sixty: at(60, 52, 60), wide: at(62, 52, 60), off: at(68, 52, 60), back: at(52, 50, 80),
      loose: [loose(59, 60), loose(64, 60), loose(74, 60), loose(78, 60), loose(52, 80)], beckett: [[10, 6, 10, 10], [9.5, 9.5, 9, 8], [9.5, 9.5, 8.5, 9], [9.5, 9.5, 9.5, 9], [9.5, 9, 9, 9.5], [10, 10, 10, 10]].map((q) => beckettOf(q)) };
  });
  s.check('six companies, their grades in order, nothing asked of a lower grade that is not asked of a higher one', rules.n === 'PSA,Beckett,CGC,SGC,TAG,Ace' && rules.faults.length === 0, rules.faults.join('; ') || rules.n);
  s.check('dead centre is a 10 everywhere', Object.values(rules.even).every((v) => v === 10), row(rules.even));
  s.check('55/45 is still a 10 at PSA, CGC, SGC, TAG and Ace; Beckett\'s 9.5 wants the other direction dead centre, and it gives a 9 without',
    ['psa', 'cgc', 'sgc', 'tag', 'ace'].every((id) => rules.ten[id] === 10) && rules.ten.bgs === 9.5 && rules.both.bgs === 9, row(rules.ten) + ' | both ways, Beckett ' + rules.both.bgs);
  s.check('60/40 is a 9 at PSA, SGC and TAG and an 8 at Beckett; Ace wants better than that for its 10', ['psa', 'sgc', 'tag'].every((id) => rules.sixty[id] === 9) && rules.sixty.bgs === 8 && rules.wide.ace === 9, row(rules.sixty) + ' | 62/38, Ace ' + rules.wide.ace);
  s.check('68/32 is a 7 at PSA, a 7.5 at TAG and SGC, and an 8 at Ace', rules.off.psa === 7 && rules.off.tag === 7.5 && rules.off.sgc === 7.5 && rules.off.ace === 8, row(rules.off));
  s.check('a back at 80/20 takes PSA\'s 10 away and nothing from SGC, which prints no figure for backs', rules.back.psa === 9 && rules.back.sgc === 10 && rules.back.bgs === 8, row(rules.back));
  s.check('PSA\'s leeway of 5 points is for the front only, and from a 7 up', rules.loose.join() === '10,9,7,6,9', rules.loose.join());
  s.check('Beckett\'s grade leans on the lowest of the four: its own examples come out as it gives them', rules.beckett.join() === '7,8.5,9,9.5,9,10' || rules.beckett.join() === '7,8.5,9,9.5,9.5,10', rules.beckett.join());

  /* ---------- the reading ------------------------------------------------------ */
  s.section('a worn card, off centre: read against what was drawn');
  const front = await made('base1-4', { off: [-0.6, 0.4], grade: 'lp', seed: 2 }), back = await made('back', { off: [0.5, -0.3], grade: 'lp', seed: 3 });
  const worn = await look(front, back);
  const near = (rim, want) => !!(rim && rim.centre && rim.centre.across && rim.centre.down) && Math.abs(rim.centre.across - want.across) <= 1.5 && Math.abs(rim.centre.down - want.down) <= 1.5;
  const said = (rim, w) => (rim && rim.centre ? rim.centre.across.toFixed(1) + ' and ' + rim.centre.down.toFixed(1) : 'none') + ' for ' + w.across.toFixed(1) + ' and ' + w.down.toFixed(1);
  s.check('the front\'s centering is read to a point and a half', near(worn.front, front.share), said(worn.front, front.share));
  s.check('and the back\'s', near(worn.back, back.share), said(worn.back, back.share));
  const against = (rim, truth) => Object.entries(CORNERS).map(([k, where]) => ({ where, got: rim && rim.corners && where in rim.corners ? rim.corners[where] : NaN, want: truth.white[k] }));
  const list = (rows) => rows.map((r) => r.where + ' ' + r.got.toFixed(2) + ' for ' + r.want.toFixed(2)).join(', ');
  const bc = against(worn.back, back.truth), fc = against(worn.front, front.truth);
  s.check('the white at each corner of the back is read to within a tenth of what was drawn, or 0.05 mm²', bc.every((r) => Math.abs(r.got - r.want) <= Math.max(0.05, 0.1 * r.want)), list(bc));
  s.check('its untouched corner reads clean', bc.some((r) => r.want === 0) && bc.filter((r) => r.want === 0).every((r) => r.got < 0.03), list(bc.filter((r) => r.want === 0)));
  s.check('on the yellow of a front too, to within a fifth', fc.every((r) => Math.abs(r.got - r.want) <= Math.max(0.08, 0.2 * r.want)), list(fc));
  const deepest = Object.entries((worn.back || {}).edges || {}).map(([k, v]) => [k, v, back.truth.sides[k].deepestMm]);
  s.check('nicks along every edge of the back are seen, and called no deeper than they are', deepest.length === 4 && deepest.every(([, got, want]) => got >= 0.1 && got <= want + 0.03), deepest.map(([k, a, b]) => k + ' ' + a.toFixed(2) + ' of ' + b.toFixed(2)).join(', '));
  s.check('each corner is shown, and called by what it shows', worn.captions.length === 8 && ['tl', 'tr', 'bl', 'br'].every((k, i) => worn.captions[4 + i] === (back.truth.white[k] >= 0.2 ? 'white' : back.truth.white[k] >= 0.06 ? 'a little white' : 'clean')), worn.captions.join(', '));

  s.section('the same back on other tables');
  for (const [bg, room] of [['desk', 0.2], ['cloth', 0.3]]) {
    const again = await made('back', { off: [0.5, -0.3], grade: 'lp', seed: 3, bg, angle: bg === 'desk' ? 4 : -3 }), r = await turned(again);
    const sum = (q) => Object.values(q || {}).reduce((a, b) => a + b, 0), got = sum((r.back || {}).corners), want = sum(again.truth.white);
    s.check('on ' + { desk: 'a wooden desk', cloth: 'grey cloth' }[bg] + ', white and centering are still read', Math.abs(got / want - 1) <= room && near(r.back, again.share) && Math.abs(r.est.level - worn.est.level) < 0.7,
      got.toFixed(2) + ' mm² for ' + want.toFixed(2) + ', ' + said(r.back, again.share) + ', level ' + r.est.level.toFixed(1) + ' beside ' + worn.est.level.toFixed(1));
  }
  // As pale as paper, the table hides a worn corner: it looks like a rounder one, and real corners differ by as much.
  const linen = await turned(await made('back', { off: [0.5, -0.3], grade: 'lp', seed: 3, bg: 'pale', angle: -3 }));
  s.check('on pale linen, where worn edges look like the table, centering is still read, and the range takes in what the card is', near(linen.back, back.share) && linen.est.low <= Math.round(worn.est.level) && linen.est.high < 9,
    said(linen.back, back.share) + ', ' + linen.est.low + ' to ' + linen.est.high + ' for ' + worn.est.level.toFixed(1));
  s.check('and there the page says that some may be missed, and what to lay it on', /back lay on something light/.test(linen.table) && /something dark/.test(linen.table), linen.table + ' | ' + linen.side);

  s.section('undamaged cards read clean');
  const mint = await look(await made('base1-4'), await made('back'));
  s.check('front and back, on something dark', clean(mint.front, true) && clean(mint.back), whites(mint.front) + ' | ' + whites(mint.back));
  s.check('and every corner is called clean', mint.captions.length === 8 && mint.captions.every((c) => c === 'clean') && mint.parts.Corners.state === 'good' && mint.parts.Edges.state === 'good', mint.captions.join(', '));
  for (const [label, scene] of [
    ['on a wooden desk, turned 5 degrees', { bg: 'desk', angle: 5 }], ['on grey cloth, saved at JPEG quality 55', { bg: 'cloth', quality: 55 }],
    ['on pale linen, turned 9 degrees', { bg: 'pale', angle: -9 }], ['two fifths of the frame high', { fill: 0.4 }], ['a little soft', { blur: 1.4 }],
  ]) {
    const r = await turned(await made('back', scene));
    s.check('a back ' + label, clean(r.back) && r.est.level >= mint.est.level - 0.8, whites(r.back) + ', level ' + (r.est ? r.est.level.toFixed(1) : 'none'));
  }
  const pika = await look(await made('base1-58', { bg: 'cloth' }));
  s.check('and another card\'s front, on cloth', clean(pika.front, true), whites(pika.front));

  /* ---------- the estimate ----------------------------------------------------- */
  s.section('the estimate');
  const heavy = await look(await made('base1-4', { grade: 'hp', seed: 2 }), await made('back', { grade: 'hp', seed: 3 }));
  const three = [mint, worn, heavy];
  s.check('more wear, a lower grade: untouched, lightly and heavily played', mint.est.level > worn.est.level + 2 && worn.est.level > heavy.est.level + 1 && heavy.est.level < 4, three.map((r) => r.est.level.toFixed(1)).join(' > '));
  s.check('an untouched card of 1999 is put at an 8 or better, with a 10 in reach', mint.est.grades.psa >= 8 && mint.est.high === 10, mint.now + ', ' + mint.side);
  s.check('the six companies agree to within a grade on the same wear', three.every((r) => { const v = Object.values(r.est.grades); return Math.max(...v) - Math.min(...v) <= 1; }), three.map((r) => row(r.est.grades)).join(' | '));
  s.check('the odds add up to all of it, and the grade shown is the middle of them', three.every((r) => {
    let run = 0;
    const half = r.est.odds.findIndex((p) => (run += p) >= 0.5) + 1;
    return Math.abs(r.est.odds.reduce((a, b) => a + b, 0) - 1) < 1e-6 && half === r.est.grades.psa && r.est.low <= half && half <= r.est.high;
  }), three.map((r) => r.now + ' of ' + r.est.low + ' to ' + r.est.high).join(', '));
  s.check('the summary at the top gives the same answer in one line', worn.sum.startsWith(worn.now) && worn.sum.includes('most likely ' + worn.est.low + ' to ' + worn.est.high) && /Held back by white/.test(worn.sum), worn.sum);
  s.check('what holds a card back is said; of an untouched one, that hardly anything shows', /Held back by white at (\d|every one) of its corners/.test(worn.side) && /Hardly any white|Nothing shows/.test(mint.side) && !/centering/i.test(mint.side), worn.side + ' | ' + mint.side);

  s.section('a card only its centering holds back');
  const crooked = await made('base1-4', { off: [1.6, 0] }), askew = await look(crooked, await made('back'));
  s.check('74/26 on the front: PSA\'s figures allow a 6, with its leeway a 7, and that is what it gets', Math.abs(askew.front.centre.across - crooked.share.across) <= 1.5 && askew.est.grades.psa === 7 && /Held back by its centering: 7[3-6]\/2[4-7] on the front/.test(askew.side),
    askew.front.centre.across.toFixed(1) + ' for ' + crooked.share.across.toFixed(1) + ', ' + askew.now + ', ' + askew.side);
  s.check('centering is the part marked, and corners and edges are not', askew.parts.Centering.state !== 'good' && askew.parts.Corners.state === 'good' && askew.parts.Edges.state === 'good', Object.entries(askew.parts).map(([k, v]) => k + ' ' + v.state).join(', '));
  s.check('each company is held to its own figures', askew.est.grades.tag === 6 && askew.est.grades.bgs <= 6 && askew.est.grades.ace === 7, row(askew.est.grades));
  s.check('and PSA is said to have another way with such a card', /“OC”/.test(askew.company), askew.company.slice(-160));

  /* ---------- what the reader finds -------------------------------------------- */
  s.section('what the reader finds by looking');
  await look(await made('base1-4'), await made('back'));
  const tap = async (flaw, i) => { await page.click('#grade-flaws [data-key="' + flaw + '-' + i + '"]'); return state(); };
  const creased = await tap('creases', 1);
  s.check('a faint crease: 4 at PSA, as its words have it, 4.5 at CGC, 5 at SGC, and the page says that is why',
    creased.est.grades.psa === 4 && creased.est.grades.cgc === 4.5 && creased.est.grades.sgc === 5 && /faint crease you found/.test(creased.side) && /faint crease you found/.test(creased.sum), row(creased.est.grades) + ' | ' + creased.side);
  const undone = await tap('creases', 1);
  s.check('tapping it again takes it back', undone.now === mint.now && undone.side === mint.side, undone.now + ', ' + undone.side);
  for (const f of ['scratches', 'dents', 'creases']) await tap(f, 0);
  const looked = await tap('stains', 0);
  s.check('nothing found in all four: the grade is no worse, and the better end is said to be likelier', looked.est.level === mint.est.level && /found nothing/.test(looked.side) && looked.parts.Surface.state === 'good', looked.side);
  const dented = await tap('dents', 2);
  s.check('and a flaw found after all counts', dented.est.grades.psa === 6 && dented.parts.Surface.state !== 'good' && /a dent/.test(dented.parts.Surface.say), dented.now + ' | ' + dented.parts.Surface.say);

  /* ---------- the companies on the page ------------------------------------------ */
  s.section('each company in its own terms');
  const again = await look(front, back);
  s.check('six of them, each with its grade and its range', again.tiles.length === 6 && again.tiles.every((q) => /^(PSA|Beckett|CGC|SGC|TAG|Ace) \d+(\.5)? (\d+(\.5)? to \d+(\.5)?|or so)$/.test(q)), again.tiles.join(' | '));
  const terms = {}, ids = { PSA: 'psa', Beckett: 'bgs', CGC: 'cgc', SGC: 'sgc', TAG: 'tag', Ace: 'ace' };
  for (const name of Object.keys(ids)) { await page.click('#grade-tiles .chip:has-text("' + name + '")'); terms[name] = await state(); }
  s.check('tapped, each says its name for the grade and what centering it allows, beside this card\'s', Object.entries(terms).every(([n, r]) => r.company.startsWith(n + ' ' + r.est.grades[ids[n]] + ', ') && /Yours, at the worst place: \d\d\/\d\d on the front, \d\d\/\d\d on the back/.test(r.company)), terms.PSA.company.slice(0, 200));
  s.check('Beckett\'s four sub-grades are shown, the surface as a guess until it is looked at', ['Centering', 'Corners', 'Edges', 'Surface'].every((k) => terms.Beckett.company.includes(k)) && /a guess, until you look/.test(terms.Beckett.company), terms.Beckett.company.slice(0, 220));
  s.check('CGC\'s centering is said to be its figure for sports cards', /sports cards|no centering figure|no figure for this grade/.test(terms.CGC.company), terms.CGC.company.slice(0, 260));
  s.check('each links to the company\'s own scale, and to copies sold in that grade', Object.entries(terms).every(([n, r]) => r.links.length === 2 && /^https:\/\/([a-z]+\.)?(psacard|beckett|cgcgrading|gosgc|taggrading|acegrading)\.com\//.test(r.links[0]) &&
    /ebay\.com/.test(r.links[1]) && decodeURIComponent(r.links[1].replace(/\+/g, ' ')).includes(n + ' ' + r.est.grades[ids[n]])), terms.Beckett.links.join(' '));
  await page.click('#grade-tiles .chip:has-text("PSA")');
  s.check('the figures behind it say what they come from', /graded cards/.test(worn.oddsSay) && /on its back/.test(worn.oddsSay) && /The back decides/.test(worn.oddsSay) && worn.bars >= 3 && /left and right border/.test(worn.facts), worn.oddsSay);

  /* ---------- what cannot be read -------------------------------------------------- */
  s.section('where there is nothing to read, it says so and what to do');
  const alone = await look(await made('base1-4'));
  s.check('a front alone gets a wide range, and the back is asked for', alone.est.fit === 'front' && alone.est.high - alone.est.low >= 2 && /From its front alone/.test(alone.sum) && alone.backAsked, alone.sum);
  const noBack = await turned(await made('base1-58'));
  s.check('a photo that is no back says so where it was asked for, and the back is still wanted', noBack.est.fit === 'front' && /does not look like the back/.test(noBack.backSay) && /does not look like the back/.test(noBack.sum) && noBack.backAsked, noBack.sum);
  const torn = await look(await made('base1-4', { grade: 'hp', seed: 2 }), await made('back'));
  s.check('the back decides, unless the front is far worse: then the front does', worn.est.fit === 'back' && mint.est.fit === 'back' && torn.est.fit === 'front' && torn.est.level < mint.est.level - 2 && torn.est.high - torn.est.low >= 2 && /front looks far worse/.test(torn.oddsSay), torn.now + ', ' + torn.side + ' | ' + torn.oddsSay);
  const foil = await look(await photo('sv3pt5-6', { bg: 'dark', fill: 0.62 }));
  s.check('a silver frame hides its wear: no number, and the back is asked for', !foil.est && /foil, silver or a pattern/.test(foil.none) && /Scan its back/.test(foil.none) && foil.backAsked && /Its back says/.test(foil.sum), foil.none);
  const both = await turned(await made('back'));
  s.check('and its back gives one', !!both.est && both.est.fit === 'back' && both.est.grades.psa >= 9 && !both.backAsked, both.now + ' ' + both.side);
  const soft = await look(await made('base1-4', { blur: 3 }));
  s.check('a soft photo is refused, with what to do', !soft.est && /too soft/.test(soft.none) && /in focus/.test(soft.none), soft.none);
  const small = await look(await made('base1-4', { fill: 0.22 }));
  s.check('and so is a card too small in it', !small.est && /too small/.test(small.none) && /closer/.test(small.none), small.none);
  const slab = await look(await photo('base1-4', { source: await graded('base1-4'), fill: 0.8 }));
  s.check('a card in a graded holder has its number on the label', !slab.est && /graded already/i.test(slab.none) && /graded already/i.test(slab.sum) && !slab.backAsked, slab.none + ' | ' + slab.sum);
  const backOnly = await look(await made('back'));
  s.check('a back scanned first is graded by itself, with nothing said of a front', !!backOnly.est && backOnly.est.fit === 'back' && !backOnly.backAsked && !/front/.test(backOnly.side), backOnly.now + ' ' + backOnly.side);

  /* ---------- light ------------------------------------------------------------------ */
  s.section('a lamp is not wear');
  // Glare is bright and colourless, as bare paper is. Wherever it lands, an untouched card must not be called worn for it.
  await look(await made('base1-4'));
  for (const [where, g] of [['over a corner', { x: 0.12, y: 0.08, r: 0.22, strength: 0.95 }], ['halfway up one side', { x: 0.02, y: 0.5, r: 0.12, strength: 0.95 }],
    ['along the top edge', { x: 0.5, y: 0.01, r: 0.16, strength: 0.9 }], ['on a corner tip', { x: 0.98, y: 0.985, r: 0.07, strength: 0.95 }]]) {
    const r = await turned(await made('back', { glare: g })), rim = r.back || {};
    const shown = rim.corners ? Object.values(rim.corners).filter((v) => v >= 0.06).length + Object.values(rim.edges).filter((v) => v >= 0.1).length : 0;
    s.check('glare ' + where + ' of a back', shown === 0, whites(r.back));
  }

  s.section('how long it takes');
  const ms = await page.evaluate(() => {
    const R = LAST_RESULT, t = performance.now();
    for (let i = 0; i < 3; i++) rimOfFront(R);
    return (performance.now() - t) / 3;
  });
  s.check('a side is read in under a second here', ms < 1000, Math.round(ms) + ' ms');
  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
