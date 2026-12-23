/**
 * Which way up the report shows the card.
 *
 * People photograph cards upside down — held by the foot, laid on the desk the
 * wrong way round — and on their side, which the edge detector turns upright
 * without being able to tell which of the two sideways orientations it saw.
 * Both land one half-turn from correct and the report has to undo it: the
 * flattened card is what the reader checks the crop against, and everything
 * compared region by region afterwards disagrees with a half-turned card.
 *
 * identify() settles it in order. If the match separates the upright and the
 * half-turned readings by CONFIDENT_MATCH_MARGIN, the better one wins. Below
 * that the card's own layout is asked — artwork above, attack text below — and
 * if that cannot tell either, the card stays as photographed.
 *
 * That margin is the whole of the matter for a card the build does not carry.
 * It matches some stranger about as well one way up as the other, and letting
 * the better of two such readings decide is a coin toss: that is where the
 * upside-down reports used to come from. So the margin is held to both of the
 * things it is for: every card the build carries clears it, and no stranger
 * clears it the wrong way up.
 *
 * Method: official images with a known orientation, given a tone curve, a
 * colour cast and JPEG at the flattened size, fed to the shipped identify()
 * both ways up. The eight fixtures and every 68th card of the page's own
 * corpus, 56 readings. The whole English catalogue is in the build now, so the
 * card it does not know has to be made: the same card is read again with it
 * and every card of its name set aside.
 *
 * Full-art cards are measured on their own, from a systematic draw. The layout
 * rule's premise — artwork above, text below — is exactly what a full-art card
 * does not have, and a bar met over ordinary cards says nothing about them.
 *
 * Then end to end: real photographs through the file input on an iPad, and the
 * card the report actually draws compared with its official image both ways up
 * — online, where the official-image comparison may overrule identify(), and
 * with that image out of reach, where identify() decides alone.
 */
import { existsSync } from 'node:fs';
import { artefact, cachePathFor, download, launch, openApp, openDetails, scan, serve, setAside, suite } from '../lib.mjs';
import { cardImage, FIXTURE_CARDS, photo } from '../fixtures.mjs';

const s = suite('orientation');

/** Every 68th non-'tcg-' id of the inline corpus, sorted by id (bake of 2026-12). */
const EXTRA = [
  'base1-1', 'base1-69', 'base2-40', 'base3-44', 'base5-5', 'base6-26', 'base6-88', 'neo1-26', 'neo1-88', 'sm115-6',
  'sv3pt5-148', 'sv3pt5-22', 'sv3pt5-84', 'sv8pt5-145', 'sv8pt5-44', 'swsh12pt5-105', 'swsh12pt5-22', 'swsh12pt5-84', 'swsh45-56', 'xy12-39',
];

/**
 * Every 8th card, sorted by id, of the corpus's full-art rarities: Illustration
 * Rare, Special Illustration Rare, Ultra Rare, Rare Ultra, Hyper Rare and Rare
 * Rainbow — 128 cards in the bake of 2026-12. ("Rare Secret" is left out: in
 * these sets it is mostly ordinary layouts, Dark Raichu and the Evolutions
 * secrets.) Listed rather than drawn at run time, so a re-bake cannot quietly
 * change what is measured.
 */
const FULL_ART = [
  'cel25-24', 'sv3pt5-169', 'sv3pt5-177', 'sv3pt5-185', 'sv3pt5-193', 'sv3pt5-201', 'sv8pt5-133', 'sv8pt5-141',
  'sv8pt5-149', 'sv8pt5-157', 'sv8pt5-165', 'sv8pt5-173', 'swsh12pt5-147', 'swsh12pt5-155', 'swsh45-67', 'xy12-101',
];

/** The ordinary cards also read as strangers: the fixtures, and every other one of the rest. */
const STRANGERS = [...FIXTURE_CARDS, ...EXTRA.filter((_, i) => i % 2 === 0)];

/** Two cards the page itself does not carry, taken out of the catalogue for the scans at the end. */
const UNKNOWN = ['xy7-54', 'sm12-241'];

/** The bar the layout rule was held to before: right at least nine times in ten when it speaks. */
const LAYOUT_BAR = 0.9;

const refUrl = (id) => {
  const cut = id.lastIndexOf('-');
  return 'https://images.pokemontcg.io/' + id.slice(0, cut) + '/' + id.slice(cut + 1) + '_hires.png';
};

/** A card's official image on disk: the fixture if it is one, else the shared cache, fetched once. */
async function officialImage(id) {
  if (FIXTURE_CARDS.includes(id)) return cardImage(id);
  const url = refUrl(id);
  const file = cachePathFor(url);
  return existsSync(file) ? file : download(url, file);
}

/**
 * One card read by the shipped identify(), as shot and/or half-turned.
 *
 * The two things it decides from — how far apart the upright and half-turned
 * readings score, and what the card's layout says — are recorded from the very
 * calls identify() makes, not recomputed beside it, so what is measured is what
 * it acted on. Should it ever stop asking for either, they are asked for here
 * directly rather than reported as nothing.
 *
 * `without` reads the card as if the corpus did not carry it: it and every
 * card of the same name are set aside for the reading and put back after.
 */
function read(page, url, { turns = [false, true], without = null } = {}) {
  return page.evaluate(async ({ url, turns, without }) => {
    const W = RECTIFIED_WIDTH, H = RECTIFIED_HEIGHT;
    const im = await __verify.image(url);
    const photograph = async (turned) => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true });
      if (turned) { x.translate(W, H); x.rotate(Math.PI); }
      x.drawImage(im, 0, 0, W, H);
      // Reset before anything is drawn back. Left rotated, the JPEG pass below
      // turns the half-turned card a SECOND time, both arms hold the same
      // picture, and every result reads 50% whatever the code under test does.
      // That happened to the suite this replaces.
      x.setTransform(1, 0, 0, 1, 0, 0);
      const d = x.getImageData(0, 0, W, H), p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        p[i] = Math.min(255, 255 * Math.pow(p[i] / 255, 1.12) * 1.02);
        p[i + 1] = Math.min(255, 255 * Math.pow(p[i + 1] / 255, 1.12));
        p[i + 2] = Math.min(255, 255 * Math.pow(p[i + 2] / 255, 1.12) * 0.96);
      }
      x.putImageData(d, 0, 0);
      x.drawImage(await __verify.image(c.toDataURL('image/jpeg', 0.8)), 0, 0);
      return x.getImageData(0, 0, W, H);
    };
    const out = [];
    const all = CARDS.slice();
    const nameOf = (c) => String(c.name || '').toLowerCase();
    const hidden = without ? nameOf(all.find((c) => c.id === without) || {}) : null;
    if (without && !hidden) throw new Error(without + ' is not in the corpus, so it cannot be set aside');
    try {
      if (hidden) { CARDS.length = 0; for (const c of all) if (nameOf(c) !== hidden) CARDS.push(c); }
      for (const turned of turns) {
        const rect = await photograph(turned);
        const real = { describeRectified, matchCard, uprightByLayout };
        const side = new WeakMap();
        const seen = {};
        window.describeRectified = (img) => {
          const desc = real.describeRectified(img);
          side.set(desc, img === rect ? 'asShot' : 'halfTurn');
          return desc;
        };
        window.matchCard = (desc, limit) => {
          const res = real.matchCard(desc, limit);
          if (side.has(desc) && res.length) seen[side.get(desc)] = res[0];
          return res;
        };
        window.uprightByLayout = (img) => {
          const res = real.uprightByLayout(img);
          if (img === rect) seen.layout = res;
          return res;
        };
        let id;
        try { id = identify(rect, 5); } finally { Object.assign(window, real); }
        const asShot = seen.asShot || real.matchCard(real.describeRectified(rect), 1)[0];
        const halfTurn = seen.halfTurn || real.matchCard(real.describeRectified(rotate180(rect)), 1)[0];
        out.push({
          turned,
          margin: halfTurn.score - asShot.score,
          layout: 'layout' in seen ? seen.layout : real.uprightByLayout(rect),
          halfTurned: id.halfTurned,
          named: id.candidates[0] ? id.candidates[0].card.id : null,
          observed: !!(seen.asShot && seen.halfTurn && 'layout' in seen),
          setAside: all.length - CARDS.length,
        });
      }
    } finally {
      if (hidden) { CARDS.length = 0; for (const c of all) CARDS.push(c); }
    }
    return out;
  }, { url, turns, without });
}

const tag = (r) => r.id + (r.turned ? ' half-turned' : ' upright');
const said = (layout) => (layout === null ? 'no opinion' : layout ? 'says upright' : 'says half-turned');
const why = (r) => tag(r) + ' (margin ' + Math.abs(r.margin).toFixed(3) + ', layout ' + said(r.layout) + ')';

/** How often the layout rule is right when it gives an answer at all. */
function layoutRecord(readings) {
  const spoke = readings.filter((r) => r.layout !== null);
  const wrong = spoke.filter((r) => r.layout === r.turned);
  return { spoke: spoke.length, right: spoke.length - wrong.length, wrong,
    detail: (spoke.length - wrong.length) + '/' + spoke.length + ' right' +
      (wrong.length ? '; wrong on ' + wrong.map(tag).join(', ') : '') };
}

/**
 * Scan a photograph and compare the card the report DRAWS — the flattened
 * preview beside the verdict — with its official image, as shot and half-turned.
 */
async function shown(page, file, officialUrl) {
  const r = await scan(page, file);
  if (r.outcome !== 'report') return { outcome: r.outcome, error: r.error, upright: 0, turned: 0 };
  // The note about turning lives in the details fold; open it as a reader would.
  await openDetails(page);
  return page.evaluate(async (url) => {
    const ref = await __verify.imageData(url);
    const cv = document.getElementById('rectified');
    const drawn = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
    const GW = 12, GH = 17, INSET = 0.06;
    const grid = (img, turn) => {
      const g = new Float64Array(GW * GH);
      const x0 = img.width * INSET, y0 = img.height * INSET;
      const w = img.width * (1 - 2 * INSET), h = img.height * (1 - 2 * INSET);
      for (let gy = 0; gy < GH; gy++) {
        for (let gx = 0; gx < GW; gx++) {
          let sum = 0, n = 0;
          for (let y = Math.floor(y0 + gy * h / GH); y < Math.floor(y0 + (gy + 1) * h / GH); y++) {
            for (let x = Math.floor(x0 + gx * w / GW); x < Math.floor(x0 + (gx + 1) * w / GW); x++) {
              const i = (y * img.width + x) * 4;
              sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; n++;
            }
          }
          g[turn ? (GH - 1 - gy) * GW + (GW - 1 - gx) : gy * GW + gx] = n ? sum / n : 0;
        }
      }
      return g;
    };
    const ncc = (a, b) => {
      let ma = 0, mb = 0;
      for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
      ma /= a.length; mb /= b.length;
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < a.length; i++) { const p = a[i] - ma, q = b[i] - mb; num += p * q; da += p * p; db += q * q; }
      return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
    };
    const g = grid(ref, false);
    const R = LAST_RESULT;
    return {
      outcome: 'report',
      upright: ncc(grid(drawn, false), g),
      turned: ncc(grid(drawn, true), g),
      halfTurned: !!R.halfTurned,
      named: R.candidates[0] ? R.candidates[0].card.id : null,
      saysTurned: /turned the right way up/.test(document.getElementById('quality-advice').textContent),
    };
  }, officialUrl);
}

/** The drawn card agrees with the official image the right way up, and clearly better than half-turned. */
const drawnUpright = (o) => o.upright >= 0.6 && o.upright > o.turned;
const agreement = (rows) => rows.map(([k, o]) => k + ' ' + (o.outcome !== 'report' ? o.outcome
  : o.upright.toFixed(2) + '/' + o.turned.toFixed(2))).join('  ');

/* ------------------------------------------------------------------------ */

const images = new Map();
const unavailable = [];
{
  const queue = [...new Set([...FIXTURE_CARDS, ...EXTRA, ...FULL_ART])];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try { images.set(id, await officialImage(id)); }
      catch (err) { unavailable.push(id); console.log('  could not fetch ' + id + ': ' + err.message); }
    }
  }));
}

const server = await serve();
const browser = await launch(), second = await launch();
try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;
  // Everything is asked of two pages at once, a browser each because two pages of
  // one browser wait for each other: a reading is half a second of arithmetic
  // and a scan three, and there are some two hundred of them.
  const beside = await openApp(second, server, { shards: true, device: 'iPad Pro 11' });
  const pages = [page, beside.page];
  /** Every job done by whichever page is free; the results in the order the jobs were given. */
  const share = async (targets, jobs, work) => {
    const out = [];
    let next = 0;
    await Promise.all(targets.map(async (target) => {
      while (next < jobs.length) { const i = next++; out[i] = await work(target, jobs[i]); }
    }));
    return out;
  };
  const everyId = [...images.keys()];
  const env = await page.evaluate((ids) => ({
    margin: CONFIDENT_MATCH_MARGIN,
    present: ids.filter((i) => CARDS.some((c) => c.id === i)),
  }), everyId);

  async function readAll(ids, opts = {}) {
    const rows = await share(pages, ids.filter((id) => images.has(id)), async (target, id) => {
      try {
        const o = typeof opts === 'function' ? opts(id) : opts;
        return (await read(target, server.fixtureUrl(images.get(id)), o)).map((r) => ({ id, ...r }));
      } catch (err) {
        unavailable.push(id);
        console.log('  could not read ' + id + ': ' + err.message.split('\n')[0]);
        return [];
      }
    });
    return rows.flat();
  }

  /* ---------- cards the build carries, both ways up -------------------------- */
  const main = await readAll([...FIXTURE_CARDS, ...EXTRA]);
  const mainCards = [...new Set(main.map((r) => r.id))];
  const absent = everyId.filter((id) => !env.present.includes(id));
  s.section('both ways up: ' + mainCards.length + ' cards, ' + main.length + ' readings');
  s.check('the build carries every card in the set, and each reading asked for both ways up', absent.length === 0 && main.length === mainCards.length * 2 &&
    main.every((r) => r.observed || Math.abs(r.margin) >= env.margin), absent.length ? 'not carried: ' + absent.join(', ') : main.length + ' readings');

  const least = main.reduce((a, b) => (Math.abs(b.margin) < Math.abs(a.margin) ? b : a));
  const timid = main.filter((r) => (r.turned ? r.margin : -r.margin) < env.margin);
  s.check('every one of them is told by the match alone, by more than the margin asked for', timid.length === 0,
    (main.length - timid.length) + '/' + main.length + ' by ' + env.margin + ' or more; ' + (timid.length ? 'not: ' + timid.map(why).join(', ') : 'the least: ' + why(least)));

  const live = main.filter((r) => r.halfTurned !== r.turned);
  s.check('identify() returns every one the right way up', live.length === 0,
    (main.length - live.length) + '/' + main.length + (live.length ? '; wrong: ' + live.map(why).join(', ') : ''));

  const pairs = mainCards.map((id) => main.filter((r) => r.id === id)).filter((p) => p.length === 2);
  const renamed = pairs.filter(([a, b]) => a.named !== b.named);
  s.check('turning a card over does not change which card identify() names', pairs.length > 0 && renamed.length === 0,
    (pairs.length - renamed.length) + '/' + pairs.length + ' cards' +
    (renamed.length ? '; ' + renamed.map(([a, b]) => a.id + ': ' + a.named + ' upright, ' + b.named + ' half-turned').join(', ') : ''));

  /* ---------- full-art cards ------------------------------------------------ */
  const full = await readAll(FULL_ART);
  s.section('full-art cards: ' + full.length + ' readings, every 8th of the corpus\'s full-art rarities');
  const F = layoutRecord(full);
  // Silence is allowed here — a full-art card has no text panel, so the rule
  // is built to have no opinion on one. What it must not be is wrong.
  s.check('on full-art cards the layout rule is never wrong when it speaks (silence is allowed)',
    F.spoke === 0 || F.right / F.spoke >= LAYOUT_BAR, F.detail || ('spoke on ' + F.spoke));
  const fullLive = full.filter((r) => r.halfTurned !== r.turned);
  s.check('identify() returns every full-art card the right way up', full.length > 0 && fullLive.length === 0,
    (full.length - fullLive.length) + '/' + full.length + (fullLive.length ? '; wrong: ' + fullLive.map(why).join(', ') : ''));

  /* ---------- cards the build does not carry --------------------------------- */
  // Where the layout rule actually decides. A card the match cannot place is
  // turned over only on evidence, and otherwise left as photographed, because
  // people hold cards upright. So one held upright must never be turned, and
  // one held upside down is turned when its layout can tell. One that gives no
  // evidence either way stays as it is; that is listed, not failed.
  const strange = await readAll(STRANGERS, (id) => ({ without: id }));
  const strangeArt = await readAll(FULL_ART, (id) => ({ without: id }));
  const strangers = [...strange, ...strangeArt];
  s.section('cards the build does not carry: ' + strangers.length + ' readings, each with every card of its name set aside');
  // Set too low, the better of two readings of a stranger wins however slight its lead.
  const sure = strangers.filter((r) => Math.abs(r.margin) >= env.margin), misled = sure.filter((r) => (r.margin > 0) !== r.turned);
  const tossed = strangers.filter((r) => (r.margin > 0) !== r.turned);
  s.check('where the match speaks by more than the margin about a card it does not know, it is right', sure.length > 0 && misled.length === 0,
    misled.length ? 'misled: ' + misled.map(why).join(', ') : sure.length + ' readings; below it, it would have been wrong on ' + (tossed.map(tag).join(', ') || 'none'));
  const L = layoutRecord(strange);
  s.check('the card-layout rule is right when it has an opinion (9 in 10 or better)',
    L.spoke >= strange.length / 4 && L.right / L.spoke >= LAYOUT_BAR, L.detail);
  const ordinary = strange.filter((r) => !r.turned && r.halfTurned);
  s.check('an ordinary card photographed upright is left upright', strange.length > 0 && ordinary.length === 0,
    ordinary.length ? 'turned upside down: ' + ordinary.map(why).join(', ') : strange.length / 2 + ' left upright');
  const overturned = strangeArt.filter((r) => !r.turned && r.halfTurned);
  s.check('and so is a full-art one', strangeArt.length > 0 && overturned.length === 0,
    overturned.length ? 'turned upside down: ' + overturned.map(why).join(', ') : strangeArt.length / 2 + ' left upright');
  const down = strange.filter((r) => r.turned), silent = down.filter((r) => !r.halfTurned && r.layout === null && Math.abs(r.margin) < env.margin);
  const missed = down.filter((r) => !r.halfTurned && !silent.includes(r));
  s.check('one photographed upside down is turned wherever its layout can tell', missed.length === 0 && down.some((r) => r.halfTurned && Math.abs(r.margin) < env.margin),
    down.filter((r) => r.halfTurned).length + ' of ' + down.length + ' turned; ' + (missed.length ? 'MISSED: ' + missed.map(why).join(', ')
      : 'no evidence either way: ' + (silent.map((r) => r.id).join(', ') || 'none')));

  /* ---------- in the report ---------------------------------------------------- */
  // Upright, cards the build does not know are scanned as well: nothing may
  // turn a card that was the right way up.
  s.section('in the report: photographs through the file input, on an iPad');
  const known = FIXTURE_CARDS.filter((id) => env.present.includes(id) && images.has(id));
  const urlOf = (id) => server.fixtureUrl(images.get(id));
  const run = (targets, jobs) => share(targets, jobs, async (target, [id, angle]) =>
    [id + (angle % 180 ? '@' + angle : ''), await shown(target, await photo(id, { angle }), urlOf(id)), id]);
  const upside = await run(pages, known.map((id) => [id, 180]));
  // The detector cannot tell the two sideways ways from each other, so half the cards lie on each side.
  const sideways = await run(pages, known.map((id, i) => [id, i % 2 ? 270 : 90]));
  const upright = await run(pages, FIXTURE_CARDS.filter((id) => images.has(id)).map((id) => [id, 0]));

  s.check('photographed upside down, each card is shown the right way up',
    upside.length > 0 && upside.every(([, o]) => drawnUpright(o)), 'agreement upright/half-turned: ' + agreement(upside));
  s.check('and the report says it turned the card', upside.length > 0 && upside.every(([, o]) => o.saysTurned),
    upside.filter(([, o]) => o.saysTurned).length + '/' + upside.length + ' say so');
  s.check('photographed on its side, each card is shown the right way up',
    sideways.length > 0 && sideways.every(([, o]) => drawnUpright(o)),
    agreement(sideways));
  s.check('photographed upright, every card is left upright and nothing says it was turned',
    upright.length > 0 && upright.every(([, o]) => drawnUpright(o) && !o.halfTurned && !o.saysTurned),
    agreement(upright) + (upright.some(([, o]) => o.halfTurned || o.saysTurned)
      ? '; turned: ' + upright.filter(([, o]) => o.halfTurned || o.saysTurned).map(([id]) => id).join(', ') : ''));
  const uprightName = Object.fromEntries(upright.map(([id, o]) => [id, o.named]));
  s.check('upside down, the report names the card it names upright',
    upside.length > 0 && upside.every(([id, o]) => o.named && o.named === uprightName[id]),
    upside.map(([id, o]) => id + ' ' + o.named + (o.named === uprightName[id] ? '' : ' (upright: ' + uprightName[id] + ')')).join('  '));
  const gone = await setAside(page, UNKNOWN);
  await beside.close();
  const offline = await openApp(second, server, { shards: true, device: 'iPad Pro 11', references: 'missing' });
  const [strays, alone] = await Promise.all([
    run([page], UNKNOWN.map((id) => [id, 0])),
    run([offline.page], known.filter((_, i) => i % 2).map((id) => [id, 180])),
  ]);
  s.check('and a card the build does not know, photographed upright, is left upright too', gone === UNKNOWN.length &&
    strays.every(([id, o]) => drawnUpright(o) && !o.halfTurned && !o.saysTurned && o.named !== id), agreement(strays));
  s.check('with the official image out of reach, identify() alone still turns them the right way up',
    alone.length > 0 && alone.every(([, o]) => drawnUpright(o) && o.halfTurned), 'agreement upright/half-turned: ' + agreement(alone));
  const errors = [...app.errors, ...beside.errors, ...offline.errors];
  await app.close();
  await offline.close();

  if (unavailable.length) s.skip('every card in the set could be read', [...new Set(unavailable)].join(' '));
  s.check('no page errors', errors.length === 0, errors[0]);

  artefact('orientation', { env, main, full, strange, strangeArt, strays, upside, sideways, upright, alone, unavailable });
} finally {
  await browser.close();
  await second.close();
  await server.close();
}
s.finish();
