/**
 * Rebuild docs/index.html from the template WITHOUT re-baking the corpus.
 *
 *   npm run rebuild:scanner          write docs/index.html from the current template
 *   npm run rebuild:scanner -- --check   exit 1 if docs/index.html is out of date
 *
 * Why this exists. `npm run build:scanner` is the full build, and it needs
 * /tmp/bake/corpus.json — a bake that fetches thousands of card images from an
 * API that answers roughly three requests in ten. That file does not survive a
 * fresh checkout or a container restart, so for anyone editing the page rather
 * than the data, the documented build path simply does not run.
 *
 * Every value the full build injects is already in the committed page: the
 * corpus island, the card count, the bake date and the served URL. This
 * recovers them from there and injects them into the CURRENT template, with
 * the same substitution rules build-scanner.mjs uses.
 *
 * It refuses to write unless it can prove it understood the committed page:
 * the values it recovered, substituted back into the COMMITTED template, must
 * reproduce the committed page byte for byte. A misaligned extraction cannot
 * pass that check, so it cannot quietly write a page with a truncated corpus
 * or a placeholder value spliced into the wrong place.
 *
 * Nor does it throw a new bake away. A page on disk with other cards than the
 * committed one comes from a full build that is not committed yet: that page
 * passes --check if it matches the template, and is only overwritten with the
 * committed cards on --force.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { numbered, unnumbered, versionOf } from './page-build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = resolve(ROOT, 'scripts/scanner-template.html');
const OUT = resolve(ROOT, 'docs/index.html');
const VERSION = resolve(ROOT, 'docs/version.json');
const CHECK = process.argv.includes('--check');
const FORCE = process.argv.includes('--force');

/** The placeholders build-scanner.mjs fills, and how: the corpus once, the rest everywhere. */
const ONCE = ['__CORPUS__'];
const EVERYWHERE = ['__CARDCOUNT__', '__BAKEDATE__', '__SCANNERURL__'];
const ALL = [...ONCE, ...EVERYWHERE];
const TOKEN = new RegExp('(' + ALL.join('|') + ')', 'g');

const git = (args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');

/** Same substitution, in the same order, as build-scanner.mjs. */
function substitute(template, v) {
  return template
    .replace('__CORPUS__', () => v.__CORPUS__)
    .replace(/__CARDCOUNT__/g, () => v.__CARDCOUNT__)
    .replace(/__BAKEDATE__/g, () => v.__BAKEDATE__)
    .replace(/__SCANNERURL__/g, () => v.__SCANNERURL__);
}

/**
 * Recover each placeholder's value by walking the built page against the
 * template's static text. Whatever lies between two pieces of static text is
 * the value of the placeholder that sat between them in the template.
 */
function extract(template, built) {
  const parts = template.split(TOKEN);          // static, token, static, token, ..., static
  const values = {};
  let cursor = 0;
  if (!built.startsWith(parts[0])) throw new Error('the committed page does not start with the template header');
  cursor = parts[0].length;
  for (let i = 1; i < parts.length; i += 2) {
    const token = parts[i];
    const next = parts[i + 1];
    // An empty trailing segment means the placeholder runs to the end of file.
    const end = next.length ? built.indexOf(next, cursor) : built.length;
    if (end < 0) throw new Error('could not find the text after ' + token + ' in the committed page');
    const value = built.slice(cursor, end);
    if (token in values && values[token] !== value) {
      throw new Error(token + ' has two different values in the committed page');
    }
    values[token] = value;
    cursor = end + next.length;
  }
  for (const t of ONCE) {
    if (!(t in values)) throw new Error('placeholder ' + t + ' does not appear in the committed template');
  }
  return values;
}

const committedTemplate = git(['show', 'HEAD:scripts/scanner-template.html']);
const committedPage = unnumbered(git(['show', 'HEAD:docs/index.html']));
const values = extract(committedTemplate, committedPage);

// THE GUARD. Not "does it look right" — does it reproduce the committed page exactly.
if (substitute(committedTemplate, values) !== committedPage) {
  console.error('Refusing to write: the recovered values do not reproduce the committed docs/index.html.');
  console.error('Either the committed page was not built from the committed template, or the');
  console.error('extraction misaligned. Run the full `npm run build:scanner` instead.');
  process.exit(2);
}

const template = readFileSync(TEMPLATE, 'utf8');
// A placeholder may be dropped from the page, but not brought back: the value
// is recovered from the committed page, which no longer has it.
for (const t of ALL) {
  if (template.includes(t) && !(t in values)) {
    throw new Error(t + ' is new to the template, so its value cannot be recovered: run the full `npm run build:scanner`');
  }
}
const { page: out, build } = numbered(substitute(template, values));

// The invariants build-scanner.mjs enforces, enforced here too.
for (const t of ALL) {
  if (out.includes(t)) throw new Error(t + ' was not replaced — the template lost or duplicated it');
}
if (!out.startsWith('<!doctype html>')) throw new Error('template lost its doctype');
if (!/<meta name="viewport"/.test(out)) throw new Error('template lost its viewport meta');

const onDisk = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
const island = (onDisk.match(/<script type="application\/json" id="corpus-data">([\s\S]*?)<\/script>/) || [])[1];
const otherCards = island != null && island !== values.__CORPUS__;

if (CHECK) {
  let own = false;
  try { own = otherCards && numbered(substitute(template, extract(template, unnumbered(onDisk)))).page === onDisk; } catch { /* not built from this template */ }
  if (onDisk === out || own) {
    if (!existsSync(VERSION) || readFileSync(VERSION, 'utf8') !== versionOf(numbered(onDisk).build)) {
      console.error('docs/version.json is not that of docs/index.html — run `npm run rebuild:scanner`.');
      process.exit(1);
    }
    console.log('docs/index.html is up to date with scripts/scanner-template.html' + (own ? ' (with cards that are not committed yet)' : ''));
    process.exit(0);
  }
  console.error('docs/index.html is OUT OF DATE — run `npm run rebuild:scanner`' +
    (otherCards ? ', after committing its new cards with the template they were built from.' : '.'));
  process.exit(1);
}

if (otherCards && !FORCE) {
  console.error('Refusing to write: docs/index.html has cards that the last commit does not, and this would put the old ones back.');
  console.error('Commit it together with the template it was built from, or pass --force to go back to the committed cards.');
  process.exit(2);
}

writeFileSync(OUT, out);
writeFileSync(VERSION, versionOf(build));
const mb = (s) => (Buffer.byteLength(s) / 1e6).toFixed(2) + ' MB';
console.log('Rebuilt docs/index.html from the current template (' + mb(out) + ', build ' + build + ').');
console.log('  round-trip against HEAD: exact');
console.log('  corpus island: ' + mb(values.__CORPUS__) + ', ' + values.__CARDCOUNT__ + ' cards, baked ' + values.__BAKEDATE__);
