/**
 * Matching: one fingerprint, against every card there is.
 *
 * The page knows 23,146 cards by two small grids of brightness each — the whole
 * card and its art window — and names the one a photo looks like. Four things
 * are protected here, and each fails quietly.
 *
 * THE ARITHMETIC. What is compared is not how bright a cell is but how far it
 * stands out from its own neighbourhood, because that is what an exposure, a
 * coloured bulb or a lamp cannot reach. The score is worked out here a second
 * time, the long way, from that definition and from the text and files the
 * cards were baked into. A grid read from the wrong place, a neighbourhood that
 * counts a blown-out cell or a fingerprint that is not the card's own costs a
 * few identifications in a hundred and raises no error; here it is a wrong
 * number.
 *
 * THE SPEED. Every card there is, for each photo, on a phone. It is fast
 * because it is one run over flat blocks of bytes, and one careless change puts
 * it back on objects.
 *
 * ONE ENTRY PER CARD. The Unlimited and Shadowless records of one card, or the
 * three foil finishes of another, are the same picture under the same name and
 * number. Counted apart they shared the vote between them and nothing settled.
 *
 * THE RIGHT CARD FIRST, AND HONEST ABOUT HOW SURE. Official card scans with
 * known ids, degraded the way a hand-held photo degrades them, go through
 * describeRectified, matchCard and byCard. An undegraded scan would be circular
 * — the fingerprints were baked from pictures like these — so every number is
 * under degradation, and every number flatters the matcher all the same: a real
 * photo is never a scan. Where it matters the comparison is live rather than
 * against a remembered number: the same matcher is run again on plain
 * brightness, which is what the neighbourhoods were brought in to replace.
 *
 * What is NOT judged here is which PRINTING of one artwork a card is. The
 * fingerprint cannot see a set symbol, says so, and leaves it to the official
 * pictures; that is the pictures suite.
 *
 * The cards: the eight fixtures under all seven degradations, and forty more,
 * every 34th card of the inline corpus sorted by id when this set was drawn,
 * over all 13 of its sets — trainers, energy and reprints included. They are
 * listed rather than re-drawn at run time, so a re-bake cannot quietly change
 * what is measured. Each of the forty is met by two of the seven.
 *
 * Every reading is written to test-results/verify/matching.json.
 */
import { artefact, launch, openApp, serve, setAside, suite } from '../lib.mjs';
import { DEGRADATIONS, FIXTURE_CARDS, installDegrade, scanOf } from '../fixtures.mjs';

const s = suite('matching');

const EXTRA = [
  'base1-1', 'base1-38', 'base1-69', 'base2-1', 'base2-40', 'base3-13', 'base3-44', 'base5-19',
  'base5-5', 'base5-80', 'base6-26', 'base6-57', 'base6-88', 'cel25-6', 'neo1-26', 'neo1-57',
  'neo1-88', 'sm115-29', 'sm115-6', 'sv3pt5-117', 'sv3pt5-148', 'sv3pt5-179', 'sv3pt5-22', 'sv3pt5-53',
  'sv3pt5-84', 'sv8pt5-114', 'sv8pt5-145', 'sv8pt5-176', 'sv8pt5-44', 'sv8pt5-75', 'swsh12pt5-105', 'swsh12pt5-136',
  'swsh12pt5-22', 'swsh12pt5-53', 'swsh12pt5-84', 'swsh45-25', 'swsh45-56', 'xy12-11', 'xy12-39', 'xy12-7',
];

/** Two of the seven for each of the forty, so that every one of the seven meets eleven or twelve of them. */
const troublesOf = (i) => [DEGRADATIONS[i % 7], DEGRADATIONS[(i + 3) % 7]];

/**
 * Installed in the page: the comparison worked out by hand.
 *
 * Only the page's settings are used (how wide a neighbourhood is, what is added
 * to its spread, the insets), never its functions. Slow and plain on purpose.
 */
function installByHand(page) {
  return page.evaluate(() => {
    /** The mean brightness of every cell of a grid laid over part of an image. */
    const cells = (img, x0, y0, w, h, cols, rows) => {
      const out = new Float64Array(cols * rows), d = img.data;
      const edge = (i, size, n) => Math.floor((i * size) / n);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          let sum = 0, n = 0;
          for (let y = y0 + edge(r, h, rows); y < y0 + edge(r + 1, h, rows); y++) {
            for (let x = x0 + edge(c, w, cols); x < x0 + edge(c + 1, w, cols); x++) {
              const i = (y * img.width + x) * 4;
              sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; n++;
            }
          }
          out[r * cols + c] = sum / n;
        }
      }
      return out;
    };
    /** Each cell less the mean of the cells around it, over their spread plus a little; blown-out cells are not there at all. */
    const standsOut = (grid, w, h, there, floor) => Float64Array.from(grid, (v, i) => {
      if (!there[i]) return 0;
      const x = i % w, y = Math.floor(i / w), near = [];
      for (let yy = Math.max(0, y - LOCAL_REACH); yy <= Math.min(h - 1, y + LOCAL_REACH); yy++) {
        for (let xx = Math.max(0, x - LOCAL_REACH); xx <= Math.min(w - 1, x + LOCAL_REACH); xx++) {
          if (there[yy * w + xx]) near.push(grid[yy * w + xx]);
        }
      }
      const mean = near.reduce((a, b) => a + b, 0) / near.length;
      const spread = Math.sqrt(near.reduce((a, b) => a + (b - mean) * (b - mean), 0) / near.length);
      return (v - mean) / (spread + floor);
    });
    /** Pearson's correlation, over the cells that are there. */
    const agreement = (a, b, there) => {
      const at = [...there.keys()].filter((i) => there[i]), mean = (v) => at.reduce((q, i) => q + v[i], 0) / at.length;
      const ma = mean(a), mb = mean(b);
      let ab = 0, aa = 0, bb = 0;
      for (const i of at) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
      return ab / Math.sqrt(aa * bb);
    };
    const all = (n) => new Uint8Array(n).fill(1);
    window.__hand = {
      /** A photo's two grids at every inset. */
      photo: (img) => DESC_INSETS.map((inset) => {
        const a = REGIONS.artWindow, x = Math.round(img.width * inset), y = Math.round(img.height * inset);
        const w = img.width - 2 * x, h = img.height - 2 * y;
        return [cells(img, x, y, w, h, 16, 22), cells(img, x + Math.round(a.x * w), y + Math.round(a.y * h), Math.round(a.width * w), Math.round(a.height * h), 16, 16)]
          .map((grid, k) => {
            const there = Uint8Array.from(grid, (v) => (v < WHITED_OUT ? 1 : 0));
            return { there, blown: there.filter((t) => !t).length, local: standsOut(grid, 16, k ? 16 : 22, there, LOCAL_FLOOR.photo) };
          });
      }),
      /** That photo's score against a card given by the two grids it was baked with: the best of the insets. */
      score(photo, baked) {
        const own = baked.map((g, k) => standsOut(g, 16, k ? 16 : 22, all(g.length), LOCAL_FLOOR.build));
        return Math.max(...photo.map((grids) => {
          const [card, art] = grids.map((q, k) => agreement(q.local, own[k], q.there));
          return (card + ART_SHARE * art) / (1 + ART_SHARE);
        }));
      },
    };
  });
}

/**
 * The grids every card was baked with, read here from the files themselves: the
 * page's and the shards' from the text on the card's record, the catalogue's
 * from its own files at four bits a cell. Returns how many of them are, byte
 * for byte, what the matcher compares with, and keeps them for the arithmetic.
 */
function bakedGrids(page) {
  return page.evaluate(async () => {
    const get = async (name, as) => (await fetch('catalogue/' + name + '?by=verify'))[as]();
    const index = await get('index.json', 'json'), meta = await get(index.meta, 'json');
    const rowOf = new Map(meta.number.map((n, i) => [meta.sets[meta.set[i]][0] + '-' + n, i]));
    const parts = await Promise.all(index.parts.map(async (p) => ({ from: p.first, bytes: new Uint8Array(await get(p.file, 'arrayBuffer')) })));
    const text = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const packed = (row) => {
      const p = parts.findLast((q) => q.from <= row), at = (row - p.from) * 304, out = new Uint8Array(608);
      for (let i = 0; i < 304; i++) { out[i * 2] = (p.bytes[at + i] >> 4) * 17; out[i * 2 + 1] = (p.bytes[at + i] & 15) * 17; }
      return [out.subarray(0, 352), out.subarray(352)];
    };
    const baked = window.__baked = new Map(), wrong = [];
    let fromText = 0, fromFiles = 0;
    for (const c of CARDS) {
      const own = c.gr ? [text(c.gr), text(c.ar)] : rowOf.has(c.id) ? packed(rowOf.get(c.id)) : null;
      if (own) { baked.set(c, own); if (c.gr) fromText++; else fromFiles++; }
      const slot = fieldSlot(c), full = slot * 352, art = slot * 256;
      if (!own || own[0].some((v, i) => v !== FIELD.full[full + i]) || own[1].some((v, i) => v !== FIELD.art[art + i])) wrong.push(c.id);
    }
    return { cards: CARDS.length, fromText, fromFiles, wrong: wrong.length, some: wrong.slice(0, 5) };
  });
}

/**
 * One scan under each trouble, matched and judged by the page's own functions.
 * With `whole`, the first of them is also added up over every card there is.
 */
function sweep(page, url, id, troubles, whole = false) {
  return page.evaluate(async ({ url, id, troubles, whole }) => {
    const im = await __verify.image(url), truth = CARDS.find((c) => c.id === id) || window.__gone.get(id);
    const same = (c) => [c.language || 'English', nameKey(c), c.number, String(c.setName).replace(/\s*\(.*/, '')].join('|');
    const own = family(truth), printed = (e, sure) => { const b = candidateButton(e, () => {}, sure).querySelector('.score b'); return b && b.textContent; };
    const out = [];
    for (const [i, v] of troubles.entries()) {
      // The cells are averages over a hundred pixels and more, so half the width
      // changes nothing and saves half the time.
      const img = await __degrade(im, v, 750), desc = describeRectified(img);
      const scored = matchCard(desc, SHORTLIST), list = byCard(scored, 5), top = list[0];
      const stranger = scored.find((e) => nameKey(e.card) !== nameKey(truth)), mine = scored.find((e) => family(e.card) === own);
      const r = {
        v: v.name, top: top.card.id, name: top.card.name, score: top.score, own: mine ? mine.score : null, stranger: stranger ? stranger.score : null,
        rightName: nameKey(top.card) === nameKey(truth), right: family(top.card) === own, reprinted: twinsOf(truth).length > 0,
        named: namePick(list), settled: confidentPick(list), nameShare: top.nameProbability, share: top.probability,
        shown: list.map((e) => printed(e, namePick(list))),
        // One card twice in the list: by the page's own reckoning, and by what
        // is printed on it — the same name and number of the same English set,
        // "Base Set (Shadowless)" being Base Set.
        twice: list.length - new Set(list.map((e) => family(e.card))).size,
        alike: list.filter((e, j) => (e.card.language || 'English') === 'English' && list.findIndex((f) => same(f.card) === same(e.card)) !== j).map((e) => e.card.id),
      };
      if (whole && i === 0) {
        // The shares add up, "the other N%" is what the cards not listed hold,
        // and a card's share is all of its versions' together.
        const every = matchCard(desc, CARDS.length), of = new Map();
        for (const e of every) of.set(family(e.card), (of.get(family(e.card)) || 0) + e.probability);
        r.sum = every.reduce((a, e) => a + e.probability, 0);
        r.rest = Math.abs(list.otherProbability - (r.sum - list.reduce((a, e) => a + of.get(family(e.card)), 0)));
        r.folded = Math.max(...list.map((e) => Math.abs(e.probability - of.get(family(e.card)))));
        r.versions = { of: top.versions.map((c) => c.id), shown: top.card.id, most: Math.max(...every.filter((e) => family(e.card) === family(top.card)).map((e) => e.probability)) };
      }
      if (v.name === 'glare-wide') {
        // The same matcher with the neighbourhoods left in: plain brightness
        // against plain brightness, over the same cells, weighted the same.
        r.plain = nameKey(__plain(img)[0].card) === nameKey(truth);
      }
      out.push(r);
    }
    return out;
  }, { url, id, troubles, whole });
}

const frac = (a, b) => a + '/' + b + (b ? ' = ' + Math.round(100 * a / b) + '%' : '');
const fx = (v, d = 3) => (v == null ? '—' : v.toFixed(d));
const tag = (r) => r.card + '/' + r.v + ' → ' + r.top + ' ' + r.name + ' ' + fx(r.score);
const min = (list) => Math.min(...list), max = (list) => Math.max(...list);

/**
 * What this suite measured on the page as built on 23 December 2026: the right
 * printing first in 121 of 136 readings with nothing but the fingerprint to go
 * on, and a name given in 128. A floor, not a target. It is here so that a
 * change which makes the page more timid, or worse at telling printings apart,
 * shows up as a number going down rather than as nothing.
 *
 * It was 124 until the common Base Set print was given a fingerprint of its
 * own. The scans here are of the Shadowless one, and in three of its seven
 * lights the Pikachu's is now a hair behind the Base Set 2 card. Of the common
 * cards people own, none was found first before that and all of them are now
 * (the pictures suite), and there the pictures settle both.
 */
const BASELINE = { n: 136, right: 121, named: 128 };
/** Whose shares are added up over all the cards: the fixtures, and the sets that have several versions of a card. */
const WHOLE = [...FIXTURE_CARDS, ...EXTRA.filter((id) => /^(base1|sv8pt5)-/.test(id))];

/* ---------------------------------------------------------------------- */

const pictures = new Map();
for (const id of [...FIXTURE_CARDS, ...EXTRA]) pictures.set(id, await scanOf(id));

const server = await serve();
const browser = await launch();
try {
  // Every official picture is out of reach, so whatever is said here is said on
  // the fingerprint alone.
  const app = await openApp(browser, server, { shards: true, references: 'missing' });
  const { page } = app;
  const urlOf = (id) => server.fixtureUrl(pictures.get(id));
  await installDegrade(page);
  await installByHand(page);
  await page.evaluate(() => {
    window.__gone = new Map();
    // The plain-brightness matcher: the page's own loop, handed raw brightness
    // on both sides in place of local contrast.
    let bright = null;
    window.__plain = (img) => {
      if (!bright) {
        bright = new Int8Array(FIELD.local.length);
        for (let slot = 0; slot < FIELD.n; slot++) {
          for (let i = 0; i < 352; i++) bright[slot * 608 + i] = FIELD.full[slot * 352 + i] - 128;
          for (let i = 0; i < 256; i++) bright[slot * 608 + 352 + i] = FIELD.art[slot * 256 + i] - 128;
        }
      }
      const real = { local: FIELD.local, contrast: localContrast };
      FIELD.local = bright;
      window.localContrast = (grid, from, w, h, mask, floor, out, at) => { for (let i = 0; i < w * h; i++) out[at + i] = !mask || mask[i] ? grid[from + i] : 0; };
      try { return matchCard(describeRectified(img), 1); }
      finally { FIELD.local = real.local; window.localContrast = real.contrast; }
    };
  });

  /* ---------- the arithmetic ---------------------------------------------- */
  s.section('what is compared');
  // Nothing has been scanned yet, and nothing is: the first photo should not
  // be the one that waits for the fingerprints to be prepared.
  const warm = await page.waitForFunction(() => FIELD.n === CARDS.length && FIELD.ready === FIELD.n, null, { timeout: 20000 })
    .then(() => page.evaluate(() => FIELD.ready)).catch(() => page.evaluate(() => FIELD.ready));
  const baked = await bakedGrids(page);
  s.check('every card is compared by the fingerprint it was baked with, the catalogue\'s read straight off its files',
    baked.cards >= 23000 && baked.wrong === 0 && baked.fromText + baked.fromFiles === baked.cards,
    baked.fromText + ' from the page and its shards + ' + baked.fromFiles + ' from the catalogue of ' + baked.cards + (baked.wrong ? '; not: ' + baked.some.join(' ') : ''));

  const byHand = [];
  for (const [id, patch] of [['base1-58', false], ['sm12-241', true]]) {
    byHand.push(await page.evaluate(async ({ url, id, patch, v }) => {
      const img = await __degrade(await __verify.image(url), v);
      // The second photo has a reflection in it that has gone all the way to white.
      if (patch) for (let y = 500; y < 1150; y++) for (let x = 350; x < 1000; x++) img.data.fill(255, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
      const photo = __hand.photo(img), scores = new Map(matchCard(describeRectified(img), CARDS.length).map((e) => [e.card, e.score]));
      const some = CARDS.filter((c, i) => i % 97 === 0 || c.id === id);
      const off = some.map((c) => Math.abs(__hand.score(photo, __baked.get(c)) - scores.get(c)));
      return { cards: some.length, worst: Math.max(...off), blown: photo[0][0].blown, own: scores.get(CARDS.find((c) => c.id === id)) };
    }, { url: urlOf(id), id, patch, v: DEGRADATIONS[0] }));
  }
  s.check('a score is each cell against its own neighbourhood, whole card and art window, at the best of three insets: worked out by hand',
    byHand[0].cards > 200 && byHand[0].blown === 0 && byHand[0].worst < 0.005, byHand[0].cards + ' cards, right to ' + fx(byHand[0].worst, 4) + ' (they are kept as bytes)');
  s.check('and so it is with part of the card burnt out: those cells count for nothing, not even as somebody\'s neighbour',
    byHand[1].cards > 200 && byHand[1].blown >= 30 && byHand[1].worst < 0.005, byHand[1].blown + ' of 352 cells burnt out, right to ' + fx(byHand[1].worst, 4));

  const again = await page.evaluate(async ({ url, other, v }) => {
    const img = await __degrade(await __verify.image(url), v), between = await __degrade(await __verify.image(other), v);
    const plain = (d) => JSON.stringify(d.insets.map((q) => [q.full, q.art].map((t) => [t.n, t.qq, [...t.q], t.at && [...t.at]])));
    const list = (d) => JSON.stringify(matchCard(d, 60).map((e) => [e.card.id, e.score, e.probability, e.nameProbability]));
    const a = describeRectified(img), first = list(a);
    list(describeRectified(between));          // another card in between, through the same scratch space
    const b = describeRectified(img);
    return { same: plain(a) === plain(b), list: first === list(b), other: first !== list(describeRectified(between)), size: plain(a).length };
  }, { url: urlOf('sv3pt5-6'), other: urlOf('base1-2'), v: DEGRADATIONS[5] });
  s.check('the same photo gives the same fingerprint and the same list to the last bit, whatever was matched in between',
    again.same && again.list && again.other && again.size > 10000, again.same + ' / ' + again.list);

  /* ---------- light --------------------------------------------------------- */
  s.section('light');
  const TONES = { 'half the light': [0.5, 0], 'a third of it': [0.33, 0], 'a veil of haze': [0.35, 90], 'washed flat': [0.5, 60] };
  const exposure = [];
  for (const id of ['base1-58', 'sv3pt5-6', 'xy7-54', 'swsh4-188']) {
    exposure.push(...await page.evaluate(async ({ url, id, tones, v }) => {
      const img = await __degrade(await __verify.image(url), v), own = CARDS.find((c) => c.id === id);
      const read = (im) => { const m = matchCard(describeRectified(im), 60), e = m.find((q) => family(q.card) === family(own)); return { score: e ? e.score : -1, first: nameKey(m[0].card) === nameKey(own) }; };
      const lit = (f) => { const d = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height); for (let i = 0; i < d.data.length; i += 4) for (let k = 0; k < 3; k++) d.data[i + k] = f(img.data[i + k], k); return d; };
      const was = read(img).score, bulb = [1, 0.86, 0.6];
      const all = [...Object.entries(tones).map(([name, [gain, lift]]) => [name, (p) => p * gain + lift]), ['a yellow bulb', (p, k) => p * bulb[k]]];
      return all.map(([name, f]) => { const r = read(lit(f)); return { id, name, moved: Math.abs(r.score - was), first: r.first }; });
    }, { url: urlOf(id), id, tones: TONES, v: { ...DEGRADATIONS[0], gamma: 1, cast: [1, 1, 1] } }));
  }
  s.check('how bright the photo is, how hazy, or what colour the bulb was hardly moves a score (0.03 at most), and never the card',
    exposure.length === 20 && exposure.every((r) => r.first && r.moved <= 0.03),
    'most moved: ' + exposure.reduce((a, b) => (b.moved > a.moved ? b : a)).name + ' ' + fx(max(exposure.map((r) => r.moved))));

  const patches = [];
  for (const id of FIXTURE_CARDS) {
    patches.push(await page.evaluate(async ({ url, id, v }) => {
      const im = await __verify.image(url), own = CARDS.find((c) => c.id === id), img = await __degrade(im, v);
      // The best of the card's versions: the scan is of the Shadowless print, whose record is not the plain card's.
      const score = (desc) => { const m = matchCard(desc, 60), e = m.find((q) => family(q.card) === family(own)); return { own: e ? e.score : 0, first: nameKey(m[0].card) === nameKey(own) }; };
      // A reflection a quarter of the card across the middle of it: pure white, and the same just short of white.
      const spot = (tone) => {
        const d = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), W = d.width, H = d.height;
        for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) if (((x / W - 0.55) / 0.36) ** 2 + ((y / H - 0.42) / 0.24) ** 2 < 1) d.data.fill(tone, i, i + 3);
        return describeRectified(d);
      };
      // And a frame set loose, with desk showing all round the card.
      const loose = describeRectified(await __degrade(im, { ...v, inset: -0.045, rot: 0 }));
      return { id, white: score(spot(255)), grey: score(spot(238)), loose: score(loose), tight: score({ insets: loose.insets.slice(0, 1) }) };
    }, { url: urlOf(id), id, v: DEGRADATIONS[0] }));
  }
  s.check('a reflection gone to white is left out, not read as part of the picture: it costs less than the same patch just short of white',
    patches.every((r) => r.white.own > r.grey.own + 0.02), patches.map((r) => r.id + ' ' + fx(r.white.own, 2) + ' vs ' + fx(r.grey.own, 2)).join(', '));
  const lost = patches.filter((r) => !r.tight.first).length;
  s.check('a frame 4.5% too loose all round is taken in by the insets, and would not be without them',
    patches.every((r) => r.loose.first && r.loose.own >= 0.85) && lost >= 4,
    'lowest ' + fx(min(patches.map((r) => r.loose.own))) + '; at one inset ' + lost + ' of 8 are lost');
  const blank = await page.evaluate(() => {
    const img = new ImageData(1500, 2095);
    img.data.fill(255);
    const list = byCard(matchCard(describeRectified(img), SHORTLIST), 5);
    return { named: namePick(list), settled: confidentPick(list), scores: list.map((e) => e.score) };
  });
  s.check('a photo with nothing left on it but lamp is nobody\'s card', !blank.named && !blank.settled && max(blank.scores) <= 0, 'best score ' + max(blank.scores));

  /* ---------- speed ---------------------------------------------------------- */
  s.section('speed');
  s.check('the fingerprints are ready before the first photo asks for them', warm === baked.cards, warm + ' of ' + baked.cards + ' prepared with nothing scanned');
  const speed = await page.evaluate(async ({ url, v }) => {
    const img = await __degrade(await __verify.image(url), v), desc = describeRectified(img);
    const time = (f, n) => Array.from({ length: n }, () => { const t = performance.now(); f(); return performance.now() - t; }).sort((a, b) => a - b);
    return { cards: CARDS.length, match: time(() => matchCard(desc, 60), 7), identify: time(() => identify(img, 5), 3) };
  }, { url: urlOf('base1-4'), v: DEGRADATIONS[0] });
  // The fastest of several, so a busy machine is not read as a slow page.
  s.check('a photo is matched with every card there is in well under half a second (a tenth, here)', speed.cards >= 23000 && speed.match[0] < 500,
    speed.cards + ' cards in ' + fx(speed.match[0], 0) + ' ms (' + fx(1000 * speed.match[0] / speed.cards, 1) + ' µs a card), slowest ' + fx(speed.match.at(-1), 0));
  s.check('and identified, both ways up and all, in under a second and a half', speed.identify[0] < 1500, fx(speed.identify[0], 0) + ' ms');

  /* ---------- the sweep --------------------------------------------------------- */
  const t0 = Date.now(), R = [];
  for (const id of FIXTURE_CARDS) R.push(...(await sweep(page, urlOf(id), id, DEGRADATIONS, true)).map((r) => ({ card: id, fixture: true, ...r })));
  for (const [i, id] of EXTRA.entries()) R.push(...(await sweep(page, urlOf(id), id, troublesOf(i), WHOLE.includes(id))).map((r) => ({ card: id, ...r })));
  const n = R.length, fixtures = R.filter((r) => r.fixture), rest = R.filter((r) => !r.fixture);
  s.section('the right card first — ' + (FIXTURE_CARDS.length + EXTRA.length) + ' cards, ' + n + ' degraded photos of them, against ' + speed.cards +
    ' cards (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
  for (const v of DEGRADATIONS) {
    const x = R.filter((r) => r.v === v.name);
    console.log('        ' + v.name.padEnd(12) + 'card first ' + x.filter((r) => r.rightName).length + '/' + x.length + '   and printing ' + x.filter((r) => r.right).length +
      '   named ' + x.filter((r) => r.named).length + '   lowest ' + fx(min(x.map((r) => r.own ?? 0))) + '   nearest stranger ' + fx(max(x.map((r) => r.stranger ?? 0))));
  }
  const missed = (list) => list.filter((r) => !r.rightName).slice(0, 4).map(tag).join('; ');
  s.check('all eight fixture cards come first under every one of the seven degradations',
    fixtures.length === 56 && fixtures.every((r) => r.rightName), frac(fixtures.filter((r) => r.rightName).length, fixtures.length) + ' ' + missed(fixtures));
  s.check('and so do the forty others, two degradations each', rest.length === 80 && rest.every((r) => r.rightName),
    frac(rest.filter((r) => r.rightName).length, rest.length) + ' ' + missed(rest));
  const single = R.filter((r) => !r.reprinted);
  s.check('a card whose artwork was never reprinted is found down to the printing', single.length > 40 && single.every((r) => r.right),
    frac(single.filter((r) => r.right).length, single.length));
  const right = R.filter((r) => r.right).length;
  s.check('among printings of one artwork it is right as often as it was (within a point)', n === BASELINE.n && right / n >= BASELINE.right / BASELINE.n - 0.01,
    frac(right, n) + ', recorded ' + BASELINE.right + ' of ' + BASELINE.n);
  const wide = R.filter((r) => r.v === 'glare-wide'), dimmer = wide.filter((r) => r.plain).length;
  s.check('under a lamp across the whole card it is the neighbourhoods that do it: on plain brightness a third or more are lost',
    wide.length >= 18 && wide.every((r) => r.rightName) && dimmer <= wide.length * 2 / 3, 'first in ' + frac(wide.filter((r) => r.rightName).length, wide.length) +
    ', against ' + frac(dimmer, wide.length) + ' on plain brightness');

  /* ---------- one entry per card -------------------------------------------- */
  s.section('one entry per card');
  const whole = R.filter((r) => r.versions);
  s.check('no list shows one card twice, whatever versions of it are in the build', R.every((r) => r.twice === 0 && r.alike.length === 0),
    R.filter((r) => r.twice || r.alike.length).slice(0, 3).map((r) => r.card + ': ' + r.alike.join(' ')).join('; ') || n + ' lists');
  const has = (id) => (whole.find((r) => r.card === id) || { versions: { of: [] } }).versions;
  s.check('Base Set and Shadowless are one entry, shown as the plain card', has('base1-4').of.length === 2 && has('base1-4').shown === 'base1-4' &&
    has('base1-58').of.length === 3 && has('base1-58').shown === 'base1-58', 'Charizard: ' + has('base1-4').of.join(' + ') + '; Pikachu: ' + has('base1-58').of.join(' + '));
  const finishes = whole.filter((r) => r.card.startsWith('sv8pt5') && r.versions.of.length === 3);
  s.check('and so are the three foil finishes of a Prismatic Evolutions card', finishes.length > 0 && finishes.every((r) => r.versions.shown === r.card),
    finishes.map((r) => r.versions.of.join(' + ')).join('; '));
  // Its finishes are one picture, and one photo of it is as like the one as the others.
  const split = whole.filter((r) => r.versions.of.length > 1), foils = split.filter((r) => r.card.startsWith('sv8pt5'));
  s.check('it has all of its versions\' votes, half as many again and more as the best of its finishes has alone',
    whole.every((r) => r.folded < 1e-9) && foils.length >= 2 && foils.every((r) => r.share > r.versions.most * 1.5), split.map((r) => r.card + ' ' + fx(r.versions.most, 2) + ' → ' + fx(r.share, 2)).join(', '));
  const names = await page.evaluate(() => {
    const key = (name) => nameKey({ name });
    return { one: [['Charizard ex', 'Charizard EX'], ['Farfetchd', 'Farfetch’d'], ['Nidoran M', 'Nidoran♂'], ['Boss\'s Orders', 'Boss’s Orders (Lysandre)'], ['Pokemon Breeder', 'Pokémon Breeder']].map(([a, b]) => key(a) === key(b)),
      two: [['Nidoran♂', 'Nidoran♀'], ['Charizard', 'Dark Charizard'], ['Pikachu', 'Pikachu V']].map(([a, b]) => key(a) !== key(b)) };
  });
  s.check('one card spelt two ways is one name, and two cards never are', names.one.every(Boolean) && names.two.every(Boolean), names.one.join(' ') + ' / ' + names.two.join(' '));

  /* ---------- how sure it says it is ---------------------------------------- */
  s.section('how sure it says it is, with nothing but the fingerprint to go on');
  s.check('the shares over every card add up to one, and "the other N%" is what the cards not listed hold',
    whole.length === WHOLE.length && max(whole.map((r) => Math.abs(r.sum - 1))) < 1e-9 && max(whole.map((r) => r.rest)) < 1e-9,
    'off by ' + max(whole.map((r) => Math.abs(r.sum - 1))).toExponential(1) + ' and ' + max(whole.map((r) => r.rest)).toExponential(1) + ' over ' + whole.length + ' photos');
  const stated = R.reduce((a, r) => a + r.share, 0) / n;
  const twins = R.filter((r) => r.reprinted), statedTwins = twins.reduce((a, r) => a + r.share, 0) / twins.length, rightTwins = twins.filter((r) => r.right).length / twins.length;
  s.check('it never claims more than it delivers, on average, for all of them and for the reprinted ones alone (2 points)',
    stated <= right / n + 0.02 && statedTwins <= rightTwins + 0.02 && stated >= right / n - 0.12,
    'says ' + fx(100 * stated, 1) + '%, right ' + fx(100 * right / n, 1) + '%; reprinted: says ' + fx(100 * statedTwins, 1) + '%, right ' + fx(100 * rightTwins, 1) + '%');
  const sure = R.filter((r) => r.named && r.share >= 0.9), other = R.filter((r) => !r.right);
  s.check('a printing it gives 90% or more is the right one at least nineteen times in twenty, and most that it gets wrong it gives less',
    sure.length > 60 && sure.filter((r) => r.right).length / sure.length >= 0.95 && other.filter((r) => r.share < 0.9).length > other.length / 2,
    frac(sure.filter((r) => r.right).length, sure.length) + ' right at 90% or more; ' + frac(other.filter((r) => r.share < 0.9).length, other.length) + ' of the wrong ones given less');
  const named = R.filter((r) => r.named);
  s.check('whenever it is sure of the name, it is the right name', named.length > 0 && named.every((r) => r.rightName), named.length + ' named, ' + named.filter((r) => !r.rightName).length + ' wrong');
  const fair = R.filter((r) => r.v !== 'rough');
  s.check('and it is sure in every photo but the roughest, where it is as often as it was', fair.every((r) => r.named) && named.length / n >= BASELINE.named / BASELINE.n - 0.01,
    frac(fair.filter((r) => r.named).length, fair.length) + ' ordinary or lamp-lit; ' + frac(named.length, n) + ' in all, recorded ' + BASELINE.named);
  const settled = R.filter((r) => r.settled);
  s.check('it settles on a printing by itself only when there is one, and then it is the right one',
    settled.length > 30 && settled.every((r) => r.right && !r.reprinted) && single.filter((r) => r.named).every((r) => r.settled),
    settled.length + ' settled, ' + settled.filter((r) => !r.right).length + ' wrong; ' + R.filter((r) => r.settled && r.reprinted).length + ' of a reprinted artwork');
  const shown = R.flatMap((r) => r.shown), pct = shown.filter(Boolean).map((t) => (t === '<1%' ? 0 : parseInt(t, 10)));
  s.check('no figure is ever above 99%, and none is given for a card it cannot name', pct.length > 0 && max(pct) <= 99 && R.every((r) => r.named || r.shown.every((t) => t === null)),
    'highest ' + max(pct) + '% of ' + pct.length + ' printed; highest share held ' + fx(100 * max(R.map((r) => r.share)), 4) + '%');
  // One source of truth for "90%": a share that prints as the bar must clear
  // it, or the list says 90% while the summary says it is not settled.
  const edge = await page.evaluate(() => {
    const card = CARDS.find((c) => c.id === 'sm12-241');
    let apart = 0, n = 0;
    for (let p = 0.85; p < 0.95; p += 0.0007, n++) {
      const list = [{ card, score: 0.95, probability: p, nameProbability: 0.99 }];
      const printed = parseInt(candidateButton(list[0], () => {}, true).querySelector('.score b').textContent, 10);
      if ((printed >= Math.round(CONFIDENT_PROBABILITY * 100)) !== confidentPick(list)) apart++;
    }
    return { apart, n };
  });
  s.check('a share printed as 90% is over the bar and one printed as 89% is under it, at every step between', edge.n > 100 && edge.apart === 0, edge.apart + ' of ' + edge.n + ' disagree');

  /* ---------- cards the build does not carry -------------------------------- */
  s.section('a card the build does not carry');
  // The fixtures, every version of them and every reprint of their artwork.
  const gone = await page.evaluate((ids) => {
    const out = new Set();
    for (const id of ids) {
      const c = CARDS.find((k) => k.id === id);
      window.__gone.set(id, c);
      const fams = new Set([c, ...twinsOf(c)].map(family));
      for (const k of CARDS) if (fams.has(family(k))) out.add(k.id);
    }
    return [...out];
  }, FIXTURE_CARDS);
  const went = await setAside(page, gone);
  const A = [];
  for (const id of FIXTURE_CARDS) {
    A.push(...(await sweep(page, urlOf(id), id, DEGRADATIONS.filter((v) => ['mild', 'glare-txt', 'glare-wide', 'rough'].includes(v.name)))).map((r) => ({ card: id, ...r })));
  }
  s.check('is not given the name of its nearest stranger, in any light', went === gone.length && went >= 16 && A.length === 32 && A.every((r) => !r.named && !r.settled && r.shown.every((t) => t === null)),
    A.filter((r) => r.named).slice(0, 3).map(tag).join('; ') || A.length + ' photos of ' + FIXTURE_CARDS.length + ' cards set aside with their reprints (' + went + ' records); nearest ' + fx(max(A.map((r) => r.score))));
  const bar = await page.evaluate(() => CONFIDENT_MATCH), known = fixtures.filter((r) => r.v === 'mild' || r.v === 'warm');
  s.check('and it is the score that says so: strangers stay under the bar that every one of these cards clears in ordinary light',
    max(A.map((r) => r.score)) < bar && min(known.map((r) => r.score)) > bar, 'nearest stranger ' + fx(max(A.map((r) => r.score))) + ' < ' + bar + ' < ' + fx(min(known.map((r) => r.score))));

  /* ---------- page health ------------------------------------------------- */
  s.section('page health');
  s.check('no request left the machine', app.net.blocked.length === 0, app.net.blocked.slice(0, 2).join(' '));
  s.check('no page errors', app.errors.length === 0, app.errors[0]);

  const file = artefact('matching', { baked, byHand, exposure, patches, speed, readings: R, absent: A });
  console.log('\n  every reading: ' + file);
  console.log('  measured: right printing ' + right + '/' + n + ', named ' + named.length + ', settled ' + settled.length + ', stated ' + fx(stated) + ', plain ' + dimmer + '/' + wide.length);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
