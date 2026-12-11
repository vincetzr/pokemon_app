/**
 * The authenticity half of the report, on the faults the audit reproduced:
 *
 *  - crude copies — a hue-rotated card, a washed-out reprint, a text box moved,
 *    another card's artwork pasted in — got the green "Consistent with
 *    genuine" and "Nothing looks wrong", because the official-image comparison
 *    measured colour and never used it, and its median could not see a third
 *    of the card disagreeing;
 *  - with no check that reads the fine print, a pass was still shown green;
 *  - the paid visual inspection: an unparseable score became 0, an
 *    unconfirmed top match was stated to the model as fact (genuine cards from
 *    outside the build came out "Red flags"), the Anthropic request carried a
 *    schema keyword the API does not take and threw the error away, no key
 *    was ever checked, the whole report waited on the provider with no
 *    timeout, the card was sent upside down, and the summary at the top was
 *    never redrawn when the check landed;
 *  - the key was kept where any other repository served from raw.githack.com
 *    could read it.
 */
import { createRequire } from 'node:module';
import { launch, openApp, scan, serve, suite, textOf, visionReply, waitForApp } from '../lib.mjs';
import { cardImage, counterfeit, feed, photo, relit } from '../fixtures.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const s = suite('authenticity');
const server = await serve();
const browser = await launch();

const ANTHROPIC = { 'pcs.anthropic.key': 'sk-ant-verify-0000', 'pcs.vision.model': 'claude-opus-5-5' };
const reply = (o) => JSON.stringify({ imageUsable: true, unusableReason: '', observations: ['a card'],
  concerns: [], consistencyScore: 88, notes: '', ...o });
const serious = { what: 'The holo pattern covers the wrong region', whereOnCard: 'artwork', severity: 'serious',
  couldBeLegitimate: 'A reverse holo of the same card' };

/** What the authenticity half shows, as plain data. */
const state = (page) => page.evaluate(() => {
  const r = LAST_RESULT, t = (id) => (document.getElementById(id) || {}).textContent || '';
  const sig = (id) => r.report.signals.find((x) => x.id === id) || {};
  const ref = sig('reference'), vis = sig('vision');
  return {
    top: r.candidates[0].card.id, verdict: r.report.verdict, pill: t('verdict-pill').trim(),
    blurb: t('verdict-blurb'), real: t('sum-real'), next: t('sum-next'), limits: r.report.limitations.join(' | '),
    ref: { status: ref.status, score: ref.score, colourOff: !!ref.colourOff, bandOff: ref.bandOff || null,
      colour: ref.measurements && ref.measurements.colourDeviation, summary: ref.summary || '' },
    vision: { status: vis.status, score: vis.score, whyShort: vis.whyShort || null, pending: !!vis.pending,
      providerError: !!vis.providerError, summary: vis.summary || '', identityConfirmed: vis.identityConfirmed },
  };
});
const visionSettled = (page, ms = 20000) => page.waitForFunction(() => {
  const v = LAST_RESULT && LAST_RESULT.report.signals.find((x) => x.id === 'vision');
  return v && !v.pending;
}, null, { timeout: ms }).then(() => true).catch(() => false);
const briefOf = (req) => {
  const b = req && req.body;
  if (!b || typeof b !== 'object') return '';
  const content = (b.messages || []).flatMap((m) => Array.isArray(m.content) ? m.content : [{ text: m.content }]);
  return content.map((c) => c.text || '').join(' ');
};
const imageOf = (req) => {
  const b = req && req.body;
  const content = ((b && b.messages) || []).flatMap((m) => Array.isArray(m.content) ? m.content : []);
  const img = content.find((c) => c.type === 'image');
  return img ? Buffer.from(img.source.data, 'base64') : null;
};
/** Correlation of two images at a coarse grey grid. */
async function likeness(a, b) {
  const grid = async (buf) => (await sharp(buf).flatten({ background: '#ffffff' }).greyscale().resize(24, 33, { fit: 'fill' }).raw().toBuffer());
  const [x, y] = [await grid(a), await grid(b)];
  const m = (v) => v.reduce((p, q) => p + q, 0) / v.length;
  const mx = m(x), my = m(y);
  let n = 0, dx = 0, dy = 0;
  for (let i = 0; i < x.length; i++) { n += (x[i] - mx) * (y[i] - my); dx += (x[i] - mx) ** 2; dy += (y[i] - my) ** 2; }
  return n / Math.sqrt(dx * dy);
}

try {
  /* ---------------------------------------------------------------- */
  s.section('a genuine card, with nothing that reads the fine print');
  {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    await scan(page, await photo('base1-4'));
    const st = await state(page);
    s.check('the official image supports it', st.ref.status === 'ok', st.ref.status + ' ' + st.ref.score + ' colour ' + st.ref.colour);
    s.check('but the verdict is "nothing contradicts it", not a green "consistent with genuine"',
      st.verdict === 'no_contradiction' && /Nothing contradicts it/.test(st.pill), st.verdict + ' / ' + st.pill);
    s.check('and the summary says what did and did not run, not "Nothing looks wrong"',
      !/Nothing looks wrong/.test(st.real) && /Nothing measured contradicts/.test(st.real) && /detailed visual comparison/.test(st.real),
      st.real.slice(0, 160));
    s.check('the comparison no longer claims to rule out "a crude copy" without qualification',
      /a reprint made from it passes/.test(st.ref.summary), st.ref.summary.slice(0, 80));

    for (const [id, light] of [['base1-4', 'warm'], ['base1-4', 'cool'], ['base1-2', 'vivid'], ['swsh45-18', 'muted'], ['sv3pt5-6', 'dim']]) {
      await scan(page, await relit(id, light));
      const g = await state(page);
      s.check(id + ' under ' + light + ' light is still supported by its official image',
        g.top === id && g.ref.status === 'ok' && !g.ref.colourOff, g.top + ' ' + g.ref.status + ' colour ' + g.ref.colour);
    }
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('crude copies are no longer vouched for');
  {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    const fakes = [
      ['base1-4', 'hue', { deg: 60 }, 'colour'],
      ['swsh45-18', 'hue', { deg: 180 }, 'colour'],
      ['swsh45-18', 'washed', {}, 'colour'],
      ['base1-4', 'shifttext', { dy: 0.03 }, 'band'],
      ['base1-4', 'artswap', { other: 'base1-2' }, 'any'],
    ];
    for (const [id, kind, opts, expect] of fakes) {
      await scan(page, await photo(id, { source: await counterfeit(id, kind, opts) }));
      const f = await state(page);
      const label = id + ' ' + kind + (opts.deg ? ' ' + opts.deg + '°' : '');
      s.check(label + ': the comparison withholds its support',
        f.ref.status !== 'ok' && (expect === 'any' || (expect === 'colour' ? f.ref.colourOff : !!f.ref.bandOff)),
        f.ref.status + (f.ref.colourOff ? ' colourOff ' + f.ref.colour : '') + (f.ref.bandOff ? ' bandOff ' + f.ref.bandOff : ''));
      s.check(label + ': and nothing on the page calls it consistent with genuine',
        f.verdict !== 'consistent_with_genuine' && f.verdict !== 'no_contradiction' && !/Nothing looks wrong/.test(f.real),
        f.verdict + ' / ' + f.real.slice(0, 100));
      if (expect !== 'any') {
        s.check(label + ': the summary says what was noticed',
          expect === 'colour' ? /Its colours are off/.test(f.real) : /Part of it does not match/.test(f.real), f.real.slice(0, 140));
      }
      s.check(label + ': without accusing it', f.verdict !== 'red_flags', f.verdict);
    }
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('the detailed inspection: what is sent');
  {
    let calls = 0;
    const app = await openApp(browser, server, {
      shards: true, storage: ANTHROPIC,
      vision: () => { calls++; return { body: visionReply.anthropic(reply({})) }; },
    });
    const { page } = app;
    await scan(page, await photo('base1-4', { angle: 180 }));
    await visionSettled(page);
    const req = app.net.vision.find((r) => /\/v1\/messages/.test(r.url));
    const raw = req ? JSON.stringify(req.body) : '';
    s.check('one request, to Anthropic', calls === 1 && !!req, calls + ' call(s)');
    s.check('asking for the current model, with room for thinking and the effort set',
      req && req.body.model === 'claude-opus-5-5' && req.body.max_tokens >= 16000 && req.body.output_config.effort === 'medium',
      req && JSON.stringify({ model: req.body.model, max_tokens: req.body.max_tokens, effort: req.body.output_config.effort }));
    s.check('with a schema Anthropic accepts — no maxItems', /"json_schema"/.test(raw) && !/maxItems/.test(raw),
      (raw.match(/maxItems[^,]*/) || ['clean'])[0]);
    const sent = imageOf(req);
    const upright = sent ? await likeness(sent, cardImage('base1-4')) : -1;
    const inverted = sent ? await likeness(sent, await sharp(cardImage('base1-4')).rotate(180).toBuffer()) : -1;
    s.check('the card is sent the right way up, though it was photographed upside down', upright > inverted,
      'upright ' + upright.toFixed(2) + ' vs half-turned ' + inverted.toFixed(2));
    s.check('and, settled as Charizard, it is named to the model', /identified as Charizard/.test(briefOf(req)), briefOf(req).slice(0, 90));
    const st = await state(page);
    s.check('a clean answer makes the verdict "consistent with genuine"', st.verdict === 'consistent_with_genuine', st.verdict);
    s.check('and the summary at the top says so — it is redrawn when the check lands',
      /Nothing looks wrong/.test(st.real) && /including the detailed visual comparison/.test(st.real), st.real.slice(0, 120));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('the detailed inspection: an identity that is not confirmed');
  {
    const app = await openApp(browser, server, {
      shards: true, storage: ANTHROPIC,
      vision: () => ({ body: visionReply.anthropic(reply({ concerns: [serious], consistencyScore: 10 })) }),
    });
    const { page } = app;
    await scan(page, await photo('sm12-241'));   // not in this build
    await visionSettled(page);
    const req = app.net.vision.find((r) => /\/v1\/messages/.test(r.url));
    const brief = briefOf(req);
    s.check('a card the build does not carry is not named to the model', /not been reliably identified/.test(brief) && !/identified as/.test(brief),
      brief.slice(0, 100));
    const st = await state(page);
    s.check('and a low score given without a confirmed identity cannot make it "Red flags"', st.verdict !== 'red_flags',
      st.verdict + ' (vision ' + st.vision.score + ', identity confirmed ' + st.vision.identityConfirmed + ')');
    s.check('the concern is still put in front of the reader', /found a problem/.test(st.real) && /not confidently identified/.test(st.real),
      st.real.slice(0, 160));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('the detailed inspection: replies that are not a clean 0–100');
  {
    let next = null;
    const app = await openApp(browser, server, {
      shards: true, storage: { 'pcs.anthropic.key': 'AIzaVerifyVerifyVerifyVerify00', 'pcs.vision.model': 'gemini-3.5-flash' },
      vision: () => next(),
    });
    const { page } = app;
    const file = await photo('base1-58');
    const cases = [
      ['a 0–1 score', { consistencyScore: 0.92 }, (st) => st.vision.status === 'ok' && st.vision.score === 92],
      ['"85/100"', { consistencyScore: '85/100' }, (st) => st.vision.status === 'ok' && st.vision.score === 85],
      ['no score at all', { consistencyScore: undefined }, (st) => st.vision.status !== 'ok' && /no usable score/.test(st.vision.whyShort)],
      ['imageUsable "false"', { imageUsable: 'false', unusableReason: 'too much glare' }, (st) => st.vision.status === 'insufficient_data'],
      ['a low score with nothing wrong named', { consistencyScore: 12 }, (st) => st.vision.status !== 'ok'],
    ];
    for (const [label, o, ok] of cases) {
      next = () => ({ body: visionReply.openai(reply(o)) });
      await scan(page, file);
      await visionSettled(page);
      const st = await state(page);
      s.check(label + ' is read, not turned into a zero', ok(st) && st.verdict !== 'red_flags',
        st.vision.status + ' ' + st.vision.score + ' ' + (st.vision.whyShort || '') + ' → ' + st.verdict);
    }
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('the detailed inspection: a provider that fails or is slow');
  {
    let mode = 'slow';
    const app = await openApp(browser, server, {
      shards: true, storage: ANTHROPIC,
      vision: async () => {
        if (mode === 'slow') { await new Promise((r) => setTimeout(r, 8000)); return { body: visionReply.anthropic(reply({})) }; }
        if (mode === 'rejected') return { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } };
        if (mode === 'rate') return { status: 429, body: { type: 'error', error: { type: 'rate_limit_error', message: 'Number of requests has exceeded your rate limit' } } };
        if (mode === 'bad') return { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'output_config.format.schema: maxItems is not supported' } } };
        await new Promise((r) => setTimeout(r, 40000));
        return { body: visionReply.anthropic(reply({})) };
      },
    });
    const { page } = app;
    const file = await photo('base1-2');

    const t0 = Date.now();
    await scan(page, file);
    const shownAfter = Date.now() - t0;
    const early = await state(page);
    s.check('the report is on screen without waiting for the provider', shownAfter < 7000 && early.vision.pending,
      'report after ' + (shownAfter / 1000).toFixed(1) + ' s, vision ' + (early.vision.pending ? 'still running' : early.vision.status));
    s.check('with the price beside it', /\$/.test(await textOf(page, '#sum-worth')));
    await visionSettled(page);
    s.check('and the answer is folded in when it lands', (await state(page)).vision.status === 'ok');

    mode = 'rejected';
    await scan(page, file);
    await visionSettled(page);
    let st = await state(page);
    s.check('a rejected key says so, and what to do', /key rejected/.test(st.vision.whyShort || '') && /Replace the key/.test(st.vision.summary),
      (st.vision.whyShort || '') + ' / ' + st.vision.summary.slice(0, 120));
    s.check('and is not filed as "could not run on this photo"',
      !/could not run on this photo \([^)]*Detailed visual comparison/.test(st.limits), st.limits.slice(-160));

    mode = 'rate';
    await scan(page, file);
    await visionSettled(page);
    st = await state(page);
    s.check('a rate limit says try again, not "cannot run in this build"',
      /rate-limited/.test(st.vision.whyShort || '') && !/cannot run in this build/.test(st.blurb), st.vision.whyShort + ' / ' + st.blurb.slice(0, 100));

    mode = 'bad';
    await scan(page, file);
    await visionSettled(page);
    st = await state(page);
    s.check('a refused request shows the provider\'s own reason, not just "HTTP 400"',
      /maxItems is not supported/.test(st.vision.summary), st.vision.summary.slice(0, 140));

    mode = 'hang';
    await scan(page, file);
    const answered = await visionSettled(page, 45000);
    st = await state(page);
    s.check('a provider that never answers is abandoned after 30 seconds and says so',
      answered && /did not answer within 30 seconds/.test(st.vision.whyShort || ''), st.vision.whyShort);
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('entering a key');
  {
    let models = () => ({ body: { data: [{ id: 'claude-opus-5-5', type: 'model' }, { id: 'claude-haiku-5-5', type: 'model' }] } });
    let messages = () => ({ body: visionReply.anthropic(reply({})) });
    const app = await openApp(browser, server, {
      shards: true,
      vision: (req) => (/\/v1\/models/.test(req.url) ? models(req) : messages(req)),
    });
    const { page } = app;
    await scan(page, await photo('base1-4'));
    const before = await textOf(page, '#sum-real');
    const enable = async (key) => {
      await page.evaluate(() => { const d = document.getElementById('report-details'); if (d) d.open = true; });
      await page.fill('#vision-key', key);
      await page.click('#btn-vision-save');
      await page.waitForFunction(() => !/Checking/.test(document.getElementById('vision-state').textContent), null, { timeout: 30000 }).catch(() => {});
      await visionSettled(page);
      return {
        state: await textOf(page, '#vision-state'),
        stored: await page.evaluate(() => [localStorage.getItem('pcs.anthropic.key'), localStorage.getItem('pcs.vision.model')]),
        real: await textOf(page, '#sum-real'),
      };
    };
    let r = await enable('sk-ant-verify-good');
    const listed = app.net.vision.filter((x) => /\/v1\/models/.test(x.url));
    s.check('an Anthropic key is checked against its model list before it is kept',
      listed.length === 1 && listed[0].headers['x-api-key'] === 'sk-ant-verify-good', listed.length + ' model-list request(s)');
    s.check('and the model is taken from that list', r.stored[1] === 'claude-opus-5-5', String(r.stored[1]));
    s.check('it runs on the card on screen, and the summary at the top is redrawn',
      /including the detailed visual comparison/.test(r.real) && r.real !== before, r.real.slice(0, 100));
    s.check('the panel says it has checked this card, not "it runs on the next scan"',
      /checked the card above/.test(r.state) && !/next scan/.test(r.state), r.state.slice(0, 120));
    await page.click('#btn-vision-clear');

    models = () => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    r = await enable('sk-ant-verify-bad');
    s.check('a key the model list rejects is not kept, and the reason is shown',
      !r.stored[0] && /not accepted/.test(r.state) && /invalid x-api-key/.test(r.state), r.state.slice(0, 140));

    // The model list unreachable from a browser says nothing about the key:
    // it is tried on the card instead, and dropped when that is refused.
    await page.route('https://api.anthropic.com/v1/models**', (route) => route.abort('failed'));
    messages = () => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    r = await enable('sk-ant-verify-unlisted');
    s.check('a key that could not be checked is tried, and dropped when it is rejected in use',
      !r.stored[0] && /rejected the first time it was used/.test(r.state), r.state.slice(0, 140));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('a local model server that answers with a web page');
  {
    const app = await openApp(browser, server, {});
    const { page } = app;
    await page.route('http://localhost:11434/**', (route) => route.fulfill({
      status: 200, headers: { 'content-type': 'text/html', 'access-control-allow-origin': '*' }, body: '<html>captive portal</html>' }));
    await scan(page, await photo('base1-4'));   // the key panel lives in the report
    await page.evaluate(() => { const d = document.getElementById('report-details'); if (d) d.open = true; });
    await page.fill('#vision-key', 'http://localhost:11434');
    await page.click('#btn-vision-save');
    const done = await page.waitForFunction(() => !/Checking/.test(document.getElementById('vision-state').textContent), null, { timeout: 20000 })
      .then(() => true).catch(() => false);
    const text = await textOf(page, '#vision-state');
    s.check('the panel does not hang on "Checking…"', done, text.slice(0, 80));
    s.check('and says the address answered with something other than a model list', /not with a list of models/.test(text), text.slice(0, 140));
    s.check('without a page error', app.errors.length === 0, app.errors[0]);
    await app.close();
  }

  /* ---------------------------------------------------------------- */
  s.section('a key on a host that serves other people\'s pages');
  {
    const origin = 'https://raw.githack.com/someone/pokemon_app/branch/docs/';
    const app = await openApp(browser, server, { origin });
    const { page } = app;
    // A key saved the old way, then the page loaded again.
    await page.evaluate(() => localStorage.setItem('pcs.anthropic.key', 'sk-ant-verify-old'));
    await page.reload();
    await waitForApp(page);
    const after = await page.evaluate(() => ({ local: localStorage.getItem('pcs.anthropic.key'), session: sessionStorage.getItem('pcs.anthropic.key'),
      host: location.hostname }));
    const panel = await textOf(page, '#vision-state');
    s.check('a key saved earlier is moved out of the shared storage', after.host === 'raw.githack.com' && !after.local && after.session === 'sk-ant-verify-old',
      JSON.stringify(after));
    s.check('and the reader is told, with what to do about a paid key', /moved to this tab/.test(panel) && /replacing it/.test(panel), panel.slice(0, 160));
    s.check('the panel says why it is kept for this tab only', /kept for this tab only/.test(panel), panel.slice(0, 120));

    // Another repository's page on the same host, in another tab.
    const other = await app.ctx.newPage();
    await other.route('https://raw.githack.com/someone-else/**', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html><body>other</body></html>' }));
    await other.goto('https://raw.githack.com/someone-else/other-repo/main/index.html');
    const read = await other.evaluate(() => ({ local: localStorage.getItem('pcs.anthropic.key'), session: sessionStorage.getItem('pcs.anthropic.key') }));
    s.check('another project\'s page on that host cannot read the key', !read.session && !read.local, JSON.stringify(read));
    await other.close();
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }
  /* ---------------------------------------------------------------- */
  s.section('picking a different card moves the authenticity half with it');
  {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    // Charizard's frame and text with Blastoise's artwork: the match reads it
    // as Blastoise, and the reader corrects it to Charizard.
    await scan(page, await photo('base1-4', { source: await counterfeit('base1-4', 'artswap', { other: 'base1-2' }) }));
    const before = await state(page);
    await page.evaluate(() => selectCard(CARDS.find((c) => c.id === 'base1-4'), null));
    await page.waitForFunction(() => {
      const ref = LAST_RESULT.report.signals.find((x) => x.id === 'reference');
      return ref && !/Blastoise/.test(ref.summary || '');
    }, null, { timeout: 20000 }).catch(() => {});
    const after = await state(page);
    s.check('the official-image comparison is made again against the card picked',
      /Blastoise/.test(before.ref.summary) && !/Blastoise/.test(after.ref.summary),
      'before: ' + before.ref.summary.slice(0, 70) + ' | after: ' + after.ref.summary.slice(0, 70));
    s.check('and the summary is redrawn for it', after.real !== before.real || after.verdict !== before.verdict,
      after.verdict + ' / ' + after.real.slice(0, 100));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  }
} finally {
  await browser.close();
}

/* ------------------------------------------------------------------ */
/* The surface capture, with a camera that shows Charizard throughout   */
/* ------------------------------------------------------------------ */
let camera = null;
try {
  camera = await launch({ video: await feed('base1-4', { fill: 0.6 }) });
  const surfaceRun = async (scanned) => {
    const app = await openApp(camera, server, { shards: true });
    const { page } = app;
    await scan(page, await photo(scanned));
    await page.evaluate(() => { const d = document.getElementById('report-details'); if (d) d.open = true; });
    await page.click('#btn-surface-start');
    await page.waitForFunction(() => {
      const t = document.getElementById('surface-state').textContent;
      return /Measured|not the one you scanned|not enough/.test(t);
    }, null, { timeout: 45000 }).catch(() => {});
    const out = await page.evaluate(() => ({
      text: document.getElementById('surface-state').textContent,
      merged: !!(LAST_RESULT.report.signals.find((x) => x.id === 'surface') || {}).measurements?.relief,
    }));
    const errors = app.errors.slice();
    await app.close();
    return { ...out, errors };
  };

  s.section('the surface capture measures the card that was scanned, and only that one');
  const other = await surfaceRun('base1-58');
  s.check('Pikachu scanned, Charizard tilted: nothing is merged into Pikachu\'s report',
    !other.merged && /not the one you scanned/.test(other.text), other.text.slice(0, 120));
  const same = await surfaceRun('base1-4');
  s.check('Charizard scanned, Charizard tilted: the frames are accepted and measured',
    same.merged && /Measured/.test(same.text), same.text.slice(0, 120));
  s.check('no page errors', other.errors.length === 0 && same.errors.length === 0, other.errors[0] || same.errors[0]);
} finally {
  if (camera) await camera.close();
  await server.close();
}
s.finish();
