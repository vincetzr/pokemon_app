/**
 * What grade would it get: the companies' printed rules, the reading of a
 * card's rim on its front and back, and the estimate made of the two.
 *
 * The controls matter more than the cases. The worst thing the reading can do
 * is tell someone an intact card is worn, which stops them submitting a card
 * worth submitting; so undamaged cards on every kind of table, tilted, small in
 * the frame, badly compressed and under a lamp all have to read clean. And
 * where there is nothing to go on (no back yet, a soft photo, a holder) the page
 * has to say so and say what to do, not give a number.
 *
 * The cards here are cut and worn to order (grades.mjs): they test the ruler.
 * What so much white is worth was fitted to real cards PSA had graded, which
 * are not in this repository; the README says how, and how well it does on cards
 * kept aside.
 */
import { launch, openApp, serve, suite } from '../lib.mjs';
import { cachedPicture, graded, photo } from '../fixtures.mjs';
import { CORNERS, grades, made, whites } from '../grades.mjs';

const s = suite('grading');
const server = await serve();
const browser = await launch();
const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
const { page } = app, { state, turned, look } = grades(page);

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
    // A grade with no figure for a side is held to the next one's that has: Ace prints none for the back of a 10.
    const ace = [65, 72, 77, 81].map((back) => at(52, 50, back).ace), rising = [];
    for (const g of GRADERS) for (const side of ['front', 'back']) for (const loose of [false, true]) {
      let last = 11;
      for (let off = 0; off <= 50; off += 0.5) {
        const got = centreGrade(g, { front: { off: side === 'front' ? off : 1, other: 0 }, back: { off: side === 'back' ? off : 1 } }, loose);
        if (got > last) rising.push(g.name + ', ' + side + ' ' + (50 + off) + ': ' + got + ' after ' + last);
        last = got;
      }
    }
    const loose = (front, back) => centreGrade(GRADERS[0], { front: { off: front - 50, other: 0 }, back: { off: back - 50 } }, true);
    return { n: GRADERS.map((g) => g.name).join(), faults, ace, rising, even: at(50, 50, 50), ten: at(55, 51, 60), both: at(55, 55, 60), sixty: at(60, 52, 60), wide: at(62, 52, 60), off: at(68, 52, 60), back: at(52, 50, 80),
      loose: [loose(59, 60), loose(64, 60), loose(74, 60), loose(78, 60), loose(52, 80)], past: [[1, 10], [1, 6], [1, 1], [2, 9]].map(([centre, rest]) => centredTo(GRADERS[0], centre, rest).join(' ').trim()), beckett: [[10, 6, 10, 10], [9.5, 9.5, 9, 8], [9.5, 9.5, 8.5, 9], [9.5, 9.5, 9.5, 9], [9.5, 9, 9, 9.5], [10, 10, 10, 10]].map((q) => beckettOf(q)) };
  });
  s.check('six companies, their grades in order, nothing asked of a lower grade that is not asked of a higher one', rules.n === 'PSA,Beckett,CGC,SGC,TAG,Ace' && rules.faults.length === 0, rules.faults.join('; ') || rules.n);
  s.check('dead centre is a 10 everywhere', Object.values(rules.even).every((v) => v === 10), row(rules.even));
  s.check('55/45 is still a 10 at PSA, CGC, SGC, TAG and Ace; Beckett\'s 9.5 wants the other direction dead centre, and it gives a 9 without',
    ['psa', 'cgc', 'sgc', 'tag', 'ace'].every((id) => rules.ten[id] === 10) && rules.ten.bgs === 9.5 && rules.both.bgs === 9, row(rules.ten) + ' | both ways, Beckett ' + rules.both.bgs);
  s.check('60/40 is a 9 at PSA, SGC and TAG and an 8 at Beckett; Ace wants better than that for its 10', ['psa', 'sgc', 'tag'].every((id) => rules.sixty[id] === 9) && rules.sixty.bgs === 8 && rules.wide.ace === 9, row(rules.sixty) + ' | 62/38, Ace ' + rules.wide.ace);
  s.check('68/32 is a 7 at PSA, a 7.5 at TAG and SGC, and an 8 at Ace', rules.off.psa === 7 && rules.off.tag === 7.5 && rules.off.sgc === 7.5 && rules.off.ace === 8, row(rules.off));
  s.check('a back at 80/20 takes PSA\'s 10 away and nothing from SGC, which prints no figure for backs', rules.back.psa === 9 && rules.back.sgc === 10 && rules.back.bgs === 8, row(rules.back));
  s.check('Ace\'s 10, which prints no figure for backs, asks of one what its 9 asks: 65, 72, 77 and 81 to a side', rules.ace.join() === '10,8,7,3', rules.ace.join());
  s.check('further off centre is never a better grade, front or back, at any of the six', rules.rising.length === 0, rules.rising.slice(0, 3).join('; ') || 'every half point from 50 to 100');
  s.check('PSA\'s leeway of 5 points is for the front only, and from a 7 up', rules.loose.join() === '10,9,7,6,9', rules.loose.join());
  s.check('past every figure PSA prints its number is for the rest of the card, a 9 at best, with OC beside it; inside them there is none', rules.past.join() === '9 OC,6 OC,1,2', rules.past.join());
  s.check('Beckett\'s grade leans on the lowest of the four: its own examples come out as it gives them', rules.beckett.join() === '7,8.5,9,9.5,9,10' || rules.beckett.join() === '7,8.5,9,9.5,9.5,10', rules.beckett.join());

  /* ---------- the calculation ---------------------------------------------------- */
  s.section('the calculation, on made-up readings');
  const sums = await page.evaluate(() => {
    const side = (name, white, deep, off = 0, n = 4) => ({ side: name, plain: true, pale: false, blind: false, unread: [], centre: { across: { first: 50 + off, worst: 50 + off }, down: { first: 50, worst: 50 }, worst: 50 + off },
      corners: ['top left', 'top right', 'bottom left', 'bottom right'].slice(0, n).map((where) => ({ where, white, deep: white })), edges: ['left', 'right', 'top', 'bottom'].map((where) => ({ where, white: deep, deep, worn: 0 })) });
    const whites = [0, 0.01, 0.03, 0.06, 0.1, 0.2, 0.35, 0.6, 1, 1.8, 3], deeps = [0, 0.02, 0.05, 0.1, 0.2, 0.4, 0.8], ages = [1999, 2008, 2023].map((y) => ({ releaseDate: String(y) })), faults = [];
    const all = (g) => [g.level, ...g.all.map((q) => q.grade)], names = ['level', ...GRADERS.map((g) => g.name)];
    const never = (what, list) => { for (let i = 1; i < list.length; i++) all(list[i]).forEach((v, k) => { if (v > all(list[i - 1])[k] + 1e-9) faults.push(what + ': ' + names[k] + ' ' + all(list[i - 1])[k] + ' then ' + v); }); };
    let n = 0;
    for (const card of ages) for (const w of whites) for (const d of deeps) {
      never('more white at the back\'s corners', whites.map((v) => gradeCard(side('front', w, d), side('back', v, d), card)));
      never('deeper white along its edges', deeps.map((v) => gradeCard(side('front', 0, 0), side('back', w, v), card)));
      never('more white on the front', whites.map((v) => gradeCard(side('front', v, d), side('back', w, d), card)));
      n += 3;
    }
    never('further off centre', [0, 3, 6, 9, 12, 16, 20, 26, 32, 40].map((off) => gradeCard(side('front', 0, 0, off), side('back', 0, 0), ages[2])));
    const odd = [];
    for (const card of ages) for (const w of whites) for (const d of deeps) for (const f of [0, 0.4, 3]) for (const off of [0, 8, 13, 24]) {
      const g = gradeCard(side('front', f, 0, off), side('back', w, d), card, w > 0.5 ? { dents: 1 } : undefined);
      if (Math.abs(g.odds.reduce((a, b) => a + b, 0) - 1) > 1e-9 || g.odds.some((p) => p < -1e-12)) odd.push('odds ' + g.odds.map((p) => p.toFixed(2)).join(' '));
      for (const q of g.all) if (!(q.low <= q.grade && q.grade <= q.high)) odd.push(q.grader.name + ' ' + q.grade + ' of ' + q.low + ' to ' + q.high);
      n++;
    }
    // The cleanest old card measured still had marks; one drawn without any is not to be called surer than that one was.
    const tens = [...ages, { releaseDate: '2016' }].map((card) => gradeCard(null, side('back', 0, 0), card).odds[9]);
    const centred = [ages[2], ages[0]].map((card) => [0, 3, 6, 10].map((off) => gradeCard(side('front', 0, 0, off), side('back', 0.02, 0), card).odds[9]));
    // What a front is said to allow at best is not beaten by the grade that follows, at any company.
    const beaten = [];
    for (const card of ages) for (let off = 0; off <= 40; off += 0.5) {
      const front = side('front', 0, 0, off), best = frontAtBest(front, card).all, got = gradeCard(front, side('back', 0, 0), card).all;
      got.forEach((q, i) => { if (q.grade > best[i].grade) beaten.push(q.grader.name + ' ' + (50 + off) + ': ' + best[i].grade + ' then ' + q.grade); });
    }
    // The same wear at six companies: nobody's grade is far above PSA's for it, a dull card's neither; and finding nothing on the surface raises none of them, Beckett no more than the rest.
    const none = Object.fromEntries(FLAWS.map((f) => [f.id, 0])), apart = [], raised = [], broken = [];
    for (const card of ages) for (const w of whites) for (const d of deeps) for (const f of [0, 0.3, 3]) {
      const front = side('front', f, 0), back = side('back', w, d), a = gradeCard(front, back, card), b = gradeCard(front, back, card, none), psa = a.all[0].grade, subs = Object.values(a.all[1].subs), what = card.releaseDate + ' ' + [w, d, f].join('/');
      for (const q of a.all) if (q.grade > psa + 0.5) apart.push(what + ': ' + q.grader.name + ' ' + q.grade + ' beside PSA ' + psa);
      if (b.all.some((q, i) => q.grade !== a.all[i].grade)) raised.push(what + ': ' + a.all.map((q) => q.grade).join(' ') + ' then ' + b.all.map((q) => q.grade).join(' '));
      if (a.all[1].grade !== Math.min(9.5, beckettOf(subs))) broken.push(what + ': ' + subs.join(' ') + ' makes ' + a.all[1].grade);
    }
    // A Beckett edge as worn as a heavily played card's is not a 7.5, and one without a mark on an old card is not an old card's.
    const edge = (year, deep) => gradeCard(null, side('back', deep * 4, deep), { releaseDate: String(year) }).all[1].subs.edges, edgesOf = [edge(1999, 0), edge(1999, 0.05), edge(1999, 0.6), edge(2023, 0.6)];
    // Far off centre and hardly worn: Ace writes OC beside the number, by its own rule from two grades on, and takes one off.
    const ace = [0, 13, 17, 26, 38].map((off) => { const q = gradeCard(side('front', 0, 0, off), side('back', 0, 0), ages[2]).all[5]; return q.grade + (q.beside ? ' ' + q.beside : '') + ' of ' + q.loose; });
    const nicked = (white) => { const front = side('front', 0, 0); front.corners[0].white = white; return { best: frontAtBest(front, ages[2]).all[0].grade, got: gradeCard(front, side('back', 0, 0), ages[2]) }; }, nick = [0, 0.2, 0.32, 0.45, 0.7].map(nicked);
    // What was not read of a back is taken to be like what was: the same corners, fewer of them, are the same card.
    const few = [4, 3, 2, 1].map((k) => gradeCard(null, side('back', 0.15, 0.1, 0, k), ages[0]).level), edges = gradeCard(null, side('back', 0.15, 0.1, 0, 0), ages[0]);
    return { n, faults: faults.slice(0, 4), odd: odd.slice(0, 4), tens, centred, few, edges: { fit: edges.name, level: edges.level }, front: gradeCard(side('front', 0, 0), null, ages[2]), nothing: gradeCard(null, null, null),
      apart: apart.slice(0, 3), raised: raised.slice(0, 3), broken: broken.slice(0, 3), edgesOf, ace, beaten: beaten.slice(0, 3), nick: nick.map((q) => [q.best, q.got.all[0].grade, q.got.odds[9]]) };
  });
  s.check('more white, deeper white or a worse centred print is never a better grade, on either side, at any company', sums.faults.length === 0, sums.faults.join('; ') || sums.n + ' cards tried');
  s.check('the odds always add up, and every grade lies in its own range', sums.odd.length === 0, sums.odd.join('; '));
  s.check('not a mark on it: seven in ten for a 10 on a card of today, and two in five at the most on one of 1999, 2008 or 2016, of which far fewer get one', sums.tens[2] > 0.65 && sums.tens[2] < 0.8 && [0, 1, 3].every((i) => sums.tens[i] > 0.2 && sums.tens[i] < 0.4), sums.tens.map((p) => Math.round(100 * p) + '%').join(', '));
  const percent = (list) => list.map((p) => Math.round(100 * p) + '%').join(', '), falls = (list) => list.every((p, i) => !i || p < list[i - 1]);
  s.check('the better its front is centred, the likelier a 10: by a third and more from 50 to 60 on a card of today; an old one gains nothing by it, and loses past 55/45',
    falls(sums.centred[0]) && sums.centred[0][3] < 0.67 * sums.centred[0][0] && sums.centred[1][0] === sums.centred[1][1] && falls(sums.centred[1].slice(1)), percent(sums.centred[0]) + ' | ' + percent(sums.centred[1]));
  s.check('no company\'s grade comes out better than its front was said to allow at best', sums.beaten.length === 0, sums.beaten.join('; ') || 'every half point from 50 to 90, three ages');
  s.check('the same wear is nowhere put more than half a grade above PSA\'s for it', sums.apart.length === 0, sums.apart.join('; '));
  s.check('finding nothing on the surface raises none of the six: it is as good news at PSA as at Beckett', sums.raised.length === 0, sums.raised.join('; '));
  s.check('Beckett\'s grade is always the one its rule makes of the four shown', sums.broken.length === 0, sums.broken.join('; '));
  s.check('its sub-grade for edges goes down with them, on an old card as on a new one, and a clean edge is not marked down for the card\'s age', sums.edgesOf[0] >= 9 && sums.edgesOf[1] >= 8.5 && sums.edgesOf[2] <= 5.5 && sums.edgesOf[3] < 8, sums.edgesOf.join(', '));
  s.check('Ace: two grades or more between the centering and the rest, and it is one off with OC beside it, not all of them', sums.ace.join(' | ') === '10 of 10 | 9 of 9 | 8 of 8 | 8 OC of 6 | 8 OC of 1', sums.ace.join(' | '));
  s.check('one worn corner of the front sets a limit, however clean the back, and the same before the back is seen as after', sums.nick.map((q) => q.slice(0, 2).join()).join(' ') === '10,10 10,10 9,9 8,8 7,7' && sums.nick.slice(2).every((q) => q[2] === 0), sums.nick.map((q) => q[0] + ' then ' + q[1]).join(', '));
  s.check('with one, two or three corners of a back read instead of four, the card is the same card', sums.few.every((v) => Math.abs(v - sums.few[0]) < 1e-9), sums.few.map((v) => v.toFixed(2)).join(', '));
  s.check('with none, its edges are gone by; and from a front alone there is no grade', sums.edges.fit === 'edgesBack' && Math.abs(sums.edges.level - sums.few[0]) < 1.5 && sums.front === null && sums.nothing === null, sums.edges.fit + ' ' + sums.edges.level.toFixed(2) + ' beside ' + sums.few[0].toFixed(2));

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
  s.check('each corner is shown, and called by what it shows', worn.captions.length === 8 && ['tl', 'tr', 'bl', 'br'].every((k, i) => worn.captions[4 + i] === (back.truth.white[k] >= 0.2 ? 'white' : back.truth.white[k] >= 0.06 ? 'a little white' : 'no white')), worn.captions.join(', '));

  s.section('far off centre, and cut off by the photo');
  for (const off of [2.1, 2.5]) {
    const far = await made('base1-4', { off: [off, 0] }), r = await look(far);
    s.check('a print ' + off + ' mm to the right is measured, not given up on', near(r.front, far.share), said(r.front, far.share));
    if (off === 2.5) s.check('and before its back is seen, that alone says how high it can get', /^Most likely no better than a [1-6](\.5)? at PSA, or a better number with OC, off centre, beside it: its front is centred (8\d|9\d)\//.test(r.sum) && /allows, at best, PSA \d/.test(r.none), r.sum);
  }
  await look(front, back);
  const cropped = await page.evaluate(() => {
    // The same photo with its lowest rows gone, so that the bottom corners' tips are out of it by a millimetre: where nothing was photographed, nothing is read.
    const R = LAST_RESULT, src = R.sourceImage, c = R.sourceCorners, mm = Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y) / 88, laid = referenceOf(R).laid;
    const read = (img) => rimOf(img, c, { map: laid.map, px: picturePixels(laid.picture), turned: !!R.halfTurned }, bordersOf(setOf(R.referenceCard)));
    const H = Math.floor(Math.min(c[2].y, c[3].y) - mm), cut = new ImageData(new Uint8ClampedArray(src.data.buffer.slice(src.data.byteOffset, src.data.byteOffset + src.width * H * 4)), src.width, H);
    const say = (r) => ({ corners: Object.fromEntries(r.corners.map((q) => [q.where, q.white])), edges: r.edges.map((e) => e.where), why: r.why });
    return { whole: say(read(src)), cut: say(read(cut)) };
  });
  s.check('corners and an edge outside the photo are not read, and the others read as they did',
    !('bottom left' in cropped.cut.corners) && !('bottom right' in cropped.cut.corners) && !cropped.cut.edges.includes('bottom') && ['top left', 'top right'].every((k) => Math.abs(cropped.cut.corners[k] - cropped.whole.corners[k]) < 0.03),
    JSON.stringify(cropped.cut.corners) + ', edges ' + cropped.cut.edges.join(' '));

  s.section('the same back on other tables');
  await look(front);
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
  s.check('and no corner is said to show white', mint.captions.length === 8 && mint.captions.every((c) => c === 'no white') && mint.parts.Corners.state === 'good' && mint.parts.Edges.state === 'good', mint.captions.join(', '));
  for (const [label, scene] of [
    ['on a wooden desk, turned 5 degrees', { bg: 'desk', angle: 5 }], ['on grey cloth, saved at JPEG quality 55', { bg: 'cloth', quality: 55 }],
    ['on pale linen, turned 9 degrees', { bg: 'pale', angle: -9 }], ['on white paper, with the shadow it throws on it', { bg: 'paper', shadow: { x: 0.5, y: 0.6 }, angle: 2 }], ['two fifths of the frame high', { fill: 0.4 }], ['a little soft', { blur: 1.4 }],
  ]) {
    const r = await turned(await made('back', scene));
    s.check('a back ' + label, clean(r.back) && r.est.level >= mint.est.level - 0.8, whites(r.back) + ', level ' + (r.est ? r.est.level.toFixed(1) : 'none'));
  }
  const pika = await look(await made('base1-58', { bg: 'cloth' }));
  s.check('and another card\'s front, on cloth', clean(pika.front, true), whites(pika.front));
  // A grey shadow on paper is on the way from yellow ink to white: were the cut put at its outer edge, the shadow would be wear.
  const papers = [];
  for (const [bg, shadow] of [['paper', { x: 0.5, y: 0.6 }], ['cream', { x: 0.35, y: 0.55, soft: 0.05, dark: 0.3 }], ['paper', { x: -0.25, y: 0.35, soft: 0.2, dark: 0.45 }]]) papers.push(await look(await made('base1-58', { bg, shadow, fill: 0.7 })));
  s.check('nor is the shadow it throws on paper taken for wear, soft or hard: its price stays that of a clean one', papers.every((r) => clean(r.front, true) && /Near Mint/.test(r.worth) && !/white/.test(r.worth)), papers.map((r) => whites(r.front) + ' ' + r.worth.slice(0, 60)).join(' | '));

  /* ---------- the estimate ----------------------------------------------------- */
  s.section('the estimate');
  const heavy = await look(await made('base1-4', { grade: 'hp', seed: 2 }), await made('back', { grade: 'hp', seed: 3 }));
  const three = [mint, worn, heavy];
  s.check('more wear, a lower grade: untouched, lightly and heavily played', mint.est.level > worn.est.level + 2 && worn.est.level > heavy.est.level + 1 && heavy.est.level < 4, three.map((r) => r.est.level.toFixed(1)).join(' > '));
  s.check('an untouched card of 1999 is put at an 8 or better, with a 10 in reach', mint.est.grades.psa >= 8 && mint.est.high === 10, mint.now + ', ' + mint.side);
  // Grade and price of one card: "PSA 4" stood beside "$209, Near Mint" in the same large figures.
  const shapes = { mint: 'Near Mint', worn: 'Moderately Played|Lightly Played', heavy: 'Heavily Played' }, seenAs = { mint, worn, heavy };
  s.check('the price is for the condition both photos show: near mint untouched, played where it is worn, heavily where hardly a 2 is in reach, with the reason and the near mint price beside it',
    Object.entries(seenAs).every(([k, r]) => new RegExp('^(≈ )?\\$[\\d,.]+(' + shapes[k] + ')').test(r.worth)) && [worn, heavy].every((r) => /An estimate, for a card as worn as your photos show: near mint it is (≈ )?\$[\d,.]+\./.test(r.worth)) && !/as worn as/.test(mint.worth), Object.values(seenAs).map((r) => r.now + ': ' + r.worth.slice(0, 40)).join(' | '));
  s.check('and beside the choice of shape it says what it goes by, and how to undo it', /^Your photos show white at .* of its back\. That makes it Heavily Played\. If the card itself does not have it, tap Near Mint\.$/.test(heavy.wear) && /That makes it (Lightly|Moderately) Played\. If/.test(worn.wear) && /^No white shows/.test(mint.wear), heavy.wear);
  const lines = [];
  for (const width of [320, 360, 375, 390, 412, 430]) {
    await page.setViewportSize({ width, height: 800 });
    lines.push(...await page.evaluate(() => {
      const out = [], words = document.createTreeWalker(document.getElementById('sum-worth'), NodeFilter.SHOW_TEXT);
      for (let n = words.nextNode(); n; n = words.nextNode()) for (const m of n.data.matchAll(/≈ \S+/g)) {
        const r = document.createRange();
        r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        out.push(new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size);
      }
      return out;
    }));
  }
  await page.setViewportSize({ width: 834, height: 1194 });
  s.check('  and on no phone does a line end between "≈" and its figure', lines.length === 12 && lines.every((n) => n === 1), lines.join(' '));
  const byGrade = await page.evaluate(() => {
    const was = gradeOf, out = {};
    try { for (const level of [9.4, 7.2, 6.4, 5.1, 4.2, 3, 2.1, 1]) { gradeOf = () => ({ level }); out[level] = shapeShown({}); } gradeOf = () => null; out.none = String(shapeShown({})); } finally { gradeOf = was; }
    return out;
  });
  s.check('it is the grade in the words the two scales share: from a 7 Near Mint, Excellent is Lightly Played, Very Good Moderately, and below that Heavily; without its back there is none', JSON.stringify(byGrade) === JSON.stringify({ 1: 'HP', 3: 'MP', 9.4: 'NM', 7.2: 'NM', 6.4: 'LP', 5.1: 'LP', 4.2: 'MP', 2.1: 'HP', none: 'null' }), JSON.stringify(byGrade));
  s.check('the six companies agree to within a grade on the same wear', three.every((r) => { const v = Object.values(r.est.grades); return Math.max(...v) - Math.min(...v) <= 1; }), three.map((r) => row(r.est.grades)).join(' | '));
  s.check('the odds add up to all of it, and the grade shown is the middle of them', three.every((r) => {
    let run = 0;
    const half = r.est.odds.findIndex((p) => (run += p) >= 0.5) + 1;
    return Math.abs(r.est.odds.reduce((a, b) => a + b, 0) - 1) < 1e-6 && half === r.est.grades.psa && r.est.low <= half && half <= r.est.high;
  }), three.map((r) => r.now + ' of ' + r.est.low + ' to ' + r.est.high).join(', '));
  s.check('the summary at the top gives the same answer in one line', worn.sum.startsWith(worn.now) && worn.sum.includes('most likely ' + worn.est.low + ' to ' + worn.est.high) && /Held back by white/.test(worn.sum), worn.sum);
  s.check('what holds a card back is said; of an untouched one, that hardly anything shows', /Held back by white at (one corner|two corners|three corners|all four corners) of its back\./.test(worn.side) && /Hardly any white|Nothing shows/.test(mint.side) && !/centering/i.test(mint.side), worn.side + ' | ' + mint.side);

  const modern = await page.evaluate(() => {
    // The same untouched back, on a card of today: what most people send a card in for.
    const clean = { corners: ['top left', 'top right', 'bottom left', 'bottom right'].map((where) => ({ where, white: 0, deep: 0 })), edges: ['top', 'bottom'].map((where) => ({ where, white: 0, deep: 0 })), unread: [], centre: null };
    const said = (rim) => tenSaid(gradeCard(null, rim, { releaseDate: '2023' }));
    return [0, 0.035, 0.08, 0.25, 0.6].map((white) => said({ ...clean, corners: clean.corners.map((c) => ({ ...c, white })) }));
  });
  s.check('the chance of a 10 is said, and falls with the white, down to hardly any; and nothing of it to a card that is out of the running',
    /^About 70 in 100 cards like it got a 10\.$/.test(modern[0]) && /^About 35 in 100/.test(modern[1]) && /^About 20 in 100/.test(modern[2]) && /^Hardly any card like it/.test(modern[3]) && modern[4] === '', modern.map((q) => q || 'nothing').join(' | '));

  s.section('a card only its centering holds back');
  const crooked = await made('base1-4', { off: [1.6, 0] }), first = await look(crooked), askew = await turned(await made('back'));
  s.check('its front alone says how high it can get, at each company, and that the grade is read off its back', !first.est && /^Most likely no better than a 7 at PSA, or a better number with OC, off centre, beside it: its front is centred 7[3-6]\/2[4-7]\. Its back decides/.test(first.sum) &&
    /allows, at best, PSA 7, Beckett [56](\.5)?, CGC \d(\.5)?, SGC \d(\.5)?, TAG 6 and Ace 9 OC\. OC stands for off centre\./.test(first.none) && first.backAsked, first.sum + ' | ' + first.none);
  s.check('74/26 on the front: PSA\'s figures allow a 6, with its leeway a 7, and that is what it gets', Math.abs(askew.front.centre.across - crooked.share.across) <= 1.5 && askew.est.grades.psa === 7 && /Held back by its centering: 7[3-6]\/2[4-7] on the front/.test(askew.side),
    askew.front.centre.across.toFixed(1) + ' for ' + crooked.share.across.toFixed(1) + ', ' + askew.now + ', ' + askew.side);
  s.check('and a grade either way is in its range, as cards so far off centre have had', askew.est.psa.held === 'centre' && askew.est.psa.low === 6 && askew.est.psa.high === 8 && /most likely 6 to 8/i.test(askew.side), askew.side);
  s.check('its price stays that of a near mint card: a seller marks nothing down for being off centre', /^(≈ )?\$[\d,.]+Near Mint/.test(askew.worth) && !/as worn as/.test(askew.worth), askew.now + ', ' + askew.worth.slice(0, 60));
  s.check('centering is the part marked, and corners and edges are not', askew.parts.Centering.state !== 'good' && askew.parts.Corners.state === 'good' && askew.parts.Edges.state === 'good', Object.entries(askew.parts).map(([k, v]) => k + ' ' + v.state).join(', '));
  s.check('each company is held to its own figures', askew.est.grades.tag === 6 && askew.est.grades.bgs <= 6 && askew.est.grades.ace === 8 && /^Ace 8 OC /.test(askew.tiles[5]), row(askew.est.grades) + ' | ' + askew.tiles[5]);
  s.check('and PSA is said to have another way with such a card, at the top too', /“OC”/.test(askew.company) && [askew.side, askew.sum].every((t) => /PSA may give it a better number instead, with OC, off centre, beside it\./.test(t)), askew.company.slice(-160));
  // A clean card a tenth of a millimetre past 90/10 was a 1, and a 9 before it. PSA: "will either be designated OC or will have a numerical grade that reflects the minimum centering allowed".
  const outside = await look(await made('base1-4'), await made('back', { off: [2.65, 0] })), outsideSaid = (outside.side.match(/back is centred (\d+\/\d+)/) || [])[1];
  s.check('a back past 90/10, with no wear on the card: OC beside the number it has without that, not a 1', outside.est.grades.psa === Math.min(9, mint.est.grades.psa) && outside.est.psa.beside === 'OC' && outside.est.psa.high <= 9 && /^PSA \d OC$/.test(outside.now) && /^PSA \d OC/.test(outside.sum) && /^PSA \d OC /.test(outside.tiles[0]) &&
    /past every figure PSA prints: OC, for off centre, is what it writes beside the number/.test(outside.side) && /PSA then writes “OC”/.test(outside.company) && !/5 points more/.test(outside.company), outside.now + ' ' + outside.side);
  s.check('and the row for its centering gives the same figure as the reason does', !!outsideSaid && outside.parts.Centering.say.includes('Back ' + outsideSaid + ' across') && outside.parts.Centering.state === 'bad', outsideSaid + ' | ' + outside.parts.Centering.say);
  await page.click('#grade-flaws [data-key="writing-1"]');
  const pastInk = await state();
  s.check('written on as well, it has both beside it', /^PSA \d OC MK$/.test(pastInk.now) && /OC, for off centre/.test(pastInk.side) && /MK is what PSA writes beside it for the ink/.test(pastInk.side) && /“OC”.*“MK”/.test(pastInk.company), pastInk.now + ' ' + pastInk.side);
  // What makes the number is said all the same: a crease took such a card to a 3, "held back by its centering".
  await page.click('#grade-flaws [data-key="creases-2"]');
  const pastCrease = await state();
  s.check('and creased, the crease is what holds it there, at best, and the centering what stands beside it', pastCrease.now === 'PSA 3 OC MK' && pastCrease.est.psa.held === 'flaw' && /^At bestHeld there by a crease you found\. Its back is centred \d+\/\d+, past every figure/.test(pastCrease.side) &&
    /^PSA 3 OC MKat best/.test(pastCrease.sum) && /^PSA 3 OC MK, Very Good\. Held there by a crease you found\./.test(pastCrease.company) && !/Held back by its centering/.test(pastCrease.company) && !/centering most likely costs/.test(pastCrease.oddsSay), pastCrease.now + ' ' + pastCrease.side);
  const pastWorn = await look(await made('base1-4', { off: [2.8, 0], grade: 'lp', seed: 11 }), await made('back', { grade: 'lp', seed: 12 }));
  s.check('one that is worn is held back by its white, and that is said before the centering', /^PSA [3-6] OC$/.test(pastWorn.now) && !pastWorn.est.psa.held && /Held back by white at \w+ (\w+ )?corners? of its back\. Its front is centred 9\d\/\d, past every figure/.test(pastWorn.side), pastWorn.now + ' ' + pastWorn.side);
  const pastFront = await look(await made('base1-4', { off: [2.9, 0] }));
  s.check('a front so far off says it before the back is seen', !pastFront.est && /^Its front is centred 9\d\/\d, past every figure PSA prints: at best a 9 with OC, off centre, beside it\. Its back decides/.test(pastFront.sum) && /at best, PSA 9 OC, Beckett/.test(pastFront.none), pastFront.sum);
  const bothSaid = await page.evaluate(() => {
    const R = LAST_RESULT, front = { ...R.rim.front, corners: R.rim.front.corners.map((c, i) => (i ? c : { ...c, white: 0.6 })) }, r = { ...R, rim: { front }, back: null };
    return [frontSaid(r), frontSaid(r, true)];
  });
  s.check('and where it is worn too, what that leaves it is said first', bothSaid.every((t) => /^So much white shows at a corner of its front that hardly any card like it got better than a 7 at PSA\. /.test(t)) && /And its front is centred 9\d\/\d, past every figure PSA prints: OC, off centre, goes beside the number\.$/.test(bothSaid[0]) && /at best, PSA 7 OC, /.test(bothSaid[1]), bothSaid[0]);

  // 1. A print more than three millimetres off was not read, and what was read the other way was a 10's.
  const farDown = await made('base1-4', { off: [0, 3.2] }), down = await look(farDown), cornersShown = await page.evaluate(() => LAST_RESULT.rim.front.shots.map(({ shot }) => {
    let card = 0;
    for (let i = 0; i < shot.data.length; i += 4) if (shot.data[i] + shot.data[i + 1] > 260) card++;
    return card / (shot.width * shot.height);
  }));
  s.check('a print 3.2 mm down on its card is read, and is not a 10\'s', !!down.front.centre && Math.abs(down.front.centre.down - farDown.share.down) <= 1.5 && /past every figure PSA prints: at best a 9 with OC/.test(down.sum), (down.front.centre && down.front.centre.down.toFixed(1)) + ' for ' + farDown.share.down.toFixed(1) + ' | ' + down.sum);
  s.check('and the pictures of its corners show its corners, not the table beside them', cornersShown.length === 4 && cornersShown.every((v) => v > 0.45 && v < 0.75), cornersShown.map((v) => v.toFixed(2)).join(', ') + ' of each is card');
  const strips = [];
  for (const seed of [1, 2]) {
    await page.evaluate(() => startAfresh());
    await look(await made('back', { grade: 'lp', seed }));
    strips.push(...await page.evaluate(() => {
      const said = [...document.querySelectorAll('#grade-shots figcaption')].map((c) => c.textContent);
      return LAST_RESULT.back.rim.shots.map(({ shot: { data, width, height } }, i) => {
        let white = 0;
        for (let k = 0; k < data.length; k += 4) if (Math.min(data[k], data[k + 1], data[k + 2]) > 190) white++;
        return { said: said[i], white: 1000 * white / (width * height) };
      });
    }));
  }
  await page.evaluate(() => startAfresh());
  const bare = strips.filter((c) => c.said === 'no white'), whitened = strips.filter((c) => c.said === 'white');
  s.check('a corner said to have no white has none in its picture, though the edge beside it has', bare.length >= 2 && whitened.length >= 4 && bare.every((c) => c.white < 1.5) && whitened.every((c) => c.white > 10),
    strips.map((c) => c.said + ' ' + c.white.toFixed(1)).join(', ') + ' in a thousand');
  const hair = await look(await made('base1-4', { off: [3.15, 0] })), hairBack = await turned(await made('back'));
  s.check('where a border is too thin to find its cut, nothing is promised from the other way alone', /^Its centering from top to bottom leaves a 10 open\. How its front is centred from left to right could not be read\. Its back decides/.test(hair.sum) && /^Its front is centred 5\d\/\d\d from top to bottom: by the companies' own limits that alone allows, at best, PSA 10, /.test(hair.none) &&
    /could not be read, and may allow less\./.test(hair.none) && !/at the worst place/.test(hair.none), hair.sum + ' | ' + hair.none);
  s.check('nor with its back: the chance of a 10 goes as far as the reading does, and the company\'s own words say which way that was', /cards like it got a 10, as far as its centering could be read\./.test(hairBack.side) && /How its front is centred from left to right could not be read\./.test(hairBack.side) &&
    /Yours, at the worst place: 5\d\/\d\d from top to bottom on the front, 5\d\/\d\d on the back\./.test(hairBack.company), hairBack.now + ' ' + hairBack.side);

  /* ---------- what the reader finds -------------------------------------------- */
  s.section('what the reader finds by looking');
  await look(await made('base1-4'), await made('back'));
  const tap = async (flaw, i) => { await page.click('#grade-flaws [data-key="' + flaw + '-' + i + '"]'); return state(); };
  const creased = await tap('creases', 1);
  s.check('a faint crease: 4 at PSA, as its words have it, 4.5 at CGC, 5 at SGC, and the page says that is why',
    creased.est.grades.psa === 4 && creased.est.grades.cgc === 4.5 && creased.est.grades.sgc === 5 && /faint crease you found/.test(creased.side) && /faint crease you found/.test(creased.sum) && /^At best/.test(creased.side) && /at best/.test(creased.sum), row(creased.est.grades) + ' | ' + creased.side);
  const undone = await tap('creases', 1);
  s.check('tapping it again takes it back', undone.now === mint.now && undone.side === mint.side, undone.now + ', ' + undone.side);
  // One tap for all that is left: nobody should have to say None six times.
  const after = () => page.evaluate(() => ({ say: document.getElementById('grade-flaws-say').textContent, then: [...document.querySelectorAll('#grade-flaws .then')].map((e) => e.textContent), rest: document.getElementById('btn-flaws-none').hidden ? '' : document.getElementById('btn-flaws-none').textContent }));
  await tap('scratches', 0);
  const before = await after();
  await page.click('#btn-flaws-none');
  const looked = await state(), noted = await after();
  s.check('nothing found in any of them, said with one button: the grade is no worse, and the better end is said to be likelier', before.rest === 'I looked: none of these' && !before.say && looked.est.level === mint.est.level && /found nothing/.test(looked.side) && looked.parts.Surface.state === 'good' &&
    noted.rest === '' && row(looked.est.grades) === row(mint.est.grades), looked.side + ' | ' + noted.say);
  s.check('and where that leaves the card is said under the questions too, for the six numbers stand far above them', /^With nothing found it stays at PSA \d+, Beckett [\d.]+, CGC [\d.]+, SGC [\d.]+, TAG [\d.]+ and Ace \d+\.$/.test(noted.say), noted.say);
  const marked = await tap('writing', 1), after1 = await after();
  await page.click('#grade-tiles .chip:has-text("CGC")');
  const atCgc = await state();
  await page.click('#grade-tiles .chip:has-text("PSA")');
  const atPsa = await state();
  s.check('a pen mark is a 2.5 at CGC and a 2 at SGC; PSA grades the rest of the card and writes MK beside it, and so does the page', marked.est.grades.cgc === 2.5 && marked.est.grades.sgc === 2 && marked.est.grades.psa === Math.min(9, mint.est.grades.psa) &&
    /^PSA \d MK$/.test(marked.now) && /^PSA \d MK/.test(marked.sum) && /^PSA \d MK /.test(marked.tiles[0]) && /MK is what PSA writes beside it for the ink/.test(marked.side) && /PSA puts “MK” beside the number/.test(atPsa.company) && /MK/.test(decodeURIComponent(atPsa.links[1])), row(marked.est.grades) + ' | ' + marked.now + ' ' + marked.side);
  s.check('and beside the answer itself, and under them all, it says what that does', /PSA grades the rest of the card, a 9 at best, and writes MK/.test(after1.then.join(' ')) && /^With what you found: PSA \d MK, Beckett [\d.]+, CGC 2\.5, SGC 2, .* at best\.$/.test(after1.say), after1.then.join(' ') + ' | ' + after1.say);
  s.check('a company\'s words for a grade are said of any card with it, after what holds this one there', /^CGC 2\.5, Good\+\. Held there by a pen mark you found\. ?How CGC describes any 2\.5, in short: /.test(atCgc.company), atCgc.company.slice(0, 170));
  await tap('writing', 0);
  const lined = await tap('lines', 1);
  s.check('one faint print line, which PSA\'s, TAG\'s and Ace\'s words for a 10 allow, holds nothing there, and a 9 at CGC and SGC', ['psa', 'tag', 'ace'].every((id) => lined.est.grades[id] === mint.est.grades[id]) && ['cgc', 'sgc'].every((id) => lined.est.grades[id] <= 9) &&
    /You found a faint print line, which PSA lets through even at a 10\./.test(lined.side) && lined.parts.Surface.state === 'warn', row(lined.est.grades) + ' | ' + lined.side);
  await tap('lines', 0);
  const asked = await page.evaluate(() => document.getElementById('grade-flaws').textContent);
  s.check('a card that only curls is not to be called creased', /A card that only curls, as foil does, has none/.test(asked) && !/bends/i.test(asked), asked.slice(0, 60));
  const hairline = await (async () => { await tap('dents', 0); return tap('scratches', 1); })();
  s.check('a hairline, which PSA lets through at a 9, is not called nothing: it is named, with what it rules out, and no chance of a 10 is given beside it',
    /You found a hairline scratch: with that, a 9 is the best it can get\./.test(hairline.side) && !/found nothing|in 100|three in four/.test(hairline.side + hairline.sum) && hairline.parts.Surface.state === 'warn', hairline.now + ' ' + hairline.side);
  await tap('scratches', 0);
  const dented = await tap('dents', 2);
  s.check('and a flaw found after all counts', dented.est.grades.psa === 6 && dented.parts.Surface.state !== 'good' && /a dent/.test(dented.parts.Surface.say), dented.now + ' | ' + dented.parts.Surface.say);
  await tap('dents', 0);
  // What was found counts for the price too: "PSA 3 at best" stood beside "$79.65, Near Mint".
  const fine = await state(), bent = await tap('creases', 2), written = await tap('writing', 2);
  s.check('nothing found on the surface leaves the price at Near Mint, and says so', /On its surface you found nothing that counts/.test(fine.wear) && /A lightly played one is nearer/.test(fine.worth), fine.wear);
  s.check('a crease takes the price to Heavily Played, writing to Damaged, with the reason and what it is near mint; and so it is said beside the choice of shape', /With the crease you found it is Heavily Played at best/.test(bent.wear) &&
    /^≈ \$[\d,.]+Heavily Played/.test(bent.worth) && /An estimate, for a card with the crease you found: near mint it is (≈ )?\$[\d,.]+\./.test(bent.worth) && /With the writing you found it is Damaged at best/.test(written.wear) && /^≈ \$[\d,.]+Damaged/.test(written.worth) && /with the writing you found: near mint/.test(written.worth), bent.worth.slice(0, 160) + ' | ' + written.worth.slice(0, 120));
  await tap('creases', 0);
  const healed = await tap('writing', 0);
  // What the reader taps for the price themselves is theirs, whatever they find after it.
  await page.click('#price-conditions .chip:has-text("Lightly Played")');
  await tap('creases', 2);
  const theirs = await state();
  await page.click('#price-conditions .chip:has-text("Near Mint")');
  const asNew = await state();
  s.check('taken back, it is near mint again; and a shape the reader has chosen for the price is left as it is, with what the finding makes of it said', healed.worth === fine.worth && /^≈ \$[\d,.]+Lightly Played/.test(theirs.worth) && /An estimate: near mint it is (≈ )?\$[\d,.]+\. With the crease you found, \$[\d,.]+ is nearer\./.test(theirs.worth) && /^(≈ )?\$[\d,.]+Near Mint/.test(asNew.worth) && /With the crease you found, \$[\d,.]+ is nearer\./.test(asNew.worth), healed.worth.slice(0, 60) + ' | ' + theirs.worth.slice(0, 200) + ' | ' + asNew.worth.slice(0, 140));
  await tap('creases', 0);
  // An answer changes what stands above it, by a line or two. Safari does not make up for that.
  const still = await page.evaluate(async () => {
    const off = document.createElement('style'), moved = [];
    off.textContent = '* { overflow-anchor: none !important; }';
    document.head.append(off);
    const button = (key) => document.querySelector('#grade-flaws [data-key="' + key + '"]');
    button('dents-1').scrollIntoView({ block: 'center', behavior: 'instant' });
    for (const key of ['dents-2', 'dents-0', 'creases-2', 'creases-0', 'scratches-1', 'scratches-0']) {
      const was = button(key).getBoundingClientRect().top, tall = document.documentElement.scrollHeight;
      button(key).click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      moved.push([Math.abs(button(key).getBoundingClientRect().top - was), Math.abs(document.documentElement.scrollHeight - tall)]);
    }
    off.remove();
    return moved;
  });
  s.check('and the button tapped stays where it is, whatever changes above it', still.every(([by]) => by < 1.5) && still.some(([, grew]) => grew > 10), still.map(([by, grew]) => by.toFixed(1) + ' of ' + Math.round(grew)).join(', ') + ' px');
  // By the reader's own test it is a copy. The genuine card's price and a grade stood beside that.
  const feel = async () => { await page.click('#hands [data-key="feel-bad"]'); return state(); };
  const copy = await feel(), trusted = await feel();
  s.check('a card that feels wrong is not priced or graded as the genuine one', /Red flags/.test(copy.real) && /what the genuine card sells for\. A copy is worth next to nothing/.test(copy.worth) && /^No company grades a copy/.test(copy.sum) && !copy.ask, copy.worth.slice(0, 120) + ' | ' + copy.sum);
  s.check('until that is taken back', !/copy is worth/.test(trusted.worth) && /^PSA \d/.test(trusted.sum), trusted.sum.slice(0, 60));

  s.section('a front a little past PSA\'s limits, and one that cannot be read');
  const past = await look(await made('base1-4', { off: [0.85, 0] })), then = await turned(await made('back'));
  s.check('63/37: at best a 9 before the back, and after a clean one no chance of a 10, but the reason, with Centering not ticked', /^Most likely no better than a 9 at PSA: its front is centred 6[1-5]\/3[5-9]\./.test(past.sum) &&
    /No wear shows, but its front is centred 6[1-5]\/3[5-9], and for a 10 PSA prints 55\/45\./.test(then.side) && !/Nothing shows|in 100|three in four/.test(then.side) && then.parts.Centering.state === 'warn', past.sum + ' | ' + then.now + ' ' + then.side);
  const near10 = await look(await made('base1-4', { off: [0.45, 0] }), await made('back'));
  s.check('57/43: what PSA prints for a 10 is said, and that some so far off have got one, not that PSA lets them through', /centred 5[6-8]\/4[2-4], and for a 10 PSA prints 55\/45, though some up to 60\/40 have got one\./.test(near10.side) && !/lets up to/.test(near10.side), near10.side);
  const wide = await look(await made('base1-58', { off: [1.0, 0] }), await made('back', { grade: 'nm', seed: 4 }));
  s.check('an 8 whose front is past what PSA prints for a 9: that is the reason given, not its age', wide.est.grades.psa === 8 && /its front is centred 6[5-7]\/3[3-5], and for a 9 PSA prints 60\/40\./.test(wide.side) && !/Cards this old/.test(wide.side), wide.now + ' ' + wide.side);
  await look(await made('base1-4', { off: [1.6, 0], blur: 3 }));
  const half = await turned(await made('back'));
  s.check('74/26 on a photo too soft to read: that its centering is not counted is said, and it is not ticked for the back\'s alone', !!half.est && /Its front could not be read, so how that is centred is not counted\./.test(half.side) && /could not be read/.test(half.sum) &&
    half.parts.Centering.state === 'none' && !/Nothing shows/.test(half.side), half.now + ' ' + half.side + ' | ' + half.parts.Centering.say);

  /* ---------- the companies on the page ------------------------------------------ */
  s.section('each company in its own terms');
  const again = await look(front, back);
  s.check('six of them, each with its grade and its range', again.tiles.length === 6 && again.tiles.every((q) => /^(PSA|Beckett|CGC|SGC|TAG|Ace) \d+(\.5)? (at best|\d+(\.5)?( to \d+(\.5)?)?)$/.test(q)), again.tiles.join(' | '));
  const terms = {}, ids = { PSA: 'psa', Beckett: 'bgs', CGC: 'cgc', SGC: 'sgc', TAG: 'tag', Ace: 'ace' };
  for (const name of Object.keys(ids)) { await page.click('#grade-tiles .chip:has-text("' + name + '")'); terms[name] = await state(); }
  s.check('tapped, each says its name for the grade and what centering it allows, beside this card\'s', Object.entries(terms).every(([n, r]) => r.company.startsWith(n + ' ' + r.est.grades[ids[n]] + ', ') && /Yours, at the worst place: \d\d\/\d\d on the front, \d\d\/\d\d on the back/.test(r.company)), terms.PSA.company.slice(0, 200));
  s.check('Beckett\'s four sub-grades are shown, the surface as a guess until it is looked at', ['Centering', 'Corners', 'Edges', 'Surface'].every((k) => terms.Beckett.company.includes(k)) && /Surface \(a guess\)/.test(terms.Beckett.company) && /The surface is a guess/.test(terms.Beckett.company) && /For \d+(\.5)? in centering: /.test(terms.Beckett.company), terms.Beckett.company.slice(0, 220));
  s.check('CGC\'s centering is said to be its figure for sports cards', /sports cards|no centering figure|prints no figure for this one/.test(terms.CGC.company), terms.CGC.company.slice(0, 260));
  s.check('each links to the company\'s own scale, and to copies sold in that grade', Object.entries(terms).every(([n, r]) => r.links.length === 2 && /^https:\/\/([a-z]+\.)?(psacard|beckett|cgcgrading|gosgc|taggrading|acegrading)\.com\//.test(r.links[0]) &&
    /ebay\.com/.test(r.links[1]) && decodeURIComponent(r.links[1].replace(/\+/g, ' ')).includes(n.replace('Beckett', 'BGS') + ' ' + r.est.grades[ids[n]])), terms.Beckett.links.join(' '));
  const printed = await page.evaluate(() => {
    // Every grade of every company, written out: no figure with a tail of digits, and no grade it does not give.
    const R = LAST_RESULT, est = gradeOf(R), odd = [];
    for (const [i, g] of GRADERS.entries()) for (const [grade] of g.steps) {
      renderGrader(R, est, { ...est.all[i], grade, subs: g.subs ? { centering: grade, corners: grade, edges: grade, surface: grade } : undefined, held: 'centre' });
      const text = document.getElementById('grade-company').textContent;
      if (/\d\.\d{2,}|NaN|undefined|null/.test(text)) odd.push(g.name + ' ' + grade + ': ' + text.match(/.{0,20}(\d\.\d{2,}|NaN|undefined|null)/)[0]);
    }
    const given = Array.from({ length: 19 }, (_, a) => 1 + a / 2).flatMap((a) => [a, 9.5].map((b) => stepUnder(GRADERS[1], beckettOf([a, b, b, b])))).filter((v) => !GRADERS[1].steps.some(([q]) => q === v));
    renderGrade(R);
    return { odd, given };
  });
  const who = await page.evaluate(() => document.getElementById('grade-who').textContent.replace(/\s+/g, ' '));
  s.check('who they are, that this is an estimate, and what 60/40 means is said above the number, and at the top that it is one', /give it a number up to 10 and seal it in a case/.test(who) && /an estimate of what each would say, not a grade/.test(who) && /60\/40 is how the print sits/.test(who) && /An estimate\./.test(again.sum), again.sum.slice(0, 70));
  s.check('and every grade each company gives can be written out without a stray figure', printed.odd.length === 0 && printed.given.length === 0, printed.odd.slice(0, 3).join('; ') || 'six companies, ' + Object.keys(ids).length);
  await page.click('#grade-tiles .chip:has-text("PSA")');
  // A clean card of today, its front dead centre: the best there is.
  const best = await page.evaluate(() => {
    const R = LAST_RESULT, side = (name) => ({ side: name, plain: true, pale: false, blind: false, unread: [], shots: [], centre: { across: { first: 50, worst: 50, mm: [3, 3] }, down: { first: 50, worst: 50, mm: [3, 3] }, worst: 50 },
      corners: ['top left', 'top right', 'bottom left', 'bottom right'].map((where) => ({ where, white: 0, deep: 0 })), edges: ['left', 'right', 'top', 'bottom'].map((where) => ({ where, white: 0, deep: 0, worn: 0 })) });
    const fake = { ...R, rim: { front: side('front') }, back: { rim: side('back') }, referenceCard: { ...R.referenceCard, releaseDate: '2024' }, flaws: undefined }, bars = () => [...document.querySelectorAll('#grade-odds .odds')].map((b) => b.querySelector('span').textContent + ': ' + b.querySelector('b').textContent), out = {};
    const est = gradeOf(fake);
    out.all = est.all.map((q) => { renderGrader(fake, est, q); return q.grader.name + ' ' + q.grade + ': ' + document.getElementById('grade-company').textContent; });
    renderGradeWorking(fake, est); out.bars = bars(); out.ten = est.odds[9];
    out.over = [['back', 90.7], ['back', 92.2], ['front', 65.6], ['front', 63.6]].map(([which, worst]) => {
      const rim = { ...side(which), centre: { across: { first: worst, worst, mm: [3, 3] }, down: { first: 50, worst: 50, mm: [3, 3] }, worst } }, off = which === 'back' ? { ...fake, back: { rim } } : { ...fake, rim: { front: rim } }, e = gradeOf(off);
      renderGrader(off, e, e.all[0]);
      return e.all[0].grader.name + ' ' + numberSaid(e.all[0]) + ': ' + document.getElementById('grade-company').textContent;
    });
    const cut = (which, worst) => ({ ...side(which), centre: { across: { first: worst, worst, mm: [3, 3] }, down: { first: 50, worst: 50, mm: [3, 3] }, worst } }), two = { ...fake, rim: { front: cut('front', 57) }, back: { rim: cut('back', 75.6) } }, both = gradeOf(two);
    renderGrader(two, both, both.all[0]);
    out.both = both.all[0].grader.name + ' ' + numberSaid(both.all[0]) + ': ' + document.getElementById('grade-company').textContent;
    // On the page itself: a back with no corner that could be read and a hint of white along it, and a front with one corner that shows plainly.
    const had = { rim: R.rim, back: R.back, backLast: R.backLast, flaws: R.flaws }, shape = { condition: WORTH.condition, shaped: WORTH.shaped, photo: WORTH.photo }, said = () => { Object.assign(WORTH, { condition: 'NM', shaped: false, photo: R.sourceImage }); redrawGrade(R); return document.getElementById('price-wear').textContent; };
    Object.assign(R, { rim: { laid: had.rim.laid, front: side('front') }, back: { ...had.back, from: '', rim: { ...side('back'), corners: [], edges: side('back').edges.map((e) => ({ ...e, white: 0.05, deep: 0.092 })) } }, backLast: null, flaws: { scratches: 2 } });
    out.unnamed = said();
    Object.assign(R, { rim: { laid: had.rim.laid, front: { ...side('front'), corners: side('front').corners.map((c, i) => (i ? c : { ...c, white: 0.6, deep: 0.4 })) } }, back: null, flaws: undefined });
    out.corner = said() + ' | ' + document.getElementById('sum-grade').textContent;
    Object.assign(R, had); Object.assign(WORTH, shape); redrawGrade(R);
    fake.flaws = { stains: 1 }; renderGradeWorking(fake, gradeOf(fake)); out.found = bars();
    renderGrade(R);
    return out;
  });
  s.check('PSA\'s half grades, which this page leaves out, are named beside its whole ones, and not beside its 10', /half grades/.test(worn.company) && !/half grades/.test(best.all[0]) && /^PSA 10:/.test(best.all[0]), worn.company.slice(-120));
  s.check('half a point past a figure is let through, and it is said why: 91/9 stood beside "up to 90/10" without a word', /90\/10 on the back/.test(best.over[0]) && /91\/9 on the back\. So little over is within what a photo can measure, and is let through\./.test(best.over[0]) && /^PSA 9:/.test(best.over[0]) && !/So little over/.test(best.over[1]) && /^PSA 9 OC:/.test(best.over[1]), best.over[0].slice(-330));
  s.check('and so it is at 66/34, which is over PSA\'s 60/40 and the 5 points it adds', /^PSA 9:.*66\/34 on the front.*up to 5 points more on the front\. What little it is over even that is within what a photo can measure\./.test(best.over[2]) && /^PSA 9:.*64\/36 on the front.*up to 5 points more on the front\./.test(best.over[3]) && !/over even that/.test(best.over[3]) && best.over.slice(2).every((t) => !/So little over/.test(t)), best.over[2].slice(0, 420));
  s.check('where it is the back that is a little over, that is what is said, and not of the front, which is well inside its points', /^PSA 10:.*57\/43 on the front, 76\/24 on the back\. So little over on the back is within what a photo can measure, and is let through\. PSA may let .*up to 5 points more on the front, but/.test(best.both) && !/over even that/.test(best.both), best.both.slice(0, 520));
  s.check('white that has no place of its own to be named is told without one', /^With the scratches you found it is Lightly Played at best\. Your photos show more wear than Near Mint allows, too\.$/.test(best.unnamed), best.unnamed);
  s.check('and a corner whose white costs a card two grades is not called a little white beside the price', /^White shows at one corner of its front, no more than Near Mint allows\./.test(best.corner) && /So much white shows at a corner of its front/.test(best.corner), best.corner.slice(0, 260));
  s.check('where a card gets as far as this page goes, the tier above that is named, at the four that have one', ['Beckett 9.5', 'CGC 10', 'SGC 10', 'TAG 10'].every((n) => best.all.some((t) => t.startsWith(n + ':') && /Above it (is|are) its Pristine/.test(t))) && best.all.filter((t) => /Above it/.test(t)).length === 4, best.all[1].slice(0, 260));
  s.check('no chance is put higher than was ever put to the test, in the figures behind it neither', best.ten > 0.75 && best.bars[0] === 'PSA 10: over 75%' && ![...best.bars, ...best.found].some((b) => /: (7[6-9]|[89]\d|100)%/.test(b)), best.bars.join(' ') + ' for ' + Math.round(100 * best.ten) + '%');
  s.check('and what was found takes the bars above it away', !best.found.some((b) => /^PSA 10/.test(b)) && /^PSA 9/.test(best.found[0]), best.found.join(' '));
  s.check('the figures behind it say what they come from', /graded cards/.test(worn.oddsSay) && /on their backs/.test(worn.oddsSay) && /its wear only sets a limit/.test(worn.oddsSay) && worn.bars >= 3 && /left and right border/.test(worn.facts), worn.oddsSay);

  /* ---------- what cannot be read -------------------------------------------------- */
  s.section('where there is nothing to read, it says so and what to do');
  const alone = await look(await made('base1-4'));
  s.check('a front alone gets no number, which would only be its age talking: what it does not rule out is said, and its back is asked for', !alone.est && !alone.now && /^Its centering leaves a 10 open\. Its back decides/.test(alone.sum) && alone.backAsked && alone.ask === 'Scan its back', alone.sum);
  const noBack = await turned(await made('base1-58'));
  s.check('a photo that is no back says so where it was asked for, and the back is still wanted', !noBack.est && /does not look like the back/.test(noBack.none) && /does not look like the back/.test(noBack.sum) && noBack.backAsked, noBack.sum);
  const torn = await look(await made('base1-4', { grade: 'hp', seed: 2 }), await made('back'));
  s.check('the back decides, unless the front is far worse: then the front does', !worn.est.torn && !mint.est.torn && torn.est.torn && torn.est.level < mint.est.level - 2 && torn.est.high - torn.est.low >= 3 && /front looks far worse/.test(torn.oddsSay) && /front looks far worse/.test(torn.side), torn.now + ', ' + torn.side + ' | ' + torn.oddsSay);
  const foil = await look(await photo('sv3pt5-6', { bg: 'dark', fill: 0.62 }));
  s.check('a silver frame hides its wear, and that is said beside its corners and edges; its centering counts all the same', !foil.est && /foil and silver/.test(foil.parts.Corners.say) && /foil and silver/.test(foil.parts.Edges.say) && /read off its back/.test(foil.none) && foil.backAsked && /Its back decides/.test(foil.sum) &&
    /Front \d\d\/\d\d/.test(foil.parts.Centering.say), foil.none + ' | ' + foil.parts.Corners.say);
  const both = await turned(await made('back'));
  s.check('and its back gives one', !!both.est && both.est.fit === 'back' && both.est.grades.psa >= 9 && !both.backAsked, both.now + ' ' + both.side);
  const frontWorn = await look(await made('base1-4', { grade: 'lp', seed: 1 })), backWorn = await turned(await made('back', { grade: 'lp', seed: 2 }));
  await page.click('#price-conditions .chip:has-text("Near Mint")');
  const insist = await state();
  s.check('a worn front alone only says what it would come to; its back settles the price; and a tap on Near Mint has it as the reader says, with the other figure beside it', /Near Mint/.test(frontWorn.worth) && /If the card has it too, \$[\d,.]+ (is nearer|at best)\./.test(frontWorn.worth) && /(Lightly|Moderately|Heavily) Played/.test(backWorn.worth) && /for a card as worn as your photos show/.test(backWorn.worth) &&
    /^(≈ )?\$[\d,.]+Near Mint/.test(insist.worth) && /As worn as your photos show, \$[\d,.]+ is nearer\./.test(insist.worth), [frontWorn, backWorn, insist].map((r) => r.worth.replace(/A rough figure.*?2026\. /, '').slice(0, 110)).join(' | '));
  const soft = await look(await made('base1-4', { blur: 3 }));
  s.check('a soft photo is refused, with what to do', !soft.est && /too soft/.test(soft.none) && /in focus/.test(soft.none), soft.none);
  // Large enough to compare its print, that is, and the words about the photo said "for every check".
  const small = await look(await made('base1-4', { fill: 0.24 })), smallSaid = await page.evaluate(() => [LAST_RESULT.cardWidthPx, document.getElementById('quality-intro').textContent, document.getElementById('quality-advice').textContent]);
  s.check('and so is a card too small in it, which the words about the photo say as well', !small.est && /too small/.test(small.none) && /closer/.test(small.none) && smallSaid[0] >= 500 && /card width fell short\.$/.test(smallSaid[1]) && /to compare its print, but white at its corners and edges shows from 534\./.test(smallSaid[2]), small.none + ' | ' + smallSaid.join(' | '));
  const slab = await look(await photo('base1-4', { source: await graded('base1-4'), fill: 0.8 }));
  s.check('a card in a graded holder has its number on the label', !slab.est && /graded already/i.test(slab.none) && /graded already/i.test(slab.sum) && !slab.backAsked, slab.none + ' | ' + slab.sum);
  const backOnly = await look(await made('back'));
  s.check('a back scanned first is graded by itself, and it is said that the card\'s age would change that; no chance of a 10 is given without it', !!backOnly.est && backOnly.est.fit === 'back' && !backOnly.backAsked && /How old the card is changes this: scan its front\./.test(backOnly.side) && !/in 100/.test(backOnly.side + backOnly.sum), backOnly.now + ' ' + backOnly.side);
  await page.evaluate(() => { BACK_BEFORE = null; });
  const japan = await look(await photo('tcg-566351', { source: await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/566351_in_1000x1000.jpg'), bg: 'dark', fill: 0.62 }));
  s.check('a Japanese card is not sent round for a back this page cannot read: it says so, and asks for none', japan.top === 'tcg-566351' && !japan.est && !japan.backAsked && /^None: Japanese cards have a back this page cannot read\./.test(japan.sum) && /Japanese cards have a back of their own/.test(japan.none) &&
    await page.evaluate(() => document.getElementById('btn-back').hidden), japan.sum + ' | ' + japan.none);

  // Cards in the other European languages have the English card's back. They were sent away as Japanese ones are; and one whose back was looked at from its own report never got as far as asking for it.
  const french = await look(await photo('fr-base1-16', { source: await cachedPicture('https://assets.tcgdex.net/fr/base/base1/16/high.png'), bg: 'dark', fill: 0.62 }));
  const frenchBack = await turned(await made('back')), frenchNot = await turned(await made('base1-58'));
  s.check('a card in another language is asked for its back, and why: the usual blue one can be read, a Japanese one cannot', /in another language/.test(french.name) && !french.est && french.graded && french.backAsked && /^Scan its back: with the usual blue one it is graded like any other\. A Japanese back this page cannot read\.$/.test(french.sum), french.name + ': ' + french.sum);
  s.check('and with that it is graded like any other, while it still has no price', !!frenchBack.est && frenchBack.est.fit === 'back' && frenchBack.est.level > 8 && /^PSA \d+/.test(frenchBack.now) && /^No price/.test(frenchBack.worth), frenchBack.now + ' ' + frenchBack.side);
  await page.click('#grade-flaws [data-key="creases-2"]');
  await page.locator('#candidates .cand').first().click();
  await page.waitForFunction(() => !WORTH.pending && !!worthOffer(), null, { timeout: 30000 });
  const beside = await state();
  s.check('the English one tapped, its price is for a card with the crease that was found, and says so', /^≈ \$[\d,.]+Heavily Played/.test(beside.worth) && /An estimate, for a card with the crease you found: near mint it is/.test(beside.worth) && /That is the English card, for comparison/.test(beside.worth) && /With the crease you found it is Heavily Played at best/.test(beside.wear), beside.worth + ' | ' + beside.wear);
  s.check('a photo of something else is not taken for its back', frenchNot.now === frenchBack.now && /does not look like the back of a Pokémon card/.test(frenchNot.backSay), frenchNot.backSay);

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
  // And a front corner sets a limit by itself, so a lamp on one must not look like wear either.
  const lit = [];
  for (const g of [{ x: 0.12, y: 0.08, r: 0.22, strength: 0.95 }, { x: 0.97, y: 0.03, r: 0.08, strength: 0.95 }, { x: 0.03, y: 0.97, r: 0.1, strength: 0.9 }]) lit.push((await look(await made('base1-4', { glare: g }))).front);
  s.check('nor on a corner of a front', lit.every((r) => r && Object.values(r.corners || {}).every((v) => v < 0.3)), lit.map(whites).join(' | '));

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
