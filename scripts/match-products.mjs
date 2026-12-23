/**
 * Put every catalogue card beside the TCGplayer product it is sold as.
 *
 *   node scripts/match-products.mjs [--work DIR] [--dry]
 *
 * WHY. A card is priced, linked and looked up in the price archive by its
 * TCGplayer product number, and the card database the catalogue is baked from
 * gets some of those wrong and lacks others. Checked against TCGplayer's own
 * lists in December 2026: 20,600 agree on the number and the name, 26 were
 * another card's — the Radiant Collection Reshiram had the price of the plain
 * one — six were a special print's, and 803 had none, among them every XY and
 * Black & White promo.
 *
 * WHERE FROM. TCGplayer's product lists, by way of TCGCSV (one file per set,
 * free, no key). They are kept under --work, so running it again asks for
 * nothing; delete them to take in new sets.
 *
 * HOW. By set, number and name together. Which of TCGplayer's sets a set is
 * sold in is read off the cards that already agree. A card is only given a
 * product no other card has, whose number is its own and whose name is; a
 * promo sold in several versions gets the plainest of them, not the one
 * stamped for staff or finalists. What cannot be matched so is left without a
 * price and listed. A card the database has no picture of is recognised by
 * TCGplayer's, so where that was another card's its fingerprint is made again.
 *
 * Rewrites docs/catalogue in place and bumps the version in index.json. Afterwards run scripts/backfill-tcgcsv-history.mjs, which reads
 * the archive by these numbers, and set CATALOGUE_VERSION in the template.
 * Running it twice changes nothing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { catalogueRow, fingerprint } from './lib/fingerprint.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const WORK = resolve(arg('work', join(ROOT, '.cache', 'tcgcsv')));
const DRY = process.argv.includes('--dry');
const CATALOGUE = join(ROOT, 'docs', 'catalogue');
// Generic on purpose: a header sent to somebody else's server is no place for a name.
const HEADERS = { 'user-agent': 'card-catalogue-bake/1.0' };
const POKEMON = 'https://tcgcsv.com/tcgplayer/3/';

/* --- TCGplayer's lists ---------------------------------------------------- */

async function kept(file, url) {
  const path = join(WORK, file);
  if (!existsSync(path)) {
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    writeFileSync(path, await res.text());
  }
  return JSON.parse(readFileSync(path, 'utf8')).results;
}

mkdirSync(join(WORK, 'products'), { recursive: true });
const groups = await kept('groups.json', POKEMON + 'groups'), groupName = new Map(groups.map((g) => [g.groupId, g.name]));
const products = new Map(), queue = [...groups];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const g = queue.pop();
    for (const p of await kept('products/' + g.groupId + '.json', POKEMON + g.groupId + '/products')) {
      const number = ((p.extendedData || []).find((e) => e.name === 'Number') || {}).value || '';
      products.set(p.productId, { id: p.productId, name: p.name, group: p.groupId, number });
    }
  }
}));

/* --- the two spellings of one card ----------------------------------------- */

/** "RC018/RC25" and "RC18" are one number, "007/102" and "7" another. */
const numberOf = (n) => String(n || '').split('/')[0].trim().toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1').replace(/[^A-Z0-9]/g, '');
/** A name without its accents, its punctuation and what TCGplayer adds to it: "Tropical Beach - BW28 (Worlds 11) [Staff]". */
const plain = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/♂/g, ' m').replace(/♀/g, ' f')
  .replace(/☆/g, ' star').replace(/δ/g, ' ').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/ - .*$/, ' ');
const nameOf = (n) => plain(n).replace(/[^a-z0-9]+/g, '');
const sameName = (a, b) => {
  const x = nameOf(a), y = nameOf(b);
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)));
};
/** "Unit Energy GrassFireWater" and "Unit Energy GRW": a word in common will do, where the number leaves only one candidate. */
const shareWord = (a, b) => { const words = new Set(plain(b).split(/[^a-z]+/).filter((w) => w.length >= 4)); return plain(a).split(/[^a-z]+/).some((w) => words.has(w)); };
/** The plainest version first: nothing in brackets but that it was given to everyone who took part, then the fewest words about it. */
const fuss = (p) => (/\[(?!Participation)/.test(p.name) ? 1000 : 0) + (/\(|\[/.test(p.name) ? 100 : 0) + p.name.length;

/* --- the catalogue ---------------------------------------------------------- */

const meta = JSON.parse(readFileSync(join(CATALOGUE, 'cards.json'), 'utf8'));
const cards = meta.number.map((number, at) => ({ at, number, name: meta.names[meta.name[at]], set: meta.sets[meta.set[at]][0], product: meta.product[at] || 0 }));
const bySet = new Map();
for (const c of cards) { if (!bySet.has(c.set)) bySet.set(c.set, []); bySet.get(c.set).push(c); }

// The build's own cards came from TCGplayer; what they are sold as is taken, and is never a catalogue card's as well.
const page = readFileSync(join(ROOT, 'docs', 'index.html'), 'utf8'), open = page.indexOf('id="corpus-data">') + 'id="corpus-data">'.length;
const own = new Set(JSON.parse(page.slice(open, page.indexOf('</script>', open))).cards.map((c) => c.conditions && Number(c.conditions.productId)).filter(Boolean));

const byNumber = new Map();
for (const p of products.values()) {
  const k = numberOf(p.number);
  if (!byNumber.has(k)) byNumber.set(k, []);
  byNumber.get(k).push(p);
}
const agrees = (c) => { const p = products.get(c.product); return !!p && numberOf(p.number) === numberOf(c.number); };

const changes = [], left = [];
const taken = new Set([...own, ...cards.filter(agrees).map((c) => c.product)]);
/** Not a card on its own: an oversized one, or a copy with another back. */
const NOT_THESE = /jumbo|world championship decks/i;

for (const [set, list] of bySet) {
  // A few sets are numbered their own way here (the Classic Collections are 1 to 25); those are matched by name alone.
  const sold = list.filter((c) => products.has(c.product)), ownNumbers = sold.length > 4 && sold.filter(agrees).length < sold.length / 2;
  if (ownNumbers) for (const c of sold) taken.add(c.product);
  const isOwn = (c) => !own.has(c.product);
  const count = new Map();
  for (const c of sold) if (ownNumbers || agrees(c)) { const g = products.get(c.product).group; count.set(g, (count.get(g) || 0) + 1); }
  const all = [...count.values()].reduce((a, b) => a + b, 0);
  const home = new Set([...count].filter(([, n]) => n >= Math.max(1, all * 0.05)).map(([g]) => g));
  // The Radiant Collections and the Shiny Vault are sets of their own to TCGplayer.
  const main = [...home].map((g) => groupName.get(g));
  for (const g of groups) if (main.some((m) => g.name.startsWith(m + ':'))) home.add(g.groupId);

  for (const c of list) {
    const p = products.get(c.product), fits = p && isOwn(c) && (ownNumbers ? home.has(p.group) : agrees(c));
    if (fits && home.has(p.group)) continue;
    const near = (ownNumbers ? [...products.values()].filter((q) => home.has(q.group) && nameOf(q.name) === nameOf(c.name)) : byNumber.get(numberOf(c.number)) || [])
      .filter((q) => !taken.has(q.id) && !NOT_THESE.test(groupName.get(q.group)));
    const here = near.filter((q) => home.has(q.group));
    let pick = here.filter((q) => sameName(c.name, q.name));
    if (!pick.length && here.length === 1 && shareWord(c.name, here[0].name)) pick = here;
    if (!pick.length && !fits) {
      const elsewhere = near.filter((q) => sameName(c.name, q.name));
      if (new Set(elsewhere.map((q) => q.group)).size === 1) pick = elsewhere;
    }
    if (!pick.length) { if (!fits) left.push(c); continue; }
    const best = pick.sort((a, b) => fuss(a) - fuss(b))[0];
    taken.add(best.id);
    changes.push({ c, from: p, to: best });
  }
}

/* --- written down ------------------------------------------------------------- */

/** What a special print is called, where the card had been given its product: it stays, as a version of the card. */
const SPECIAL = [[/prize pack/i, 'Prize Pack stamp'], [/deck exclusives/i, 'Theme deck print']];
const tally = { missing: 0, wrong: 0, special: 0 };
for (const { c, from, to } of changes) {
  const kind = !from ? 'missing' : agrees({ ...c, product: from.id }) && !own.has(from.id) ? 'special' : 'wrong';
  tally[kind]++;
  if (kind !== 'missing') console.log('  ' + kind.padEnd(8), c.set + '-' + c.number, c.name, '·', from.id, from.name, from.number, '→', to.id, to.name, to.number, '(' + groupName.get(to.group) + ')');
  meta.product[c.at] = to.id;
  const also = (meta.also[c.at] || []).filter(([id]) => id !== to.id && (kind !== 'wrong' || id !== from.id));
  const label = kind === 'special' && (SPECIAL.find(([re]) => re.test(groupName.get(from.group))) || [])[1];
  if (label && !also.some(([id]) => id === from.id)) also.push([from.id, label]);
  if (also.length) meta.also[c.at] = also; else delete meta.also[c.at];
}
const without = meta.product.filter((p) => !p).length;
console.log(cards.length + ' cards: ' + tally.missing + ' given a product, ' + tally.wrong + ' had another card\'s, ' + tally.special + ' a special print\'s; ' + without + ' are left without one');
if (left.length) console.log('  not matched: ' + left.map((c) => c.set + '-' + c.number + ' ' + c.name).join(', '));

if (!DRY && changes.length) {
  writeFileSync(join(CATALOGUE, 'cards.json'), JSON.stringify(meta));
  const index = JSON.parse(readFileSync(join(CATALOGUE, 'index.json'), 'utf8')), noImage = new Set(meta.noImage);
  for (const { c, from, to } of changes.filter(({ c, from }) => from && noImage.has(c.at))) {
    const res = await fetch('https://tcgplayer-cdn.tcgplayer.com/product/' + to.id + '_in_1000x1000.jpg', { headers: HEADERS });
    if (!res.ok) { console.log('  NO PICTURE of ' + c.set + '-' + c.number + ' ' + c.name + ' (HTTP ' + res.status + '): it is still known by that of ' + from.name + ' ' + from.number); continue; }
    const part = index.parts.findLast((p) => p.first <= c.at), path = join(CATALOGUE, part.file), rows = readFileSync(path);
    rows.set(catalogueRow(await fingerprint(Buffer.from(await res.arrayBuffer()))), (c.at - part.first) * index.bytesPerCard);
    writeFileSync(path, rows);
    console.log('  known by its own picture now: ' + c.set + '-' + c.number + ' ' + c.name);
  }
  // A new version on the same day still has to be a new version.
  const today = new Date().toISOString().slice(0, 10), same = index.version.startsWith(today);
  index.version = same ? today + '.' + ((Number(index.version.split('.')[1]) || 1) + 1) : today;
  index.products = 'TCGplayer, via TCGCSV, ' + today;
  writeFileSync(join(CATALOGUE, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  console.log('now run scripts/backfill-tcgcsv-history.mjs, and set CATALOGUE_VERSION in scripts/scanner-template.html to ' + index.version);
}
