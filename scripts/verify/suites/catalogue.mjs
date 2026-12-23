/**
 * The catalogue the matcher searches, as the page assembles it.
 *
 * 546 TCGplayer products were in it twice — once under the page's own
 * pokemontcg.io id, once in a shard under a TCGplayer id — and every match on
 * one of them split between the two copies, so no card in 151, Prismatic
 * Evolutions or Crown Zenith could ever read as settled. And the lazily loaded
 * files were cached forever under URLs that never changed, so a fixed shard
 * could not reach a browser that had the old one.
 *
 * Since then the rest of the English catalogue loads beside the page as packed
 * fingerprints, 304 bytes a card and nothing else to recognise it by. A row
 * read half a byte out, or put against its neighbour's name, raises no error:
 * the card is simply never found, or found as another. So the files are read
 * here a second time, apart from the page, and held against what it unpacked.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS, launch, openApp, scan, serve, suite, textOf } from '../lib.mjs';
import { cachedPicture, photo, scanOf } from '../fixtures.mjs';

const read = (name) => readFileSync(join(DOCS, 'catalogue', name));
const INDEX = JSON.parse(read('index.json')), META = JSON.parse(read(INDEX.meta));

/** The two grids of a row: 16 by 22 cells and 16 by 16, two cells to a byte. */
const ROW = (16 * 22 + 16 * 16) / 2;

/**
 * Rows of the catalogue as the bake wrote them: every 60th, and the first and
 * the last of each part, where a reader that has lost its place shows it.
 */
function bakedRows() {
  const out = [];
  for (const part of INDEX.parts) {
    const bytes = read(part.file);
    for (let i = 0; i < part.cards; i++) {
      const at = part.first + i;
      if (at % 60 && i && i !== part.cards - 1) continue;
      out.push({ id: META.sets[META.set[at]][0] + '-' + META.number[at], name: META.names[META.name[at]],
        row: bytes.subarray(i * ROW, (i + 1) * ROW).toString('hex') });
    }
  }
  return out;
}

/** Cards whose versions are in the build as records of their own: Shadowless ones, and ones with a patterned foil. */
const ENGLISH = ['base1-4', 'base1-2', 'base1-58', 'base1-1', 'base1-38', 'sv8pt5-44', 'sv8pt5-75', 'swsh45-18', 'sv3pt5-6', 'xy7-54'];
/** Bulbasaur and Nidorina of the Japanese 151, by product: plain, with a Poke Ball pattern and, the first, a Master Ball one. */
const JAPANESE = ['566346', '566375'];

const s = suite('catalogue');
const server = await serve();
const browser = await launch();

try {
  const app = await openApp(browser, server, { shards: true });
  const { page } = app;

  s.section('one entry per product');
  const cat = await page.evaluate(() => {
    const seen = new Map(), dup = [];
    for (const c of CARDS) {
      const pid = c.conditions && c.conditions.productId;
      if (pid == null) continue;
      if (seen.has(String(pid))) dup.push(seen.get(String(pid)) + ' / ' + c.id);
      else seen.set(String(pid), c.id);
    }
    return { total: CARDS.length, extra: CORPUS.extraLoaded, dup, note: (document.getElementById('corpus-extra') || {}).textContent || '',
      sets: new Set(CARDS.map((c) => (c.language || 'English') + ' ' + c.setName)).size };
  });
  s.check('no TCGplayer product appears twice once the shards have loaded', cat.dup.length === 0,
    cat.total + ' cards; ' + (cat.dup.slice(0, 3).join(', ') || 'no duplicates'));
  s.check('the shards still add the sets the page does not carry', cat.extra > 2500, '+' + cat.extra);
  // What came beside the page is what the files hold, less what was in twice.
  const figures = (cat.note.match(/\d[\d,]*/g) || []).map((n) => Number(n.replace(/,/g, '')));
  s.check('and the note counts the cards that came beside the page, and the sets there are in all',
    figures[0] === INDEX.cards + cat.extra && figures[1] === cat.sets, cat.note);

  s.section('each card as it was baked');
  const baked = bakedRows();
  const unpacked = await page.evaluate((ids) => {
    const at = new Map(CARDS.map((c) => [c.id, c]));
    const pack = (block, n, slot) => {
      let hex = '';
      for (let i = slot * n; i < (slot + 1) * n; i++) hex += (block[i] / 17).toString(16);
      return hex;
    };
    return ids.map((id) => { const c = at.get(id);
      return c ? { name: c.name, row: pack(FIELD.full, 16 * 22, c._f) + pack(FIELD.art, 16 * 16, c._f), known: FIELD.known[c._f] === 1 } : null; });
  }, baked.map((b) => b.id));
  const astray = baked.filter((b, i) => !unpacked[i] || !unpacked[i].known || unpacked[i].row !== b.row || unpacked[i].name !== b.name);
  s.check('every catalogue card asked for has the fingerprint the bake wrote for it, under its own name',
    baked.length > 300 && new Set(baked.map((b) => b.row)).size > 300 && astray.length === 0,
    baked.length + ' of ' + INDEX.cards + ' rows; ' + (astray.length ? astray.length + ' astray: ' + astray.slice(0, 5).map((b) => b.id).join(', ') : 'none astray'));

  s.section('a match lists each card once');
  // Told by what is printed on the card, not by the page's own idea of what is
  // one card: the same name and number in the same set. The older Japanese
  // cards print no number, so the set is needed, less what names its version.
  const lists = async (sources) => {
    const out = [];
    for (const [id, file] of sources) {
      out.push({ id, ...await page.evaluate(async (url) => {
        const c = document.createElement('canvas');
        c.width = RECTIFIED_WIDTH; c.height = RECTIFIED_HEIGHT;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(await __verify.image(url), 0, 0, c.width, c.height);
        const rect = x.getImageData(0, 0, c.width, c.height);
        const print = (e) => [e.card.language || 'English', nameKey(e.card), (e.card.number || '?') + '/' + (e.card.printedTotal || '?'),
          e.card.setName.replace(' (Shadowless)', '').replace(/^Scarlet & Violet (?=151$)/, '')].join(' ');
        const twice = (list) => list.map(print).filter((p, i, all) => all.indexOf(p) !== i);
        const list = identify(rect, 12).candidates;
        return { records: twice(matchCard(describeRectified(rect), 12)), twice: twice(list), n: list.length, top: list[0].card.id,
          share: list[0].probability };
      }, server.fixtureUrl(file)) });
    }
    return out;
  };
  const english = await lists(await Promise.all(ENGLISH.map(async (id) => [id, await scanOf(id)])));
  const inEnglish = (r) => r.twice.filter((p) => p.startsWith('English'));
  const wrong = english.filter((r) => inEnglish(r).length || r.top !== r.id);
  s.check('no two entries of a match are the same English card, though the build holds several records of some',
    english.every((r) => r.n >= 5) && english.filter((r) => r.records.length).length >= 5 && wrong.length === 0,
    wrong.length ? wrong.map((r) => r.id + ' → ' + r.top + ', twice: ' + (inEnglish(r).join(', ') || 'none')).join('; ')
      : english.length + ' lists; ' + english.filter((r) => r.records.length).length + ' had a card more than once before its records were put together');
  const japanese = await lists(await Promise.all(JAPANESE.map(async (p) => ['tcg-' + p,
    await cachedPicture('https://tcgplayer-cdn.tcgplayer.com/product/' + p + '_in_1000x1000.jpg')])));
  s.check('nor the same Japanese card, with and without its patterned foil', japanese.every((r) => r.records.length) &&
    [...japanese, ...english].every((r) => !r.twice.some((p) => p.startsWith('Japanese'))),
    [...japanese, ...english].filter((r) => r.twice.length).map((r) => r.id + ' at ' + r.share.toFixed(2) + ', twice: ' + r.twice.join(', ')).join('; ') || 'none twice');

  s.section('looked up by what is printed on it');
  const asked = await page.evaluate(() => {
    const ask = (query, limit = 10) => {
      const ms = [];
      let found;
      for (let i = 0; i < 3; i++) { const t = performance.now(); found = searchCards(query, limit); ms.push(performance.now() - t); }
      // The first of all prepares every card for searching, and is timed as it comes.
      const first = !asked.length;
      const r = { query, ms: first ? ms[0] : ms.sort((a, b) => a - b)[1], more: found.more,
        hits: found.hits.map((c) => ({ id: c.id, name: c.name, set: c.setName, number: c.number, total: c.printedTotal })) };
      asked.push(r);
      return r;
    };
    const asked = [];
    ask('charizard', 1000); ask('evolving skies', 1000); ask('4/102', 1000);
    ask('umbreon evolving skies', 1000); ask('Charizard 4/102'); ask('umbreon 215');
    ask('flabebe', 1000); ask('Flabébé', 1000); ask('pokemon catcher', 1000); ask('charizard zubat');
    ask('018/072');
    return { asked, all: {
      charizard: new Set(CARDS.filter((c) => /charizard/i.test(c.name)).map(family)).size,
      skies: new Set(CARDS.filter((c) => c.setName === 'Evolving Skies').map(family)).size,
    } };
  });
  const [name, set, number, words, exact, short, bare, accented, catcher, nothing, printed] = asked.asked;
  s.check('a name finds every card of that name, and no other', name.hits.length === asked.all.charizard && name.hits.length > 80 &&
    name.hits.every((c) => /charizard/i.test(c.name)), name.hits.length + ' of ' + asked.all.charizard);
  s.check('a set finds every card of that set', set.hits.length === asked.all.skies && set.hits.length > 200 && set.hits.every((c) => c.set === 'Evolving Skies'),
    set.hits.length + ' of ' + asked.all.skies);
  s.check('a number finds the cards that print it', number.hits.some((c) => c.id === 'base1-4') && number.hits.every((c) => c.number === '4' && c.total === 102),
    number.hits.map((c) => c.id).join(', '));
  s.check('several words must all be on the card: a name with a set, or with a number', words.hits.length >= 4 &&
    words.hits.every((c) => /umbreon/i.test(c.name) && c.set === 'Evolving Skies') && exact.hits.map((c) => c.id).join() === 'base1-4' &&
    short.hits.map((c) => c.id).join() === 'swsh7-215' && nothing.hits.length === 0,
    words.hits.length + ' Umbreon in Evolving Skies; ' + exact.query + ': ' + exact.hits.map((c) => c.id).join(', ') + '; ' + nothing.query + ': ' + nothing.hits.length);
  s.check('accents need not be typed, and may be', bare.hits.length >= 3 && bare.hits.every((c) => c.name.startsWith('Flabébé')) &&
    bare.hits.map((c) => c.id).join() === accented.hits.map((c) => c.id).join() && catcher.hits.length >= 5 && catcher.hits.every((c) => c.name.startsWith('Pokémon Catcher')),
    bare.hits.length + ' Flabébé, ' + catcher.hits.length + ' Pokémon Catcher');
  // Shining Fates prints 018/072; the build has it as 18 of 72.
  s.check('a number is found the way the card prints it, noughts and all', printed.hits.some((c) => c.id === 'swsh45-18'),
    printed.query + ': ' + (printed.hits.map((c) => c.id).join(', ') || 'nothing'));
  const slowest = asked.asked.reduce((a, b) => (b.ms > a.ms ? b : a));
  s.check('and every one of these is answered within 100 ms, over all the cards there are', cat.total > 20000 && slowest.ms < 100,
    cat.total + ' cards; the slowest, “' + slowest.query + '”, ' + slowest.ms.toFixed(0) + ' ms');

  s.section('what each card is sold as');
  const sold = await page.evaluate(() => {
    const by = new Map(), of = (id) => { const c = CARDS.find((k) => k.id === id); return c ? productOf(c) : 'no such card'; };
    for (const c of CARDS) { const p = productOf(c); if (p) by.set(p, (by.get(p) || new Set()).add(family(c))); }
    return { shared: [...by].filter(([, f]) => f.size > 1).map(([p, f]) => p + ': ' + [...f].join(' = ')), none: CARDS.filter((c) => !productOf(c)).length,
      radiant: of('bw11-RC22'), plain: of('bw11-28'), vault: of('sma-SV49'), promo: of('xyp-XY124') };
  });
  // Checked against TCGplayer's own lists by scripts/match-products.mjs. A card
  // with another's product has another's price, and one with none has no price.
  s.check('no two cards are one TCGplayer product, but for the Trainer Kits, which are sold that way',
    sold.shared.length <= 4 && sold.shared.every((x) => /: tk-/.test(x) && x.split(' = ').every((f, i) => i === 0 || f.startsWith('tk-'))), sold.shared.join('; ') || 'none');
  s.check('and all but a handful have one, the promos and the Shiny Vault among them', sold.none <= 20 && [sold.vault, sold.promo].every((p) => /^\d+$/.test(p)), sold.none + ' without');
  s.check('the two Reshirams of one set are two products', sold.radiant === '88712' && sold.plain === '88709', 'RC22 ' + sold.radiant + ', 28 ' + sold.plain);

  s.section('versioned, so a fix reaches a browser that cached the old files');
  const shardReq = server.requests.filter((p) => p.startsWith('/corpus/'));
  s.check('the shard index and shards are requested', shardReq.length >= 2, shardReq.length + ' requests');
  const urls = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\/corpus\/|\/catalogue\//.test(u)));
  s.check('every shard URL carries the shard version', urls.filter((u) => /\/corpus\//.test(u)).every((u) => /\?v=/.test(u)),
    urls.find((u) => /\/corpus\//.test(u)) || 'none');

  // The page asks by its own constant; the bake writes the version it made into
  // the index. Apart, a browser keeps the old names over the new fingerprints.
  const rows = urls.filter((u) => /\/catalogue\//.test(u));
  s.check('and every catalogue URL the version of the files that are there', rows.length === INDEX.parts.length + 3 &&
    rows.every((u) => new URL(u).searchParams.get('v') === INDEX.version), INDEX.version + '; ' + (rows.find((u) => new URL(u).searchParams.get('v') !== INDEX.version) || rows.length + ' files'));

  s.section('a card from 151 now reads as settled');
  const r = await scan(page, await photo('sv3pt5-6'));
  const top = r.summary && r.summary.top;
  s.check('Charizard ex (151) is named', top && top[0].id === 'sv3pt5-6', top && top.slice(0, 3).map((c) => c.id + ' ' + c.probability.toFixed(3)).join(', '));
  // The runner-up may share the name and number (the Japanese 151 Charizard ex
  // is #6/165 too) — what must not happen is the SAME product twice.
  const pair = await page.evaluate(() => LAST_RESULT.candidates.slice(0, 2).map((c) => ({
    pid: c.card.conditions && c.card.conditions.productId, lang: c.card.language || 'English', name: c.card.name,
    name90: c.nameProbability })));
  // Confident about the CARD, with no second copy of the same product beside
  // it. Which of its two printings — the English 151 or the Japanese SV2a,
  // the same picture with different words — is a separate question the camera
  // cannot settle (scripts/verify/suites/matching.mjs), so it is not held to
  // a 90% printing share: the duplicate split this guards was a different thing.
  s.check('confidently — no second copy of the same product beside it',
    top && pair[0].name90 >= 0.9 && pair[0].pid !== pair[1].pid,
    top && 'card ' + (pair[0].name90 || 0).toFixed(3) + '; printing ' + top[0].probability.toFixed(3) + ' then ' +
      (top[1] && top[1].id) + ' (products ' + pair.map((x) => x.pid).join(' / ') + ')');
  await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
  const worth = await textOf(page, '#sum-worth');
  const priceOpen = await page.evaluate(() => !document.getElementById('sec-price').hidden);
  s.check('so its price opens at once — asking which printing only between real printings',
    priceOpen && /\$/.test(worth) && (!/not which PRINTING/.test(worth) || (pair[1].name === pair[0].name && pair[1].lang !== pair[0].lang)),
    worth.slice(0, 100));

  await app.close();

  s.section('a part that does not arrive whole');
  const cut = await openApp(browser, server, { shards: true,
    beforeLoad: (p) => p.route('**/catalogue/part-2.bin*', (route) => route.fulfill({ status: 200, body: read('part-2.bin').subarray(0, 1000 * ROW) })) });
  const without = await cut.page.evaluate((ids) => ({ total: CARDS.length, own: CORPUS.cards0 + CORPUS.extraLoaded, failed: CATALOGUE.failed,
    there: ids.filter((id) => CARDS.some((c) => c.id === id)).length }), baked.map((b) => b.id));
  s.check('leaves the catalogue out altogether, not with a hole in it', without.failed && without.there === 0 && without.total === without.own,
    without.total + ' cards, ' + without.there + ' of them the catalogue\'s');
  const told = await textOf(cut.page, '#corpus-extra');
  s.check('and the page says that cards may go unrecognised', /did not load/.test(told) && /may not be recognised/.test(told), told);
  await cut.close();

  s.section('isolation');
  const errors = [...app.errors, ...cut.errors];
  s.check('no uncaught errors or unhandled rejections', errors.length === 0, errors[0]);
} finally {
  await browser.close();
  await server.close();
}
s.finish();
