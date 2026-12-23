/**
 * Bake the catalogue: a fingerprint of every physical English card.
 *
 *   git clone --depth 1 https://github.com/tcgdex/cards-database .cache/tcgdex/db
 *   node scripts/bake-catalogue.mjs [--db DIR] [--images DIR] [--rate 12] [--offline]
 *
 * WHY. The page carries 2,148 cards and its shards 2,883 more — 27 sets out of
 * some two hundred. A card from any other set could not be named at all: the
 * scanner would show the nearest wrong ones and say it was not sure, which is
 * honest and useless. This bakes the rest.
 *
 * WHERE FROM. TCGdex, an open card database (MIT) with a public image server
 * and API. The database supplies names, numbers, sets, rarities and TCGplayer
 * product ids; the images are fetched once, here, slowly, and only a
 * fingerprint of each is kept. The few hundred cards TCGdex has no picture of —
 * the Shiny Vault, the Trainer Galleries, Dragon Majesty — are read from
 * TCGplayer's product pictures, which the page already uses as references.
 *
 * WHAT IT WRITES, beside the page in docs/catalogue/:
 *
 *   index.json   versions, counts and the list of parts
 *   cards.json   names, numbers, sets, rarities, product ids — column by column,
 *                because 16,000 objects with the same eleven keys are mostly keys
 *   part-N.bin   the fingerprints, 304 bytes a card (see ROW below)
 *   alias.json   which TCGdex card each card ALREADY in the build is, so its
 *                live price can be looked up — and its name as printed, where
 *                the one in the build has lost an accent or an apostrophe
 *
 * A card the build already has is not written twice: two entries for one card
 * split every match between them, which is what happened with 151, Prismatic
 * Evolutions and Crown Zenith once.
 *
 * ROW. The two rank grids the page compares — the whole card at 16 by 22, the
 * art window at 16 by 16 — at four bits a cell. Sixteen levels instead of 256
 * lose nothing that can be measured (scripts/verify/suites/catalogue.mjs holds
 * it to that) and halve what a phone has to download.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { BYTES, fingerprint } from './lib/fingerprint.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const DB = resolve(arg('db', join(ROOT, '.cache/tcgdex/db')));
const IMAGES = resolve(arg('images', join(ROOT, '.cache/tcgdex/img')));
const RATE = Number(arg('rate', '12'));       // image requests a second, at most
/** Use the images already on disk and ask no server for anything. */
const OFFLINE = process.argv.includes('--offline');
const OUT = join(ROOT, 'docs/catalogue');
const PART_CARDS = 4600;

/** Digital-only sets (Pokemon TCG Pocket). Nothing to hold, nothing to scan. */
const DIGITAL_SERIE = 'tcgp';

const log = (...a) => console.log(...a);
const fileFor = (id) => id.replace(/[^A-Za-z0-9.\-]/g, '_');

/* ------------------------------------------------------------------------ */
/* The database: one TypeScript module per card, read without running a build */
/* ------------------------------------------------------------------------ */

/** What sets one version of a card apart from the ordinary one, in words. */
function treatment(v) {
  const FOIL = { pokeball: 'Poké Ball pattern', masterball: 'Master Ball pattern', greatball: 'Great Ball pattern', ultraball: 'Ultra Ball pattern' };
  const words = (t) => String(t).replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const parts = [];
  if (v.foil) parts.push(FOIL[v.foil] || words(v.foil) + ' foil');
  if (v.subtype && v.subtype !== 'unlimited') parts.push(words(v.subtype));
  for (const s of v.stamp || []) parts.push(s === '1st-edition' ? '1st Edition' : words(s) + ' stamp');
  return parts.join(', ') || ({ holo: 'Holofoil', reverse: 'Reverse Holofoil', normal: 'Normal' }[v.type] || 'Other') + ' (separate release)';
}

function readDatabase() {
  const load = (file, parent) => {
    const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' });
    const m = { exports: {} };
    new Function('module', 'exports', 'require', code)(m, m.exports, () => ({ __esModule: true, default: parent }));
    return m.exports.default;
  };
  const sets = [], cards = [];
  const data = join(DB, 'data');
  for (const s of readdirSync(data)) {
    if (!statSync(join(data, s)).isDirectory()) continue;
    const serie = load(join(data, s + '.ts'), {});
    if (serie.id === DIGITAL_SERIE) continue;
    for (const f of readdirSync(join(data, s))) {
      if (!f.endsWith('.ts')) continue;
      const set = load(join(data, s, f), serie);
      const dir = join(data, s, f.slice(0, -3));
      if (!existsSync(dir)) continue;
      const date = typeof set.releaseDate === 'string' ? set.releaseDate
        : set.releaseDate && (set.releaseDate.en || Object.values(set.releaseDate)[0]) || '';
      const at = sets.length;
      let n = 0;
      for (const cf of readdirSync(dir)) {
        if (!cf.endsWith('.ts')) continue;
        const c = load(join(dir, cf), set);
        if (!c.name || !c.name.en) continue;      // never printed in English
        const localId = cf.slice(0, -3);
        // The card's own product first, then any other sold under the same
        // number — a Poke Ball pattern, a staff stamp — with what it is.
        const products = [], also = [];
        for (const v of [...(Array.isArray(c.variants) ? c.variants : []), c]) {
          const p = v.thirdParty && v.thirdParty.tcgplayer;
          if (!p || v.size === 'jumbo' || products.includes(p) || also.some((x) => x[0] === p)) continue;
          if (!products.length) products.push(p); else also.push([p, treatment(v)]);
        }
        cards.push({ id: set.id + '-' + localId, localId, name: c.name.en, set: at, rarity: c.rarity && c.rarity !== 'None' ? c.rarity : '', products, also });
        n++;
      }
      if (n) sets.push({ id: set.id, name: set.name.en || Object.values(set.name)[0], serie: serie.id, date, official: (set.cardCount && set.cardCount.official) || 0 });
    }
  }
  // Oldest first, then as numbered: the order the page searches and lists in.
  const num = (x) => { const m = /\d+/.exec(x); return m ? Number(m[0]) : 1e6; };
  const order = sets.map((_, i) => i).sort((a, b) => sets[a].date.localeCompare(sets[b].date) || sets[a].id.localeCompare(sets[b].id));
  const rank = new Map(order.map((o, i) => [o, i]));
  cards.sort((a, b) => rank.get(a.set) - rank.get(b.set) || num(a.localId) - num(b.localId) || a.localId.localeCompare(b.localId));
  for (const c of cards) c.set = rank.get(c.set);
  return { sets: order.map((i) => sets[i]), cards };
}

/* ------------------------------------------------------------------------ */
/* Images: fetched once, politely, and resumable                              */
/* ------------------------------------------------------------------------ */

const localImage = (id) => ['webp', 'jpg'].map((e) => join(IMAGES, fileFor(id) + '.' + e)).find((f) => existsSync(f) && statSync(f).size > 500) || null;

async function fetchImages(jobs) {
  const list = join(IMAGES, '.fetch.cfg'), BATCH = 120;
  mkdirSync(IMAGES, { recursive: true });
  for (let i = 0; i < jobs.length; i += BATCH) {
    const part = jobs.slice(i, i + BATCH), started = Date.now();
    writeFileSync(list, part.map(([url, file]) => `url = "${url}"\noutput = "${file}"`).join('\n') + '\n');
    spawnSync('curl', ['-sS', '--parallel', '--parallel-max', '6', '--fail', '--retry', '3', '--retry-delay', '2',
      '--connect-timeout', '20', '--max-time', '60', '--config', list], { stdio: ['ignore', 'ignore', 'ignore'] });
    const wait = (part.length / RATE) * 1000 - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    log('  images', i + part.length, '/', jobs.length);
  }
}

/** Every card's image, from TCGdex where it has one and TCGplayer where it has not. */
async function gatherImages(cards) {
  if (!OFFLINE) await fetchMissing(cards);
  for (const c of cards) {
    c.file = localImage(c.id);
    // Which server can show it later: the one it was read from.
    c.onTcgdex = !!c.file && c.file.endsWith('.webp');
  }
}

async function fetchMissing(cards) {
  const res = JSON.parse(execFileSync('curl', ['-sS', '--fail', '--max-time', '120', 'https://api.tcgdex.net/v2/en/cards'], { maxBuffer: 1 << 26 }));
  const has = new Map(res.filter((c) => c.image).map((c) => [c.id, c.image]));
  const first = [], second = [];
  for (const c of cards) {
    if (!localImage(c.id) && has.has(c.id)) first.push([has.get(c.id) + '/low.webp', join(IMAGES, fileFor(c.id) + '.webp')]);
  }
  await fetchImages(first);
  for (const c of cards) {
    if (!localImage(c.id) && c.products.length) {
      second.push(['https://tcgplayer-cdn.tcgplayer.com/product/' + c.products[0] + '_in_1000x1000.jpg', join(IMAGES, fileFor(c.id) + '.jpg')]);
    }
  }
  await fetchImages(second);
}

/* ------------------------------------------------------------------------ */
/* What the build already has                                                 */
/* ------------------------------------------------------------------------ */

function existingCards() {
  const page = readFileSync(join(ROOT, 'docs/index.html'), 'utf8');
  const m = page.match(/<script type="application\/json" id="corpus-data">([\s\S]*?)<\/script>/);
  const out = JSON.parse(m[1]).cards;
  const dir = join(ROOT, 'docs/corpus');
  for (const f of readdirSync(dir).filter((x) => /^shard-/.test(x)).sort()) out.push(...JSON.parse(readFileSync(join(dir, f), 'utf8')).cards);
  return out;
}

const plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The page's nameKey: the same card under two spellings. */
const loose = (t) => String(t || '').replace(/♂/g, ' m').replace(/♀/g, ' f').replace(/\(.*?\)/g, ' ').normalize('NFD')
  .replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^basic (?=.*energy$)/, '');
const digits = (t) => String(t || '').toLowerCase().replace(/^0+(?=\w)/, '').replace(/^([a-z]+)0+(?=\d)/, '$1');

/** An existing card's name as the page shows it: without the finish and the number TCGplayer appends (tidyName there). */
const spelled = (name) => name.replace(/\s+(poke ball pattern|master ball pattern|mirror holofoil|reverse holofoil|red cheeks|metal card)$/i, '').replace(/(?:\s+\d{2,3}){2,}$/, '');

/**
 * Which TCGdex card each existing card is.
 *
 * By TCGplayer product where both name one, because that is an exact join; and
 * then checked, because a wrong product id in either database would put one
 * card's live price under another. The collector number has to agree. What has
 * no product, or disagrees, is matched on name, number and set size together.
 */
function aliases(existing, cards, sets) {
  const byProduct = new Map(), byKey = new Map();
  for (const c of cards) {
    for (const p of [...c.products, ...c.also.map((x) => x[0])]) { if (!byProduct.has(p)) byProduct.set(p, []); byProduct.get(p).push(c); }
    const k = plain(c.name) + '|' + digits(c.localId) + '|' + sets[c.set].official;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(c);
  }
  const alias = new Map(), odd = [];
  for (const e of existing) {
    if (e.language && e.language !== 'English') continue;
    const pid = e.conditions && e.conditions.productId;
    const near = (c) => digits(c.localId) === digits(e.number);
    const hits = (pid != null && byProduct.get(Number(pid))) || [];
    let hit = hits.find((c) => near(c) && plain(c.name) === plain(e.name)) || hits.find(near) || null;
    if (!hit) {
      const same = byKey.get(plain(e.name) + '|' + digits(e.number) + '|' + (e.printedTotal || 0)) || [];
      hit = same.length === 1 ? same[0] : null;
    }
    if (hit) alias.set(e.id, spelled(e.name) !== hit.name && loose(spelled(e.name)) === loose(hit.name) ? [hit.id, hit.name] : hit.id);
    else odd.push(e.id + ' ' + e.name + ' ' + e.number + '/' + e.printedTotal + ' ' + e.setName);
  }
  return { alias, odd };
}

/* ------------------------------------------------------------------------ */

const nibbles = (bytes, out, at) => {
  for (let i = 0; i < bytes.length; i += 2) out[at + (i >> 1)] = (Math.round(bytes[i] / 17) << 4) | Math.round(bytes[i + 1] / 17);
  return at + (bytes.length >> 1);
};
/** What the cache keeps of each image: every part any version of the matcher has used. */
const PACKED = BYTES.hash + BYTES.sig + (BYTES.full + BYTES.art + BYTES.coarse) / 2;
/** What is shipped: the two rank grids out of the middle of it. */
const ROW_AT = BYTES.hash + BYTES.sig, ROW = (BYTES.full + BYTES.art) / 2;

const { sets, cards } = readDatabase();
log('database:', cards.length, 'English cards in', sets.length, 'sets');
await gatherImages(cards);
const pictured = cards.filter((c) => c.file);
log('pictured:', pictured.length, '(' + pictured.filter((c) => !c.onTcgdex).length + ' from TCGplayer), without a picture:', cards.length - pictured.length);

const existing = existingCards();
const { alias, odd } = aliases(existing, cards, sets);
const taken = new Set([...alias.values()].map((a) => (Array.isArray(a) ? a[0] : a)));
log('already in the build:', existing.length, 'cards;', alias.size, 'matched to a TCGdex card,', odd.length, 'English ones not:', odd.slice(0, 8).join(' · '));

const fresh = pictured.filter((c) => !taken.has(c.id));
log('new:', fresh.length);

// Fingerprints, cached by image so a second run costs seconds.
const CACHE = join(IMAGES, '.fingerprints.bin'), CACHE_IDS = join(IMAGES, '.fingerprints.txt');
const cached = new Map();
if (existsSync(CACHE) && existsSync(CACHE_IDS)) {
  const ids = readFileSync(CACHE_IDS, 'utf8').split('\n').filter(Boolean), bin = readFileSync(CACHE);
  if (bin.length === ids.length * PACKED) ids.forEach((id, i) => cached.set(id, bin.subarray(i * PACKED, (i + 1) * PACKED)));
  else { rmSync(CACHE); rmSync(CACHE_IDS); }
}
const todo = pictured.filter((c) => !cached.has(c.id));
let next = 0, bad = [];
const t0 = Date.now();
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < todo.length) {
    const c = todo[next++];
    try {
      const f = await fingerprint(c.file);
      const row = new Uint8Array(PACKED);
      row.set(f.hash, 0); row.set(f.sig, BYTES.hash);
      nibbles(f.coarse, row, nibbles(f.art, row, nibbles(f.full, row, BYTES.hash + BYTES.sig)));
      cached.set(c.id, row);
      appendFileSync(CACHE, row); appendFileSync(CACHE_IDS, c.id + '\n');
    } catch (err) { bad.push(c.id + ': ' + err.message.slice(0, 60)); }
  }
}));
if (todo.length) log('fingerprinted', todo.length - bad.length, 'in', Math.round((Date.now() - t0) / 1000) + 's', bad.length ? 'unreadable: ' + bad.join(' · ') : '');

const ready = fresh.filter((c) => cached.has(c.id));
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^(index|cards|alias|part-\d+)\.(json|bin)$/.test(f)) rmSync(join(OUT, f));

const parts = [];
for (let i = 0; i < ready.length; i += PART_CARDS) {
  const slice = ready.slice(i, i + PART_CARDS), buf = Buffer.alloc(slice.length * ROW);
  slice.forEach((c, k) => buf.set(cached.get(c.id).subarray(ROW_AT, ROW_AT + ROW), k * ROW));
  const file = 'part-' + parts.length + '.bin';
  writeFileSync(join(OUT, file), buf);
  parts.push({ file, first: i, cards: slice.length });
}

const index = (list) => { const seen = new Map(); return { of: (v) => { if (!seen.has(v)) { seen.set(v, list.length); list.push(v); } return seen.get(v); } }; };
const names = [], rarities = [], usedSets = [];
const nameOf = index(names), rarityOf = index(rarities), setOf = index(usedSets);
const rows = ready.map((c) => ({ s: setOf.of(c.set), n: nameOf.of(c.name), r: rarityOf.of(c.rarity), l: c.localId, p: c.products[0] || 0, i: c.onTcgdex ? 1 : 0 }));
writeFileSync(join(OUT, 'cards.json'), JSON.stringify({
  sets: usedSets.map((i) => [sets[i].id, sets[i].name, sets[i].date, sets[i].official, sets[i].serie]),
  // Which series each set is filed under — part of every picture's address,
  // including those of the cards the build already had.
  series: Object.fromEntries(sets.map((x) => [x.id, x.serie])),
  names, rarities,
  set: rows.map((r) => r.s), name: rows.map((r) => r.n), rarity: rows.map((r) => r.r),
  number: rows.map((r) => r.l), product: rows.map((r) => r.p),
  // The cards TCGdex has no picture of, by position: they are shown from TCGplayer.
  noImage: rows.flatMap((r, i) => (r.i ? [] : [i])),
  // Other versions sold under the same number, by position: [[product, what it is], ...].
  also: Object.fromEntries(ready.flatMap((c, i) => (c.also.length ? [[i, c.also]] : []))),
}));
writeFileSync(join(OUT, 'alias.json'), JSON.stringify(Object.fromEntries([...alias].sort((a, b) => (a[0] < b[0] ? -1 : 1)))));

let commit = '';
try { commit = execFileSync('git', ['-C', DB, 'log', '-1', '--format=%h %cs']).toString().trim(); } catch { /* not a clone */ }
const stamp = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, 'index.json'), JSON.stringify({
  version: stamp, source: 'TCGdex cards-database ' + commit, cards: ready.length, sets: usedSets.length,
  bytesPerCard: ROW, parts, meta: 'cards.json', alias: 'alias.json',
}, null, 1) + '\n');

const size = (f) => statSync(join(OUT, f)).size;
log('wrote docs/catalogue:', ready.length, 'cards from', usedSets.length, 'sets,',
  (parts.reduce((s, p) => s + size(p.file), 0) / 1e6).toFixed(1) + ' MB of fingerprints,', (size('cards.json') / 1e6).toFixed(2) + ' MB of names,', (size('alias.json') / 1e3).toFixed(0) + ' kB of aliases');
log('now set CATALOGUE_VERSION in scripts/scanner-template.html to', stamp);
