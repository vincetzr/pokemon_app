/**
 * Hundreds of stacks of cards, scanned in every order people scan them in.
 *
 * A back says nothing of whose it is, so the page goes by the order of the
 * photos: which one was asked for, which went wrong, which was taken again. The
 * scenes in pairing.mjs and retakes.mjs are the ones somebody thought of. Here
 * some twenty photos are read once by the page itself, good ones and blurred, with
 * a lamp on them, of a table with nothing on it, of a card nobody can name, and
 * then dealt to it over and over, in stacks of two to five cards: front and then
 * back, back and then front, or the front once more after both, each with
 * photos that fail in between. Whose photo each is, only this suite knows.
 *
 * What has to hold: no card is ever shown with another card's back, and every
 * card whose back was photographed has it in the end. A second copy of the same
 * card is the one exception: it can look like the first photographed again, and
 * then shows that one's back until its own is scanned.
 *
 * Cards in other languages are dealt among them as well: a French one, whose back
 * is the English one, and a Japanese one this page does not know, with a back of
 * its own. Nothing on the front tells it the two apart. And some lie in a grading
 * holder, of which only the front is taken.
 *
 * Nothing is drawn for these, and the comparison of two photos is looked up in
 * a table the page has filled in: it is the decisions that are tested.
 */
import { launch, openApp, scan, serve, setAside, suite } from '../lib.mjs';
import { bareTable, cachedPicture, cardImage, graded, japaneseBack, lamp, lit, photo, scanOf } from '../fixtures.mjs';
import { grades, made } from '../grades.mjs';

const s = suite('stacks');
const STACKS = 130;
const server = await serve();
const browser = await launch();

try {
  const foot = async (id) => photo(id, { source: await lit(id + '-foot', cardImage(id), lamp('number')), bg: 'dark', fill: 0.62 });
  const shots = {
    zard: (await made('base1-4')).file, zardSoft: (await made('base1-4', { blur: 3 })).file, zardLamp: await foot('base1-4'), zardLost: (await made('base1-4', { blur: 26 })).file,
    pika: (await made('base1-58')).file, pikaSoft: (await made('base1-58', { blur: 3 })).file, pikaLost: (await made('base1-58', { blur: 26 })).file,
    pika151: await photo('sv3pt5-25', { source: await scanOf('sv3pt5-25'), bg: 'dark', fill: 0.6 }),
    cinder: await photo('swsh45-18', { bg: 'dark', fill: 0.62 }), cinderLamp: await foot('swsh45-18'),
    unknown: await photo('sm12-241', { bg: 'dark', fill: 0.62 }), empty: await bareTable('dark'),
    french: await photo('fr-base1-16', { source: await cachedPicture('https://assets.tcgdex.net/fr/base/base1/16/high.png'), bg: 'dark', fill: 0.62 }),
    japan: await photo('tcg-566351', { source: await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/566351_in_1000x1000.jpg'), bg: 'dark', fill: 0.62 }),
    japanBack: await photo('japanese-back-now', { source: await japaneseBack('now'), bg: 'dark', fill: 0.62 }), japanOld: await photo('japanese-back-old', { source: await japaneseBack('old'), bg: 'dark', fill: 0.62 }),
    held: await photo('base1-2', { source: await graded('base1-2'), fill: 0.8 }),
    worn: (await made('back', { grade: 'hp', seed: 3 })).file, mint: (await made('back')).file, soft: (await made('back', { blur: 4.4 })).file, lost: (await made('back', { blur: 26 })).file,
  };
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' }), { page } = app, { settled } = grades(page);
  await setAside(page, ['sm12-241', 'tcg-566351']);
  await page.evaluate(() => {
    window.__cap = {};
    window.__show = showScan;
    showScan = (r) => {
      __cap[window.__name] = { r: { ...r }, back: r.back ? { ...r.back } : null, live: r, align: { img: ALIGN.img, source: ALIGN.source, corners: ALIGN.corners, detected: ALIGN.detected, moved: ALIGN.moved } };
      __show(r);
    };
  });
  const read = {};
  for (const [name, file] of Object.entries(shots)) {
    await page.evaluate((n) => { startAfresh(); window.__name = n; }, name);
    const o = await scan(page, file, { timeout: 60000 });
    if (o.outcome !== 'report') throw new Error(name + ': the scan ended in "' + o.outcome + '" ' + (o.error || ''));
    // A card with a name, and a back, have their edges read, which says whether the photo left anything open.
    await Promise.race([settled(), new Promise((ok) => setTimeout(ok, 5000))]);
    read[name] = await page.evaluate((n) => { const c = __cap[n], card = namedCard(c.r, null); c.rim = c.live.rim; return c.live.empty ? 'nothing' : c.r.shownBack ? (c.back.state === 'other' ? 'Japanese back' : 'back' + (backFault(c.back) ? ', faulty' : '')) : c.r.slab ? 'in a holder' : c.live.foreign ? 'another language' : card ? card.id + (leftOpen(c.live) ? ', open' : '') : 'not named'; }, name);
  }
  s.section('the photos they are dealt from');
  s.check('each is what it is meant to be: some name their card, some leave something open, one shows nothing, one back cannot be told for one', read.zard === 'base1-4' && read.zardSoft === 'base1-4, open' && read.zardLamp === 'base1-4, open' &&
    read.pika === 'base1-58' && read.pikaSoft === 'base1-58, open' && read.pika151 === 'sv3pt5-25' && read.cinder === 'swsh45-18' && /^swsh(45-18|2-35), open$/.test(read.cinderLamp) && read.unknown === 'not named' && read.empty === 'nothing' &&
    read.worn === 'back' && read.mint === 'back' && read.soft === 'back, faulty' && read.lost === 'not named' && read.french === 'another language' && read.japan === 'another language' && read.japanBack === 'Japanese back' && read.japanOld === 'Japanese back' && read.held === 'in a holder', Object.entries(read).map(([k, v]) => k + ' ' + v).reverse().join('; '));

  const dealt = await page.evaluate((STACKS) => {
    showScan = __show;                     // no more recording
    const names = Object.keys(__cap), alike = {};
    for (const a of names) { const d = rankDescriptors(__cap[a].r.rectified, 0.022); for (const b of names) alike[a + '|' + b] = sameCardScore(d, __cap[b].r.rectified); }
    for (const n of names) __cap[n].r.rectified.__name = n;
    rankDescriptors = (rect) => ({ name: rect.__name });
    sameCardScore = (d, rect) => alike[d.name + '|' + rect.__name];
    const none = () => {}, later = async () => {};
    renderReport = none; renderSummary = none; renderCandidates = none; renderQuality = none; drawRectified = none; writeReframeNote = none; navPush = none; renderSurfaceState = none; showBack = none;
    showGrade = later; followPick = later; runVisionFor = later;
    showWorth = async (card, result, kept) => { Object.assign(WORTH, { card, offers: [], condition: kept ? kept.condition : 'NM', photo: result.sourceImage, tapped: false }); };

    let seed = 20261225, id = 0;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, p = (x) => rnd() < x, pick = (a) => a[Math.floor(rnd() * a.length)];
    /** One photo of one card, put on the page as if it had just been read. */
    const deal = (name, card) => {
      const c = __cap[name];
      Object.assign(ALIGN, c.align);
      showScan({ ...c.r, back: c.back ? { ...c.back, card } : null, hands: undefined, flaws: undefined, backLast: null, empty: undefined, pileRow: null, sourceImage: { n: ++id }, rim: c.rim, name, card });
      return LAST_RESULT;
    };
    window.__deal = deal;
    const KINDS = { zard: ['zard', ['zardSoft', 'zardLamp', 'zardLost']], pika: ['pika', ['pikaSoft', 'pikaLost']], pika151: ['pika151', []], cinder: ['cinder', ['cinderLamp']], unknown: ['unknown', []] };
    // A photo that misses, one that is poor and may be all there is, and then a good one.
    const fronts = (kind) => { const [good, poor] = KINDS[kind], out = p(0.12) ? ['empty'] : []; if (kind === 'japan' && p(0.3)) out.push(good); if (poor.length && p(0.3)) { out.push(pick(poor)); if (p(0.25)) return out; if (p(0.1)) out.push('empty'); } return [...out, good]; };
    const backs = () => { const out = p(0.12) ? ['empty'] : []; if (p(0.12)) out.push('lost'); if (p(0.18)) { out.push('soft'); if (p(0.25)) return out; if (p(0.1)) out.push('empty'); } return [...out, pick(['worn', 'mint'])]; };
    const HABITS = {
      'the front, then the back': (kind) => [...fronts(kind), ...(p(0.85) ? backs() : [])],
      'the back, then the front': (kind) => [...backs(), ...fronts(kind)],
      'the front once more after both': (kind) => { const [good, poor] = KINDS[kind]; return poor.length ? [pick(poor), ...backs(), ...(p(0.15) ? ['empty'] : []), good] : [good, ...backs()]; },
    };
    const out = [], AMONG = { japan: ['japan', []], french: ['french', []], held: ['held', []] };
    for (const [copies, abroad] of [[0, false], [0.3, false], [0, true]]) for (const [habit, make] of Object.entries(HABITS)) {
      if (abroad && /once more/.test(habit)) continue;
      const told = { habit, copies, abroad, cards: 0, photos: 0, wrong: [], without: [], japan: 0, held: 0 };
      for (const k of Object.keys(AMONG)) if (abroad) KINDS[k] = AMONG[k]; else delete KINDS[k];
      for (let k = 0; k < STACKS; k++) {
        startAfresh();
        LAST_RESULT = null;
        const log = [];
        let last = null;
        for (let c = 0, n = 2 + Math.floor(rnd() * 4); c < n; c++) {
          // Which side of the cards comes first is not to be known before one front and one back were put together. A stack that starts with a card in a holder,
          // of which only the front is taken, says nothing of it, and is left out here: what holds for that is asked below.
          const kind = last && p(copies) ? last : pick(Object.keys(KINDS).filter((x) => x !== last && !(!CAME_FIRST && x === 'held')));
          let front = null, back = false;
          last = kind; told.cards++; told.japan += kind === 'japan'; told.held += kind === 'held';
          for (const name of (kind === 'held' ? fronts(kind) : make(kind)).map((x) => (kind !== 'japan' || !['worn', 'mint', 'soft', 'lost'].includes(x) ? x : pick(['japanBack', 'japanOld'])))) {
            const r = deal(name, c);
            told.photos++; log.push(name + c);
            if (name === 'worn' || name === 'mint') back = true;
            if (r.shownBack || r.empty || r.name === 'lost') continue;
            if (r.back && r.back.card !== r.card) told.wrong.push(log.join(' ') + ': ' + r.name + r.card + ' has the back of ' + r.back.card);
            if (r.card === c) front = r;
          }
          if (front && back && !(front.back && front.back.card === c)) told.without.push(log.join(' ') + ': ' + front.name + c + ' has ' + (front.back ? 'the back of ' + front.back.card : 'none'));
        }
      }
      told.wrong.sort((a, b) => a.length - b.length); told.without.sort((a, b) => a.length - b.length);
      out.push(told);
    }
    return out;
  }, STACKS);

  s.section('stacks of different cards');
  for (const d of dealt.filter((x) => !x.copies && !x.abroad)) {
    s.check(d.habit + ': no card is ever shown with another card\'s back', d.cards > 2 * STACKS && d.wrong.length === 0, d.wrong.slice(0, 2).join(' | ') || d.cards + ' cards, ' + d.photos + ' photos');
    s.check('and each has its own in the end, if that was photographed', d.without.length === 0, d.without.slice(0, 2).join(' | ') || d.cards + ' cards');
  }
  s.section('with copies of a card one after the other');
  for (const d of dealt.filter((x) => x.copies)) s.check(d.habit + ': each has its own back in the end all the same', d.without.length === 0, d.without.slice(0, 2).join(' | ') || d.cards + ' cards, ' + d.wrong.length + ' photos on which a copy still had the back of the one before');
  s.section('with French and Japanese cards among them, and some in a holder');
  for (const d of dealt.filter((x) => x.abroad)) {
    s.check(d.habit + ': none has another card\'s back, whatever its language', d.japan > 30 && d.held > 15 && d.wrong.length === 0, d.wrong.slice(0, 2).join(' | ') || d.cards + ' cards, ' + d.japan + ' of them Japanese, ' + d.held + ' in a holder');
    s.check('and each of the others has its own in the end', d.without.length === 0, d.without.slice(0, 2).join(' | ') || d.cards + ' cards');
  }
  // Nothing yet to say which side comes first.
  const start = await page.evaluate(() => {
    const deal = window.__deal, run = (names) => { startAfresh(); LAST_RESULT = null; return names.map((n, i) => { const r = deal(n, i); return n + ': ' + (r.back ? (r.shownBack ? 'its own report' : 'the back of photo ' + r.back.card) : 'no back'); }); };
    return { japan: run(['japanBack', 'japan', 'worn', 'pika']), twice: run(['japanOld', 'japan', 'japan', 'worn', 'pika']), table: run(['japanBack', 'empty', 'japan', 'worn', 'pika']), first: run(['japan', 'japanBack', 'pika', 'mint']), stray: run(['zard', 'japanBack', 'japan', 'worn', 'pika']),
      french: run(['unknown', 'french', 'worn', 'pika', 'mint']), habit: run(['mint', 'zard', 'unknown', 'french', 'worn', 'pika', 'mint']), plain: run(['french', 'worn', 'pika', 'mint']), held: run(['held', 'worn', 'pika']) };
  });
  const is = (list, ...want) => want.every((w, i) => w === null || list[i].replace(/^\w+: /, '') === w);
  s.check('a stack that starts with a Japanese card, back first: that has its own back, and the blue one after it is the next card\'s', is(start.japan, null, 'the back of photo 0', 'its own report', 'the back of photo 2') && is(start.table, null, null, 'the back of photo 0', 'its own report', 'the back of photo 3') &&
    is(start.twice, null, 'the back of photo 0', 'no back', 'its own report', 'the back of photo 3'), [start.japan, start.twice, start.table].map((l) => l.join(', ')).join(' | '));
  s.check('or front first; and one whose back comes after an English front waits for its own', is(start.first, 'no back', 'the back of photo 1', 'no back', 'the back of photo 3') && is(start.stray, 'no back', 'its own report', 'the back of photo 1', 'its own report', 'the back of photo 3'), [start.first, start.stray].map((l) => l.join(', ')).join(' | '));
  s.check('a French card has its back joined to it, also after a card nobody could name, and whatever side came first before', is(start.plain, 'no back', 'the back of photo 1', 'no back', 'the back of photo 3') && is(start.french, null, 'no back', 'the back of photo 2', 'no back', 'the back of photo 4') &&
    is(start.habit, null, 'the back of photo 0', 'no back', 'no back', 'the back of photo 4', 'no back', 'the back of photo 6'), [start.plain, start.french, start.habit].map((l) => l.join(', ')).join(' | '));
  s.check('while the back after a holder at the start of a stack may be either\'s, and is given to neither', is(start.held, 'no back', 'its own report', 'no back'), start.held.join(', '));
  s.check('no page errors', app.errors.length === 0, app.errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
