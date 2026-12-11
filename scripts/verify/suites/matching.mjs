/**
 * Matching: the real matchCard over known cards under seven degradations, and
 * whether the percentages it prints mean what the page says they mean.
 *
 * Two things are protected here, and they fail differently.
 *
 * IDENTIFICATION. Region weights, the written bands and the blend were chosen
 * by sweeps that scored a prototype inside a probe. This runs the shipped
 * matchCard, so it catches the gap between "the weights measured well" and
 * "the app does what the weights say": a band sliced from the wrong rows, a
 * renormalisation applied twice, a term wired to the wrong descriptor. The
 * comparison is live rather than against a number from another card set: the
 * same matcher is run a second time with the written bands switched off
 * (REGION_BANDS weights zeroed in the test page, then restored), which is
 * exactly the blend they were added to.
 *
 * CALIBRATION. The list prints "92% sure" and the page tells the reader that
 * when it says 90% or more it is right about 97 times in 100. A read the page
 * is that sure of is settled on by itself: selected, priced and charted with
 * no tap. MATCH_TEMPERATURE is fitted for that claim and MATCH_MAX_SHOWN caps
 * it. A wrong card priced under a real name is the most expensive thing this
 * page can do, so the claim is re-measured here rather than trusted.
 *
 * Method, unchanged from the suite this replaces: official card images with
 * known ids, degraded the way a hand-held photo degrades them (crop error,
 * tilt, gamma, colour cast, JPEG, blur, and a lamp in four different places),
 * fed to describeRectified + matchCard. Detection is not involved; that is the
 * scan suites' job. An undegraded query would be circular — the references
 * were baked from these very images — so every number is under degradation,
 * and every number FLATTERS the matcher: a real photo is never the reference.
 *
 * What "settled" and "shown" mean is renderSingle's rule, applied with the
 * page's own functions because renderSingle needs a whole scan: settled is
 * confidentPick and not foreignPrinting; a percentage is shown only at or
 * above CONFIDENT_MATCH and not for a foreign printing. The one input left out
 * is the official-image comparison, which can add a figure or a name to a read
 * below CONFIDENT_MATCH but never settles one. Because a matcher-level failure
 * is only a product failure if the page acts on it, reads the sweep gets wrong
 * are then re-run through the whole page: photographed on a surface, scanned
 * through the file input on an iPad, and the selection and summary read back.
 *
 * The card set. The 39 official images the old suite used were lost with its
 * scratch directory, so the set was re-drawn: the fixture cards the corpus
 * carries, plus every 34th non-catalogue id of the inline corpus sorted by id —
 * 40 cards over all 13 baked sets, WOTC to Prismatic Evolutions, trainers,
 * energy and reprints included. They are listed below rather than re-drawn at
 * run time, so a re-bake cannot quietly change what is measured. The three
 * fixtures the corpus does NOT carry (xy7, sm12 and swsh4 were never baked) are
 * used for what they are: cards from a set that is not here.
 *
 * "Right" means the same name, number, printed total and language. Base Set
 * (Shadowless) carries the same four as Base, and these test images ARE the
 * pokemontcg.io Base references, so the choice between those two cannot be
 * judged fairly here and either counts. A reprint in another set (Legendary
 * Collection, Evolutions) or a Japanese printing counts as wrong, because the
 * page prices it as a different card.
 *
 * Every reading is written to test-results/verify/matching.json.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artefact, cachePathFor, download, GENERATED_DIR, launch, openApp, scan, serve, suite } from '../lib.mjs';
import { cardImage, FIXTURE_CARDS, photo } from '../fixtures.mjs';

const s = suite('matching');

/** Every 34th non-'tcg-' id of the inline corpus (baked 11 August 2026), sorted by id. */
const EXTRA = [
  'base1-1', 'base1-38', 'base1-69', 'base2-1', 'base2-40', 'base3-13', 'base3-44', 'base5-19',
  'base5-5', 'base5-80', 'base6-26', 'base6-57', 'base6-88', 'cel25-6', 'neo1-26', 'neo1-57',
  'neo1-88', 'sm115-29', 'sm115-6', 'sv3pt5-117', 'sv3pt5-148', 'sv3pt5-179', 'sv3pt5-22', 'sv3pt5-53',
  'sv3pt5-84', 'sv8pt5-114', 'sv8pt5-145', 'sv8pt5-176', 'sv8pt5-44', 'sv8pt5-75', 'swsh12pt5-105', 'swsh12pt5-136',
  'swsh12pt5-22', 'swsh12pt5-53', 'swsh12pt5-84', 'swsh45-25', 'swsh45-56', 'xy12-11', 'xy12-39', 'xy12-7',
];

/**
 * What this suite measured on the card set above, against docs/index.html as
 * built on 4 December 2026 — 5,031 cards once the shards stopped re-adding
 * TCGplayer copies of inline cards:
 *
 *     right                  262/315    251/315 with the written bands off
 *     glare-wide              25/45      17/45  with the written bands off
 *     settled by itself      214 right, 18 wrong
 *     shown at 90% or more   214/232 right
 *     mean stated            94.4%, against 83.2% right
 *
 * A floor, not a target: a change that loses identifications or makes the
 * page more timid shows up as a number going down rather than as nothing.
 */
// settledRight was 214 when one temperature covered card and printing alike —
// and 18 of the reads it settled on were the wrong card or printing. Split by
// name, printing and language it settles on 89, none of them wrong; this is
// the floor that keeps it from growing timid from here.
const BASELINE = { n: 315, right: 262, settledRight: 89 };

/** The seven degradations the region weights were chosen on, verbatim. */
const VARIANTS = [
  { name: 'mild',       inset: 0.010, rot: 0.8,  gamma: 1.15, cast: [1.03, 1.0, 0.94], jpeg: 0.82, glare: null, blur: 0 },
  { name: 'warm',       inset: 0.022, rot: -1.6, gamma: 0.82, cast: [1.10, 0.99, 0.88], jpeg: 0.74, glare: null, blur: 0.6 },
  { name: 'glare-art',  inset: 0.015, rot: 1.2,  gamma: 1.05, cast: [0.98, 1.0, 1.05], jpeg: 0.80, glare: [0.68, 0.30, 0.42], blur: 0 },
  { name: 'glare-txt',  inset: 0.015, rot: -1.0, gamma: 1.05, cast: [1.02, 1.0, 0.97], jpeg: 0.80, glare: [0.42, 0.74, 0.42], blur: 0 },
  { name: 'glare-low',  inset: 0.020, rot: 0.6,  gamma: 0.95, cast: [1.0, 1.0, 1.0],   jpeg: 0.78, glare: [0.55, 0.93, 0.36], blur: 0 },
  { name: 'glare-wide', inset: 0.012, rot: -0.4, gamma: 1.10, cast: [1.01, 1.0, 0.99], jpeg: 0.80, glare: [0.50, 0.50, 0.72], blur: 0 },
  { name: 'rough',      inset: 0.034, rot: -2.4, gamma: 1.30, cast: [0.94, 0.98, 1.08], jpeg: 0.66, glare: null, blur: 1.1 },
];

/** The single temperature the page shipped before probabilities were split by
 *  name and printing, kept as the counterfactual. */
const ECE_OPTIMAL_T = 0.0016;
const SHIPPED_T = 0.0035;
/** What ships now (guarded below). */
const NAME_T = 0.01, PRINT_T = 0.04 / Math.log(9), LANG_T = 0.066 / Math.log(9);

const refUrl = (id) => {
  const cut = id.lastIndexOf('-');
  return 'https://images.pokemontcg.io/' + id.slice(0, cut) + '/' + id.slice(cut + 1) + '_hires.png';
};

/**
 * Installed in the test page: one degradation of a clean card scan, as the
 * canvas a rectified photo would be. Crop error first (the frame is never on
 * the card's edge: here it sits `inset` tight and `rot` degrees off), then a
 * lamp, gamma and cast, JPEG and blur.
 */
function installDegrade(page) {
  return page.evaluate(() => {
    window.__degrade = async (im, v) => {
      const W = 1500, H = Math.round(1500 / CARD_ASPECT);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true });
      const inset = v.inset * W;
      x.save(); x.translate(W / 2, H / 2); x.rotate((v.rot * Math.PI) / 180); x.translate(-W / 2, -H / 2);
      x.drawImage(im, -inset, -inset * (H / W), W + 2 * inset, H + 2 * inset * (H / W)); x.restore();
      if (v.glare) {
        const [gx, gy, gr] = v.glare;
        const g = x.createRadialGradient(W * gx, H * gy, 0, W * gx, H * gy, W * gr);
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
      // Gamma and cast through a table: the same expression per byte value as
      // the original per-pixel loop, so the same pixels, without 9M pow calls.
      const lut = v.cast.map((k) => Float64Array.from({ length: 256 }, (_, i) => Math.min(255, 255 * Math.pow(i / 255, v.gamma) * k)));
      const d = x.getImageData(0, 0, W, H), p = d.data;
      for (let i = 0; i < p.length; i += 4) { p[i] = lut[0][p[i]]; p[i + 1] = lut[1][p[i + 1]]; p[i + 2] = lut[2][p[i + 2]]; }
      x.putImageData(d, 0, 0);
      if (v.jpeg) {
        const u = c.toDataURL('image/jpeg', v.jpeg); const j = new Image();
        await new Promise((a) => { j.onload = a; j.src = u; }); x.drawImage(j, 0, 0);
      }
      if (v.blur) { x.filter = 'blur(' + v.blur + 'px)'; x.drawImage(c, 0, 0); x.filter = 'none'; }
      return c;
    };
  });
}

/** One card under every degradation, scored and judged by the page's own functions. */
function sweep(page, url, truthId) {
  return page.evaluate(async ({ url, truthId, variants, temps }) => {
    const im = await __verify.image(url);
    const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = (c) => norm(c.name) + '|' + norm(c.number) + '|' + norm(c.printedTotal) + '|' + norm(c.language || 'English');
    const brief = (e) => ({ id: e.card.id, name: e.card.name, set: e.card.setName, num: e.card.number + '/' + e.card.printedTotal,
      lang: e.card.language || 'English', score: +e.score.toFixed(5), p: e.probability });
    const truth = CARDS.find((c) => c.id === truthId) || null;
    const weights = REGION_BANDS.map((b) => b.weight);
    const readings = [];
    for (const v of variants) {
      const c = await __degrade(im, v);
      const desc = describeRectified(c.getContext('2d').getImageData(0, 0, c.width, c.height));
      // Every card in the field, with the probability the page computes for
      // it. identify() asks for five; the five are the first five of this,
      // because a probability does not depend on how many are listed.
      const all = matchCard(desc, CARDS.length);
      const five = all.slice(0, 5);
      // The product's own five-card call, once per card, to hold the
      // "a further N%" remainder to the share the unlisted cards really hold.
      let product = null;
      if (v === variants[0]) {
        const m = matchCard(desc, 5);
        product = { other: m.otherProbability, same: m.every((e, i) => e.card.id === five[i].card.id && e.probability === five[i].probability) };
      }
      // The same matcher with the written bands switched off.
      let off;
      try { for (const b of REGION_BANDS) b.weight = 0; off = matchCard(desc, 2); }
      finally { REGION_BANDS.forEach((b, i) => { b.weight = weights[i]; }); }

      const top = five[0], topKey = key(top.card);
      let sumAll = 0, unlisted = 0, pKey = 0;
      all.forEach((e, i) => { sumAll += e.probability; if (i >= 5) unlisted += e.probability; if (key(e.card) === topKey) pKey += e.probability; });
      const rival = all.find((e) => key(e.card) !== topKey);
      const pAt = (T) => { let z = 0; for (const e of all) z += Math.exp((e.score - all[0].score) / T); return 1 / z; };
      const foreign = !!foreignPrinting(top);
      // Recorded, not acted on: the page does not gate on glare (see namePick).
      const quality = assessQuality(c.getContext('2d').getImageData(0, 0, c.width, c.height), 0.6);
      const showSure = top.score >= CONFIDENT_MATCH && !foreign;
      const shownText = (e) => { const b = candidateButton(e, () => {}, showSure).querySelector('.score b'); return b ? b.textContent : null; };
      readings.push({
        v: v.name,
        top: five.slice(0, 3).map(brief),
        right: !!truth && topKey === key(truth),
        // The share on every printing "right" counts as the same card (Base
        // and Shadowless share name, number and total): what the hit rate is
        // compared against, so the two measure the same thing.
        pKey,
        nameRight: !!truth && norm(top.card.name) === norm(truth.name),
        sumAll, unlisted, product,
        leadAny: five[0].score - five[1].score,
        leadRival: rival ? top.score - rival.score : 1, rival: rival ? brief(rival) : null,
        pT: Object.fromEntries(temps.map((T) => [T, pAt(T)])),
        foreign, showSure, shown: five.map(shownText),
        settled: confidentPick(five) && !foreign &&
          (top.nameProbability == null || top.nameProbability >= CONFIDENT_PROBABILITY),
        named: namePick(five) && !foreign, glare: quality.hasGlare,
        off: { right: !!truth && key(off[0].card) === key(truth), id: off[0].card.id },
        floor: all.floor,
      });
    }
    return { truth: truth ? { id: truth.id, name: truth.name } : null, readings };
  }, { url, truthId, variants: VARIANTS, temps: [ECE_OPTIMAL_T, SHIPPED_T] });
}

/**
 * Reads the sweep got wrong, re-run through the whole page: the degraded card
 * is photographed on a surface exactly as the sweep scored it — its content
 * 1.2-3.4% tight and tilted inside the outline the page will find — and
 * scanned through the file input. A frame that far off is what detection and a
 * hand-placed frame both produce on a real photo.
 *   SETTLED_WRONG  reads the sweep settled on as another card or printing
 *   NAMED_WRONG    reads under a lamp across the card that it named as another Pokemon
 */
const SETTLED_WRONG = [['base6-57', 'warm'], ['base6-88', 'rough'], ['swsh12pt5-105', 'glare-txt'], ['neo1-88', 'glare-wide']];
const NAMED_WRONG = [['base2-1', 'glare-wide'], ['base5-5', 'glare-wide']];

/** The sweep's degraded card as a PNG under test-fixtures/generated, made once. */
async function degradedCard(page, url, id, v) {
  const file = join(GENERATED_DIR, 'matching-' + id + '-' + v.name + '-v1.png');
  if (existsSync(file)) return file;
  const data = await page.evaluate(async ({ url, v }) => (await __degrade(await __verify.image(url), v)).toDataURL('image/png'), { url, v });
  mkdirSync(GENERATED_DIR, { recursive: true });
  writeFileSync(file, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
  return file;
}

/** A real scan, and which card the page selected and priced by itself, if any. */
async function scanned(page, file, truthId) {
  const r = await scan(page, file);
  if (r.outcome !== 'report') return { outcome: r.outcome, error: r.error };
  return page.evaluate((truthId) => {
    const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const key = (c) => norm(c.name) + '|' + norm(c.number) + '|' + norm(c.printedTotal) + '|' + norm(c.language || 'English');
    const truth = CARDS.find((c) => c.id === truthId);
    const said = (e) => e.card.name + ' (' + (e.card.language === 'Japanese' ? 'JP ' : '') + e.card.setName + ' ' +
      e.card.number + '/' + e.card.printedTotal + ') ' + Math.round(100 * Math.min(MATCH_MAX_SHOWN, e.probability || 0)) + '%';
    const R = LAST_RESULT, top = R.candidates[0];
    const i = [...document.querySelectorAll('#candidates .cand')].findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    const picked = i >= 0 ? R.candidates[i] : null;
    // Whom the summary names: renderSummary's rule, read back against its text.
    const refOk = (R.report.signals || []).some((g) => g.id === 'reference' && g.status === 'ok');
    const named = !R.foreign && (namePick(R.candidates) || refOk) ? top.card : null;
    const summary = document.getElementById('sum-worth').textContent.replace(/\s+/g, ' ').trim();
    return {
      outcome: 'report', top: said(top),
      picked: picked ? said(picked) : null, pickedWrong: !!picked && key(picked.card) !== key(truth),
      priceOpen: !document.getElementById('sec-price').hidden,
      named: named ? named.name : null, namedWrong: !!named && norm(named.name) !== norm(truth.name),
      summaryNames: !named || summary.includes(named.name), summary: summary.slice(0, 120),
    };
  }, truthId);
}

/** What the list prints for a share, mirroring candidateButton (checked against it below). */
const display = (p, cap) => { const v = Math.min(cap, p) * 100; return v < 1 ? 0 : Math.floor(v); };
const shownPct = (t) => (t == null ? null : t === '<1%' ? 0 : parseInt(t, 10));
const frac = (a, b) => a + '/' + b + (b ? ' = ' + Math.round(100 * a / b) + '%' : '');
const tag = (x) => x.card + '/' + x.v + ' → ' + x.top[0].id + ' ' + x.top[0].name + ' (' + x.top[0].set + ' ' + x.top[0].num +
  (x.top[0].lang !== 'English' ? ', ' + x.top[0].lang : '') + ') ' + (x.shown[0] ?? 'no %');

/* ---------------------------------------------------------------------- */

const cases = FIXTURE_CARDS.map((id) => ({ id, path: cardImage(id) }));
const missing = [];
for (const id of EXTRA) {
  // Fetched once into test-fixtures/cache and read from there after that, so
  // only the first run on a machine needs the image CDN.
  const url = refUrl(id), file = cachePathFor(url);
  if (existsSync(file)) { cases.push({ id, path: file }); continue; }
  try { cases.push({ id, path: await download(url, file) }); }
  catch (err) { missing.push(id); console.log('  could not fetch ' + id + ' (' + url + '): ' + err.message.split('\n')[0]); }
}

const server = await serve();
const browser = await launch();
try {
  const app = await openApp(browser, server, { shards: true });
  const { page } = app;
  await installDegrade(page);
  const env = await page.evaluate((ids) => ({
    cards: CARDS.length, T: MATCH_TEMPERATURE, TP: PRINTING_TEMPERATURE, TL: LANGUAGE_TEMPERATURE,
    claim: 100 * MATCH_CALIBRATION.rightAt90 / MATCH_CALIBRATION.shownAt90, calibration: MATCH_CALIBRATION,
    cap: MATCH_MAX_SHOWN, bar: CONFIDENT_PROBABILITY,
    gate: CONFIDENT_MATCH, margin: CONFIDENT_MARGIN,
    present: ids.filter((i) => CARDS.some((c) => c.id === i)),
  }), cases.map((c) => c.id));

  const t0 = Date.now();
  const present = [], absent = [];
  for (const c of cases) {
    const r = await sweep(page, server.fixtureUrl(c.path), c.id);
    (env.present.includes(c.id) ? present : absent).push({ id: c.id, ...r });
  }
  const R = present.flatMap((c) => c.readings.map((x) => ({ card: c.id, ...x })));
  const A = absent.flatMap((c) => c.readings.map((x) => ({ card: c.id, ...x })));
  const n = R.length;
  console.log('\n' + present.length + ' cards in the build x ' + VARIANTS.length + ' degradations = ' + n + ' readings against ' +
    env.cards + ' cards, plus ' + A.length + ' readings of ' + absent.map((c) => c.id).join(', ') + ', which it does not carry' +
    '  (' + ((Date.now() - t0) / 1000).toFixed(0) + 's)' + (missing.length ? '\n  NOT FETCHED, so not measured: ' + missing.join(', ') : ''));

  const right = R.filter((x) => x.right);
  const wrong = R.filter((x) => !x.right);
  const offRight = R.filter((x) => x.off.right).length;
  const perVariant = VARIANTS.map((v) => {
    const xs = R.filter((x) => x.v === v.name);
    return { v: v.name, n: xs.length, ok: xs.filter((x) => x.right).length, off: xs.filter((x) => x.off.right).length };
  });
  for (const p of perVariant) {
    console.log('        ' + p.v.padEnd(12) + String(p.ok).padStart(3) + '/' + p.n + '   bands off ' + String(p.off).padStart(3) + '/' + p.n);
  }

  /* ---------- identification ---------------------------------------------- */
  s.section('identification — ' + present.length + ' cards x ' + VARIANTS.length + ' degradations');
  s.check('the written bands pay their way: more cards found than with them switched off',
    right.length > offRight, right.length + '/' + n + ' vs ' + offRight + '/' + n + ' with REGION_BANDS weights at 0');
  const rate = right.length / n, baseRate = BASELINE.right / BASELINE.n;
  s.check('and it holds the recorded baseline on this card set (within one point)',
    rate >= baseRate - 0.01, frac(right.length, n) + '  recorded ' + frac(BASELINE.right, BASELINE.n));
  const gains = perVariant.map((p) => ({ v: p.v, gain: p.ok - p.off }));
  const wide = gains.find((g) => g.v === 'glare-wide');
  s.check('the worst degradation, a lamp across the whole card, is the one the bands improve most',
    gains.every((g) => g.gain <= wide.gain), gains.map((g) => g.v + ' ' + (g.gain >= 0 ? '+' : '') + g.gain).join(' '));
  const tops = R.map((x) => x.top[0].score);
  const floors = R.map((x) => x.floor);
  s.check('scores still occupy the 0-1 similarity scale the UI was calibrated on',
    Math.min(...tops) > 0.3 && Math.max(...tops) <= 1 && Math.max(...tops) > 0.8,
    'top scores ' + Math.min(...tops).toFixed(3) + '-' + Math.max(...tops).toFixed(3) + ', field floor ' + Math.min(...floors).toFixed(3));
  const meanLead = right.reduce((a, x) => a + x.leadRival, 0) / (right.length || 1);
  s.check('on a typical hit the lead over the nearest DIFFERENT card clears CONFIDENT_MARGIN',
    meanLead > env.margin, 'mean ' + meanLead.toFixed(4) + ' vs ' + env.margin + ' (to the runner-up, twins included: ' +
    (right.reduce((a, x) => a + x.leadAny, 0) / (right.length || 1)).toFixed(4) + ')');

  /* ---------- what the percentages claim ----------------------------------- */
  s.section('what the percentages claim');
  const worstSum = Math.max(...R.map((x) => Math.abs(x.sumAll - 1)));
  const prod = R.filter((x) => x.product);
  const worstRest = Math.max(...prod.map((x) => Math.abs(x.product.other - x.unlisted)));
  s.check('every reading\'s shares, over all ' + env.cards + ' cards, sum to 100%, and "a further N%" is what the unlisted cards hold',
    worstSum < 1e-9 && worstRest < 1e-9 && prod.length > 0 && prod.every((x) => x.product.same),
    'worst total off by ' + worstSum.toExponential(1) + '; remainder off by ' + worstRest.toExponential(1) + ' over ' + prod.length + ' five-card calls');
  // Five points: the readings come seven to a card, so the honest standard
  // error is the card-clustered one, about 3.5 points here.
  const meanStated = R.reduce((a, x) => a + Math.min(env.cap, x.pKey), 0) / n;
  // Asymmetric on purpose: stating MORE than the hit rate is the failure that
  // prices a wrong card; a few points under it is the cost of not doing that.
  s.check('the stated confidence never runs over the real hit rate (by 2 points), nor far under it (8)',
    meanStated <= rate + 0.02 && meanStated >= rate - 0.08,
    'mean stated ' + (100 * meanStated).toFixed(1) + '% vs actual ' + (100 * rate).toFixed(1) + '%');
  const claims = R.filter((x) => shownPct(x.shown[0]) >= 90);
  const claimsWrong = claims.filter((x) => !x.right);
  s.check('when it shows 90% or more it is right as often as the page says (within 2 points), and at least 93%',
    claims.length > 0 && (claims.length - claimsWrong.length) / claims.length >= 0.93 &&
      Math.abs(100 * (claims.length - claimsWrong.length) / claims.length - env.claim) <= 2 &&
      Math.abs(claims.length - env.calibration.shownAt90) <= Math.max(3, 0.05 * claims.length),
    'page says ' + env.calibration.rightAt90 + ' of ' + env.calibration.shownAt90 + '; ' +
    frac(claims.length - claimsWrong.length, claims.length) + (claimsWrong.length ? '; wrong: ' + claimsWrong.slice(0, 4).map(tag).join('; ') : ''));
  const warned = wrong.filter((x) => !(shownPct(x.shown[0]) >= 90));
  s.check('and it warns on most of the reads it gets wrong (no figure, or under 90%)',
    warned.length > wrong.length / 2, frac(warned.length, wrong.length) + ' wrong reads');
  const shownAll = [...R, ...A].flatMap((x) => x.shown).filter((t) => t != null).map(shownPct);
  s.check('it never prints certainty: nothing above MATCH_MAX_SHOWN',
    shownAll.length > 0 && Math.max(...shownAll) <= Math.round(env.cap * 100),
    'highest printed ' + Math.max(...shownAll) + '% of ' + shownAll.length + ' printed; highest raw ' +
    (100 * Math.max(...R.map((x) => x.top[0].p))).toFixed(4) + '%');
  const settledWrong = R.filter((x) => x.settled && !x.right);
  s.check('it never settles on a wrong card by itself (selected and priced with no tap)',
    settledWrong.length === 0, settledWrong.length + ' of ' + R.filter((x) => x.settled).length + ' settled reads' +
    (settledWrong.length ? ': ' + settledWrong.slice(0, 4).map(tag).join('; ') : ''));
  const settledRight = R.filter((x) => x.settled && x.right).length;
  s.check('and it is not made timid: it still settles by itself on the recorded share (within one point)',
    settledRight / n >= BASELINE.settledRight / BASELINE.n - 0.01, frac(settledRight, n) + '  recorded ' + frac(BASELINE.settledRight, BASELINE.n));
  const namedWrong = R.filter((x) => x.named && !x.nameRight);
  s.check('whenever the summary names a card, it is the right Pokemon',
    namedWrong.length === 0, namedWrong.length + ' of ' + R.filter((x) => x.named).length + ' named' +
    (namedWrong.length ? ': ' + namedWrong.slice(0, 4).map(tag).join('; ') : ''));

  // The boundary between the printed number and the bar. The page holds them
  // to one source of truth on purpose (CONFIDENT_PROBABILITY); a share that
  // rounds UP to the bar must clear it, or the list says 90% while the summary
  // and the panel say "below that bar".
  const edge = await page.evaluate(() => {
    const c = CARDS.find((k) => !/^tcg-/.test(k.id));
    const e = [{ card: c, score: 0.95, probability: CONFIDENT_PROBABILITY - 0.003, full: 0.95, art: 0.95 },
      { card: CARDS[1], score: 0.90, probability: 0.002, full: 0.9, art: 0.9 }];
    return { shown: candidateButton(e[0], () => {}, true).querySelector('.score b').textContent, settles: confidentPick(e) };
  });
  s.check('a share printed as 90% is not also treated as below the 90% bar',
    !(shownPct(edge.shown) >= Math.round(env.bar * 100)) || edge.settles,
    'probability ' + (env.bar - 0.003).toFixed(3) + ' prints "' + edge.shown + '", confidentPick ' + edge.settles);

  /* ---------- the temperature -------------------------------------------- */
  s.section('the temperature');
  s.check('guard: the calibrated temperatures — between cards, printings and languages',
    env.T === NAME_T && Math.abs(env.TP - PRINT_T) < 1e-12 && Math.abs(env.TL - LANG_T) < 1e-12,
    'MATCH ' + env.T + ', PRINTING ' + env.TP.toFixed(5) + ', LANGUAGE ' + env.TL.toFixed(5));
  const replicaOk = R.every((x) => !x.showSure || display(x.top[0].p, env.cap) === shownPct(x.shown[0]));
  const warnedNow = wrong.filter((x) => !x.showSure || display(x.top[0].p, env.cap) < 90).length;
  const warnedAt = (T) => wrong.filter((x) => !x.showSure || display(x.pT[T], env.cap) < 90).length;
  s.check('the single temperature it replaced would warn on fewer of the wrong reads — why it was split',
    replicaOk && warnedAt(SHIPPED_T) < warnedNow,
    'warned ' + warnedNow + ' now vs ' + warnedAt(SHIPPED_T) + ' at a single ' + SHIPPED_T + ' (and ' + warnedAt(ECE_OPTIMAL_T) +
    ' at ' + ECE_OPTIMAL_T + ') of ' + wrong.length + ' wrong' + (replicaOk ? '' : '; DISPLAY REPLICA DISAGREES WITH candidateButton'));

  /* ---------- cards the build does not carry ------------------------------ */
  s.section('cards from sets never baked in');
  const absentTop = A.length ? Math.max(...A.map((x) => x.top[0].score)) : null;
  s.check('a card from a set never baked in never reaches CONFIDENT_MATCH, so it gets no name, no figure and no price',
    A.length > 0 && absentTop < env.gate && A.every((x) => !x.settled && !x.named && x.shown.every((t) => t == null)),
    A.length + ' readings, highest ' + (absentTop ?? 0).toFixed(3) + ' vs gate ' + env.gate);
  // Under ordinary light only. Beneath a lamp a found card can fall below the
  // gate too, and the page then withholds the figure — the cautious answer,
  // and the one it intends. What must not happen is a clean photo of a card it
  // carries being told the card may not be here.
  const plain = right.filter((x) => x.v === 'mild' || x.v === 'warm');
  const cleared = plain.filter((x) => x.top[0].score >= env.gate).length;
  s.check('while under ordinary light a card the build carries, once found, always clears it',
    plain.length > 0 && cleared === plain.length, frac(cleared, plain.length) + ' mild/warm right reads at or above ' + env.gate +
    ', lowest ' + Math.min(...plain.map((x) => x.top[0].score)).toFixed(3) + ' (all degradations: lowest ' +
    Math.min(...right.map((x) => x.top[0].score)).toFixed(3) + ')');

  /* ---------- end to end: the same reads through a real scan ---------------- */
  const sourcesOf = async (list) => {
    const out = [];
    for (const [id, vn] of list) {
      const c = cases.find((k) => k.id === id);
      out.push(c ? { id, vn, file: await degradedCard(page, server.fixtureUrl(c.path), id, VARIANTS.find((v) => v.name === vn)) }
        : { id, vn, file: null });
    }
    return out;
  };
  const settledSources = await sourcesOf(SETTLED_WRONG);
  const namedSources = await sourcesOf(NAMED_WRONG);
  const sweepErrors = [...app.errors];
  await app.close();

  s.section('end to end — real scans through the file input, on an iPad');
  const ipad = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const lc = cases.find((k) => k.id === 'base6-57');
  if (lc) {
    const r = await scanned(ipad.page, await photo('base6-57', { source: lc.path }), 'base6-57');
    s.check('framed accurately, a Legendary Collection reprint is never priced as another printing by itself',
      r.outcome === 'report' && !r.pickedWrong,
      r.outcome !== 'report' ? r.outcome + ': ' + r.error : 'top ' + r.top + '; selected by itself: ' + (r.picked || 'nothing'));
  } else s.skip('framed accurately, a Legendary Collection reprint is never priced as another printing by itself', 'base6-57 not fetched');
  const scanAll = async (list) => {
    const out = [];
    for (const src of list) {
      out.push(src.file ? { ...src, ...(await scanned(ipad.page, await photo(src.id, { source: src.file }), src.id)) }
        : { ...src, outcome: 'not fetched' });
    }
    return out;
  };
  const offs = await scanAll(settledSources);
  s.check('with the frame 1-3% off, a real scan never selects and prices the wrong card by itself',
    offs.every((r) => r.outcome === 'report' && !r.pickedWrong),
    offs.map((r) => r.id + '/' + r.vn + ': ' + (r.outcome !== 'report' ? r.outcome : r.picked
      ? 'selected ' + r.picked + (r.priceOpen ? ', priced' : '') : 'nothing selected, top ' + r.top)).join('; '));
  const lamps = await scanAll(namedSources);
  s.check('nor, under a lamp across the card, does the summary name a different Pokemon',
    lamps.every((r) => r.outcome === 'report' && !r.namedWrong && r.summaryNames),
    lamps.map((r) => r.id + '/' + r.vn + ': ' + (r.outcome !== 'report' ? r.outcome
      : (r.named ? 'names ' + r.named : 'names nothing') + (r.summaryNames ? '' : ' (NOT in the summary text)') +
        ' — "' + r.summary.slice(0, 60) + '…"')).join('; '));

  s.section('page health');
  s.check('no page errors', sweepErrors.length + ipad.errors.length === 0, sweepErrors[0] || ipad.errors[0]);

  const file = artefact('matching', {
    env, missing, perVariant, cards: present.map((c) => c.id), absent: absent.map((c) => c.id),
    readings: R, absentReadings: A, endToEnd: [...offs, ...lamps],
  });
  console.log('\n  every reading: ' + file);
  console.log('  measured: right ' + right.length + '/' + n + ', bands off ' + offRight + ', settled right ' + settledRight +
    ', settled wrong ' + settledWrong.length + ', shown >=90% ' + claims.length + ' (' + claimsWrong.length + ' wrong), wrong ' +
    wrong.length + ' (' + warned.length + ' warned), named wrong ' + namedWrong.length);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
