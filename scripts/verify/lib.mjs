/**
 * Shared harness for the standalone scanner's browser checks.
 *
 *   npm run verify:scanner                 every suite in scripts/verify/suites
 *   npm run verify:scanner -- --only grading,matching
 *
 * Why this lives in the repo. These checks used to live in a scratch directory,
 * and that directory was wiped twice by container restarts — each time taking
 * the regression coverage with it, silently, so the next change was made with
 * less protection than the last one had. Everything a check needs is either
 * committed here or regenerated deterministically into gitignored folders:
 *
 *   test-fixtures/cards/      official card images   (scripts/fetch-fixtures.ts)
 *   test-fixtures/generated/  synthetic photos, wear fixtures, camera feeds
 *                             (scripts/verify/fixtures.mjs, built on demand)
 *   test-fixtures/cache/      reference images the page fetches, cached on first use
 *
 * Three rules every suite gets for free from here:
 *
 *  1. No hardcoded browser path. `chromium.launch()` finds the installed
 *     browser; a pinned path broke every harness the day the image moved it.
 *  2. Nothing reaches the network from the page. Every external request is
 *     refused unless a route below claims it — reference images come from the
 *     local cache, vision providers from a stub — so a check can neither depend
 *     on an API's mood nor leak a request anywhere.
 *  3. Every suite ends by printing `RESULT <name> <passed>/<total>`. The runner
 *     compares totals against counts.json, because the failure that actually
 *     bit was not a check going red — it was checks quietly going missing.
 */

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DOCS = join(ROOT, 'docs');
/** The page under test: the built one, or another build of it (VERIFY_PAGE=…), to try a change against the one before it. */
export const PAGE = process.env.VERIFY_PAGE || join(DOCS, 'index.html');
export const TEMPLATE = join(ROOT, 'scripts', 'scanner-template.html');
export const FIXTURES = join(ROOT, 'test-fixtures');
export const CARDS_DIR = join(FIXTURES, 'cards');
export const CACHE_DIR = join(FIXTURES, 'cache');
export const GENERATED_DIR = join(FIXTURES, 'generated');
export const RESULTS_DIR = join(ROOT, 'test-results', 'verify');

/** Not a dependency: some machines carry a Playwright with a browser of their own. */
export function playwright() {
  try {
    return require('playwright');
  } catch {
    throw new Error('playwright is not installed. Run `npm install --no-save playwright && npx playwright install chromium`, then re-run.');
  }
}

/* ------------------------------------------------------------------------ */
/* Results                                                                    */
/* ------------------------------------------------------------------------ */

const fmt = (d) => {
  if (d == null) return '';
  if (typeof d === 'number') return Number.isInteger(d) ? String(d) : d.toFixed(3);
  if (typeof d === 'string') return d;
  try { return JSON.stringify(d); } catch { return String(d); }
};

/**
 * A suite's checks. `check` returns the boolean so a suite can branch on it;
 * `finish` prints the RESULT line the runner parses and sets the exit code.
 */
export function suite(name) {
  const results = [];
  let section = '';
  const started = Date.now();
  return {
    name,
    results,
    section(title) {
      section = title;
      console.log('\n' + title);
    },
    check(label, pass, detail) {
      const ok = !!pass;
      results.push({ label, ok, section, detail: fmt(detail) });
      console.log((ok ? '  ok   ' : '  FAIL ') + String(label).padEnd(66) + ' ' + fmt(detail).slice(0, 110));
      return ok;
    },
    /** Counted as a failure on purpose: a skipped check is a check that did not run. */
    skip(label, why) {
      results.push({ label, ok: false, skipped: true, section, detail: why });
      console.log('  SKIP ' + String(label).padEnd(66) + ' ' + why);
      return false;
    },
    finish() {
      const passed = results.filter((r) => r.ok).length;
      const skipped = results.filter((r) => r.skipped).length;
      const failed = results.filter((r) => !r.ok && !r.skipped);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      if (failed.length) {
        console.log('\nFailed:');
        for (const r of failed) console.log('  - ' + (r.section ? r.section + ' › ' : '') + r.label + (r.detail ? '  [' + r.detail + ']' : ''));
      }
      console.log('\nRESULT ' + name + ' ' + passed + '/' + results.length +
        (skipped ? ' skipped=' + skipped : '') + ' time=' + secs + 's');
      process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
      return { passed, total: results.length, skipped };
    },
  };
}

/* ------------------------------------------------------------------------ */
/* Static server: docs/ at the root, test-fixtures/ under /fixtures/          */
/* ------------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.y4m': 'video/x-raw',
  '.txt': 'text/plain; charset=utf-8', '.css': 'text/css',
};
export const mimeOf = (file) => MIME[extname(file).toLowerCase()] || 'application/octet-stream';

function within(base, rel) {
  const p = resolve(base, rel);
  return p === base || p.startsWith(base + sep) ? p : null;
}

/**
 * Serve the built page and the fixtures over http://127.0.0.1 (a secure
 * context, so getUserMedia works). `page` swaps in another build of the page —
 * a scratch variant under test — while still serving the real shards/history.
 */
export async function serve({ page = PAGE } = {}) {
  const requests = [];
  const server = createServer((req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
    catch { res.writeHead(400); res.end(); return; }
    requests.push(path);
    let file = null;
    if (path === '/' || path === '/index.html') file = page;
    else if (path.startsWith('/fixtures/')) file = within(FIXTURES, path.slice('/fixtures/'.length));
    else file = within(DOCS, path.slice(1));
    // The number beside the page is that of the built one: another build of it under test would load itself again to get that.
    if (path === '/version.json' && page !== join(DOCS, 'index.html')) file = null;
    if (!file || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'access-control-allow-origin': '*' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': mimeOf(file), 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base,
    url: base + '/index.html',
    requests,
    /** The URL a file under test-fixtures/ is served at. */
    fixtureUrl(absPath) {
      const rel = relative(FIXTURES, absPath);
      if (rel.startsWith('..')) throw new Error(absPath + ' is not under test-fixtures/');
      return base + '/fixtures/' + rel.split(sep).map(encodeURIComponent).join('/');
    },
    close: () => new Promise((ok) => server.close(ok)),
  };
}

/* ------------------------------------------------------------------------ */
/* Browser                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Launch chromium. `video` is a .y4m file the fake camera plays on a loop, for
 * the live viewfinder; without it there is no camera at all.
 */
export async function launch({ video = null, args = [], headless = true } = {}) {
  const { chromium } = playwright();
  const a = [...args];
  if (video) {
    if (!existsSync(video)) throw new Error('camera feed not found: ' + video);
    a.push('--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + video);
  }
  return chromium.launch({ headless, args: a });
}

/* ------------------------------------------------------------------------ */
/* Network: refuse everything, then claim the hosts the page legitimately uses */
/* ------------------------------------------------------------------------ */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};
const EXTERNAL = /^https?:\/\/(?!(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/)/i;
const REFERENCE_HOSTS = /^https:\/\/(images\.pokemontcg\.io|tcgplayer-cdn\.tcgplayer\.com|assets\.tcgdex\.net)\//i;
const PRICE_HOSTS = /^https:\/\/api\.tcgdex\.net\//i;
const VISION_HOSTS = /^https:\/\/(api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai)\//i;

/** Where a reference image is cached: test-fixtures/cache/<host>/<path>. */
export function cachePathFor(url) {
  const u = new URL(url);
  const file = within(join(CACHE_DIR, u.hostname), '.' + u.pathname);
  if (!file) throw new Error('refusing to cache outside the cache dir: ' + url);
  return file;
}

const pending = new Map();

/**
 * Fetch through the environment's proxy with curl, which honours HTTPS_PROXY
 * and the configured CA without any per-tool setup. Retried, because the image
 * CDNs answer most requests but not all of them.
 */
export function download(url, dest, { tries = 4 } = {}) {
  if (pending.has(dest)) return pending.get(dest);
  const job = (async () => {
    mkdirSync(dirname(dest), { recursive: true });
    const tmp = dest + '.part';
    let last = null;
    for (let i = 0; i < tries; i++) {
      try {
        await new Promise((ok, fail) => execFile('curl',
          ['-sSfL', '--max-time', '40', '--retry', '0', '-o', tmp, url],
          (err, _out, stderr) => (err ? fail(new Error((stderr || err.message).trim())) : ok())));
        renameSync(tmp, dest);
        return dest;
      } catch (err) {
        last = err;
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
    throw last;
  })();
  pending.set(dest, job);
  job.finally(() => pending.delete(dest)).catch(() => {});
  return job;
}

/**
 * Live prices, as the card database answered on 22 December 2026 — a frozen
 * copy, so a check on what the page says about a price does not fail because
 * the market moved overnight. Null for a card that was not copied (the server
 * answers 404 for those here).
 */
export function liveRecord(id) {
  const file = join(ROOT, 'scripts', 'verify', 'live', id + '.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** Reply bodies in each provider's wire format, for vision stubs. */
export const visionReply = {
  anthropic: (text) => ({ id: 'msg_verify', type: 'message', role: 'assistant', model: 'stub',
    content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }),
  openai: (text) => ({ id: 'chatcmpl-verify', object: 'chat.completion', model: 'stub',
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] }),
};

/**
 * Install the network policy on a context.
 *
 *   references: 'cache'      cached image, downloaded on first use (default)
 *               'cache-only' cached image or 404, never the network
 *               'missing'    always 404 — the CDN is down
 *               fn(url)      return a route.fulfill() options object, or null for the default
 *   prices:     'frozen'     the copies in scripts/verify/live (default)
 *               'down'       the price service answers 503
 *               fn(id)       return a record, null for 404, or a route.fulfill() object with a status
 *   vision:     null         every provider answers 503 (default)
 *               fn({url, body, headers}) → {status?, body, headers?}
 */
export async function installNetwork(ctx, { references = 'cache', prices = 'frozen', vision = null } = {}) {
  const log = { blocked: [], references: [], referenceMisses: [], prices: [], vision: [] };

  // Registered first, so it runs last: Playwright tries routes newest-first.
  await ctx.route(EXTERNAL, (route) => {
    log.blocked.push(route.request().url());
    return route.abort('blockedbyclient');
  });

  await ctx.route(REFERENCE_HOSTS, async (route) => {
    const url = route.request().url();
    log.references.push(url);
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (references === 'missing') return route.fulfill({ status: 404, headers: CORS, body: '' });
    if (typeof references === 'function') {
      const custom = await references(url);
      if (custom) return route.fulfill({ headers: CORS, ...custom });
    }
    let file;
    try { file = cachePathFor(url); } catch { return route.fulfill({ status: 404, headers: CORS, body: '' }); }
    if (!existsSync(file) && references !== 'cache-only') {
      try { await download(url, file); } catch (err) { log.referenceMisses.push(url + '  ' + err.message); }
    }
    if (!existsSync(file)) return route.fulfill({ status: 404, headers: CORS, body: '' });
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': mimeOf(file) }, body: readFileSync(file) });
  });

  await ctx.route(PRICE_HOSTS, async (route) => {
    const url = route.request().url();
    log.prices.push(url);
    const reply = (status, body) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body) }).catch(() => {});
    if (prices === 'down') return reply(503, { title: 'down for this check' });
    const id = decodeURIComponent(new URL(url).pathname.split('/').pop());
    const r = typeof prices === 'function' ? await prices(id, url) : liveRecord(id);
    if (r && r.status && !r.id) return reply(r.status, r.body || '');
    return r ? reply(200, r) : reply(404, { title: 'not copied for the checks' });
  });

  await ctx.route(VISION_HOSTS, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    let body = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }
    const entry = { url: req.url(), method: req.method(), headers: req.headers(), body };
    log.vision.push(entry);
    if (!vision) {
      return route.fulfill({ status: 503, headers: { ...CORS, 'content-type': 'application/json' },
        body: JSON.stringify({ error: { message: 'vision is not stubbed in this check' } }) });
    }
    const r = await vision(entry);
    // The page may have given up on the request by now (it abandons a slow
    // provider), and answering an aborted request throws.
    return route.fulfill({
      status: r.status || 200,
      headers: { ...CORS, 'content-type': 'application/json', ...(r.headers || {}) },
      body: typeof r.body === 'string' ? r.body : JSON.stringify(r.body),
    }).catch(() => {});
  });

  return log;
}

/* ------------------------------------------------------------------------ */
/* The app                                                                    */
/* ------------------------------------------------------------------------ */

/**
 * A page helper injected before any of the app's code runs:
 *   await __verify.imageData(url)  → ImageData of a served image (CORS-clean)
 */
function pageHelpers() {
  window.__verify = {
    async image(url) {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      await new Promise((ok, fail) => { im.onload = ok; im.onerror = () => fail(new Error('could not load ' + url)); im.src = url; });
      await im.decode().catch(() => {});
      return im;
    },
    async imageData(url) {
      const im = await window.__verify.image(url);
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.drawImage(im, 0, 0);
      return x.getImageData(0, 0, c.width, c.height);
    },
  };
}

/**
 * Open the app in a fresh context.
 *
 * Options: viewport, device (a Playwright device name, e.g. 'iPad Pro 11'),
 * query (URL query string), references / prices / vision (see installNetwork),
 * storage (localStorage entries set before load), shards (wait for everything
 * that loads after the page: the shards and the catalogue),
 * contextOptions (passed to newContext), beforeLoad(page, ctx), origin (load
 * the page from that URL prefix instead — e.g. a raw.githack.com path — with
 * everything under it served from this checkout, so behaviour that depends on
 * the host can be checked without leaving the machine).
 *
 * `errors` collects uncaught exceptions and unhandled rejections only. Console
 * errors are kept apart in `consoleErrors`: a refused reference image logs one
 * by design, and folding those in would make "no page errors" meaningless.
 */
export async function openApp(browser, server, opts = {}) {
  const {
    viewport = { width: 430, height: 932 }, device = null, query = '',
    references = 'cache', prices = 'frozen', vision = null, storage = null, shards = false,
    contextOptions = {}, beforeLoad = null, timeout = 90000, origin = null,
  } = opts;
  const base = device ? { ...playwright().devices[device] } : { viewport };
  if (device && !playwright().devices[device]) throw new Error('unknown Playwright device: ' + device);
  const ctx = await browser.newContext({ ...base, ...contextOptions });
  const net = await installNetwork(ctx, { references, prices, vision });
  const prefix = origin ? (origin.endsWith('/') ? origin : origin + '/') : null;
  if (prefix) await serveAt(ctx, prefix, server);
  await ctx.addInitScript(pageHelpers);
  if (storage) {
    await ctx.addInitScript((entries) => {
      try { for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v); } catch {}
    }, storage);
  }
  const page = await ctx.newPage();
  const errors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  if (beforeLoad) await beforeLoad(page, ctx);
  await page.goto((prefix || server.base + '/') + 'index.html' + (query ? '?' + String(query).replace(/^\?/, '') : ''));
  await waitForApp(page, { shards, timeout });
  return { ctx, page, errors, consoleErrors, net, close: () => ctx.close() };
}

/**
 * Answer every request under `prefix` from the local server, so a page can be
 * opened at a real-looking public URL (and get that origin's storage) while
 * nothing leaves the machine. Registered after the network policy, so it wins.
 */
export async function serveAt(ctx, prefix, server) {
  await ctx.route((url) => url.href.startsWith(prefix), async (route) => {
    const rest = route.request().url().slice(prefix.length).split(/[?#]/)[0];
    const res = await fetch(server.base + '/' + rest);
    return route.fulfill({
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'no-store' },
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
}

/** The app is ready once its corpus is parsed and its script ran to the end. */
export async function waitForApp(page, { shards = false, timeout = 90000 } = {}) {
  await page.waitForFunction(() => {
    try {
      return document.readyState === 'complete' && CARDS.length > 0 &&
        typeof renderSingle === 'function' && typeof SURF === 'object';
    } catch { return false; }
  }, null, { timeout });
  if (shards) {
    await page.waitForFunction(() => { try { return CORPUS.extraLoaded > 0 && CATALOGUE.loaded; } catch { return false; } },
      null, { timeout: Math.max(timeout, 180000) });
  }
}

/** Open the report's "details" fold, as a reader would, before touching inside it. */
export async function openDetails(page) {
  await page.evaluate(() => {
    const d = document.getElementById('report-details');
    if (d && !d.open) d.open = true;
  });
}

export const isVisible = (page, selector) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  if (el.closest('[hidden]')) return false;
  const st = getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}, selector);

export const textOf = (page, selector) =>
  page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; }, selector);

/** What a scan produced, reduced to plain data. */
export function summarise(page) {
  return page.evaluate(() => {
    const r = typeof LAST_RESULT === 'undefined' ? null : LAST_RESULT;
    if (!r) return null;
    const flat = (o) => {
      if (!o || typeof o !== 'object') return o ?? null;
      const out = {};
      for (const [k, v] of Object.entries(o)) {
        if (v == null || ['number', 'string', 'boolean'].includes(typeof v)) out[k] = v;
      }
      return out;
    };
    const card = (c) => (c && c.card ? {
      id: c.card.id, name: c.card.name, number: c.card.number,
      set: c.card.setName || c.card.set || null,
      probability: c.probability ?? null, score: c.score ?? null,
    } : null);
    return {
      top: (r.candidates || []).slice(0, 5).map(card),
      other: r.matchOther ?? null,
      halfTurned: !!r.halfTurned,
      subject: r.subject ?? null, slab: !!r.slab, sleeved: !!r.sleeved, foreign: r.foreign ?? null,
      quality: flat(r.quality), detection: flat(r.detection), rim: r.rim ? { front: flat(r.rim.front) } : null,
      signals: ((r.report && r.report.signals) || []).map((s) => ({ id: s.id, status: s.status })),
      report: flat(r.report),
    };
  });
}

/**
 * Scan a photo through the page's own file input, the way a reader picks one
 * from the library. Resolves when the page settles on an outcome:
 *
 *   'report'  the report is up          'aligner'  it asked for the frame
 *   'error'   the error panel is up
 *
 * With frame: 'confirm' (default) an aligner is accepted as-is by pressing
 * Analyse, which is what a reader who trusts the suggestion does; the outcome
 * still records that it asked (`asked: true`). frame: 'stop' returns at the aligner.
 */
export async function scan(page, file, { frame = 'confirm', timeout = 180000 } = {}) {
  if (!existsSync(file)) throw new Error('scan: no such file ' + file);
  // A back scanned after its front joins the report that is there, which is then shown again.
  await page.evaluate(() => {
    window.__verifyBefore = typeof LAST_RESULT === 'undefined' ? null : LAST_RESULT;
    window.__verifyShown = window.__verifyBefore && window.__verifyBefore.shownAt;
  });
  await page.setInputFiles('#file-library', file);
  const settle = () => page.waitForFunction(() => {
    const shown = (id) => { const el = document.getElementById(id); return !!el && !el.hidden; };
    if (shown('sec-error')) return 'error';
    if (shown('sec-align')) return 'aligner';
    if (shown('results') && LAST_RESULT && (LAST_RESULT !== window.__verifyBefore || LAST_RESULT.shownAt !== window.__verifyShown)) return 'report';
    return false;
  }, null, { timeout, polling: 100 }).then((h) => h.jsonValue());
  let outcome = await settle();
  let asked = false;
  if (outcome === 'aligner') {
    asked = true;
    if (frame === 'confirm') {
      await page.click('#btn-analyse');
      outcome = await settle();
    }
  }
  const error = outcome === 'error' ? await textOf(page, '#error-text') : null;
  const autoFramed = await page.evaluate(() => (typeof ALIGN === 'object' ? !!ALIGN.autoFramed : null));
  return { outcome, asked, autoFramed, error, summary: outcome === 'report' ? await summarise(page) : null };
}

/**
 * Take cards out of the build for the rest of a page's life, as if they had
 * never been baked — there is always some card a build does not know, and with
 * the whole English catalogue loaded a check has to make one. Returns how many
 * records went.
 */
export function setAside(page, ids) {
  return page.evaluate((ids) => {
    let n = 0;
    for (let i = CARDS.length - 1; i >= 0; i--) if (ids.includes(CARDS[i].id)) { CARDS.splice(i, 1); n++; }
    return n;
  }, ids);
}

/** Save a screenshot under test-results/verify/ (gitignored) and return its path. */
export async function shot(page, name, opts = {}) {
  mkdirSync(RESULTS_DIR, { recursive: true });
  const file = join(RESULTS_DIR, name.replace(/[^a-z0-9._-]+/gi, '-') + '.png');
  await page.screenshot({ path: file, ...opts });
  return file;
}

/** Write a JSON artefact under test-results/verify/ for later inspection. */
export function artefact(name, data) {
  mkdirSync(RESULTS_DIR, { recursive: true });
  const file = join(RESULTS_DIR, name.replace(/[^a-z0-9._-]+/gi, '-') + '.json');
  writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

/** The bake's metadata, read from the built page itself. */
export function bakeInfo() {
  const html = readFileSync(PAGE, 'utf8');
  const m = html.match(/<script[^>]*id="corpus-data"[^>]*>/);
  return { bytes: Buffer.byteLength(html), hasCorpus: !!m };
}
