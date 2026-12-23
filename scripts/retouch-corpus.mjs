/**
 * Bring the cards baked into docs/index.html, and the shards beside it, up to
 * date with what the page reads from them.
 *
 *  1. Fields nothing reads any more are dropped: the two 64-bit hashes, the
 *     colour signature, the coarse grid and the empty price series, 0.8 MB of
 *     the page. The matcher works from the two rank grids alone.
 *  2. The common Base Set print gets its own fingerprint and thumbnail. Every
 *     publisher's scans of Base Set are of the rare Shadowless 1st Edition,
 *     whose lettering and frame differ from the common print's — so a common
 *     card looked more like its Base Set 2 reprint, and all 22 tried were taken
 *     for one. TCGplayer has a picture of the common print of each card. The
 *     Shadowless prints have records of their own, which keep the scans.
 *
 *   node scripts/retouch-corpus.mjs [--images DIR]
 *
 * Rewrites docs/index.html in place, so rebuild it from the template first and
 * commit the two together: scripts/rebuild-scanner.mjs recovers the cards from
 * the committed page. Running it twice changes nothing.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { fingerprint } from './lib/fingerprint.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const IMAGES = resolve(arg('images', join(ROOT, '.cache', 'prints')));
const PAGE = join(ROOT, 'docs', 'index.html');
const DEAD = ['hashFull', 'hashArt', 'sig', 'gc', 'series'];
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

const strip = (card) => { let n = 0; for (const k of DEAD) if (k in card) { delete card[k]; n++; } return n; };

/* --- the page ------------------------------------------------------------- */

const page = readFileSync(PAGE, 'utf8');
const open = '<script type="application/json" id="corpus-data">';
const from = page.indexOf(open) + open.length, to = page.indexOf('</script>', from);
if (from < open.length || to < 0) throw new Error('no cards found in docs/index.html');
const corpus = JSON.parse(page.slice(from, to));
let dropped = 0;
for (const card of corpus.cards) dropped += strip(card);

mkdirSync(IMAGES, { recursive: true });
let printed = 0;
const without = [];
for (const card of corpus.cards.filter((c) => /^base1-/.test(c.id))) {
  const product = card.conditions && card.conditions.productId;
  if (!product) { without.push(card.id + ' ' + card.name); continue; }
  const file = join(IMAGES, product + '.jpg');
  if (!existsSync(file)) {
    const res = await fetch('https://tcgplayer-cdn.tcgplayer.com/product/' + product + '_in_1000x1000.jpg', { headers: { 'user-agent': 'card-catalogue-bake/1.0' } });
    if (!res.ok) { without.push(card.id + ' HTTP ' + res.status); continue; }
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const f = await fingerprint(file);
  card.gr = b64(f.full);
  card.ar = b64(f.art);
  card.thumb = b64(await sharp(file).resize({ width: 68 }).webp({ quality: 60 }).toBuffer());
  printed++;
}

// `<` is the only character that can start a closing tag inside the island.
const json = JSON.stringify(corpus).replace(/</g, '\\u003c');
writeFileSync(PAGE, page.slice(0, from) + json + page.slice(to));
console.log('page: ' + corpus.cards.length + ' cards, ' + dropped + ' dead fields dropped, ' + printed + ' Base Set cards given their common print; ' +
  ((to - from) / 1e6).toFixed(2) + ' MB -> ' + (json.length / 1e6).toFixed(2) + ' MB');
if (without.length) console.log('without a picture of the common print: ' + without.join(', '));

/* --- the shards ------------------------------------------------------------ */

const dir = join(ROOT, 'docs', 'corpus');
let shards = 0;
for (const name of readdirSync(dir).filter((f) => /^shard-\d+\.json$/.test(f))) {
  const text = readFileSync(join(dir, name), 'utf8'), body = JSON.parse(text);
  let n = 0;
  for (const card of body.cards) n += strip(card);
  if (!n) continue;
  writeFileSync(join(dir, name), JSON.stringify(body) + (text.endsWith('\n') ? '\n' : ''));
  shards++;
}
if (shards) console.log(shards + ' shards trimmed: bump SHARDS_VERSION in scripts/scanner-template.html');
