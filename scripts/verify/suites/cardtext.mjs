/**
 * The card's own words: the name line, the attack block and the bottom strip.
 *
 * What a card SAYS is what a card IS. Two printings of the same picture differ
 * only in what is written on them — the 1999 English Base Set Charizard and
 * the 1996 Japanese one are the same Mitsuhiro Arita artwork — so the matcher
 * reads three written bands as terms of their own (REGION_BANDS): rows 0-3,
 * 13-19 and 19-22 of the 16x22 rank grid every card in the build already
 * carries. They used to be shown to the reader too, cut out of the photograph
 * and enlarged under "What the card itself says"; that panel was retired when
 * the bands moved into the matcher (7cd6ebc), and this suite is rebuilt around
 * where they live now. The old suite's photograph of a Japanese Victini was
 * lost with its scratch directory: these are fixture photographs of eight card
 * designs, 1999 Base to 2023 151, and in the Victini's place a photograph of
 * the 1996 Japanese Charizard made from its TCGplayer image (cached under
 * test-fixtures/cache on first use, like every reference image) — the same
 * artwork as the English Base Charizard, different words, and no collector
 * number at all.
 *
 * None of the failures guarded here raises an error or blanks a panel. Each
 * one quietly costs identifications, and the costliest is the one the bands
 * exist for — the right picture, the wrong printing, priced:
 *
 *  - a band sliced from the wrong rows, or as a fraction that rounds to a
 *    single row, or the photo and the reference sliced differently;
 *  - the bands dropped from the blend, read at a different inset from the
 *    picture terms, or left un-normalised so every calibrated threshold moves;
 *  - the bands cut BEFORE the half-turn, so an upside-down card's attack text
 *    is compared with every card's name line — it still matches on artwork,
 *    so nothing looks broken, it just stops reading its words;
 *  - anything from one scan surviving into the next.
 *
 * And the one part of the bottom strip still quoted to the reader — the card's
 * number, in the candidate list, the price line and the pile list — has to be
 * quoted as stored. Whether a set zero-pads is not derivable from the corpus
 * (1999 Base prints 4/102 and Shining Fates prints 018/072; both are stored
 * unpadded), so padding one would make a correct match look wrong, and a card
 * that prints no number must not be given one.
 *
 * Every measurement is written to test-results/verify/cardtext.json.
 */
import { existsSync } from 'node:fs';
import { artefact, cachePathFor, download, launch, openApp, openDetails, scan, serve, suite } from '../lib.mjs';
import { FIXTURE_CARDS, photo } from '../fixtures.mjs';

const s = suite('cardtext');

/**
 * Where the words are printed, as fractions of the card's height, read off the
 * eight official scans in test-fixtures/cards: every design from 1999 Base to
 * 2023 151 prints its name, its attack text and its illustrator / number line
 * inside these spans. They describe the CARDS, not the page — the bands are
 * tested against them, never derived from them.
 */
const PRINTED = {
  name: [0.04, 0.10],     // the Pokemon's name (with "Evolves from" on the 1999 cards)
  attack: [0.62, 0.80],   // the attack and ability text
  strip: [0.915, 0.98],   // illustrator, collector number, rarity symbol
};
const BAND_NAMES = ['name line', 'attack block', 'bottom strip'];

/**
 * The 1996 Japanese Base Set Charizard ("Expansion Pack (No Rarity)" in the
 * build): Arita's artwork, as on base1-4, under a Japanese name line and
 * attack text, and a bottom strip carrying a Pokedex number but no collector
 * number. The build's own reference for it is this TCGplayer image.
 */
const JAPANESE = { id: 'tcg-577031', url: 'https://tcgplayer-cdn.tcgplayer.com/product/577031_400w.jpg' };

/**
 * Upside-down photographs: cards the build carries, so the reading that named
 * them can be checked. Base Charizard goes last — the second-scan checks start
 * from it.
 */
const TURNED = ['base1-58', 'sv3pt5-6', 'swsh45-18', JAPANESE.id, 'base1-4'];

/** Installed in the page: measurement helpers built on the matcher's own primitives. */
function pageHelpers() {
  const ones = (n) => new Uint8Array(n).fill(1);
  // The matcher scores from flat blocks of bytes (FIELD); everything here reads
  // the text the card was baked with instead, digit by digit, so the two can
  // only agree by both being right.
  const hamming = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) for (let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); x; x >>= 1) d += x & 1; return d; };
  const sigDistance = (sig, hex) => { let t = 0; for (let i = 0; i < sig.length; i++) t += Math.abs(sig[i] - parseInt(hex.substr(i * 2, 2), 16)); return Math.min(1, t / sig.length / 110); };
  const cardDescriptors = (c) => {
    if (!c.gr || !c.ar || !c.gc) return null;
    const full = B64(c.gr);
    return { full, art: B64(c.ar), coarse: B64(c.gc), bands: REGION_BANDS.map((b) => bandSlice(full, b.rows)) };
  };
  window.__ct = {
    cardDescriptors,
    /** Pearson over every cell: the matcher's maskedCorrelation with nothing masked. */
    r: (a, b) => maskedCorrelation(a, b, ones(a.length)),
    /** The three band rank vectors of a flattened card, at the matcher's first inset. */
    bands: (img) => rankDescriptors(img, DESC_INSETS[0]).bands,
    /** A strip of the card painted over in its own mean colour: tape across the words. */
    cover(img, y0, y1) {
      const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
      const d = out.data, W = img.width;
      const a = Math.round(img.height * y0), z = Math.round(img.height * y1);
      const m = [0, 0, 0];
      for (let i = a * W * 4; i < z * W * 4; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
      const n = (z - a) * W;
      for (let i = a * W * 4; i < z * W * 4; i += 4) { d[i] = m[0] / n; d[i + 1] = m[1] / n; d[i + 2] = m[2] / n; }
      return out;
    },
    /**
     * One card's score rebuilt from its terms, as the comment above MATCH_WEIGHTS
     * and REGION_BANDS describes the blend: six picture terms, the three written
     * bands read at the inset the picture terms chose, all over REGION_NORM.
     * Only the primitives are the page's; the arithmetic is this suite's own.
     */
    rebuild(desc, c) {
      const hFull = 1 - hamming(desc.hashFull, c.hashFull) / 64;
      const hArt = 1 - hamming(desc.hashArt, c.hashArt) / 64;
      const colour = 1 - sigDistance(desc.sig, c.sig);
      const ref = cardDescriptors(c);
      const unit = (v) => (v === null ? 0 : (v + 1) / 2);
      // The best-fitting inset is the one whose whole-card and coarse terms
      // agree most; ties keep the earlier inset.
      let best = { full: 0, art: 0, coarse: 0, per: REGION_BANDS.map(() => null) };
      for (const q of desc.ranks) {
        const full = unit(maskedCorrelation(q.full.ranks, ref.full, q.full.mask));
        const coarse = unit(maskedCorrelation(q.coarse.ranks, ref.coarse, q.coarse.mask));
        if (full + coarse <= best.full + best.coarse) continue;
        const art = unit(maskedCorrelation(q.art.ranks, ref.art, q.art.mask));
        const per = REGION_BANDS.map((b, i) => maskedCorrelation(q.bands[i].ranks, ref.bands[i], q.bands[i].mask));
        best = { full, art, coarse, per };
      }
      const w = MATCH_WEIGHTS;
      const picture = w[0] * hFull + w[1] * hArt + w[2] * colour + w[3] * best.full + w[4] * best.art + w[5] * best.coarse;
      const words = REGION_BANDS.reduce((sum, b, i) => sum + b.weight * unit(best.per[i]), 0);
      // Renormalised so every weight together sums to 1 — worked out here from
      // the weights, not read from REGION_NORM, so a stale norm cannot hide.
      const norm = 1 / (w.reduce((sum, x) => sum + x, 0) + REGION_BANDS.reduce((sum, b) => sum + b.weight, 0));
      return { id: c.id, picture, words, per: best.per, art: best.art, norm, score: (picture + words) * norm };
    },
  };
}

const fx = (v, d = 3) => (v == null ? 'x' : Number(v).toFixed(d));
const record = { upright: {}, turned: {}, flow: {}, quoting: {} };

// The Japanese Charizard's photograph is built from the image the build's own
// reference came from, fetched once into the reference cache.
let japaneseSource = cachePathFor(JAPANESE.url);
let japaneseMissing = null;
if (!existsSync(japaneseSource)) {
  try { await download(JAPANESE.url, japaneseSource); } catch (err) { japaneseMissing = err.message; japaneseSource = null; }
}
const shoot = (id, opts = {}) => (id === JAPANESE.id ? photo(id, { source: japaneseSource, ...opts }) : photo(id, opts));
const turnedIds = TURNED.filter((id) => id !== JAPANESE.id || japaneseSource);

const server = await serve();
const browser = await launch();
try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;
  await page.evaluate(pageHelpers);

  /* ---------- what the bands are ------------------------------------------- */
  s.section('the three bands, as the matcher defines them');
  const def = await page.evaluate(() => {
    const W = DESC_FULL.w, H = DESC_FULL.h;
    const rows = REGION_BANDS.map((b) => b.rows.slice());
    const weights = REGION_BANDS.map((b) => b.weight);
    const whole = rows.every(([a, z]) => Number.isInteger(a) && Number.isInteger(z) && a >= 0 && z <= H && z - a >= 3);
    const inOrder = rows.every(([a], i) => i === 0 || a >= rows[i - 1][1]);
    const art = REGIONS.artWindow;
    // The slicer, on a grid whose every cell holds its own index, and a mask
    // with every seventh cell blown out.
    const grid = Float32Array.from({ length: W * H }, (_, i) => i);
    const mask = Uint8Array.from({ length: W * H }, (_, i) => (i % 7 === 0 ? 0 : 1));
    const sliced = REGION_BANDS.map((b) => {
      const v = Array.from(bandSlice(grid, b.rows)), m = Array.from(bandSliceMask(mask, b.rows));
      const want = [];
      for (let i = b.rows[0] * W; i < b.rows[1] * W; i++) want.push(i);
      return { ok: v.length === want.length && v.every((x, i) => x === want[i]) && m.length === want.length &&
        m.every((x, i) => x === mask[want[i]]), first: v[0], last: v[v.length - 1] };
    });
    // What the matcher reads for every card against the grid that card was
    // baked with: byte for byte, or — for the catalogue, whose grids are
    // stored at four bits — a full spread of the sixteen levels.
    let good = 0;
    const bad = [];
    for (const c of CARDS) {
      const at = fieldSlot(c) * FP_BYTES.full, read = FIELD.full.subarray(at, at + FP_BYTES.full);
      const stored = c.gr ? B64(c.gr) : null;
      const ok = stored ? stored.length === read.length && stored.every((v, i) => v === read[i])
        : !!FIELD.ranked[c._f] && read.every((v) => v % 17 === 0) && new Set(read).size === 16;
      if (ok) good++; else if (bad.length < 3) bad.push(c.id);
    }
    return { W, H, rows, weights, whole, inOrder, artEnd: art.y + art.height, sliced, cards: CARDS.length,
      good, bad, shards: CORPUS.extraLoaded, catalogue: CATALOGUE.cards };
  });
  record.definition = def;
  s.check('guard: the bands are the rows the 300/329 sweep was calibrated on — name 0-3, attacks 13-19, strip 19-22 of 22',
    def.W === 16 && def.H === 22 && JSON.stringify(def.rows) === '[[0,3],[13,19],[19,22]]' &&
      JSON.stringify(def.weights) === '[0.2,0.15,0.2]',
    def.rows.map((r, i) => BAND_NAMES[i] + ' ' + r.join('-') + ' x' + def.weights[i]).join(', ') + ' of ' + def.W + 'x' + def.H);
  s.check('each band is whole grid rows, three or more deep and in reading order — never a fraction rounding to one row',
    def.whole && def.inOrder, def.rows.map((r) => (r[1] - r[0]) * def.W + ' cells').join(' / '));
  s.check('the attack block and the bottom strip lie wholly below the art window, so they weigh print, not picture',
    def.rows[1][0] / def.H >= def.artEnd && def.rows[2][0] / def.H >= def.artEnd,
    'attacks from ' + fx(def.rows[1][0] / def.H) + ', strip from ' + fx(def.rows[2][0] / def.H) +
      '; the art window ends at ' + fx(def.artEnd));
  s.check('the slicer cuts exactly the rows it names, in order, and the glare mask cell for cell with them',
    def.sliced.every((x) => x.ok), def.sliced.map((x, i) => BAND_NAMES[i] + ' ' + x.first + '..' + x.last).join(', '));
  s.check('every card is compared on the grid it was baked with — the shards\' and the catalogue\'s too, nothing re-baked',
    def.cards > 2000 && def.good === def.cards,
    def.good + '/' + def.cards + ' cards, ' + def.shards + ' of them from the shards and ' + def.catalogue + ' from the catalogue' + (def.bad.length ? '; not: ' + def.bad.join(' ') : ''));

  /* ---------- eight designs, and the Japanese Charizard, photographed upright */
  const upright = {};
  for (const id of [...FIXTURE_CARDS, ...(japaneseSource ? [JAPANESE.id] : [])]) {
    const r = await scan(page, await shoot(id));
    upright[id] = await page.evaluate(({ id, PRINTED }) => {
      const R = LAST_RESULT;
      const raw = R.rectifiedRaw;
      const base = __ct.bands(raw);
      const covered = {};
      for (const [k, [y0, y1]] of Object.entries(PRINTED)) {
        const b = __ct.bands(__ct.cover(raw, y0, y1));
        covered[k] = base.map((x, i) => __ct.r(x.ranks, b[i].ranks));
      }
      (window.__up = window.__up || {})[id] = base.map((x) => x.ranks);
      // The photo's side: every inset the matcher tries carries the three
      // bands, and each is the same rows of that inset's own full grid.
      const desc = describeRectified(raw);
      const insetsOk = desc.ranks.length === DESC_INSETS.length && desc.ranks.every((q) =>
        q.bands.length === REGION_BANDS.length && REGION_BANDS.every((b, i) => {
          const want = bandSlice(q.full.ranks, b.rows), wm = bandSliceMask(q.full.mask, b.rows);
          return q.bands[i].ranks.length === want.length && q.bands[i].ranks.every((v, k) => v === want[k]) &&
            q.bands[i].mask.every((v, k) => v === wm[k]);
        }));
      const truth = CARDS.find((c) => c.id === id) || null;
      const out = { half: R.halfTurned, top: R.candidates[0] && R.candidates[0].card.id, covered, insetsOk, inBuild: !!truth };
      if (!truth) return out;
      // The listed scores against the blend rebuilt by hand, on whichever
      // reading (as photographed, or half-turned) the list came from.
      const readings = { upright: desc, turned: describeRectified(rotate180(raw)) };
      out.rebuilt = Object.fromEntries(Object.entries(readings).map(([k, d]) =>
        [k, R.candidates.map((c) => Math.abs(__ct.rebuild(d, c.card).score - c.score))]));
      const top = R.candidates[0];
      const t = __ct.rebuild(desc, top.card);
      out.wordsShare = (t.words * t.norm) / t.score;
      out.norm = t.norm;
      const own = __ct.rebuild(desc, truth);
      out.truePer = own.per;
      out.scores = { own: own.score };
      // Its twin in the other language: the same Pokemon, printed in English
      // if this is Japanese and the other way about, and of those the one the
      // picture terms alone find hardest to tell from this photo.
      const lang = (c) => c.language || 'English';
      const twin = CARDS.filter((c) => c.name === truth.name && lang(c) !== lang(truth))
        .map((c) => __ct.rebuild(desc, c)).sort((a, b) => b.picture - a.picture)[0];
      if (twin) {
        const pictureSum = MATCH_WEIGHTS.reduce((sum, x) => sum + x, 0);
        out.twin = { id: twin.id, lang: lang(CARDS.find((c) => c.id === twin.id)), ownPer: own.per, twinPer: twin.per,
          score: twin.score, lead: own.score - twin.score, pictureLead: (own.picture - twin.picture) / pictureSum };
      }
      return out;
    }, { id, PRINTED });
    upright[id].outcome = r.outcome;
  }
  record.upright = upright;

  /* ---------- the bands sit over the words --------------------------------- */
  s.section('on the flattened card, each band covers the words it is named for (8 designs, 1999-2023)');
  const covering = (k, i) => {
    const rows = FIXTURE_CARDS.map((id) => {
      const r = upright[id].covered[k];
      const others = r.filter((_, j) => j !== i);
      return { id, own: r[i], others: Math.min(...others), ok: r[i] < Math.min(...others) - 0.05 && Math.min(...others) >= 0.95 };
    });
    const ok = rows.filter((x) => x.ok);
    return { pass: ok.length === rows.length, detail: ok.length + '/' + rows.length + ' — own band r ' +
      fx(Math.min(...rows.map((x) => x.own)), 2) + '..' + fx(Math.max(...rows.map((x) => x.own)), 2) +
      ', the others never below ' + fx(Math.min(...rows.map((x) => x.others))) +
      (rows.length - ok.length ? '; not: ' + rows.filter((x) => !x.ok).map((x) => x.id).join(' ') : '') };
  };
  const nameCov = covering('name', 0), attackCov = covering('attack', 1), stripCov = covering('strip', 2);
  s.check('taping over the printed name moves the name-line band, and leaves the other two where they were', nameCov.pass, nameCov.detail);
  s.check('taping over the attack text moves the attack-block band, and leaves the other two', attackCov.pass, attackCov.detail);
  s.check('taping over the illustrator and number line moves the bottom-strip band, and leaves the other two', stripCov.pass, stripCov.detail);

  /* ---------- the matcher reads them --------------------------------------- */
  s.section('the matcher reads them');
  const photos = Object.keys(upright);
  const inBuild = photos.filter((id) => upright[id].inBuild);
  s.check('every reading of a photo carries the three bands at each inset the matcher tries, cut from that inset\'s own grid',
    photos.every((id) => upright[id].insetsOk), photos.length + ' photos x 3 insets x 3 bands');
  const rebuiltErr = inBuild.map((id) => {
    const rb = upright[id].rebuilt;
    return Math.min(Math.max(...rb.upright), Math.max(...rb.turned));
  });
  const share = inBuild.map((id) => upright[id].wordsShare);
  s.check('a listed score is the six picture terms plus the three bands, renormalised, the bands read at the picture\'s inset',
    inBuild.length >= 4 && Math.max(...rebuiltErr) < 1e-9,
    'rebuilt the top five of ' + inBuild.length + ' photos at x' + fx(upright[inBuild[0]].norm) + ': max |error| ' +
      Math.max(...rebuiltErr).toExponential(1) + '; the bands carry ' + Math.round(Math.min(...share) * 100) + '-' +
      Math.round(Math.max(...share) * 100) + '% of the top score');
  // Same artwork, different words: each photo against its printing in the
  // other language. The 1999 cards and 151's Charizard ex have one; Cinderace
  // V has none in this build.
  const pairs = inBuild.filter((id) => upright[id].twin);
  const wordBands = pairs.flatMap((id) => [0, 1].map((i) => ({ id, i, own: upright[id].twin.ownPer[i], twin: upright[id].twin.twinPer[i] })));
  const jpPair = upright[JAPANESE.id] && upright[JAPANESE.id].twin;
  s.check('the bands that carry words — name line, attacks — read each printing in its own language, English or Japanese',
    pairs.length >= 4 && !!jpPair && wordBands.every((x) => x.own > x.twin),
    pairs.length + ' pairs, own vs twin: ' + wordBands.map((x) => fx(x.own, 2) + '>' + fx(x.twin, 2)).join(' '));
  s.check('so the bands widen the right printing\'s lead over its twin beyond what the picture terms alone give',
    pairs.length >= 4 && pairs.every((id) => upright[id].twin.lead > upright[id].twin.pictureLead),
    pairs.map((id) => id + ' ' + fx(upright[id].twin.lead) + ' vs ' + fx(upright[id].twin.pictureLead)).join(', '));
  if (japaneseSource) {
    const jp = upright[JAPANESE.id];
    s.check('a photo of the 1996 Japanese Charizard is named as that printing, not as the English Base card with its artwork',
      jp.top === JAPANESE.id && !!jpPair && jpPair.lead > 0,
      'top ' + jp.top + ' ' + fx(jp.scores.own, 4) + '; ' + (jpPair ? jpPair.id + ' (' + jpPair.lang + ') ' + fx(jpPair.score, 4) +
        '; name line ' + fx(jpPair.ownPer[0], 2) + ' vs ' + fx(jpPair.twinPer[0], 2) : 'no English twin found'));
  } else {
    s.skip('a photo of the 1996 Japanese Charizard is named as that printing, not as the English Base card with its artwork',
      'its image could not be fetched: ' + japaneseMissing);
  }

  /* ---------- upside down -------------------------------------------------- */
  s.section('upside down: the bands are cut after the half-turn');
  const turned = {};
  for (const id of turnedIds) {
    const r = await scan(page, await shoot(id, { angle: 180 }));
    turned[id] = await page.evaluate((id) => {
      const R = LAST_RESULT;
      const raw = R.rectifiedRaw;
      const asTurned = describeRectified(rotate180(raw)), asShot = describeRectified(raw);
      const listed = R.candidates.map((c) => ({ id: c.card.id, score: c.score,
        turned: __ct.rebuild(asTurned, c.card).score, unturned: __ct.rebuild(asShot, c.card).score }));
      const up = window.__up[id];
      const bt = __ct.bands(rotate180(raw)), br = __ct.bands(raw);
      const truth = CARDS.find((c) => c.id === id);
      return { half: R.halfTurned, top: R.candidates[0] && R.candidates[0].card.id, listed,
        qqTurned: up.map((u, i) => __ct.r(u, bt[i].ranks)), qqRaw: up.map((u, i) => __ct.r(u, br[i].ranks)),
        // What the matcher's name-line term reads against the card's stored
        // name line, either way round.
        storedTurned: __ct.rebuild(asTurned, truth).per[0], storedRaw: __ct.rebuild(asShot, truth).per[0] };
    }, id);
    turned[id].outcome = r.outcome;
  }
  record.turned = turned;
  s.check('a card photographed upside down is recognised as half-turned, and upright it is not',
    turnedIds.every((id) => turned[id].half === true && upright[id].half === false),
    turnedIds.map((id) => id + ' upright ' + upright[id].half + ', rotated ' + turned[id].half).join('; '));
  s.check('and it is the same card either way up', turnedIds.every((id) => turned[id].top === id && upright[id].top === id),
    turnedIds.map((id) => upright[id].top + ' / ' + turned[id].top).join(', '));
  const fromTurned = turnedIds.every((id) => turned[id].listed.every((x) => Math.abs(x.turned - x.score) < 1e-9));
  const unturnedGap = Math.min(...turnedIds.map((id) => turned[id].listed[0].score - turned[id].listed[0].unturned));
  s.check('the list it is named from was matched on the card turned BEFORE its bands were cut',
    fromTurned && unturnedGap > 0.2,
    turnedIds.map((id) => fx(turned[id].listed[0].score, 4) + ' = turned ' + fx(turned[id].listed[0].turned, 4) +
      ', unturned ' + fx(turned[id].listed[0].unturned, 4)).join('; '));
  const nameTurned = turnedIds.map((id) => turned[id].qqTurned[0]);
  const nameRaw = turnedIds.map((id) => turned[id].qqRaw[0]);
  s.check('its name-line band is its name line: it agrees with the upright photo\'s name-line band',
    nameTurned.every((v) => v >= 0.9), 'r ' + nameTurned.map((v) => fx(v)).join(' / '));
  s.check('control — cut before the turn, those rows hold the bottom strip upside down and agree with neither name line',
    turnedIds.every((id) => turned[id].qqRaw[0] < 0.5 && turned[id].storedRaw < 0.5),
    'vs the upright photo r ' + nameRaw.map((v) => fx(v, 2)).join(' / ') + '; vs the stored name line r ' +
      turnedIds.map((id) => fx(turned[id].storedRaw, 2)).join(' / '));
  const follow = turnedIds.flatMap((id) => [1, 2].map((i) => ({ id, i, t: turned[id].qqTurned[i], u: turned[id].qqRaw[i] })));
  s.check('the attack block and the bottom strip follow the turn as well',
    follow.every((x) => x.t >= 0.6 && x.t - x.u >= 0.3),
    follow.map((x) => BAND_NAMES[x.i].split(' ')[0] + ' ' + fx(x.t, 2) + ' vs ' + fx(x.u, 2)).join(', '));
  const credit = turnedIds.map((id) => ({ id, up: upright[id].truePer[0], down: turned[id].storedTurned }));
  s.check('so an upside-down card\'s name line earns the matcher the same credit as an upright one\'s (within 0.1)',
    credit.every((x) => x.down >= x.up - 0.1),
    'against the stored name line: ' + credit.map((x) => fx(x.down) + ' vs ' + fx(x.up) + ' upright').join(', '));

  /* ---------- a second scan ------------------------------------------------ */
  s.section('a second scan replaces, never appends');
  // The last photo scanned above is Base Charizard, upside down. Confirm it the
  // way a reader does, then photograph a different card the right way up.
  const confirm = async () => {
    await openDetails(page);
    await page.click('#candidates .cand');
    await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 30000 });
    await page.waitForFunction(() => !document.getElementById('sec-history').hidden &&
      !!document.querySelector('#history-panel svg'), null, { timeout: 30000 }).catch(() => {});
  };
  const readReport = () => page.evaluate(() => ({
    half: LAST_RESULT.halfTurned,
    listed: LAST_RESULT.candidates.map((c) => ({ name: c.card.name, set: c.card.setName })),
    rows: [...document.querySelectorAll('#candidates .cand')].map((b) =>
      (b.querySelector('.nm') || {}).textContent + ' | ' + (b.querySelector('.mt') || {}).textContent),
    price: document.getElementById('price-as-card').textContent,
    charts: document.querySelectorAll('#history-panel svg').length,
    historyIntro: ((document.querySelector('#history-panel .note') || {}).textContent || '').slice(0, 90),
  }));
  await confirm();
  const first = await readReport();
  await page.evaluate(() => {
    window.__firstRaw = LAST_RESULT.rectifiedRaw;
    window.__cachedBands = CARDS.map((c) => (c._d ? c._d.bands : null));
  });
  await scan(page, await photo('swsh45-18'));
  await confirm();
  const second = await readReport();
  const after = await page.evaluate(() => {
    const R = LAST_RESULT;
    const mine = describeRectified(R.rectifiedRaw), before = describeRectified(window.__firstRaw);
    const scored = R.candidates.map((c) => ({ mine: Math.abs(__ct.rebuild(mine, c.card).score - c.score),
      before: Math.abs(__ct.rebuild(before, c.card).score - c.score) }));
    let cached = 0, reused = 0, three = 0;
    CARDS.forEach((c, i) => {
      if (!c._d) return;
      cached++;
      if (c._d.bands.length === REGION_BANDS.length) three++;
      if (window.__cachedBands[i] && c._d.bands === window.__cachedBands[i]) reused++;
    });
    const hadBefore = window.__cachedBands.filter(Boolean).length;
    window.__firstRaw = null;
    window.__cachedBands = null;
    return { scored, cached, reused, three, hadBefore };
  });
  record.flow = { first, second, after };
  // Row for row the second scan's own candidates, in its order, and nothing else.
  s.check('a second scan replaces the candidate list rather than appending to it',
    second.rows.length > 0 && second.rows.length === second.listed.length &&
      second.rows.every((row, i) => row.startsWith(second.listed[i].name + ' | ') && row.includes(second.listed[i].set)),
    first.rows.length + ' rows after the first scan, ' + second.rows.length + ' after the second: ' + second.rows.slice(0, 2).join('; '));
  s.check('and the new list was scored on bands cut from the new photograph, none carried over from the first',
    after.scored.every((x) => x.mine < 1e-9 && x.before > 1e-3),
    'rebuilt from the new photo: max |error| ' + Math.max(...after.scored.map((x) => x.mine)).toExponential(1) +
      '; from the first, off by at least ' + fx(Math.min(...after.scored.map((x) => x.before))));
  s.check('the stored bands decoded on first use are reused, not re-cut or appended to: three per card, the same arrays',
    after.cached > 0 && after.three === after.cached && after.reused === after.hadBefore,
    after.cached + ' cards decoded, ' + after.three + ' with three bands, ' + after.reused + '/' + after.hadBefore + ' the very same arrays');
  s.check('an upright card scanned straight after an upside-down one is not turned: the half-turn is not carried over',
    first.half === true && second.half === false,
    'Base Charizard upside down: halfTurned ' + first.half + ', then Cinderace V upright: ' + second.half);
  s.check('the price after the second scan names the second card, and only it',
    /Cinderace V/.test(second.price) && !/Charizard/.test(second.price), second.price);
  s.check('and its price history is redrawn for it, not stacked under the first card\'s chart',
    second.charts === 1 && /Cinderace V/.test(second.historyIntro) && !/Charizard/.test(second.historyIntro),
    second.charts + ' chart: ' + second.historyIntro.slice(0, 60));

  /* ---------- what the bottom strip says, quoted as stored ----------------- */
  s.section('the number off the bottom strip, quoted as stored');
  s.check('the price names the printing by its number exactly as catalogued — Base Charizard "#4/102", as the card prints it',
    first.price.includes('#4/102') && !/0+4\/102/.test(first.price), first.price);
  s.check('a modern number is quoted as catalogued too, not re-padded to look like the print ("#18/72"; the card says 018/072)',
    second.price.includes('#18/72') && !/018/.test(second.price), second.price);
  s.check('the candidate list quotes the same number the price line does',
    /· 4\/102 ·/.test(first.rows[0] || '') && /· 18\/72 ·/.test(second.rows[0] || ''),
    (first.rows[0] || 'none') + ' / ' + (second.rows[0] || 'none'));

  // A pile, through the pile button: Base Pikachu and the 1996 Japanese
  // Charizard, which prints a Pokedex number ("No. 006") and no collector number.
  const invented = (t) => /\/0\b|#\s|#$|undefined|null|NaN|threw/.test(t || '');
  if (japaneseSource) {
    await page.setInputFiles('#file-bulk', [await shoot(JAPANESE.id), await photo('base1-58')]);
    await page.waitForFunction(() => !document.getElementById('sec-bulk').hidden, null, { timeout: 180000 });
    const pile = await page.evaluate(() => [...document.querySelectorAll('#bulk-list li')].map((li) => ({
      name: (li.querySelector('.nm') || {}).textContent, mt: (li.querySelector('.mt') || {}).textContent })));
    record.quoting.pile = pile;
    const pika = pile.find((x) => x.name === 'Pikachu'), zard = pile.find((x) => x.name === 'Charizard');
    s.check('a pile scan quotes each card\'s number as stored, and invents none for the Japanese Charizard, which prints none',
      !!pika && /· 58\/102\b/.test(pika.mt) && !!zard && !invented(zard.mt) && !/\//.test(zard.mt),
      pile.map((x) => x.name + ' "' + x.mt + '"').join(', '));
  } else {
    s.skip('a pile scan quotes each card\'s number as stored, and invents none for the Japanese Charizard, which prints none',
      'its image could not be fetched: ' + japaneseMissing);
  }

  // The shapes the corpus actually holds, through the page's own renderers:
  // the 1996 Japanese Expansion Pack prints no number at all, and the Shrouded
  // Fable basic energies carry a number with no printed total.
  const q = await page.evaluate(() => {
    const pick = (f) => CARDS.find(f) || null;
    const none = pick((c) => !c.number && c.conditions && c.conditions.rows.length);
    const bare = pick((c) => c.number && !c.printedTotal && c.conditions && c.conditions.rows.length);
    const jp = pick((c) => c.language === 'Japanese' && c.number && c.printedTotal && c.conditions && c.conditions.rows.length);
    const en = pick((c) => c.id === 'base1-4');
    const quote = (c) => {
      if (!c) return null;
      const out = { id: c.id, number: c.number, total: c.printedTotal };
      try { out.list = candidateButton({ card: c, score: null }, () => {}, false).querySelector('.mt').textContent; }
      catch (e) { out.list = 'threw: ' + e.message; }
      try { renderPrices(c); out.price = document.getElementById('price-as-card').textContent; }
      catch (e) { out.price = 'threw: ' + e.message; }
      try {
        renderBulk([{ card: c, value: null, printingUnsure: false, alternative: null, file: 'pile.jpg', match: 0.9 }]);
        out.pile = document.querySelector('#bulk-list li .mt').textContent;
      } catch (e) { out.pile = 'threw: ' + e.message; }
      return out;
    };
    return { none: quote(none), bare: quote(bare), jp: quote(jp), en: quote(en) };
  });
  Object.assign(record.quoting, q);
  s.check('a card that prints no number (1996 Japanese Expansion Pack) is listed with no number segment — no "#", no "/0"',
    !!q.none && !invented(q.none.list) && !/\//.test(q.none.list), q.none && q.none.id + ': ' + q.none.list);
  s.check('and priced the same way', !!q.none && !invented(q.none.price) && !/#/.test(q.none.price), q.none && q.none.price);
  s.check('a number with no printed total is quoted alone, in the list and the price line — "1", never "1/0"',
    !!q.bare && !invented(q.bare.list) && !invented(q.bare.price) && q.bare.price.includes('#' + q.bare.number + '.'),
    q.bare && q.bare.id + ': ' + q.bare.list + ' | ' + q.bare.price);
  s.check('and the pile list quotes that number alone too — "1", not "1/0"',
    !!q.bare && !invented(q.bare.pile) && q.bare.pile.includes('· ' + q.bare.number),
    q.bare && q.bare.id + ': "' + q.bare.pile + '"');
  s.check('a Japanese printing is named as Japanese where it is listed and priced; an English one carries no tag',
    !!q.jp && /^JP · /.test(q.jp.list) && /\(Japanese\)/.test(q.jp.price) && !!q.en && !/\(English\)|JP/.test(q.en.price + q.en.list),
    q.jp && q.en && q.jp.list + ' | ' + q.jp.price + ' | ' + q.en.price);

  /* ---------- page health -------------------------------------------------- */
  s.section('page health');
  s.check('no request left the machine', app.net.blocked.length === 0, app.net.blocked.slice(0, 3).join(' '));
  s.check('no page errors', app.errors.length === 0, app.errors[0]);
  artefact('cardtext', record);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
