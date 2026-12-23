/**
 * The report's furniture, on the two screens it is used on: the owner's iPad
 * (an iPad Pro 11, portrait and landscape) and a 390px phone.
 *
 * Every check here is a fault an audit measured on those viewports:
 *  - the full-screen inspector was transparent — its background was an
 *    undefined token — so the report showed through its bar and its note,
 *    and the page scrolled on underneath it;
 *  - after a live capture on an iPad, the report and the "Scan another card"
 *    button were both below the screen, on the owner's main path;
 *  - the slab and not-English notes, which change what a price means, sat
 *    folded away below the price while the summary quoted it regardless;
 *  - the header said nothing reached the network unless switched on, while
 *    the page fetched its catalogue, a third-party image per scan and price
 *    histories with nothing switched on;
 *  - a card this build does not carry, under a lamp, was named as another card
 *    at 99% and priced — now held unnamed, and the panel under it must not
 *    call two different cards "printings" of a matched artwork either;
 *  - a search typed on one card was still listed in the next card's report;
 *  - "Not this card?" was 82x20px and four other controls under 40px;
 *  - copy pointed the wrong way ("the match below", "the flattened card above")
 *    and counted the wrong number of checks;
 *  - the viewfinder hint was cut off mid-instruction at 390px;
 *  - Back, or the iPad's edge swipe, left the scanner instead of closing the
 *    inspector, and Forward came back to an empty page.
 *
 * Layout is measured, not screenshotted: positions against the viewport,
 * computed colours, hit tests, scroll offsets — each with the figure it read.
 */
import { launch, openApp, scan, serve, suite, textOf } from '../lib.mjs';
import { feed, photo } from '../fixtures.mjs';

const s = suite('report-ui');
const server = await serve();

const PHONE = { viewport: { width: 390, height: 844 }, contextOptions: { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const IPAD = { device: 'iPad Pro 11' };

/** Wait for a smooth scroll to come to rest. */
async function scrollRest(page) {
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const y = await page.evaluate(() => Math.round(scrollY));
    if (y === last) return y;
    last = y;
    await page.waitForTimeout(120);
  }
  return last;
}

/** Height and width of whatever a selector names, or null. */
const box = (page, sel) => page.evaluate((q) => {
  const el = document.querySelector(q);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: +r.height.toFixed(1), w: Math.round(r.width) };
}, sel);

/** Is a computed background fully opaque? */
const opaque = (bg) => {
  const m = String(bg).match(/rgba?\(([^)]+)\)/);
  if (!m) return false;
  const parts = m[1].split(',').map((x) => parseFloat(x));
  return parts.length === 3 || parts[3] === 1;
};

try {
  /* ====================================================================== */
  for (const [label, view] of [['iPad Pro 11', IPAD], ['phone 390px', PHONE]]) {
    const browser = await launch();
    try {
      const app = await openApp(browser, server, { shards: true, ...view });
      const { page } = app;
      const r = await scan(page, await photo('base1-4'));
      await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
      await scrollRest(page);

      /* ---------- controls a finger has to hit ----------------------------- */
      s.section(label + ': controls are a finger\'s height');
      await page.locator('#btn-not-this').scrollIntoViewIfNeeded();
      const targets = {};
      for (const [name, sel] of [['Not this card?', '#btn-not-this'], ['Which sets are in this build', '#sec-identify details > summary'],
        ['See the current listings on TCGplayer', '#price-foot a']]) {
        targets[name] = await box(page, sel);
      }
      // The grown area has to be the control's own: hit-test inside its top
      // and bottom edges, where a neighbouring line could otherwise win.
      const hits = await page.evaluate(() => {
        const out = {};
        for (const [name, sel] of [['not-this', '#btn-not-this'], ['tcgplayer', '#price-foot a']]) {
          const el = document.querySelector(sel);
          if (!el) { out[name] = 'missing'; continue; }
          el.scrollIntoView({ block: 'center' });
          const rc = el.getBoundingClientRect();
          const cx = rc.left + Math.min(rc.width / 2, 20);
          const at = (y) => { const h = document.elementFromPoint(cx, y); return !!h && (h === el || el.contains(h)); };
          out[name] = at(rc.top + 3) && at(rc.bottom - 3) ? 'own' : 'covered at ' + (at(rc.top + 3) ? 'bottom' : 'top');
        }
        return out;
      });
      await page.click('#btn-inspect');
      await page.waitForFunction(() => !document.getElementById('inspector').hidden, null, { timeout: 5000 });
      targets['Flattened card'] = await box(page, '#btn-view-card');
      targets['Original photo'] = await box(page, '#btn-view-photo');
      const small = Object.entries(targets).filter(([, b]) => !b || b.h < 43.5);
      s.check('every control the audit measured under 40px is now at least 44px tall',
        small.length === 0, Object.entries(targets).map(([n, b]) => n + ' ' + (b ? b.w + 'x' + b.h : 'missing')).join(' · '));
      s.check('and the grown target is the control\'s own, top to bottom', hits['not-this'] === 'own' && hits.tcgplayer === 'own',
        JSON.stringify(hits));

      /* ---------- the inspector -------------------------------------------- */
      s.section(label + ': the inspector covers the report and holds it still');
      const paint = await page.evaluate(() => ['inspector', 'inspect-bar', 'inspect-note']
        .map((id) => id + ' ' + getComputedStyle(document.getElementById(id)).backgroundColor));
      s.check('its surface, toolbar and note are painted opaque, so no report text shows through',
        paint.every((p) => opaque(p.slice(p.indexOf(' ') + 1))), paint.join(' · '));
      const y0 = await page.evaluate(() => Math.round(scrollY));
      for (const sel of ['#inspect-bar', '#inspect-note']) {
        const b = await page.locator(sel).boundingBox();
        await page.mouse.move(b.x + b.width - 12, b.y + b.height / 2);
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(250);
      }
      const y1 = await page.evaluate(() => Math.round(scrollY));
      s.check('a scroll over its toolbar or note does not move the page underneath', y1 === y0,
        'scrollY ' + y0 + ' before, ' + y1 + ' after two 700px wheels');

      /* ---------- Back ------------------------------------------------------ */
      s.section(label + ': Back closes what was opened, and never leaves the scanner');
      await page.evaluate(() => { window.__sameDocument = true; window.__report = LAST_RESULT; });
      const worthBefore = await textOf(page, '#sum-worth');
      // Caught: where Back leaves the page, the evaluate's context goes with it.
      await page.evaluate(() => history.back()).catch(() => {});
      await page.waitForTimeout(300);
      await page.waitForFunction(() => document.getElementById('inspector').hidden, null, { timeout: 4000 }).catch(() => {});
      const afterBack1 = await page.evaluate(() => ({
        same: window.__sameDocument === true, inspector: !document.getElementById('inspector').hidden,
        results: !document.getElementById('results').hidden, report: LAST_RESULT === window.__report,
        locked: document.documentElement.classList.contains('inspecting'),
      })).catch((e) => ({ error: e.message.split('\n')[0] }));
      s.check('Back with the inspector open closes it, and the report is still there under it',
        afterBack1.same && !afterBack1.inspector && afterBack1.results && afterBack1.report && !afterBack1.locked, JSON.stringify(afterBack1));
      await page.evaluate(() => history.back()).catch(() => {});
      await page.waitForFunction(() => document.getElementById('results').hidden, null, { timeout: 4000 }).catch(() => {});
      const afterBack2 = await page.evaluate(() => ({
        same: window.__sameDocument === true, results: !document.getElementById('results').hidden,
        capture: !document.getElementById('capture-target').hidden, kept: LAST_RESULT === window.__report,
      })).catch((e) => ({ error: e.message.split('\n')[0] }));
      s.check('Back again goes to the scanner, on the same page, with the report kept in memory',
        afterBack2.same && !afterBack2.results && afterBack2.capture && afterBack2.kept, JSON.stringify(afterBack2));
      await page.evaluate(() => history.forward()).catch(() => {});
      await page.waitForFunction(() => !document.getElementById('results').hidden, null, { timeout: 4000 }).catch(() => {});
      const afterForward = await page.evaluate(() => ({
        same: window.__sameDocument === true, results: !document.getElementById('results').hidden,
        report: LAST_RESULT === window.__report, worth: document.getElementById('sum-worth').textContent.replace(/\s+/g, ' ').trim(),
      })).catch((e) => ({ error: e.message.split('\n')[0] }));
      s.check('and Forward puts the same report back on screen',
        afterForward.same && afterForward.results && afterForward.report && afterForward.worth === worthBefore,
        JSON.stringify({ ...afterForward, worth: (afterForward.worth || '').slice(0, 50) }));
      // Closing it with its own button (or Escape) retires the entry it added:
      // otherwise the next Back lands on that entry and nothing on screen moves.
      if (afterForward.same && afterForward.results) {
        const dead = [];
        for (const how of ['Close', 'Escape']) {
          await page.locator('#btn-inspect').scrollIntoViewIfNeeded();
          await page.click('#btn-inspect');
          await page.waitForFunction(() => !document.getElementById('inspector').hidden, null, { timeout: 4000 });
          if (how === 'Close') await page.click('#btn-inspect-close'); else await page.keyboard.press('Escape');
          await page.waitForTimeout(300);
          const st = await page.evaluate(() => ({ view: history.state && history.state.pcsView, inspector: !document.getElementById('inspector').hidden }));
          if (st.inspector || st.view !== 'report') dead.push(how + ': ' + JSON.stringify(st));
        }
        await page.evaluate(() => history.back()).catch(() => {});
        await page.waitForFunction(() => document.getElementById('results').hidden, null, { timeout: 4000 }).catch(() => {});
        const oneBack = await page.evaluate(() => document.getElementById('results').hidden && window.__sameDocument === true).catch(() => false);
        s.check('closing it by its button or Escape leaves no dead entry: the next Back goes straight to the scanner',
          dead.length === 0 && oneBack, dead.join('; ') || 'one Back from the report after Close and Escape: ' + (oneBack ? 'scanner' : 'nothing moved'));
      } else {
        s.check('closing it by its button or Escape leaves no dead entry: the next Back goes straight to the scanner',
          false, 'not reached: Back had already left the scanner');
      }

      s.section(label + ': isolation');
      s.check('no page errors', app.errors.length === 0 && r.outcome === 'report', app.errors[0] || r.outcome);
      await app.close();
    } finally {
      await browser.close();
    }
  }

  /* ====================================================================== */
  {
    const browser = await launch();
    try {
      // This app's own requests only: the server is shared across the suite.
      const mark = server.requests.length;
      const app = await openApp(browser, server, { shards: true, ...IPAD });
      const { page } = app;

      /* ---------- what reaches the network ------------------------------- */
      s.section('iPad: the header says what reaches the network');
      await scan(page, await photo('base1-4'));
      await page.waitForFunction(() => !document.getElementById('sec-history').hidden, null, { timeout: 30000 }).catch(() => {});
      const own = server.requests.slice(mark);
      const fetched = {
        catalogue: own.filter((p) => p.startsWith('/corpus/')).length,
        history: own.filter((p) => p.startsWith('/history/')).length,
        imageHosts: [...new Set(app.net.references.map((u) => new URL(u).hostname))],
        vision: app.net.vision.length,
      };
      const header = await textOf(page, 'header .standfirst');
      const domain = (h) => h.split('.').slice(-2).join('.');
      const named = {
        catalogue: /card data|catalogue/i.test(header),
        history: /price histor/i.test(header),
        images: fetched.imageHosts.every((h) => header.includes(domain(h)) || (/tcgplayer/.test(h) && /TCGplayer/.test(header))),
        tellsWhich: /which card you scanned/i.test(header),
      };
      s.check('with nothing switched on, the page fetched its catalogue, a price history and the matched card\'s official image',
        fetched.catalogue > 0 && fetched.history > 0 && fetched.imageHosts.length > 0 && fetched.vision === 0, JSON.stringify(fetched));
      s.check('and the header names each of them, and that the image request tells that site which card',
        Object.values(named).every(Boolean), JSON.stringify(named) + ' | "' + header.slice(header.search(/Unasked|By itself|Two things/), header.search(/Unasked|By itself|Two things/) + 70) + '…"');
      s.check('it no longer says nothing reaches the network unless turned on',
        !/both off unless|Two things reach the network/i.test(header), header.slice(0, 60) + '…');
      const providers = await page.evaluate(() => VISION_PROVIDERS.map((p) => p.label));
      s.check('and the visual comparison is said to go to the key\'s own provider, not to one named company',
        /provider of your key|provider whose key/i.test(header) && !/goes to Anthropic/i.test(header),
        'providers this page speaks: ' + providers.join(', '));

      /* ---------- a card this build does not carry, under a lamp ------------ */
      s.section('iPad: a card this build does not carry, under a lamp across it');
      const lamp = { glare: { x: 0.5, y: 0.35, r: 0.45, strength: 0.95 } };
      const g = await scan(page, await photo('xy7-54', lamp));
      await page.waitForTimeout(800);
      const glare = await page.evaluate(() => {
        const R = LAST_RESULT, t = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
        const rows = [...document.querySelectorAll('#candidates .cand')].map((b) => b.textContent.replace(/\s+/g, ' ').trim());
        const pcts = rows.map((x) => (x.match(/(\d+)%\s*sure/) || [])[1]).filter(Boolean).map(Number);
        return {
          inBuild: CARDS.some((c) => c.id === 'xy7-54'), top: R.candidates[0].card.name, second: R.candidates[1] && R.candidates[1].card.name,
          score: +R.candidates[0].score.toFixed(3), nameShare: R.candidates[0].nameProbability,
          worth: t('sum-worth'), price: !document.getElementById('sec-price').hidden, maxPct: pcts.length ? Math.max(...pcts) : null,
          intro: t('id-intro'), reframeShown: !document.getElementById('sec-reframe').hidden, reframe: t('reframe-note'),
          listAbove: !!(document.getElementById('sec-reframe').compareDocumentPosition(document.getElementById('candidates')) & Node.DOCUMENT_POSITION_PRECEDING),
          cardAbove: !!(document.getElementById('sec-reframe').compareDocumentPosition(document.getElementById('rectified')) & Node.DOCUMENT_POSITION_PRECEDING),
        };
      });
      s.check('it is not named or priced, and no match is listed as 90% sure or more',
        g.outcome === 'report' && !glare.inBuild && /could not settle which card/i.test(glare.worth) && !/[$€£]\s?\d/.test(glare.worth) &&
          !glare.price && (glare.maxPct == null || glare.maxPct < 90),
        glare.top + ' score ' + glare.score + ', name share ' + (glare.nameShare == null ? '—' : glare.nameShare.toFixed(3)) +
          ', top figure ' + glare.maxPct + '% | ' + glare.worth.slice(0, 50));
      s.check('and the panel under it does not call two different cards printings of a matched artwork',
        glare.top === glare.second || (!/artwork is matched/i.test(glare.intro) && !/these printings/i.test(glare.intro)),
        glare.top + ' / ' + glare.second + ' | "' + glare.intro.slice(0, 80) + '"');
      const said = (what) => { const m = glare.reframe.match(new RegExp(what + ' (above|below)')); return m ? m[1] : null; };
      const saysList = said('matches') || said('match'), saysCard = said('flattened card');
      s.check('the frame offer points the right way to the matches and to the flattened card',
        glare.reframeShown && saysList === (glare.listAbove ? 'above' : 'below') && saysCard === (glare.cardAbove ? 'above' : 'below'),
        'says list ' + saysList + ' (is ' + (glare.listAbove ? 'above' : 'below') + '), card ' + saysCard +
          ' (is ' + (glare.cardAbove ? 'above' : 'below') + ')');

      /* ---------- the check counts in the copy -------------------------------- */
      s.section('iPad: copy that counts the checks');
      const counts = await page.evaluate(() => {
        const R = LAST_RESULT.report;
        const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
        const ords = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
        const text = ['sec-vision', 'verdict-enable'].map((id) => document.getElementById(id).textContent.replace(/\s+/g, ' ')).join(' ');
        const visionAt = R.signals.findIndex((x) => x.id === 'vision') + 1;
        const wrong = [];
        for (const m of text.matchAll(/\bother (one|two|three|four|five|six|seven)\b/gi)) {
          if (words[m[1].toLowerCase()] !== R.totalCount - 1) wrong.push(m[0]);
        }
        for (const m of text.matchAll(/\b(first|second|third|fourth|fifth|sixth|seventh) check\b/gi)) {
          if (ords[m[1].toLowerCase()] !== visionAt) wrong.push(m[0]);
        }
        return { total: R.totalCount, visionAt, wrong };
      });
      s.check('the visual comparison panel never counts the checks differently from the report',
        counts.wrong.length === 0, counts.total + ' checks, the comparison is #' + counts.visionAt + (counts.wrong.length ? ' | says "' + counts.wrong.join('", "') + '"' : ''));

      /* ---------- notes that change what a price means ---------------------- */
      s.section('iPad: a slab, a printing this build does not carry, a sleeve');
      // No photo here sets these, so a real report is drawn again with the
      // flag set, through the page's own renderSingle — the path a scan takes.
      await scan(page, await photo('swsh45-18'));
      await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 15000 }).catch(() => {});
      const readVariant = () => page.evaluate(() => {
        const t = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
        const v = document.getElementById('sec-variant');
        return {
          shown: !v.hidden, inFold: !!v.closest('#report-details'),
          beforePrice: !!(v.compareDocumentPosition(document.getElementById('sec-price')) & Node.DOCUMENT_POSITION_FOLLOWING),
          note: t('variant-notes').slice(0, 60), worth: t('sum-worth'), next: t('sum-next'),
          price: !document.getElementById('sec-price').hidden, as: t('price-as-card'),
        };
      });
      await page.evaluate(() => { window.__real = LAST_RESULT; renderSingle(Object.assign({}, LAST_RESULT, { slab: true, sleeved: false })); });
      await page.waitForTimeout(400);
      const slab = await readVariant();
      s.check('a slab\'s note sits above the price, outside the fold',
        slab.shown && !slab.inFold && slab.beforePrice, JSON.stringify({ shown: slab.shown, inFold: slab.inFold, beforePrice: slab.beforePrice, note: slab.note }));
      s.check('and the summary and the price panel both say the figure is for the card out of its holder',
        slab.price && /[$€£]\s?\d/.test(slab.worth) && /out of its holder/i.test(slab.worth) && /out of its holder/i.test(slab.as),
        slab.worth.slice(-110) + ' | ' + slab.as.slice(-80));

      await page.evaluate(() => renderSingle(Object.assign({}, window.__real, {
        foreign: { name: window.__real.candidates[0].card.name, art: 0.9, full: 0.6 } })));
      await page.waitForTimeout(400);
      const foreign = await readVariant();
      s.check('a printing this build does not carry: its note sits above the price, and nothing is priced until a card is tapped',
        foreign.shown && !foreign.inFold && foreign.beforePrice && !foreign.price && !/[$€£]\s?\d/.test(foreign.worth),
        JSON.stringify({ inFold: foreign.inFold, beforePrice: foreign.beforePrice, price: foreign.price }) + ' | ' + foreign.worth.slice(0, 80));
      await page.locator('#candidates .cand').first().click();
      await page.waitForFunction(() => !document.getElementById('sec-price').hidden, null, { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(600);
      const tapped = await readVariant();
      s.check('and a tapped card\'s English price is said, at the top and on the panel, to be for comparison only',
        tapped.price && /[$€£]\s?\d/.test(tapped.worth) && /for comparison only/i.test(tapped.worth) && /for comparison only/i.test(tapped.as),
        tapped.worth.slice(0, 90) + ' | ' + tapped.as.slice(0, 70));

      await page.evaluate(() => renderSingle(Object.assign({}, window.__real, { slab: false, sleeved: true })));
      await page.waitForTimeout(300);
      const sleeve = await readVariant();
      s.check('a sleeve alone changes no price, so it puts no warning above the price',
        !sleeve.shown, 'variant section ' + (sleeve.shown ? 'shown: ' + sleeve.note : 'hidden'));
      await page.evaluate(() => renderSingle(window.__real));

      /* ---------- Back from something that replaced the report ------------- */
      // Last in this app on purpose: where Back leaves the page, nothing after
      // it could run.
      s.section('iPad: Back from the frame reopened over a report');
      await scan(page, await photo('xy7-54', lamp));
      await page.evaluate(() => { window.__sameDocument = true; window.__report = LAST_RESULT; });
      if (await page.evaluate(() => !document.getElementById('sec-reframe').hidden)) {
        await page.click('#btn-reframe');
        await page.waitForFunction(() => !document.getElementById('sec-align').hidden, null, { timeout: 5000 }).catch(() => {});
        await page.evaluate(() => history.back()).catch(() => {});
        await page.waitForTimeout(400);
        const st = await page.evaluate(() => ({ same: window.__sameDocument === true, align: !document.getElementById('sec-align').hidden,
          capture: !document.getElementById('capture-target').hidden, kept: LAST_RESULT === window.__report }))
          .catch((e) => ({ error: e.message.split('\n')[0] }));
        s.check('Back from it goes to the scanner — neither off the page nor nowhere — with the report kept for Forward',
          st.same && !st.align && st.capture && st.kept, JSON.stringify(st));
      } else {
        s.check('Back from it goes to the scanner — neither off the page nor nowhere — with the report kept for Forward',
          false, 'the frame was not offered on this report');
      }

      s.section('iPad: isolation');
      s.check('no page errors', app.errors.length === 0, app.errors[0]);
      await app.close();
    } finally {
      await browser.close();
    }
  }

  /* ====================================================================== */
  const live = [
    ['iPad Pro 11, portrait', IPAD, {}],
    ['iPad Pro 11, landscape', { device: 'iPad Pro 11 landscape' }, { width: 1440, height: 1080 }],
    ['phone 390px', PHONE, {}],
  ];
  for (const [label, view, feedOpts] of live) {
    s.section('live camera, ' + label);
    const browser = await launch({ video: await feed('base1-4', feedOpts) });
    try {
      const app = await openApp(browser, server, { shards: true, ...view, contextOptions: { ...(view.contextOptions || {}), permissions: ['camera'] } });
      const { page } = app;
      await page.waitForTimeout(800);
      if (!(await page.evaluate(() => CAM.running))) await page.click('#capture-target', { timeout: 5000 }).catch(() => {});
      const waitReport = () => page.waitForFunction(() => LAST_RESULT && LAST_RESULT !== window.__prev &&
        !document.getElementById('results').hidden, null, { timeout: 90000, polling: 200 }).then(() => true).catch(() => false);
      await page.evaluate(() => { window.__prev = null; });
      const got = await waitReport();
      await scrollRest(page);
      const at = await page.evaluate(() => {
        const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
        const h = document.getElementById('cam-hint');
        return { vh: innerHeight, y: Math.round(scrollY), next: r('btn-scan-next'), worth: r('sum-worth'), viewfinder: r('viewfinder'),
          hint: { text: h.textContent, sw: h.scrollWidth, cw: h.clientWidth, right: Math.round(h.getBoundingClientRect().right),
            vfRight: Math.round(document.getElementById('viewfinder').getBoundingClientRect().right) } };
      });
      s.check('after a capture, "Scan another card" is on screen', got && at.next.top >= 0 && at.next.bottom <= at.vh,
        'button ' + at.next.top + '–' + at.next.bottom + ' of ' + at.vh + 'px (scrollY ' + at.y + ')');
      s.check('and so is the summary of the card just read', got && at.worth.top >= 0 && at.worth.top < at.vh - 60,
        'summary starts at ' + at.worth.top + ' of ' + at.vh + 'px; viewfinder ' + at.viewfinder.top + '–' + at.viewfinder.bottom);
      if (label.startsWith('phone')) {
        s.check('the hint over the viewfinder is shown whole, not cut off', at.hint.sw <= at.hint.cw + 1 && at.hint.right <= at.hint.vfRight,
          '"' + at.hint.text + '" ' + at.hint.sw + ' of ' + at.hint.cw + 'px');

        // A search typed on this card, then the next card through the
        // viewfinder's own button.
        await page.evaluate(() => { document.getElementById('report-details').open = true; });
        await page.locator('#search').scrollIntoViewIfNeeded();
        await page.fill('#search', 'pikachu');
        await page.waitForTimeout(500);
        const typed = await page.evaluate(() => document.querySelectorAll('#search-results .cand').length);
        await page.evaluate(() => { window.__prev = LAST_RESULT; });
        await page.click('#btn-scan-next');
        // The feed goes on showing the same card, and the viewfinder does not
        // read that one again by itself (see viewfinder.mjs) — the shutter does.
        await page.click('#btn-shutter', { timeout: 5000 }).catch(() => {});
        const second = await waitReport();
        const carried = await page.evaluate(() => ({ value: document.getElementById('search').value,
          listed: document.querySelectorAll('#search-results .cand').length }));
        s.check('a search typed on one card is gone from the next card\'s report',
          typed > 0 && second && carried.value === '' && carried.listed === 0,
          typed + ' results for "pikachu" on the first card; on the next: box "' + carried.value + '", ' + carried.listed + ' listed');

        // Back from a live report: to the viewfinder, ready for the next card.
        await scrollRest(page);
        await page.evaluate(() => { window.__sameDocument = true; });
        await page.evaluate(() => history.back()).catch(() => {});
        await page.waitForTimeout(400);
        const back = await page.evaluate(() => ({ same: window.__sameDocument === true, results: !document.getElementById('results').hidden,
          armed: CAM.armed, camera: !document.getElementById('sec-camera').hidden }))
          .catch((e) => ({ error: e.message.split('\n')[0] }));
        s.check('Back from a live report returns to the viewfinder, armed for the next card, on the same page',
          back.same && !back.results && back.armed && back.camera, JSON.stringify(back));
      }
      s.check('no page errors', app.errors.length === 0, app.errors[0]);
      await app.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
s.finish();
