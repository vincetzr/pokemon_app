/**
 * Remove shard cards that duplicate a card the page already carries.
 *
 *   node scripts/dedupe-shards.mjs           rewrite docs/corpus in place
 *   node scripts/dedupe-shards.mjs --check   exit 1 if any duplicate remains
 *
 * The page's own cards carry pokemontcg.io ids (sv3pt5-6) and the shards carry
 * TCGplayer ones (tcg-502558), so build-shards.mjs — which skipped on the id
 * alone — let 546 TCGplayer PRODUCTS in twice: every card in 151, Prismatic
 * Evolutions and Crown Zenith. The two copies split each match between them,
 * nothing in those sets could clear the 90% bar, and the summary asked the
 * reader to choose between two entries for one card.
 *
 * build-shards.mjs now checks the product as well, but its input bake no
 * longer exists, so the committed shards are filtered here instead. The
 * page's copy is the one kept: it has an official hi-res image to compare
 * against. The page also skips duplicates when it loads shards, so a browser
 * holding the old files is covered too.
 */
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'docs', 'corpus');
const PER_SHARD = 400;
const CHECK = process.argv.includes('--check');

const html = readFileSync(join(ROOT, 'docs', 'index.html'), 'utf8');
const m = html.match(/<script type="application\/json" id="corpus-data">([\s\S]*?)<\/script>/);
if (!m) throw new Error('no corpus island in docs/index.html');
const island = JSON.parse(m[1].replace(/\\u003c/g, '<'));
const pageProducts = new Set();
const pageIds = new Set();
for (const c of island.cards) {
  pageIds.add(c.id);
  if (c.conditions && c.conditions.productId != null) pageProducts.add(String(c.conditions.productId));
}

const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8'));
const all = [];
for (const name of index.shards) all.push(...JSON.parse(readFileSync(join(DIR, name), 'utf8')).cards);

const seen = new Set();
const kept = [];
let dupes = 0;
for (const c of all) {
  const pid = c.conditions && c.conditions.productId != null ? String(c.conditions.productId) : null;
  if (pageIds.has(c.id) || (pid && (pageProducts.has(pid) || seen.has(pid)))) { dupes++; continue; }
  if (pid) seen.add(pid);
  kept.push(c);
}

if (CHECK) {
  console.log(dupes ? dupes + ' duplicate shard card(s) remain' : 'no duplicate products between the page and its shards');
  process.exit(dupes ? 1 : 0);
}
if (!dupes) { console.log('nothing to remove'); process.exit(0); }

for (const name of readdirSync(DIR)) if (/^shard-\d+\.json$/.test(name)) unlinkSync(join(DIR, name));
const shards = [];
for (let i = 0; i < kept.length; i += PER_SHARD) {
  const name = `shard-${String(shards.length).padStart(3, '0')}.json`;
  writeFileSync(join(DIR, name), JSON.stringify({ cards: kept.slice(i, i + PER_SHARD) }));
  shards.push(name);
}
const sets = [...new Set(kept.map((c) => c.setName))];
writeFileSync(join(DIR, 'index.json'), JSON.stringify({ cards: kept.length, setCount: sets.length, sets, shards }, null, 1));
console.log(`removed ${dupes} duplicate products; ${kept.length} shard cards in ${shards.length} shards across ${sets.length} sets`);
console.log('bump SHARDS_VERSION in scripts/scanner-template.html, then npm run rebuild:scanner');
