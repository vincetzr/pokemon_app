/**
 * Settling a match against the official pictures.
 *
 * The fingerprint knows which card a photo is of and cannot see which PRINTING:
 * a set symbol and a collector number are smaller than one of its cells, and
 * one English card in nine shares its artwork with another. So the page fetches
 * the official pictures, lays the photo over each to within half a pixel, and
 * asks which of them it is a photo of. What it decides is acted on at once —
 * named, priced, compared, with no tap — so a wrong answer here is the most
 * expensive thing this page can do. This suite is about the answers:
 *
 *  - which printing of one artwork it is, whichever the fingerprint preferred;
 *  - that a card in another language is not called the English one;
 *  - which way up the photo is, when the picture knows better;
 *  - that glare over the words or the number leaves a question open rather
 *    than answering it wrongly;
 *  - that light on a foil, which spoils half the tiles it falls on, neither
 *    stops the right card from being recognised nor makes its words foreign;
 *  - that a card the build does not carry is not settled as its nearest;
 *  - that with the pictures out of reach only a card whose artwork was never
 *    reprinted is settled at all;
 *  - and that the shares it gives add up and never read as certainty.
 *
 * Two ways of asking. Whole scans — a photograph in at the file button, the
 * report out — for what a reader is told. And, for breadth, the two functions
 * that do the deciding, identify and lookCloser, over a flattened card with a
 * photo's troubles done to it (DEGRADATIONS in fixtures.mjs), judged by the
 * page's own settledMatch and namedCard.
 *
 * The photographs. The page compares with TCGdex's pictures. Cards are
 * photographed here from pokemontcg.io's files, which for many cards are the
 * same scan in another size and encoding, so the agreement seen here flatters.
 * That is why the Unlimited Base Set cards are photographed from TCGplayer's
 * pictures: TCGdex's Base Set is the 1st Edition print, whose text and
 * copyright line are set differently from those of the cards most people own.
 * Japanese cards have one publisher, TCGplayer, for the photo and the
 * comparison both.
 *
 * It also keeps two things that came from the suite it replaces, because the
 * page still does them: the number is quoted as it is catalogued, and a second
 * scan replaces the first one's answers.
 *
 * Every reading is written to test-results/verify/pictures.json.
 */
import { artefact, launch, openApp, scan, serve, setAside, suite, textOf } from '../lib.mjs';
import { altered, cachedPicture, cardImage, DEGRADATIONS, FIXTURE_CARDS, installDegrade, lamp as spot, lit, photo, reverseHolo, rng, scanOf, shining, wornFoil } from '../fixtures.mjs';

const s = suite('pictures');

/* ------------------------------------------------------------------------ */
/* Light                                                                      */
/* ------------------------------------------------------------------------ */

/**
 * What light does on foil, as SVG to add to a card's picture: star confetti in
 * the art window (an old holo), fine diagonal lines over the whole card (a V),
 * or a Poké Ball pattern everywhere but the art (a reverse holo). Drawn from a
 * seeded generator, so it is the same foil on every machine, and brightest in
 * one band across the card, because light on foil is nowhere even.
 */
const FOILS = ['stars', 'lines', 'reverse'];
const foil = (kind) => (W, H) => {
  const r = rng(FOILS.indexOf(kind) * 7919 + 5005), mm = W / 63, n = (v) => v.toFixed(1), out = [];
  const tint = () => `hsl(${Math.round(r() * 360)} 90% 80%)`;
  if (kind === 'stars') {
    for (let i = 0; i < 230; i++) {
      const R = mm * (0.6 + 1.3 * r()), cx = W * (0.09 + 0.82 * r()), cy = H * (0.11 + 0.42 * r());
      const points = Array.from({ length: 10 }, (_, k) => { const a = Math.PI * k / 5, q = k % 2 ? R * 0.4 : R; return n(cx + q * Math.sin(a)) + ',' + n(cy - q * Math.cos(a)); });
      out.push(`<polygon fill="${tint()}" opacity="${(0.45 + 0.55 * r()).toFixed(2)}" points="${points.join(' ')}"/>`);
    }
  } else if (kind === 'lines') {
    for (let x = -0.6 * H; x < W; x += mm * 0.95) out.push(`<line x1="${n(x)}" y1="${H}" x2="${n(x + 0.6 * H)}" y2="0" stroke="${tint()}" stroke-width="${n(mm * 0.42)}"/>`);
  } else {
    for (let y = 0, row = 0; y < H; y += mm * 5, row++) {
      for (let x = (row % 2) * mm * 2.5; x < W; x += mm * 5) {
        if (x > 0.08 * W && x < 0.92 * W && y > 0.1 * H && y < 0.54 * H) continue;
        out.push(`<path fill="${tint()}" d="M${n(x - mm * 1.5)} ${n(y)}a${n(mm * 1.5)} ${n(mm * 1.5)} 0 1 1 ${n(mm * 3)} 0h${n(-mm)}a${n(mm / 2)} ${n(mm / 2)} 0 1 0 ${n(-mm)} 0z` +
          `M${n(x - mm * 1.5)} ${n(y + mm * 0.4)}a${n(mm * 1.5)} ${n(mm * 1.5)} 0 0 0 ${n(mm * 3)} 0z"/>`);
      }
    }
  }
  const turn = Math.round(360 * r()), peak = (0.35 + 0.3 * r()).toFixed(2);
  return `<defs><linearGradient id="g" gradientTransform="rotate(${turn} 0.5 0.5)"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/>` +
    `<stop offset="${peak}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0.35"/></linearGradient>` +
    `<mask id="m"><rect width="${W}" height="${H}" fill="url(#g)"/></mask></defs><g mask="url(#m)" opacity="0.8">${out.join('')}</g>`;
};

/** A lamp's reflection that has gone all the way to white, over the bottom strip or over the attack text. */
const LAMPS = { number: [0.5, 0.965, 0.75, 0.07], text: [0.5, 0.725, 0.78, 0.18] };
const lamp = (over) => (W, H) => {
  const [cx, cy, rx, ry] = LAMPS[over];
  return `<defs><filter id="s" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="${(0.012 * W).toFixed(1)}"/></filter></defs>` +
    `<ellipse cx="${cx * W}" cy="${cy * H}" rx="${rx * W}" ry="${ry * H}" fill="#fff" filter="url(#s)"/>`;
};

/* ------------------------------------------------------------------------ */
/* Pictures                                                                   */
/* ------------------------------------------------------------------------ */

const productPicture = (id) => cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/' + id + '_in_1000x1000.jpg');

/**
 * Two Japanese cards the build carries. 151's Charizard ex is the English one's
 * twin: the same artwork in the same layout under the same number, 6/165, and
 * every word of it Japanese. The 1996 Charizard is Base Set's artwork in the
 * first Japanese layout, and prints no collector number at all.
 */
const JAPANESE = 'tcg-566351', ENGLISH = 'sv3pt5-6', JAPANESE_1996 = 'tcg-577031';

/** Base Set cards that Base Set 2 reprinted, to be photographed from TCGplayer's pictures of the Unlimited print. */
const UNLIMITED = ['base1-2', 'base1-4', 'base1-10', 'base1-17', 'base1-46', 'base1-58'];

/**
 * Cards whose artwork was printed more than once, and the trouble each is
 * photographed in; `true` is upside down. Five of them are the readings the
 * matcher this one replaced got wrong. In base6-88 under a low lamp the
 * fingerprint has the Team Rocket Psyduck so far ahead that the Legendary
 * Collection one it is a photo of is only looked at because it is a twin. And
 * TCGdex's picture of bw2-95 is of a copy with a league stamp on its artwork,
 * so a plain one looks more like its reprint everywhere but in the number.
 */
const TWINS = [
  ['swsh45-18', 'glare-low'], ['swsh45-18', 'warm', true], ['swsh2-35', 'glare-wide'], ['base1-58', 'warm', true], ['base4-87', 'glare-low'],
  ['base6-3', 'glare-wide', true], ['base3-52', 'glare-art', true], ['base6-57', 'warm'], ['base6-88', 'rough'], ['base6-88', 'glare-low'],
  ['swsh12pt5-105', 'glare-txt'], ['base2-1', 'glare-wide'], ['base5-5', 'glare-wide', true], ['bw2-95', 'warm'],
  // A holo and its plain copy in the same set, two figures of the number apart.
  ['base3-13', 'warm'], ['base3-28', 'mild'], ['base5-4', 'glare-txt'], ['base5-21', 'rough'],
];

/** What is photographed under which foil. */
const FOILED = [['base1-4', FOILS], ['swsh45-18', FOILS], [ENGLISH, FOILS], ['xy7-54', ['lines']], ['sm12-241', ['lines']], ['swsh4-188', ['reverse']]];

/** A flattened card's picture as a file: a plain one, or one with a light on it. */
const plain = (id) => (id.startsWith('tcg-') ? productPicture(id.slice(4)) : scanOf(id));
const withLight = async (id, name) => lit(name + '-' + id, await plain(id), FOILS.includes(name) ? foil(name) : lamp(name));
/** And photographed. A phone's photo of a card filling most of the frame, a thousand pixels across it. */
const SHOT = { width: 2400, height: 1800, fill: 0.8 };
const shoot = async (id, { light = null, source = null, ...opts } = {}) =>
  photo(id, { ...SHOT, source: source || (light ? await withLight(id, light) : await plain(id)), ...opts });

/* ------------------------------------------------------------------------ */
/* Asking                                                                     */
/* ------------------------------------------------------------------------ */

/** Installed in the page: one flattened card, identified and laid over the pictures, and what may be said of it. */
function installSettle(page) {
  return page.evaluate(() => {
    window.__settle = async (url, trouble, { turned = false, misread = false } = {}) => {
      const upright = await __degrade(await __verify.image(url), trouble, 1000);
      const rect = turned ? rotate180(upright) : upright;
      const id = identify(rect, 5);
      if (misread) {
        // As if the match had been too weak to say and the layout had said the
        // wrong thing: the worse reading first, and shown that way up.
        id.tried.reverse();
        [id.image, id.alternate] = [id.alternate, id.image];
        id.halfTurned = !id.halfTurned;
        id.candidates = id.tried[0].list.slice(0, 5);
      }
      const alone = { top: id.candidates[0].card.id, score: id.candidates[0].score, settled: confidentPick(id.candidates) };
      const look = await lookCloser(id, 5);
      // The page's own rules, on the shape analyzeSource hands them.
      const result = { candidates: id.candidates, foreign: look && look.confirmed && !look.words ? { name: look.card.name } : null };
      const top = id.candidates[0], named = namedCard(result, null), check = look && look.check;
      const same = (a, b) => { for (let i = 0; i < a.data.length; i += 4004) if (a.data[i] !== b.data[i]) return false; return true; };
      return {
        alone, top: top.card.id, name: top.card.name, share: top.probability, confirmed: !!top.confirmed,
        settled: settledMatch(result), named: named && named.id, foreign: !!result.foreign,
        onTop: id.candidates.filter((e) => e.confirmed).map((e) => e.card.id),
        shares: id.candidates.map((e) => e.probability), other: id.other,
        shown: id.candidates.map((e) => candidateButton(e, () => {}, !!named).querySelector('.score b')).map((b) => b && b.textContent),
        halfTurned: id.halfTurned, drawnUpright: same(id.image, upright),
        look: look && { confirmed: look.confirmed, words: look.words, number: look.number, wording: look.wording, asked: look.asked, fetched: look.fetched,
          ties: (look.ties || []).map((c) => c.id),
          rivals: (look.rivals || []).map((x) => ({ id: x.card.id, margin: x.margin, overall: x.all ? x.all.margin : null, where: x.where.slice(0, 6).map((w) => [w.x, w.y]) })) },
        // Of what is printed on each part, how much could be read; and how well the number's three worst tiles agree, one by one.
        read: Object.fromEntries(['name', 'art', 'text', 'strip'].map((part) => [part, check ? Math.min(1, check[part].n / Math.max(1, check[part].of)) : 0])),
        number: check && check.strip.digits ? check.strip.digits.v : null,
      };
    };
  });
}

/** What the report says once its last figure is in, as plain data. */
async function readReport(page) {
  await page.waitForFunction(() => { const p = document.getElementById('sec-price'); return p.hidden || p.dataset.state !== 'pending'; }, null, { timeout: 30000 });
  return page.evaluate(() => {
    const R = LAST_RESULT, text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : ''), at = (id) => text(document.getElementById(id));
    const rows = [...document.querySelectorAll('#candidates .cand')], named = namedCard(R, chosenCard(R));
    return {
      top: R.candidates[0].card.id, settled: settledMatch(R), foreign: !!R.foreign, named: named && named.id, halfTurned: R.halfTurned,
      onTop: R.candidates.filter((e) => e.confirmed).map((e) => e.card.id), shares: R.candidates.map((e) => e.probability), other: R.matchOther,
      look: { confirmed: R.look.confirmed, number: R.look.number, words: R.look.words, asked: R.look.asked, fetched: R.look.fetched },
      hidden: (R.report.signals.find((x) => x.id === 'reference').parts || []).filter((p) => p.state === 'hidden').map((p) => p.part),
      name: at('sum-name'), set: at('sum-set'), what: at('sum-what'), worth: at('sum-worth'), next: at('sum-next'),
      figure: text(document.querySelector('#sum-worth .big')), priced: document.getElementById('sec-price').hidden ? null : WORTH.card && WORTH.card.id,
      note: at('price-as-card'), charts: document.querySelectorAll('#history-panel svg').length,
      rows: rows.map((b) => ({ name: text(b.querySelector('.nm')), line: text(b.querySelector('.mt')), sure: text(b.querySelector('.score b')) || null })),
      listed: R.candidates.map((e) => e.card.name + ' | ' + e.card.setName),
      pressed: rows.findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
    };
  });
}

const fx = (v, d = 2) => (v == null ? '—' : v.toFixed(d));
const tag = (r) => r.card + '/' + r.v + (r.turned ? ' upside down' : '') + ' → ' + r.top + ' ' + fx(r.share) + (r.settled ? ' settled' : r.foreign ? ' foreign' : ' open');
/** The readings that are not what they should be, for the detail of a check. */
const not = (list, ok) => list.filter((r) => !ok(r)).slice(0, 5).map(tag).join('; ');
const record = { scans: {}, readings: [] };

const server = await serve();
const browser = await launch();
try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;
  await installDegrade(page);
  await installSettle(page);
  const errors = [], blocked = [], misses = [];
  const finished = async (a) => { errors.push(...a.errors); blocked.push(...a.net.blocked); misses.push(...a.net.referenceMisses); await a.close(); };

  // The pictures this suite lays photos over, fetched into the shared cache the
  // first time it runs on a machine: the page waits eight seconds for one, and
  // that is about the page, not about how fast this machine's network is.
  const wanted = await page.evaluate((ids) => [...new Set(ids.flatMap((id) => { const c = CARDS.find((k) => k.id === id); return [c, ...twinsOf(c)].flatMap((k) => officialPictures(k).slice(0, 2)); }))],
    [...new Set([...FIXTURE_CARDS, ...TWINS.map(([id]) => id), ...UNLIMITED, JAPANESE, JAPANESE_1996, 'base1-8', 'base3-5', 'base6-11', 'ecard1-94', 'ecard1-40', 'ecard1-6'])]);
  await Promise.all(Array.from({ length: 6 }, async () => { while (wanted.length) await cachedPicture(wanted.pop()).catch(() => {}); }));

  /** One flattened card through identify and lookCloser. `note` goes with it into the record. */
  const settle = async (on, id, { v = 'mild', light = null, source = null, note = null, ...opts } = {}) => {
    const file = source || (light ? await withLight(id, light) : await plain(id));
    const r = await on.evaluate(({ url, v, opts }) => __settle(url, v, opts), { url: server.fixtureUrl(file), v: DEGRADATIONS.find((d) => d.name === v), opts });
    const out = { card: id, v: light ? v + '+' + light : v, turned: !!opts.turned, note, ...r };
    record.readings.push(out);
    return out;
  };
  /** One whole scan, and what the report says. */
  const report = async (on, name, file) => {
    const { outcome, error } = await scan(on, file);
    if (outcome !== 'report') throw new Error(name + ': the scan ended in "' + outcome + '" ' + (error || ''));
    return (record.scans[name] = { card: name, ...(await readReport(on)) });
  };

  // The readings run on a page of their own, one after another, while the scans
  // run on this one; each section waits for its own.
  const side = await openApp(browser, server, { shards: true });
  await installDegrade(side.page);
  await installSettle(side.page);
  let tail = Promise.resolve();
  const behind = (job) => { const p = tail = tail.then(job); p.catch(() => {}); return p; };
  const ask = (list) => behind(async () => { const out = []; for (const [id, o] of list) out.push(await settle(side.page, id, o)); return out; });

  const askTwins = ask(TWINS.map(([id, v, turned]) => [id, { v, turned }]));
  const products = await page.evaluate((ids) => ids.map((id) => [id, CARDS.find((c) => c.id === id).conditions.productId]), UNLIMITED);
  const askUnlimited = ask(await Promise.all(products.map(async ([id, product]) => [id, { source: await productPicture(product), note: 'unlimited' }])));
  const askWorn = ask([['base3-13', { source: await wornFoil('base3-13', 'base3-28'), note: 'foil gone' }], ['base5-4', { source: await wornFoil('base5-4', 'base5-21'), note: 'foil gone' }],
    ['base3-13', { source: await wornFoil('base3-13', 'base3-28', { hidden: true }), note: 'foil and number gone' }],
    ['base3-5', { source: await wornFoil('base3-5', 'base6-11'), note: 'foil like that of its reprint' }],
    ['base6-15', { source: await wornFoil('base6-15', 'base1-8'), note: 'artwork like the first printing\'s' }]]);
  const askBulbasaur = ask([['ecard1-94', {}], ['ecard1-94', { light: 'number' }]]);
  const askMachamp = ask([['base1-8', { source: await productPicture(42425), note: 'the common print' }], ['base1-8', { note: 'the Shadowless print' }]]);
  const askMisread = ask([['base4-4', { misread: true }], ['sm12-241', { misread: true, turned: true }]]);
  const askTextGone = ask([[JAPANESE, { light: 'text' }], [ENGLISH, { light: 'text' }], ['base6-88', { light: 'text' }], ['swsh45-18', { light: 'text' }]]);
  const askNumberGone = ask([['swsh2-35', { light: 'number' }], ['base4-4', { light: 'number' }], ['base6-57', { light: 'number' }], [ENGLISH, { light: 'number' }]]);
  const askFoils = ask(FOILED.flatMap(([id, kinds]) => kinds.map((light) => [id, { light }])));

  /* ---------- which printing ------------------------------------------------ */
  // Upside down first, so that the scan after it can show that nothing of it stays.
  const zard = await report(page, 'base1-4', await shoot('base1-4', { angle: 180 }));
  const drawn = await page.evaluate(async (url) => {
    // The card the report draws, against the scan it was photographed from, on a coarse grid both ways up.
    const grids = [];
    for (const im of [document.getElementById('rectified'), await __verify.image(url)]) {
      const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
      c.width = 12; c.height = 17; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, 12, 17);
      const d = x.getImageData(0, 0, 12, 17).data;
      grids.push(Array.from({ length: 204 }, (_, i) => 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]));
    }
    const agreement = (a, b) => {
      const mean = (v) => v.reduce((p, q) => p + q, 0) / v.length, ma = mean(a), mb = mean(b);
      let ab = 0, aa = 0, bb = 0;
      a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
      return ab / Math.sqrt(aa * bb);
    };
    return { up: agreement(grids[0], grids[1]), down: agreement(grids[0].slice().reverse(), grids[1]) };
  }, server.fixtureUrl(cardImage('base1-4')));
  const fates = await report(page, 'swsh45-18', await shoot('swsh45-18'));
  const clash = await report(page, 'swsh2-35', await shoot('swsh2-35'));
  const zard2 = await report(page, 'base4-4', await shoot('base4-4'));

  s.section('which printing of one artwork');
  const is = (r, id, set, number) => r.settled && r.top === id && r.pressed === 0 && r.priced === id && r.set.includes(set) && r.set.split(' · ').includes(number) && /\d/.test(r.figure);
  const dollars = (r) => parseFloat(r.figure.replace(/[^\d.]/g, ''));
  s.check('Cinderace V 18/72 is settled as the Shining Fates card, and priced as it', is(fates, 'swsh45-18', 'Shining Fates', '18/72'), fates.set + ' ' + fates.figure);
  s.check('and 35/192, the original of that picture, as the Rebel Clash card', is(clash, 'swsh2-35', 'Rebel Clash', '35/192'), clash.set + ' ' + clash.figure);
  s.check('Charizard 4/130 is Base Set 2, and 4/102 is Base Set, at more than its price', is(zard2, 'base4-4', 'Base Set 2', '4/130') && is(zard, 'base1-4', 'Base Set ·', '4/102') &&
    dollars(zard) > 1.5 * dollars(zard2), zard2.set + ' ' + zard2.figure + '; ' + zard.set + ' ' + zard.figure);

  // Six Holon Energies are one picture but for two letters, the text and the number. With a lamp on the text its soft edge below agreed with a line of another's, and two were settled as a third.
  const lampOn = async (id, product) => photo(id + '-text', { source: await lit(id + '-text-lamp', await productPicture(product), spot('text')), bg: 'dark', fill: 0.62, width: 2688, height: 2016 });
  const holon = [await report(page, 'ex11-104', await lampOn('ex11-104', 86136)), await report(page, 'ex11-106', await lampOn('ex11-106', 86140))];
  s.check('with a lamp on the text of an Energy, whose picture two others have, the number says which it is, and not the lamp\'s edge', is(holon[0], 'ex11-104', 'Delta Species', '104/113') && is(holon[1], 'ex11-106', 'Delta Species', '106/113'),
    holon.map((r) => r.name + ' ' + r.set + (r.settled ? '' : ', open')).join('; '));
  const charm = await report(page, 'sm8-175', await lampOn('sm8-175', 179004));
  s.check('two cards of different names with one picture, and nothing to tell them apart: both are named, both are in the list, and neither name is given as the card\'s', !charm.settled && /^Fairy Charm \w+, or another$/.test(charm.name) && /other cards have the same one/.test(charm.what) &&
    ['Fairy Charm Psychic', 'Fairy Charm Dragon'].every((n) => charm.what.includes(n) && charm.rows.some((r) => r.name === n)) && charm.onTop.length === charm.rows.length, charm.name + ': ' + charm.what + ' | ' + charm.rows.map((r) => r.name).join(', '));

  const twins = await askTwins, right = (r) => r.settled && r.top === r.card && r.named === r.card && !r.foreign;
  s.check(TWINS.length + ' photos of reprinted cards, dim, tilted and under lamps: each is settled as the printing it is', twins.length === TWINS.length && twins.every(right),
    not(twins, right) || twins.length + ' of ' + twins.length + ', by as little as ' + fx(Math.min(...twins.flatMap((r) => r.look.rivals.map((x) => x.margin)))));
  const overruled = twins.filter((r) => r.alone.top !== r.card);
  s.check('though the fingerprint had put another printing first in some, and could settle none of them by itself', overruled.length >= 4 && twins.every((r) => !r.alone.settled),
    overruled.length + ' overruled: ' + overruled.map((r) => r.card + ' from ' + r.alone.top).join(', '));
  const apart = twins[0].look.rivals.find((x) => x.id === 'swsh2-35');
  s.check('the two Cinderaces are told apart where they differ, at the set symbol and the number, and nowhere else',
    !!apart && apart.where.length >= 4 && apart.where.every(([x, y]) => y > 0.9 && x < 0.35), apart && apart.where.map(([x, y]) => fx(x) + ',' + fx(y)).join('  '));
  const stamped = twins.find((r) => r.card === 'bw2-95'), reprinted95 = stamped.look.rivals.find((x) => x.id === 'bw10-83');
  s.check('and the number outranks everything else: Pokémon Catcher 95/98 is itself, though the picture of it wears a stamp and that of 83/101 does not',
    right(stamped) && !!reprinted95 && reprinted95.margin > 0.1 && reprinted95.overall < -0.1, reprinted95 && 'by the number ' + fx(reprinted95.margin) + ' for it, by the whole card ' + fx(reprinted95.overall));
  // An Infernape in soft photos was settled as the other set's, six tenths of a standard error ahead; with a lamp on the number it and two more were, by the
  // yellow of the two scans' borders, and the Catcher by a stamp that only one publisher's picture of it has.
  const thin = [];
  for (const [id, how] of [['sm5-23', 'soft'], ['sm5-23', 'small'], ['sm5-23', 'lamp'], ['sm9-133', 'lamp'], ['sm5-61', 'lamp'], ['bw2-95', 'lamp']]) {
    const source = how === 'lamp' ? await lit(id + '-foot', await scanOf(id), spot('number')) : await scanOf(id);
    thin.push({ ...await report(page, id + ', ' + how, await photo(id, { source, bg: 'cloth', ...{ soft: { fill: 0.5, blur: 5 }, small: { fill: 0.35, blur: 3, angle: 4 }, lamp: { fill: 0.62 } }[how] })), card: id, how, ties: await page.evaluate(() => LAST_RESULT.look.ties.map((c) => c.id)) });
  }
  s.check('a reprint is never settled by less than the photo shows: soft, small or with a lamp on its number it is the right one, or it is asked', thin.every((r) => (r.settled ? r.top === r.card : r.ties.concat(r.top).includes(r.card))) && thin.slice(0, 2).every((r) => r.settled),
    thin.map((r) => r.card + ' ' + r.how + (r.settled ? ' ' : ' asked, ') + r.top).join('; '));
  // With the number of a card printed three times under a lamp: the one on top was not among those named, and the one tapped was held against another's picture.
  const fossil = await report(page, 'sm12-207, a lamp on its number', await photo('sm12-207', { source: await lit('sm12-207-foot', await scanOf('sm12-207'), spot('number')), bg: 'cloth', fill: 0.55 }));
  const open3 = ['Unified Minds 210', 'Cosmic Eclipse 207', 'Forbidden Light 116'];
  s.check('all the printings it may be are named, the one it stands under too', !fossil.settled && open3.every((t) => fossil.what.includes(t)) && fossil.rows.length >= 3, fossil.what + ' | ' + fossil.rows.map((r) => r.name).join(', '));
  await page.evaluate(() => [...document.querySelectorAll('#candidates .cand')].find((b) => /Cosmic Eclipse/.test(b.textContent)).click());
  await page.waitForFunction(() => { const r = referenceOf(LAST_RESULT); return !r.pending && r.laid; }, null, { timeout: 20000 });
  const heldTo = await page.evaluate(() => referenceOf(LAST_RESULT).laid.picture.src);
  s.check('and the one tapped is held against its own picture', /sm12[/-]207|sm12\/207/.test(heldTo), heldTo);
  // Tapped all the same, the other printing is not said to match: the page has just ruled it out by its number.
  await report(page, 'swsh45-18, and its reprint tapped', await shoot('swsh45-18'));
  await page.evaluate(() => [...document.querySelectorAll('#candidates .cand')].find((b) => /Rebel Clash/.test(b.textContent)).click());
  await page.waitForFunction(() => !referenceOf(LAST_RESULT).pending, null, { timeout: 20000 });
  const wrongOne = await textOf(page, '#sum-what'), wrongLine = await page.evaluate(() => { const r = referenceOf(LAST_RESULT); return (r.parts.find((p) => p.part === 'strip') || {}).state + ': ' + r.summary; });
  s.check('and the other printing of a settled card, tapped in the list, is taken for it but not said to match: its number is not the one in the photo', /^You picked this one\. But the number line in your photo looks like that of Shining Fates 18: check it on your card\.$/.test(wrongOne), wrongOne);
  s.check('nor does the check itself say that the number line matches', /^hidden: /.test(wrongLine) && /The number line is not this printing's: tap the one you are holding/.test(wrongLine) && !/number line (and|match)/.test(wrongLine), wrongLine);
  const kin = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, twinsOf(CARDS.find((c) => c.id === id)).map((c) => c.id).sort()])),
    ['base1-4', 'base4-4', 'base6-3', 'swsh45-18', 'swsh2-35', ENGLISH, JAPANESE, 'sm12-241', 'xy7-54']);
  s.check('a card\'s reprints are known from the build itself, both ways round, and a card without any has none',
    kin['base1-4'].join() === 'base4-4,base6-3' && kin['base4-4'].includes('base1-4') && kin['base6-3'].includes('base4-4') && kin['swsh45-18'].join() === 'swsh2-35' &&
      kin['swsh2-35'].join() === 'swsh45-18' && kin[ENGLISH].includes(JAPANESE) && kin[JAPANESE].includes(ENGLISH) && kin['sm12-241'].length + kin['xy7-54'].length === 0,
    'Charizard ' + kin['base1-4'].join(' ') + '; Cinderace V ' + kin['swsh45-18'].join(' '));
  const [muk, charizard, neither, gengar, legendary] = await askWorn, asked = (r) => !r.settled && r.look.ties.concat(r.top).includes(r.card);
  s.check('a holo whose foil is worn away is not taken for its plain copy in the same set: the number tells them apart', right(charizard) && (right(muk) || asked(muk)), [charizard, muk].map(tag).join('; '));
  s.check('and with the number gone as well it is asked for, not guessed: one of the two sells for several times the other', !neither.settled, tag(neither));
  s.check('nor is a holo for its reprint in another set, where the light on its foil hides the picture and its number can be read: Gengar 5/62 of Fossil, not 11/110', right(gengar) && gengar.look.rivals.some((x) => x.id === 'base6-11'), tag(gengar));
  s.check('nor a reprint for the first printing whose picture its artwork fits better: the words on it are its own, Machamp 15/110 of Legendary Collection', right(legendary), tag(legendary));
  const lit13 = await report(page, 'base3-5, its foil like that of its reprint', await photo('base3-5', { source: await wornFoil('base3-5', 'base6-11'), fill: 0.8, bg: 'dark' }));
  const real13 = await textOf(page, '#sum-real');
  s.check('of that card the report says what it could check and what it could not, once', lit13.settled && lit13.top === 'base3-5' && lit13.hidden.includes('art') && /the number are this card's\. The artwork could not be made out/.test(lit13.what) && /^Not checked\. Light on its foil hides/.test(real13), lit13.what + ' | ' + real13);
  // The comparison made again, without the frame the first was made in, said the photo and the picture did not line up.
  const what13 = () => page.evaluate(() => document.getElementById('sum-what').textContent + ' | ' + document.getElementById('sum-real').textContent), first13 = await what13();
  const tap13 = async (n) => { await page.evaluate((n) => document.querySelectorAll('#candidates .cand')[n].click(), n); await page.waitForFunction(() => !referenceOf(LAST_RESULT).pending, null, { timeout: 20000 }); };
  await tap13(1);
  const other13 = await what13();
  await tap13(0);
  const again13 = await what13();
  s.check('and says the same again when another card has been tapped and then this one', other13 !== first13 && again13 === first13, again13.slice(0, 200));
  // The words over "Is it real?" and the words in it, about a card with another's name on it whose number is under a lamp, and about a number that is only not legible.
  await report(page, 'swsh45-18 with another name, its number under a lamp', await photo('swsh45-18', { source: await lit('swsh45-18-altered-foot', await altered('swsh45-18', 'name', 'swsh4-188'), spot('number')), bg: 'cloth', fill: 0.62 }));
  const forged = await what13(), dim = await page.evaluate(() => {
    const top = LAST_RESULT.candidates[0], line = (referenceOf(LAST_RESULT).parts || []).find((p) => p.part === 'strip'), was = [top.probability, LAST_RESULT.look.ties, LAST_RESULT.look.number, line.state], out = [];
    Object.assign(top, { probability: 0.49 }); Object.assign(LAST_RESULT.look, { ties: [], number: false });
    for (const state of ['hidden', 'differs']) { line.state = state; renderSummary(LAST_RESULT, null); out.push(document.getElementById('sum-what').textContent); }
    [top.probability, LAST_RESULT.look.ties, LAST_RESULT.look.number, line.state] = was;
    renderSummary(LAST_RESULT, chosenCard(LAST_RESULT));
    return out;
  });
  s.check('a name that is not the card\'s is not called this card\'s wording because the printing is still open', /The name is not: see “Is it real\?”\. It was printed more than once/.test(forged) && /Look closer\. The name line does not match/.test(forged), forged.slice(0, 260));
  s.check('and a number that could not be read is not said to look like another\'s', /could not be read clearly/.test(dim[0]) && /does not look like it/.test(dim[1]), dim.join(' | '));
  const bulbasaur = await askBulbasaur;
  s.check('another picture of the same Pokémon under the next number of the set is no printing of it, its own number legible or not', bulbasaur.every((r) => right(r) && ![...r.look.ties, ...r.look.rivals.map((x) => x.id)].includes('ecard1-95')), bulbasaur.map(tag).join('; '));
  const votes = await page.evaluate(async ({ url, v }) => {
    // The two Charizards of Expedition, holo and plain, over a photo of the plain one. The tiles of the number line are made to lean to the holo, a little or a lot.
    const [plain, holo] = ['ecard1-40', 'ecard1-6'].map((id) => CARDS.find((c) => c.id === id)), rect = await __degrade(await __verify.image(url), v, 1000), photo = layPhoto(rect);
    const [A, B] = [layOver(photo, await officialPicture(plain)), layOver(photo, await officialPicture(holo))], was = layAgreement, out = {};
    for (const lead of [0.15, 0.4]) {
      layAgreement = (p, layer, x, y) => ((y + LAY_TILE / 2) / LAY_H >= LAY_STRIP ? (layer === B ? 0.9 : 0.9 - lead) : was(p, layer, x, y));
      const r = tellApart(photo, A, B);
      out[lead] = { margin: +r.margin.toFixed(2), byStrip: r.byStrip, strip: +r.strip.margin.toFixed(2), all: +r.all.margin.toFixed(2) };
    }
    layAgreement = was;
    return out;
  }, { url: server.fixtureUrl(await scanOf('ecard1-40')), v: DEGRADATIONS.find((d) => d.name === 'mild') });
  s.check('a thin lead of the number line does not stand against the whole card, and a clear one does', votes[0.15].margin > 0.5 && !votes[0.15].byStrip && votes[0.15].strip < 0 && votes[0.4].margin < -0.3 && votes[0.4].byStrip, JSON.stringify(votes));
  // Legendary Collection's reverse holos have their foil over the words. Of fourteen real ones six were called another language's. And an English card of 151 was held
  // against its Japanese twin alone, because the two pictures are too unlike for the build to have found them alike.
  const spoken = await page.evaluate(async ({ url, v, abroad }) => {
    const card = (id) => CARDS.find((c) => c.id === id), lc = await officialPicture(card('base6-15')), base = await officialPicture(card('base4-4')), few = { name: { kept: 0.6 }, text: { kept: 0.72 } };
    const out = { flags: [lc.foiled, base.foiled], bar: [layWords({ ...few, foiled: true }), layWords(few), layWords({ ...few, foiled: true }, true), layWords({ name: { kept: 0.3 }, text: { kept: 0.4 }, foiled: true })] };
    // Two printings laid over a photo; the words of the one the artwork speaks for are not on it, the other's are.
    const rect = await __degrade(await __verify.image(url), v, 1000), photo = layPhoto(rect), laid = [];
    for (const id of ['ecard1-40', 'ecard1-6']) { const layer = layOver(photo, await officialPicture(card(id))), check = layCheck(photo, layer); laid.push({ entry: { card: card(id) }, print: card(id), layer, check: { ...check, name: { ...check.name, kept: 0.7 }, text: { ...check.text, kept: id === 'ecard1-40' ? 0.75 : 0.85 } } }); }
    const r = pickLaid(photo, laid);
    out.open = [r.best.entry.card.id, r.ties.map((x) => x.entry.card.id).join()];
    // The English Tangela, with only the Japanese one on the list.
    const id = identify(await __degrade(await __verify.image(abroad), v, 1000), 5), was = twinsOf, japanese = CARDS.find((c) => c.id === 'tcg-566523');
    twinsOf = () => [];
    id.tried = [{ ...id.tried[0], list: [{ card: japanese, score: 0.75, probability: 0.98, nameProbability: 0.99, versions: [japanese] }] }];
    const look = await lookCloser(id, 5);
    twinsOf = was;
    out.english = [look.card.id, look.words];
    return out;
  }, { url: server.fixtureUrl(await scanOf('ecard1-40')), abroad: server.fixtureUrl(await scanOf('sv3pt5-178')), v: DEGRADATIONS.find((d) => d.name === 'mild') });
  s.check('words under the foil of Legendary Collection are not another language\'s for being faint; nobody else\'s get that allowance, and words that are not there are not found', spoken.flags.join() === 'true,false' && spoken.bar.join() === 'true,false,false,false', JSON.stringify(spoken.flags) + ' ' + JSON.stringify(spoken.bar));
  s.check('where the words of the likeliest printing are not on the card and another\'s are, it is not called foreign: which of the two it is, is asked', spoken.open.join() === 'ecard1-6,ecard1-40', spoken.open.join(' and '));
  s.check('an English card is not another language\'s because the list had only its Japanese twin', spoken.english.join() === 'sv3pt5-178,true', spoken.english.join());
  // The page cuts a card out again where its official picture says the frame was out. Here it is told so wrongly, and the new frame loses the number.
  const recut = await page.evaluate(async (url) => {
    const im = await __verify.image(url), c = document.createElement('canvas'), x = c.getContext('2d'), was = snapFrame, W = im.naturalWidth, H = im.naturalHeight, out = {};
    c.width = W + 200; c.height = H + 200; x.fillStyle = '#30261e'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 100, 100);
    const source = x.getImageData(0, 0, c.width, c.height), at = (l, t, r, b) => [{ x: 100 + l * W, y: 100 + t * H }, { x: 100 + r * W, y: 100 + t * H }, { x: 100 + r * W, y: 100 + b * H }, { x: 100 + l * W, y: 100 + b * H }];
    for (const [name, frame] of [['worse', at(0, 0, 1, 0.945)], ['as good', at(0, 0, 1, 1)]]) {
      snapFrame = () => frame;
      const r = await analyzeSource(source, () => {}, { corners: at(0.004, 0.004, 0.996, 0.996), isCard: true, skipVision: true });
      out[name] = { settled: settledMatch(r), top: r.candidates[0].card.id, reframed: !!r.reframed, number: r.look.number };
    }
    snapFrame = was;
    return out;
  }, server.fixtureUrl(await scanOf('swsh45-18')));
  s.check('a frame put right is only taken when as much can be read by it: one that loses the number does not reopen which printing it is', recut.worse.settled && recut.worse.top === 'swsh45-18' && !recut.worse.reframed && recut['as good'].settled && recut['as good'].reframed, JSON.stringify(recut));
  const [starter, sooner] = await askMachamp;
  s.check('the starter deck\'s Machamp is Base Set 8/102, whichever of its two prints it is, and not another language\'s nor its reprint', right(starter) && right(sooner), [starter, sooner].map(tag).join('; '));
  const machamp = await report(page, 'base1-8, the common print', await photo('base1-8', { source: await productPicture(42425), fill: 0.8, bg: 'dark' })), one8 = await page.evaluate(() => worthOffer().card.id);
  const machamp2 = await report(page, 'base1-8, the Shadowless print', await photo('base1-8', { source: await scanOf('base1-8'), fill: 0.8, bg: 'dark' })), two8 = await page.evaluate(() => worthOffer().card.id);
  s.check('and each print is offered at its own price, by the shadow of the picture frame', is(machamp, 'base1-8', 'Base Set', '8/102') && one8 === 'base1-8' && machamp2.top === 'base1-8' && two8 === 'tcg-107004' && dollars(machamp2) > 2 * dollars(machamp), machamp.figure + ' ' + one8 + '; ' + machamp2.figure + ' ' + two8);
  const unlimited = await askUnlimited, itself = (r) => r.top === r.card;
  s.check('an Unlimited Base Set card, the kind most people own, is taken for Base Set and not for its Base Set 2 reprint', unlimited.length === UNLIMITED.length && unlimited.every(itself),
    unlimited.map(tag).join('; '));

  /* ---------- another language ----------------------------------------------- */
  const japanese = await report(page, JAPANESE, await shoot(JAPANESE));
  // Grey cards on grey cloth. Only a thin yellow border sets them off, and the pale text box on them was taken for a grading holder: Bill was looked for in there, and not found.
  const grey = [];
  for (const id of ['base1-91', 'base1-88', 'base1-70']) grey.push({ ...await report(page, id + ' on grey cloth', await photo(id, { source: await scanOf(id), bg: 'cloth', fill: 0.62 })), card: id });
  s.check('a Trainer of the first set on grey cloth is found by its rim, and settled', grey.every((r) => r.settled && r.top === r.card), grey.map((r) => r.card + ' ' + r.name + (r.settled ? '' : ', open')).join('; '));

  s.section('another language');
  s.check('a Japanese card is named and priced as the Japanese card, not as the English one with its artwork and its number',
    is(japanese, JAPANESE, 'Pokemon Card 151', '6/165') && /^Japanese/.test(japanese.set) && /^JP/.test(japanese.rows[0].line) &&
      !/English|Japanese|JP/.test(fates.set + fates.rows[0].line), japanese.set + ' ' + japanese.figure);
  // Pikachu is Pikachu in German too, and in Italian, Spanish and Portuguese nearly every name is the English one: these were doubted, or sold at the English price.
  const abroad = [];
  for (const [id, where] of [['sv3pt5-25', 'de/sv/sv03.5/025'], ['swsh4-25', 'it/swsh/swsh4/25'], ['sm9-25', 'pt/sm/sm9/25'], ['xy1-25', 'es/xy/xy1/25']]) {
    const r = await report(page, id + ' in ' + where.slice(0, 2), await photo(id + '-' + where.slice(0, 2), { source: await cachedPicture('https://assets.tcgdex.net/' + where + '/high.webp'), bg: 'dark', fill: 0.62 }));
    abroad.push({ ...r, tongue: where.slice(0, 2), ...await page.evaluate(() => ({ real: document.getElementById('sum-real').textContent, worth: document.getElementById('sum-worth').textContent, reframed: LAST_RESULT.reframed })) });
  }
  s.check('a card in German, Italian, Portuguese or Spanish is another language\'s though its name be spelled as in English: neither doubted, nor given the English price', abroad.every((r) => r.foreign && !r.settled && /in another language/.test(r.name) && !/Look closer/.test(r.real) && !/\$\d/.test(r.worth)),
    abroad.map((r) => r.tongue + ' ' + r.top + ': ' + r.real.slice(0, 40)).join('; '));
  s.check('the frame of one is put right by the English picture as an English card\'s is, whichever printing\'s that is: the German Pikachu had lost its border', abroad[0].reframed && abroad[0].top === 'sv3pt5-25', abroad[0].top + (abroad[0].reframed ? ', put right' : ', as it was found'));
  // French ones of 1999. The Legendary Collection pictures are held to less of their text, for the foil that lies over it, and took these in; and a Trainer has
  // the word TRAINER where other cards have their name, with its title under that.
  const french = [];
  for (const n of ['16', '58', '79', '91']) {
    const r = await report(page, 'base1-' + n + ' in fr', await photo('base1-' + n + '-fr', { source: await cachedPicture('https://assets.tcgdex.net/fr/base/base1/' + n + '/high.webp'), bg: 'cloth', fill: 0.62 }));
    french.push({ ...r, n, ...await page.evaluate(() => ({ real: document.getElementById('sum-real').textContent, worth: document.getElementById('sum-worth').textContent })) });
  }
  s.check('nor a French one of the first set: a Zapdos is not its reprint of 2002, and a Trainer has a title of its own', french.every((r) => r.foreign && !r.settled && !/Look closer/.test(r.real) && !/\$\d/.test(r.worth)),
    french.map((r) => r.n + ' ' + r.top + (r.foreign ? '' : ' as English') + ': ' + r.real.slice(0, 40)).join('; '));
  // Its published English picture is a drawing, the Japanese one a scan with the shine of the foil on it, which every photo of the card has too.
  const pidgey = await report(page, 'sv3-207 with the shine on it', await photo('sv3-207-shining', { source: await shining('sv3-207', await productPicture('509955'), await productPicture('567072'), [[0, 0.105], [0.62, 0.69], [0.845, 1]]), bg: 'dark', fill: 0.62 }));
  s.check('an English card with the shine of its foil is not the Japanese one whose picture shows that: its name and its number say which', pidgey.settled && pidgey.top === 'tcg-509955' && !pidgey.foreign, pidgey.top + (pidgey.settled ? ', settled' : ', open') + ' ' + pidgey.set);
  // Two Japanese Trainers this build is not to know. TRAINER is all there is in their name line, in English too. One was another language's at the top and doubted
  // below it, by another publisher's picture; the other was settled as its reprint in Evolutions, by a number half made out where it has none.
  const trainers = ['tcg-575619', 'tcg-575639'], elsewhere = await openApp(browser, server, { shards: true }), unknown = [];
  await setAside(elsewhere.page, await elsewhere.page.evaluate(() => CARDS.filter((c) => c.language === 'Japanese').map((c) => c.id)));
  for (const id of trainers) {
    const r = await report(elsewhere.page, id + ', not in the build', await photo(id, { source: await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/' + id.slice(4) + '_in_1000x1000.jpg'), bg: 'cloth', fill: 0.62 }));
    unknown.push({ ...r, real: await elsewhere.page.evaluate(() => document.getElementById('sum-real').textContent) });
  }
  await elsewhere.page.close();
  s.check('a Japanese Trainer this page does not have is not settled as an English one; and one that is said to be in another language is not doubted for it', unknown.every((r) => !r.settled && !(r.foreign && /Look closer/.test(r.real))) && unknown[0].foreign,
    unknown.map((r) => r.top + (r.foreign ? ', another language: ' : r.settled ? ', settled: ' : ', open: ') + r.real.slice(0, 60)).join('; '));
  s.check('and what it means if it is in English after all is said with it', abroad.every((r) => /it is in another language, or, if yours is in English, its text is not this card's\./.test(r.real)), abroad[0].real);

  /* ---------- the way up ----------------------------------------------------- */
  const misread = await askMisread;
  s.section('the way up');
  s.check('a card photographed upside down is settled all the same, and drawn the right way up', zard.halfTurned && zard.settled && drawn.up > 0.8 && drawn.up > drawn.down + 0.3,
    'agrees with its scan ' + fx(drawn.up) + ' as drawn, ' + fx(drawn.down) + ' the other way');
  s.check('told the wrong way up, by a weak match and a misleading layout, the picture turns it back',
    misread.length === 2 && misread.every((r) => r.alone.top !== r.card && right(r) && r.drawnUpright && r.halfTurned === r.turned),
    misread.map((r) => r.card + ' held ' + (r.turned ? 'upside down' : 'upright') + ': first read as ' + r.alone.top + ', then ' + (r.drawnUpright ? 'upright' : 'THE WRONG WAY UP')).join('; '));

  /* ---------- glare ----------------------------------------------------------- */
  const blind = await report(page, 'swsh45-18, number under a lamp', await shoot('swsh45-18', { light: 'number' }));
  await page.evaluate(() => { [...document.querySelectorAll('#candidates .cand')].find((b) => /Rebel Clash/.test(b.textContent)).click(); });
  const tapped = await readReport(page);
  const pika = await report(page, 'base1-58, number under a lamp', await shoot('base1-58', { light: 'number' }));
  s.section('glare over the words or the number');
  s.check('with its number under a lamp, Cinderace V is left open between its two printings, neither of them picked',
    !blind.settled && [...blind.onTop].sort().join() === 'swsh2-35,swsh45-18' && blind.pressed === -1 && Math.max(...blind.shares) < 0.9 && blind.shares[0] + blind.shares[1] > 0.95,
    blind.rows.slice(0, 2).map((r) => r.line + ' ' + r.sure).join('; '));
  s.check('and the list to tap in has the printings of that card, not three other Pokémon under "same picture, different printings"', blind.rows.length >= 2 && blind.rows.every((r) => r.name === 'Cinderace V') && blind.listed.length > blind.rows.length, blind.rows.map((r) => r.name + ' ' + r.line).join('; '));
  s.check('the report says which two, that the price waits on it, and asks for a tap', ['Shining Fates', 'Rebel Clash'].every((t) => blind.what.includes(t)) && /tap/i.test(blind.next) &&
    /not settled/i.test(blind.note), blind.what);
  s.check('and the one tapped is the one named and priced from then on', tapped.named === 'swsh2-35' && tapped.priced === 'swsh2-35' && tapped.set.includes('35/192') && tapped.figure === clash.figure && !tapped.note,
    tapped.set + ' ' + tapped.figure);
  // The edges of this one are found 9% out, on a dark table with a lamp at its foot. The picture says where the card is, but either printing's picture can say it.
  const cutOff = await report(page, 'swsh45-18, a lamp on its number and its frame out', await photo('swsh45-18', { source: await lit('swsh45-18-foot', cardImage('swsh45-18'), lamp('number')), bg: 'dark', fill: 0.62 }));
  const seen = await page.evaluate(() => ({ reframed: LAST_RESULT.reframed, name: (referenceOf(LAST_RESULT).parts.find((p) => p.part === 'name') || {}).state, real: document.getElementById('sum-real').textContent }));
  s.check('and where the frame had cut its name line off, it is put right all the same, and that line is not doubted', !cutOff.settled && [...cutOff.onTop].sort().join() === 'swsh2-35,swsh45-18' && seen.reframed && seen.name === 'match' && /Nothing looks wrong/.test(seen.real), JSON.stringify(seen));
  // Its twin's first frame cuts the name off as well, and what was left of it settled the wrong one of the two; the better frame, which leaves both open, was refused for that.
  const cutOff2 = await report(page, 'swsh2-35, a lamp on its number and its frame out', await photo('swsh2-35', { source: await lit('swsh2-35-number', await scanOf('swsh2-35'), spot('number')), bg: 'dark', fill: 0.62 }));
  const seen2 = await page.evaluate(() => ({ reframed: LAST_RESULT.reframed, name: (referenceOf(LAST_RESULT).parts.find((p) => p.part === 'name') || {}).state, real: document.getElementById('sum-real').textContent.slice(0, 60) }));
  s.check('and so it is for the other of the two', !cutOff2.settled && [...cutOff2.onTop].sort().join() === 'swsh2-35,swsh45-18' && seen2.reframed && seen2.name === 'match' && /Nothing looks wrong/.test(seen2.real), JSON.stringify(seen2));
  // And one with a name line cut off by its first frame, and nothing left open by the better one: that was refused, and the name doubted for what the frame had cut.
  const secret = await report(page, 'swsh11-209, a lamp on its number', await photo('swsh11-209', { source: await lit('swsh11-209-foot', await scanOf('swsh11-209'), spot('number')), bg: 'cloth', fill: 0.55 }));
  const seen3 = await page.evaluate(() => ({ reframed: LAST_RESULT.reframed, name: (referenceOf(LAST_RESULT).parts.find((p) => p.part === 'name') || {}).state, real: document.getElementById('sum-real').textContent.slice(0, 60) }));
  s.check('a better frame that settles the card by its words is not refused for the number it cannot read', secret.settled && secret.top === 'swsh11-209' && seen3.name === 'match' && /Nothing looks wrong/.test(seen3.real), JSON.stringify(seen3));
  const textGone = await askTextGone, numberGone = await askNumberGone;
  const only = (part) => (r) => r.read[part] < 0.25 && ['name', 'art', 'text', 'strip'].every((k) => k === part || r.read[k] > 0.8);
  s.check('each part of a card is read where it is printed: a lamp over the text takes the text and leaves the number, and the other way about',
    textGone.length === 4 && numberGone.length === 4 && textGone.every(only('text')) && numberGone.every(only('strip')),
    'text lamp: ' + Object.entries(textGone[0].read).map(([k, v]) => k + ' ' + Math.round(100 * v) + '%').join(' ') + '; number lamp: ' + Object.entries(numberGone[0].read).map(([k, v]) => k + ' ' + Math.round(100 * v) + '%').join(' '));
  s.check('with the attack text under a lamp the number still settles it: English or Japanese, first printing or reprint',
    textGone.every(right), not(textGone, right) || textGone.map((r) => r.top + ' (' + Math.round(100 * r.read.text) + '% of the text read)').join(', '));
  const [vee, zard2Dark, omanyte, english] = numberGone;
  s.check('with the number under one, no card is settled as its reprint', [vee, zard2Dark, omanyte].every((r) => (!r.settled || itself(r)) && r.onTop.includes(r.card)),
    numberGone.slice(0, 3).map((r) => r.card + ' (' + Math.round(100 * r.read.strip) + '% read) ' + (r.settled ? 'settled as ' + r.top : 'open: ' + r.onTop.join(' '))).join('; '));
  s.check('nor is an English card called another language\'s, when nine tenths of its English text can be read', english.read.text > 0.8 && !english.foreign && english.top === ENGLISH,
    tag(english) + ', with ' + Math.round(100 * english.read.text) + '% of its text read');
  s.check('and the report does not claim to have checked a number the lamp has taken',
    pika.top === 'base1-58' && pika.hidden.includes('strip') && !/number (is|are) this card/i.test(pika.what), 'could not read: ' + pika.hidden.join(', ') + '. Says: ' + pika.what);

  /* ---------- foil -------------------------------------------------------------- */
  const reverse = await report(page, 'xy7-54 as a reverse holo', await shoot('xy7-54', { light: 'reverse' }));
  const foils = await askFoils;
  s.section('light on a foil');
  s.check('a reverse holo, its pattern over the text and the number, is scanned as the card it is', is(reverse, 'xy7-54', 'Ancient Origins', '54/98') && !reverse.foreign, reverse.set);
  s.check('stars, lines and a reverse pattern: under each of them the right card is confirmed and settled', foils.length === 12 && FOILS.every((k) => foils.filter((r) => r.v.endsWith(k)).length >= 3) &&
    foils.every((r) => r.confirmed && right(r)), not(foils, right) || foils.length + ' of ' + foils.length);
  s.check('and never once are its words called another language\'s, or its number another card\'s', foils.every((r) => !r.foreign && r.look.words && r.look.wording && r.look.number),
    not(foils, (r) => r.look.words && r.look.wording && r.look.number));
  // The control: the foil is strong enough to matter. Asked how well each
  // little tile agrees, these numbers would have failed.
  const spoiled = foils.filter((r) => r.number !== null && r.number < 0.65);
  s.check('though it spoils the number, tile by tile, on some of them: it is the print underneath that is asked after', spoiled.length >= 2,
    spoiled.map((r) => r.card + ' ' + r.v.split('+')[1] + ' ' + fx(r.number)).join(', '));

  // From 2023 on a reverse holo has the set's code dark on a light box, the other way round from every published picture, and a white edge round its number. Ten
  // genuine ones of twelve were told that their number does not match.
  const prints = [];
  for (const id of ['sv3pt5-39', 'sv3pt5-26']) for (const kind of ['plain', 'reverse']) {
    const source = kind === 'plain' ? await scanOf(id) : await lit('reverse-' + id, await reverseHolo(id), foil('reverse'));
    const r = await report(page, id + ' ' + kind, await photo(id, { source, fill: 0.8, bg: 'dark' }));
    prints.push({ kind, ...r, ...(await page.evaluate(() => ({ turned: LAST_RESULT.look.reverse, flag: referenceOf(LAST_RESULT).flag || null, real: document.getElementById('sum-real').textContent, printing: worthOffer() && worthOffer().printing,
      why: document.getElementById('price-why').textContent }))) });
  }
  const briefly = (r) => r.card + ': ' + (r.settled ? 'settled' : 'open') + ', ' + r.printing + ', ' + r.real.slice(0, 20);
  s.check('a reverse holo of 2023, its corner printed the other way round: settled as the card it is, and nothing about it doubted', prints.filter((r) => r.kind === 'reverse').every((r) => r.settled && r.top === r.card.split(' ')[0] && r.turned && !r.flag && /Nothing looks wrong/.test(r.real)),
    prints.filter((r) => r.kind === 'reverse').map(briefly).join(' | '));
  s.check('that corner says which printing it is: the reverse holo\'s price comes first, with the reason, and the plain card\'s for the plain card', prints.every((r) => (r.printing === 'Reverse Holofoil') === (r.kind === 'reverse') && !!r.turned === (r.kind === 'reverse') &&
    /dark on a white box/.test(r.why) === (r.kind === 'reverse')), prints.map(briefly).join(' | '));

  /* ---------- a second scan, and the number as it is written down ------------- */
  s.section('a second scan replaces the first');
  s.check('the list is the second photo\'s own, in its order, and nothing is left of the first one\'s',
    fates.rows.length === fates.listed.length && fates.rows.every((r, i) => fates.listed[i].startsWith(r.name + ' | ') && r.line.includes(fates.listed[i].split(' | ')[1])) &&
      zard.rows.some((r) => /Charizard/.test(r.name)) && !fates.rows.some((r) => /Charizard/.test(r.name)), zard.rows.length + ' rows, then ' + fates.rows.length + ': ' + fates.rows.slice(0, 2).map((r) => r.name).join(', '));
  s.check('nor is the half-turn carried over, or the first card\'s name, price or chart', zard.halfTurned && !fates.halfTurned && fates.name === 'Cinderace V' && fates.priced === 'swsh45-18' &&
    zard.charts === 1 && fates.charts === 1, 'turned ' + zard.halfTurned + ' then ' + fates.halfTurned + '; ' + fates.charts + ' chart');

  // A pile, through the pile button: the 1996 Japanese Charizard, which has no
  // number to quote, and the Cinderace V nobody can settle.
  await page.setInputFiles('#file-bulk', [await shoot(JAPANESE_1996), await shoot('swsh45-18', { light: 'number' })]);
  await page.waitForFunction(() => !document.getElementById('sec-bulk').hidden, null, { timeout: 120000 });
  const pile = await page.evaluate(() => [...document.querySelectorAll('#bulk-list li')].map((li) => ({
    name: (li.querySelector('.nm') || {}).textContent, line: [...li.querySelectorAll('.mt')].map((x) => x.textContent).join(' | '), value: (li.querySelector('.val') || {}).textContent })));
  const quoted = await page.evaluate(() => {
    const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    const quote = (c) => {
      PILE.rows = [{ card: c, name: c.name, value: null, printingUnsure: false, alternative: null, file: { name: 'pile.jpg' }, match: 0.9, doubt: '' }];
      renderBulk();
      return { id: c.id, number: String(c.number), line: cardLine(c), row: text(candidateButton({ card: c, score: null }, () => {}, false).querySelector('.mt')), pile: text(document.querySelector('#bulk-list li .mt')) };
    };
    return { none: quote(CARDS.find((c) => !c.number && c.setName)), bare: quote(CARDS.find((c) => c.number && !c.printedTotal && c.setName)) };
  });
  Object.assign(record, { pile, quoted });
  s.section('the number, quoted as it is catalogued');
  s.check('the summary and the list give one number, the same, and unpadded even where the card prints 018/072',
    [[zard, '4/102'], [fates, '18/72']].every(([r, number]) => r.set.split(' · ').includes(number) && r.rows[0].line.split(' · ').includes(number)), zard.set + ' / ' + fates.rows[0].line);
  const old = pile.find((r) => r.name === 'Charizard'), open = pile.find((r) => r.name === 'Cinderace V');
  s.check('a pile gives each card the printing its picture gave it: the 1996 Charizard, and no number made up for a card that has none',
    pile.length === 2 && !!old && old.line.trim() === 'Expansion Pack (No Rarity)', pile.map((r) => r.name + ' "' + r.line + '" ' + r.value).join(', '));
  s.check('and says which card in it is still open between two printings', !!open && /uncertain/.test(open.line) && ['Shining Fates', 'Rebel Clash'].every((t) => open.line.includes(t)), open && open.line);
  const said = (q) => [q.line, q.row, q.pile].map((t) => t.split(' · '));
  s.check('a card without a number is given none, and one whose set prints no total is given its number alone, everywhere',
    said(quoted.none).every((parts) => parts.every((t) => t && !/^\W|\/|undefined|null|NaN/.test(t))) && said(quoted.bare).every((parts) => parts.includes(quoted.bare.number) && !/undefined|null|NaN|\//.test(parts.join(' '))),
    quoted.none.row + ' / ' + quoted.bare.row);

  /* ---------- with the pictures out of reach -------------------------------- */
  // Behind the scans again, on a page that can fetch none of them, or only some.
  const dark = behind(async () => {
    await finished(side);
    let refuse = () => true;
    const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11', references: (url) => (refuse(url) ? { status: 404, body: '' } : null) });
    await installDegrade(app.page);
    await installSettle(app.page);
    const out = { reach: [] };
    for (const id of [...FIXTURE_CARDS, 'base6-57', 'base4-4']) out.reach.push(await settle(app.page, id, { note: 'no pictures' }));
    out.reprinted = await app.page.evaluate((ids) => ids.filter((id) => twinsOf(CARDS.find((c) => c.id === id)).length > 0), out.reach.map((r) => r.card));
    out.unseen = await report(app.page, 'base1-4, no pictures', await shoot('base1-4'));
    out.byArt = await report(app.page, 'xy7-54, no pictures', await shoot('xy7-54'));
    const twin = await app.page.evaluate(() => officialPictures(CARDS.find((c) => c.id === 'swsh2-35')));
    refuse = (url) => twin.includes(url);
    out.half = await settle(app.page, 'swsh45-18', { note: 'the twin\'s picture out of reach' });
    refuse = (url) => /assets\.tcgdex\.net/.test(url);
    await app.page.evaluate(() => PICTURES.clear());
    out.next = await settle(app.page, 'swsh45-18', { note: 'one publisher out of reach' });
    await finished(app);
    return out;
  });

  /* ---------- cards this build does not carry --------------------------------- */
  // From here on this page is short of cards, one after another, and nothing
  // after it may need them back.
  const without = async (ids) => setAside(page, await page.evaluate((ids) => {
    const fams = new Set(CARDS.filter((c) => ids.includes(c.id)).map(family));
    return CARDS.filter((c) => fams.has(family(c))).map((c) => c.id);
  }, ids));
  const gone = [await without([JAPANESE])];
  const foreign = await report(page, JAPANESE + ', not in the build', await shoot(JAPANESE));
  const foreignFoil = [await settle(page, JAPANESE, { light: 'lines', note: 'not in the build' }), await settle(page, JAPANESE, { light: 'reverse', v: 'warm', note: 'not in the build' })];
  gone.push(await without(['sm12-241', 'xy7-54']));
  const stranger = await report(page, 'sm12-241, not in the build', await shoot('sm12-241'));
  const strangers = [await settle(page, 'xy7-54', { v: 'glare-wide', note: 'not in the build' }), await settle(page, 'sm12-241', { light: 'lines', note: 'not in the build' })];
  gone.push(await without(['base1-4']));
  const reprint = await settle(page, 'base1-4', { note: 'not in the build' });
  gone.push(await without(['swsh45-18']));
  const orphan = await report(page, 'swsh45-18, not in the build', await shoot('swsh45-18'));
  await finished(app);

  s.section('a card the build does not carry');
  s.check('with no record of the Japanese card its artwork is recognised, and it is still not called the English one',
    foreign.foreign && !foreign.settled && foreign.named === null && foreign.pressed === -1 && /Charizard/.test(foreign.name) && /language/.test(foreign.name) && !foreign.set,
    foreign.name + '. ' + foreign.what);
  s.check('no price is put on it, for the English card\'s is not its own', foreign.priced === null && !/[$€]\s?\d/.test(foreign.worth) && foreign.rows.every((r) => /Charizard/.test(r.name)), foreign.worth);
  s.check('nor does light on its foil make its words English', foreignFoil.every((r) => r.foreign && !r.settled && r.named === null && r.top === ENGLISH), foreignFoil.map(tag).join('; '));
  s.check('a card that is not here at all is said not to be settled, with nothing named, picked or priced',
    !stranger.settled && stranger.named === null && !stranger.look.confirmed && stranger.look.fetched >= 5 && stranger.pressed === -1 && stranger.priced === null && stranger.rows.every((r) => r.sure === null),
    stranger.name + '; nearest ' + stranger.listed[0] + ', laid over ' + stranger.look.fetched + ' pictures');
  s.check('and no lamp or foil makes its nearest look like it', strangers.every((r) => !r.confirmed && !r.settled && r.named === null), strangers.map(tag).join('; '));
  s.check('with only its reprints here, a Base Set Charizard is not settled as one of them: the number is not theirs',
    !reprint.settled && reprint.onTop.length > 0 && reprint.look.number === false && reprint.share < 0.9, tag(reprint));
  s.check('nor is Cinderace V 18/72 settled as 35/192, with that one\'s number said to be on it', gone.join() === '1,2,2,1' && !orphan.settled && !/number (is|are) this card/i.test(orphan.what),
    orphan.set + ', ' + (orphan.settled ? 'settled' : 'open') + '. ' + orphan.what);

  const { reach, reprinted, unseen, byArt, half, next } = await dark;
  const alone = reach.filter((r) => !reprinted.includes(r.card)), shared = reach.filter((r) => reprinted.includes(r.card));
  s.section('with the official pictures out of reach');
  s.check('a card whose artwork was never reprinted is settled by the artwork alone', alone.length >= 3 && alone.every((r) => right(r) && !r.confirmed && r.look.fetched === 0), alone.map((r) => r.card).join(' '));
  s.check('and one that was is named, and never settled, however large its share', shared.length >= 6 && shared.every((r) => !r.settled && r.named !== null && !r.confirmed) &&
    shared.some((r) => r.share > 0.95), shared.map((r) => r.card + ' ' + fx(r.share)).join(', '));
  s.check('the report then gives the name and asks for the printing, its price marked as not settled', !unseen.settled && unseen.name === 'Charizard' && unseen.pressed === -1 && /printing/i.test(unseen.what) &&
    /tap/i.test(unseen.next) && /not settled/i.test(unseen.note), unseen.what);
  s.check('or, settled by the artwork, says that no picture could be fetched to check it against', byArt.settled && byArt.priced === 'xy7-54' && /could not be fetched/i.test(byArt.what) &&
    !/Checked against/i.test(byArt.what), byArt.what);
  s.check('a printing whose picture did not come has not been ruled out: with only the twin\'s missing it is not settled', !half.settled && half.onTop[0] === 'swsh45-18' && half.share < 0.9 && half.look.fetched === 1,
    tag(half) + ', ' + half.look.fetched + ' of ' + half.look.asked + ' pictures');
  s.check('and with one publisher down the next one\'s picture settles it', right(next) && next.confirmed && next.look.fetched === 2, tag(next));

  /* ---------- the shares ------------------------------------------------------- */
  s.section('the shares');
  const every = [...record.readings, ...Object.values(record.scans)];
  const off = every.map((r) => Math.abs(r.shares.reduce((a, b) => a + b, 0) + r.other - 1));
  s.check('on every reading here the shares of the list and "the other N%" add up to one', every.length >= 60 && Math.max(...off) < 1e-9 && every.every((r) => r.other >= 0 && r.shares.every((p) => p >= 0)),
    every.length + ' readings, worst off by ' + Math.max(...off).toExponential(1));
  const figures = every.flatMap((r) => r.shown || r.rows.map((x) => x.sure)).filter(Boolean).map((t) => (t === '<1%' ? 0 : parseInt(t, 10)));
  const held = every.filter((r) => r.onTop.length).map((r) => Math.max(...r.shares));
  s.check('and none is ever above 99%: not on the list, and not behind it for a card its picture confirmed', figures.length > 100 && Math.max(...figures) === 99 && Math.max(...held) < 0.99 + 1e-9,
    'highest printed ' + Math.max(...figures) + '%, highest held ' + fx(100 * Math.max(...held), 1) + '% of ' + held.length + ' confirmed');

  s.section('page health');
  if (misses.length) console.log('  NOT FETCHED, so not laid under anything: ' + misses.slice(0, 5).join('; '));
  s.check('no request left the machine', blocked.length === 0, blocked.slice(0, 3).join(' '));
  s.check('no page errors', errors.length === 0, errors[0]);
  console.log('\n  every reading: ' + artefact('pictures', record));
} finally {
  await browser.close();
  await server.close();
}
s.finish();
