/**
 * The live viewfinder as a session: who holds the camera, what it says, when it
 * fires, and what it leaves behind. Every check here is a fault found with a
 * fake camera feed (the camera audit), measured against the page before it was
 * fixed:
 *
 *  - one camera at a time: a tap on "Scan a card" while the page was still
 *    opening the camera by itself opened a second stream and a second tick
 *    timer (16.6 ticks a second, one track live after "Close camera"); a photo
 *    picked meanwhile had the viewfinder pop up over it when the camera came;
 *  - the surface check kept running hidden — on a second stream — after "Scan
 *    another card", and wrote its verdict into the next card's panel;
 *  - "Scan another card" re-read the card still under the lens within 1-2.5s;
 *  - "Hold it — capturing" stayed up for the whole 1.5-2.5s analysis after the
 *    frame had been taken, with nothing to say the picture was in hand;
 *  - a capture just under the sharpness bar was thrown away by the eager path
 *    and retaken, at the same quality, by the patience timer;
 *  - stillness was a property of the card's printing: Cinderace V held steady
 *    read "Hold still" on every tick, while votes cast by an empty desk let a
 *    card that arrived moving through as still;
 *  - an empty desk was told to "Centre the card" and "Fit the whole card";
 *  - a camera that stopped or paused underneath the page was never noticed;
 *  - the torch dropped focus, exposure and white balance, and tap-to-focus put
 *    it out while the button still said "Light on";
 *  - after a camera capture and "Close camera" the photo buttons were gone, and
 *    the viewfinder reopened offering "Scan another card" instead of a shutter;
 *  - the zoom give-up note worked once per page.
 *
 * And what a capture is for: the report it opens gives all three answers, and a
 * card's back held up first is read as a back, then goes with its front.
 *
 * Every interaction is allowed to fail without aborting the run (tryClick,
 * until), so a regression shows as the checks it breaks rather than as a crash
 * that hides every check after it.
 */
import { launch, openApp, scan, serve, suite, isVisible, textOf } from '../lib.mjs';
import { cardBack, cardImage, feed, photo, swapFeed } from '../fixtures.mjs';

const s = suite('viewfinder');
const server = await serve();

/** Record every stream getUserMedia hands out, before any of the page's code runs. */
function trackStreams() {
  window.__streams = [];
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { const st = await orig(c); window.__streams.push(st); return st; };
  }
}
/** Report the camera permission as refused, so the page waits for a tap and a check can instrument first. */
function noAutoStart() {
  const q = navigator.permissions && navigator.permissions.query && navigator.permissions.query.bind(navigator.permissions);
  if (q) navigator.permissions.query = (d) => (d && d.name === 'camera' ? Promise.resolve({ state: 'denied' }) : q(d));
}
/** The camera answering 3s late, as it does behind a permission prompt or while it warms up. */
function slowCamera() {
  const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => { await new Promise((r) => setTimeout(r, 3000)); return orig(c); };
}
const liveTracks = (page) => page.evaluate(() =>
  window.__streams.flatMap((x) => x.getTracks()).filter((t) => t.readyState === 'live').length);
const ticksPerSecond = (page) => page.evaluate(async () => {
  const f0 = CAM.framesSeen, t0 = performance.now();
  await new Promise((r) => setTimeout(r, 1500));
  return +((CAM.framesSeen - f0) / ((performance.now() - t0) / 1000)).toFixed(1);
});
const hint = (page) => textOf(page, '#cam-hint');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tryClick = (page, sel, opts = {}) => page.click(sel, { timeout: 5000, ...opts }).then(() => true).catch(() => false);
const until = (page, fn, arg = null, ms = 20000) =>
  page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false);
const cameraOn = (page) => until(page, () => CAM.running && !!CAM.stream && document.getElementById('video').videoWidth > 0);
const tally = (xs) => xs.reduce((o, x) => (o[x] = (o[x] || 0) + 1, o), {});

/** Open the app with the camera permission granted, so the viewfinder starts by itself. */
function openWithCamera(browser, extraInit = null) {
  return openApp(browser, server, {
    contextOptions: { permissions: ['camera'] },
    beforeLoad: async (page, ctx) => {
      await ctx.addInitScript(trackStreams);
      if (extraInit) await ctx.addInitScript(extraInit);
    },
  });
}
/** Open the app with the camera held back until the tap, instrument, then tap. */
async function openAndTap(browser, instrument) {
  const app = await openApp(browser, server, {
    beforeLoad: async (page, ctx) => { await ctx.addInitScript(noAutoStart); await ctx.addInitScript(trackStreams); },
  });
  if (instrument) await app.page.evaluate(instrument);
  await tryClick(app.page, '#capture-target');
  await cameraOn(app.page);
  return app;
}
/**
 * Start the surface check the way a reader does: open the report's "Go deeper"
 * fold, then tap the button in it. False when the button could not be tapped.
 */
async function startSurfaceCheck(page) {
  if (!(await page.evaluate(() => document.getElementById('deeper').open))) await tryClick(page, '#deeper > summary');
  return tryClick(page, '#btn-surface-start');
}
/** The report on screen, as its reader gets it, once the last figure of its price is in. */
async function answers(page) {
  await until(page, () => document.getElementById('sec-price').hidden || document.getElementById('sec-price').dataset.state !== 'pending', null, 30000);
  return page.evaluate(() => {
    const el = (id) => document.getElementById(id), shown = (n) => !!n && n.getClientRects().length > 0;
    const said = (n) => (shown(n) ? n.textContent.replace(/\s+/g, ' ').trim() : '');
    return {
      name: said(el('sum-name')), set: said(el('sum-set')), what: said(el('sum-what')), next: said(el('sum-next')),
      big: said(document.querySelector('#sum-worth .big')), worth: said(el('sum-worth')), now: said(el('price-now')), state: el('sec-price').dataset.state,
      label: said(document.querySelector('#sum-real b')), real: said(el('sum-real')),
      top: LAST_RESULT.candidates[0] ? LAST_RESULT.candidates[0].card.id : null, shownBack: !!LAST_RESULT.shownBack,
      back: LAST_RESULT.back ? { state: LAST_RESULT.back.state, say: LAST_RESULT.back.say } : null,
    };
  });
}
/** Per-tick states and the coarse-plane change, recorded from the page's own functions. */
function recordTicks() {
  window.__ticks = [];
  const scout = scoutFrame, assess = assessFrame;
  window.scoutFrame = function (v, sc) { const f = scout(v, sc); window.__motion = f.motion; return f; };
  window.assessFrame = function (f) {
    const st = assess(f);
    window.__ticks.push({ n: CAM.framesSeen, s: st, motion: window.__motion, seen: CAM.cardSeen });
    return st;
  };
}

/** One section on one camera feed, in its own browser; a crash is a failed check, not the end of the run. */
async function onFeed(title, video, body) {
  s.section(title);
  let browser = null;
  try {
    browser = await launch({ video: await video });
    await body(browser);
  } catch (err) {
    s.check(title + ': the section ran to the end', false, String(err && err.message || err).split('\n')[0]);
  } finally {
    if (browser) await browser.close();
  }
}

try {
  /* ==================================================================== */
  await onFeed('one camera at a time', feed(null), async (browser) => {
    // The page starts opening the camera at load; the reader taps "Scan a
    // card" while it is still waiting on it.
    const app = await openWithCamera(browser, slowCamera);
    const { page } = app;
    const pending = await page.evaluate(() => !CAM.running);
    await tryClick(page, '#capture-target');
    await until(page, () => CAM.running);
    await sleep(800);
    const streams = await page.evaluate(() => window.__streams.length);
    const rate = await ticksPerSecond(page);
    s.check('a tap while the camera is still opening joins that session: one stream, not two',
      pending && streams === 1, (pending ? 'opening when tapped; ' : 'already open when tapped; ') + streams + ' stream(s)');
    s.check('and the loop ticks at its own rate, not twice it', rate > 5 && rate < 10.5, rate + ' ticks a second');
    await tryClick(page, '#btn-cam-close');
    await sleep(800);
    const after = await page.evaluate(async () => {
      const f0 = CAM.framesSeen;
      await new Promise((r) => setTimeout(r, 600));
      return { ticked: CAM.framesSeen !== f0, running: CAM.running };
    });
    const left = await liveTracks(page);
    s.check('"Close camera" leaves no live track and no loop running', left === 0 && !after.ticked && !after.running,
      left + ' live track(s), ' + JSON.stringify(after));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();

    // A photo picked while the camera is still opening: the camera arriving
    // afterwards must not open a viewfinder over the photo's report.
    const app2 = await openWithCamera(browser, slowCamera);
    const p2 = app2.page;
    const opened = await p2.evaluate(() => performance.now());
    const r = await scan(p2, await photo('base1-58')).catch((e) => ({ outcome: 'crash ' + e.message }));
    await until(p2, (t) => performance.now() - t > 4500, opened);   // until the late camera has certainly answered
    await sleep(500);
    const st = await p2.evaluate(() => ({
      viewfinder: !document.getElementById('sec-camera').hidden, results: !document.getElementById('results').hidden,
      stream: !!CAM.stream, running: CAM.running, top: LAST_RESULT && LAST_RESULT.candidates[0].card.id,
    }));
    const left2 = await liveTracks(p2);
    s.check('a photo picked while the camera opens keeps the screen: no viewfinder opens over its report',
      r.outcome === 'report' && st.results && !st.viewfinder && !st.stream && !st.running && left2 === 0 && st.top === 'base1-58',
      JSON.stringify(st) + ', ' + left2 + ' live track(s)');
    await app2.close();

    // The same race for the surface check: tapped, and another photo picked
    // while its camera is still coming. Nothing may start on it afterwards.
    const app3 = await openApp(browser, server, {
      beforeLoad: async (page, ctx) => {
        await ctx.addInitScript(noAutoStart); await ctx.addInitScript(trackStreams); await ctx.addInitScript(slowCamera);
      },
    });
    const p3 = app3.page;
    await scan(p3, await photo('base1-4'));
    const started = await startSurfaceCheck(p3);
    const asked = await p3.evaluate(() => performance.now());
    const r3 = await scan(p3, await photo('base1-58')).catch((e) => ({ outcome: 'crash ' + e.message }));
    await until(p3, (t) => performance.now() - t > 4000, asked);   // until the late camera has certainly answered
    await sleep(500);
    const st3 = await p3.evaluate(() => ({ surf: SURF.running, stream: !!SURF.stream, view: !document.getElementById('surface-view').hidden }));
    const left3 = await liveTracks(p3);
    s.check('a photo picked while the surface check is still opening its camera puts that check down too',
      started && r3.outcome === 'report' && !st3.surf && !st3.stream && !st3.view && left3 === 0,
      (started ? '' : 'the check could not be started; ') + JSON.stringify(st3) + ', ' + left3 + ' live track(s)');
    await app3.close();
  });

  /* ==================================================================== */
  // The same card as the photo scanned, and not moving at all: the surface
  // check accepts it as the right card and then waits for the shading to move,
  // which it never does, so it keeps running (to its 30s limit) unless
  // something stops it. On an empty desk it would stop itself within a second,
  // having seen "another card", and prove nothing.
  await onFeed('the surface check and "Scan another card"', feed('base1-4', { fill: 0.8, jitter: 'none', frames: 6 }), async (browser) => {
    const app = await openWithCamera(browser);
    const { page } = app;
    await until(page, () => CAM.running);
    const r = await scan(page, await photo('base1-4'));
    await startSurfaceCheck(page);
    await until(page, () => SURF.running, null, 15000);
    await sleep(1500);
    const runningBefore = await page.evaluate(() => SURF.running && SURF.frames.length > 0);
    await tryClick(page, '#btn-reset');
    await until(page, () => CAM.running);
    await sleep(800);
    const st = await page.evaluate(() => ({ surf: SURF.running, surfStream: !!SURF.stream, cam: CAM.running }));
    const left = await liveTracks(page);
    s.check('"Scan another card" stops the surface check rather than leaving it running hidden',
      r.outcome === 'report' && runningBefore && !st.surf && !st.surfStream,
      (runningBefore ? 'running with the card accepted when tapped; ' : 'NOT running when tapped; ') + JSON.stringify(st));
    s.check('and the viewfinder it opens is the only stream live', st.cam && left === 1, left + ' live track(s)');
    // A surface capture that outlives the card it was started for — finishing
    // after another card's report has replaced it — must not write into that
    // report's panel.
    const panel = await page.evaluate(() => {
      const el = document.getElementById('surface-state');
      const before = el.textContent;
      SURF.result = { report: { signals: [] } };   // started for a card no longer on screen
      SURF.frames = [];
      finishSurfaceCapture();
      return { before, after: el.textContent };
    });
    s.check('a surface capture finishing after its card has gone leaves the current panel alone',
      panel.after === panel.before, JSON.stringify(panel).slice(0, 140));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('an empty desk', feed(null), async (browser) => {
    const app = await openAndTap(browser, recordTicks);
    const { page } = app;
    const hints = new Set();
    for (let i = 0; i < 20; i++) { hints.add(await hint(page)); await sleep(150); }
    const ticks = await page.evaluate(() => window.__ticks);
    const states = tally(ticks.map((t) => t.s));
    const held = await page.evaluate(() => CAM.cardHeld);
    s.check('the empty view is told to line a card up — never to centre or fit one that is not there',
      ticks.length >= 10 && states.searching === ticks.length && [...hints].every((h) => /Line the card up/.test(h)),
      JSON.stringify(states) + ' ' + [...hints].join(' | '));
    // What the note under the viewfinder has to tell somebody who has not done
    // this before. The guide has a card's shape and fits inside the frame, so
    // the figure for this 1080 x 1440 feed can be neither wider nor taller.
    const note = (await textOf(page, '#cam-note')) || '', across = +((/(\d+) pixels/.exec(note) || [])[1] || 0);
    s.check('the note under it says how to lay the card, that the picture is taken by itself, and what this camera gives',
      await isVisible(page, '#cam-note') && /flat/i.test(note) && /glare/i.test(note) && /by itself/i.test(note) &&
      across >= 540 && across <= 1080 && across * 88 / 63 <= 1440, note);
    s.check('and not one of its ticks counts as a card being held', held === 0 && ticks.every((t) => !t.seen),
      'held ' + held + ', seen on ' + ticks.filter((t) => t.seen).length + ' tick(s)');
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('a camera that stops or pauses underneath the page', feed(null), async (browser) => {
    const app = await openWithCamera(browser);
    const { page } = app;
    await cameraOn(page);
    await sleep(400);
    await page.evaluate(() => CAM.track.dispatchEvent(new Event('ended')));
    await sleep(400);
    const ended = await page.evaluate(() => ({
      running: CAM.running, stream: !!CAM.stream, viewfinder: !document.getElementById('sec-camera').hidden,
      target: !document.getElementById('capture-target').hidden && !document.getElementById('sec-capture').hidden,
      note: document.getElementById('capture-note').hidden ? '' : document.getElementById('capture-note').textContent,
    }));
    s.check('the track ending puts the viewfinder down and says how to start it again',
      !ended.running && !ended.stream && !ended.viewfinder && ended.target && /camera stopped/i.test(ended.note) && /Scan a card/.test(ended.note),
      JSON.stringify(ended).slice(0, 160));

    if (!(await page.evaluate(() => CAM.running))) await tryClick(page, '#capture-target');
    await cameraOn(page);
    await sleep(400);
    await page.evaluate(() => CAM.track && CAM.track.stop());   // ends it without any event
    await sleep(800);
    const stopped = await page.evaluate(() => ({ running: CAM.running, stream: !!CAM.stream, viewfinder: !document.getElementById('sec-camera').hidden }));
    s.check('a track that ends with no event is noticed by the loop all the same',
      !stopped.running && !stopped.stream && !stopped.viewfinder, JSON.stringify(stopped));

    if (!(await page.evaluate(() => CAM.running))) await tryClick(page, '#capture-target');
    else { await tryClick(page, '#btn-cam-close'); await tryClick(page, '#capture-target'); }
    await cameraOn(page);
    await sleep(400);
    await page.evaluate(() => CAM.track.dispatchEvent(new Event('mute')));
    await sleep(300);
    const paused = await page.evaluate(async () => {
      const f0 = CAM.framesSeen;
      await new Promise((r) => setTimeout(r, 700));
      return { ticks: CAM.framesSeen - f0, hint: document.getElementById('cam-hint').textContent };
    });
    s.check('a pause is said, and the frozen frame is not read meanwhile', paused.ticks === 0 && /paused/i.test(paused.hint),
      paused.ticks + ' tick(s) while paused; "' + paused.hint + '"');
    await page.evaluate(() => CAM.track.dispatchEvent(new Event('unmute')));
    await sleep(300);
    const resumed = await page.evaluate(async () => {
      const f0 = CAM.framesSeen;
      await new Promise((r) => setTimeout(r, 700));
      return { ticks: CAM.framesSeen - f0, hint: document.getElementById('cam-hint').textContent };
    });
    s.check('and the viewfinder carries on by itself when the camera comes back', resumed.ticks >= 3 && !/paused/i.test(resumed.hint),
      resumed.ticks + ' tick(s); "' + resumed.hint + '"');
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('the light', feed(null), async (browser) => {
    const app = await openWithCamera(browser);
    const { page } = app;
    await cameraOn(page);
    // Chromium's fake camera has no torch: give the track one, and record what
    // is sent to it. The settings are what tuning leaves on a device that
    // grants all three.
    await page.evaluate(() => {
      window.__sent = [];
      const tr = CAM.track;
      tr.getCapabilities = () => ({ focusMode: ['continuous', 'single-shot'], exposureMode: ['continuous'],
        whiteBalanceMode: ['continuous'], torch: true, pointsOfInterest: {} });
      tr.applyConstraints = async (c) => { window.__sent.push(JSON.parse(JSON.stringify(c))); };
      CAM.settings = { focusMode: 'continuous', exposureMode: 'continuous', whiteBalanceMode: 'continuous' };
      document.getElementById('btn-torch').hidden = false;
    });
    await tryClick(page, '#btn-torch');
    await sleep(200);
    const torchSent = await page.evaluate(() => window.__sent.slice());
    const first = (torchSent[0] && torchSent[0].advanced && torchSent[0].advanced[0]) || {};
    s.check('turning the light on keeps continuous focus, exposure and white balance',
      first.torch === true && first.focusMode === 'continuous' && first.exposureMode === 'continuous' && first.whiteBalanceMode === 'continuous',
      JSON.stringify(torchSent[0]));
    await tryClick(page, '#viewfinder', { position: { x: 100, y: 150 } });   // tap to focus
    await sleep(300);
    const later = await page.evaluate(() => window.__sent.slice(1).map((c) => c.advanced[0]));
    const label = await textOf(page, '#btn-torch');
    s.check('and a tap to focus keeps it on, as the button says',
      later.length >= 1 && later.every((c) => c.torch === true) && label === 'Light on',
      later.length + ' later request(s), torch in ' + later.filter((c) => c.torch === true).length + '; button "' + label + '"');
    await tryClick(page, '#btn-cam-close');
    await tryClick(page, '#capture-target');
    await cameraOn(page);
    const fresh = await page.evaluate(() => ({ pressed: document.getElementById('btn-torch').getAttribute('aria-pressed'), text: document.getElementById('btn-torch').textContent }));
    s.check('a new camera session starts with the light button off, as its new track is', fresh.pressed === 'false' && fresh.text === 'Light',
      JSON.stringify(fresh));
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('the zoom give-up note', feed(null), async (browser) => {
    const app = await openWithCamera(browser);
    const { page } = app;
    await cameraOn(page);
    // Chromium's fake camera has no zoom either. Give the track one, and stage
    // a magnification that cost focus, the way maybeAutoZoom judges it.
    const giveUp = () => page.evaluate(async () => {
      const t = CAM.track;
      t.getCapabilities = () => ({ zoom: { min: 1, max: 4, step: 0.1 } });
      t.applyConstraints = async () => {};
      CAM.zoomRange = { min: 1, max: 4, step: 0.1 };
      CAM.zoomSettled = false;
      CAM.zoomProbe = { from: 1, before: 100, at: CAM.framesSeen - ZOOM_SETTLE_FRAMES };
      CAM.focusRing = [10, 10, 10, 10, 10, 10, 10, 10];
      await maybeAutoZoom();
      return CAM.zoomGaveUp;
    });
    const watchNote = async (n) => {
      let shown = 0;
      for (let i = 0; i < n; i++) { if (/further away/.test(await hint(page))) shown++; await sleep(100); }
      return shown;
    };
    const g1 = await giveUp();
    const first = await watchNote(32);
    await sleep(800);
    const g2 = await giveUp();
    const second = await watchNote(32);
    s.check('a second give-up shows the too-close note as long as the first did',
      g1 && g2 && first >= 20 && second >= 20, 'first ' + first + ', second ' + second + ' of 32 samples');
    await giveUp();
    await tryClick(page, '#btn-cam-close');
    await tryClick(page, '#capture-target');
    await cameraOn(page);
    const after = await watchNote(10);
    s.check('closing the camera clears it: the next session does not open on the note', after === 0, after + ' of 10 samples');
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('the moment of capture, and the card after it', feed('base1-4', { fill: 0.8 }), async (browser) => {
    const app = await openAndTap(browser, () => {
      window.__events = [];
      const T = () => performance.now();
      const grab = grabFullFrame;
      window.grabFullFrame = function () { window.__events.push({ k: 'grab', t: T() }); return grab(); };
      const render = renderSingle;
      window.renderSingle = function (r) { window.__events.push({ k: 'render', t: T() }); return render(r); };
      const fire = fireCapture;
      window.fireCapture = function (how) { window.__events.push({ k: 'fire', how, t: T() }); return fire(how); };
      const el = document.getElementById('cam-hint');
      new MutationObserver(() => window.__events.push({ k: 'hint', text: el.textContent, t: T() }))
        .observe(el, { childList: true, characterData: true, subtree: true });
      const vf = document.getElementById('viewfinder');
      new MutationObserver(() => { if (vf.classList.contains('flash')) window.__events.push({ k: 'flash', t: T() }); })
        .observe(vf, { attributes: true, attributeFilter: ['class'] });
    });
    const { page } = app;
    const renders = () => page.evaluate(() => window.__events.filter((e) => e.k === 'render').length);
    const reported = await until(page, () => window.__events.some((e) => e.k === 'render'), null, 30000);
    await sleep(300);
    const ev = await page.evaluate(() => window.__events.slice());
    const grabAt = (ev.find((e) => e.k === 'grab') || {}).t;
    const renderAt = (ev.find((e) => e.k === 'render') || {}).t;
    const ack = ev.find((e) => e.k === 'hint' && /Captured/.test(e.text) && e.t >= grabAt);
    s.check('the viewfinder says the picture is taken within 0.3s of the frame being grabbed',
      reported && grabAt && ack && ack.t - grabAt <= 300,
      ack ? Math.round(ack.t - grabAt) + 'ms after the grab: "' + ack.text + '"'
        : 'never said; hints ' + [...new Set(ev.filter((e) => e.k === 'hint').map((e) => e.text))].join(' | '));
    s.check('well before the report arrives', !!ack && renderAt && renderAt - ack.t >= 500,
      ack && renderAt ? 'report ' + Math.round(renderAt - ack.t) + 'ms later' : 'no acknowledgement');
    const flash = ev.find((e) => e.k === 'flash' && e.t >= grabAt);
    s.check('and the viewfinder flashes once, as a shutter does', !!flash && flash.t - grabAt <= 300,
      flash ? Math.round(flash.t - grabAt) + 'ms after the grab' : 'no flash');

    // A capture opens the same report a photo does: which card, what it is
    // worth, and whether anything looks wrong with it.
    const got = await answers(page);
    s.check('the report that follows says which card it is', got.name === 'Charizard' && /Base Set/.test(got.set) && /\b4\b/.test(got.set) && !!got.what,
      got.name + ' | ' + got.set + ' | ' + got.what);
    s.check('what it is worth, the same figure at the top as beside the chart',
      ['live', 'archive'].includes(got.state) && /\$\s?[\d,]{3,}/.test(got.big) && got.now.includes(got.big.replace(/^≈ /, '')), got.state + ': ' + got.big + ' | ' + got.now);
    s.check('and whether it is real: the official picture was compared, and nothing is held against a genuine card',
      /^(Consistent with genuine|Nothing looks wrong)\.?$/.test(got.label) && /match/i.test(got.real), got.real);

    // "Scan another card" with the card just read still under the lens.
    await sleep(800);
    const tapAt = await page.evaluate(() => performance.now());
    await tryClick(page, '#btn-scan-next');
    const seen = new Set();
    for (let i = 0; i < 30; i++) { seen.add(await hint(page)); await sleep(200); }
    const refires = await page.evaluate((t) => window.__events.filter((e) => e.k === 'fire' && e.t > t).length, tapAt);
    s.check('the card just read is not captured again by itself (6s watched)', refires === 0, refires + ' capture(s) after the tap');
    s.check('and the viewfinder says to swap in the next card', [...seen].some((h) => /swap in the next card/i.test(h)),
      [...seen].join(' | '));
    // The shutter is a request to read whatever is there, this card included.
    await until(page, () => !CAM.firing, null, 15000);
    const before = await renders();
    const tapped = await tryClick(page, '#btn-shutter');
    const manual = tapped && await until(page, (n) => window.__events.filter((e) => e.k === 'render').length > n, before, 20000);
    s.check('"Capture now" still reads it again on request', manual && await page.evaluate(() => LAST_RESULT.candidates[0].card.id === 'base1-4'),
      tapped ? (manual ? 'read' : 'nothing read') : 'no shutter on screen');
    // A different card under the lens: stand one in by changing the card the
    // loop remembers reading, which is what a swap looks like from inside it.
    await until(page, () => !CAM.firing, null, 15000);
    await tryClick(page, '#btn-scan-next');
    await sleep(400);
    const n0 = await renders();
    await page.evaluate(() => {
      const fp = CAM.lastCaptureFingerprint;
      CAM.lastCaptureFingerprint = fp ? fp.map((v, i) => (i % 2 ? 255 - v : v)) : fp;
    });
    const swapped = await until(page, (n) => window.__events.filter((e) => e.k === 'render').length > n, n0, 15000);
    s.check('while a card it has not just read is captured as usual', swapped, swapped ? 'captured' : 'nothing captured in 15s');

    // After a camera capture, "Close camera".
    await until(page, () => !CAM.firing, null, 15000);
    await tryClick(page, '#btn-cam-close');
    await sleep(300);
    const buttons = { library: await isVisible(page, '#btn-library'), pile: await isVisible(page, '#btn-bulk'), next: await isVisible(page, '#btn-reset') };
    s.check('after a camera capture, "Close camera" leaves the photo buttons there, not just a way back to the camera',
      buttons.library && buttons.pile && buttons.next, JSON.stringify(buttons));
    await tryClick(page, '#btn-reset');
    await cameraOn(page);
    const reopened = { shutter: await isVisible(page, '#btn-shutter'), scanNext: await isVisible(page, '#btn-scan-next') };
    s.check('and the viewfinder reopened offers its shutter, not the last session\'s "Scan another card"',
      reopened.shutter && !reopened.scanNext, JSON.stringify(reopened));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ==================================================================== */
  // The back held up first, then the card turned over. The feed goes round, so
  // the back comes past again too, but the first card a new camera session
  // sees is the back, and the card just read is never taken twice by itself:
  // what is captured after the tap is the front, whenever the tap falls.
  const bothSides = cardBack().then((back) => swapFeed([{ source: back, frames: 60 }, { frames: 5 }, { source: cardImage('base1-58'), frames: 35 }]));
  await onFeed('the back of a card, then its front', bothSides, async (browser) => {
    const app = await openAndTap(browser, () => {
      window.__fires = [];
      const fire = fireCapture;
      window.fireCapture = function (how) { window.__fires.push(how); return fire(how); };
    });
    const { page } = app;
    // A front held like this is taken at the eighth or ninth tick. When 25 have
    // gone by with nothing taken the shutter is pressed, with the back still in
    // view, so that what follows is seen whether or not the page took it itself.
    await until(page, () => window.__fires.length > 0 || CAM.framesSeen >= 25);
    const byItself = await page.evaluate(() => window.__fires.length === 1 && window.__fires[0] === 'auto');
    const waited = byItself ? '' : await hint(page);
    s.check('a card\'s back held in the frame is captured by itself, as a front is', byItself,
      byItself ? 'auto' : 'nothing taken in 25 ticks, under the words "' + waited + '"');
    if (!byItself) await tryClick(page, '#btn-shutter');
    const taken = await until(page, () => LAST_RESULT && !document.getElementById('results').hidden && !CAM.firing, null, 30000);
    if (!taken) throw new Error('no report on the back: "' + await hint(page) + '"');
    const first = await answers(page);
    s.check('it is called the back of a card, with no card named and no price', first.shownBack && /back of a card/i.test(first.name) && !first.set && !/[$€]\s?\d/.test(first.worth),
      first.name + ' | ' + first.set + ' | ' + first.worth);
    s.check('which says to scan the front next, with "Scan another card" there to do it',
      /scan its front/i.test(first.next) && await isVisible(page, '#btn-scan-next'), first.next);
    await page.evaluate(() => { window.__first = LAST_RESULT; });
    const tapped = await tryClick(page, '#btn-scan-next');
    const turned = tapped && await until(page, () => LAST_RESULT !== window.__first && !document.getElementById('results').hidden && !CAM.firing, null, 30000);
    const then = await answers(page);
    s.check('the front is captured after that, and named', turned && !then.shownBack && then.top === 'base1-58' && then.name === 'Pikachu', then.name + ' | ' + then.set);
    s.check('and its report has the back in it, from the photo before', turned && !!then.back && then.back.state === 'match' && /photo before/i.test(then.back.say) && /front and back/i.test(then.real),
      (then.back ? then.back.say : 'no back') + ' | ' + then.real);
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ==================================================================== */
  await onFeed('a capture just under the sharpness bar', feed('base1-58', { fill: 0.8, blur: 0.8 }), async (browser) => {
    const app = await openAndTap(browser, () => {
      window.__fires = [];
      const fire = fireCapture;
      window.fireCapture = function (how) { window.__fires.push(how); return fire(how); };
    });
    const ok = await until(app.page, () => !document.getElementById('results').hidden && LAST_RESULT, null, 30000);
    const got = await app.page.evaluate(() => ({
      fires: window.__fires.slice(), sharpness: LAST_RESULT && LAST_RESULT.quality.sharpness,
      soft: LAST_RESULT && LAST_RESULT.quality.tooBlurry, top: LAST_RESULT && LAST_RESULT.candidates[0].card.id,
    }));
    s.check('is kept and reported as it is, not thrown away and retaken: one capture, one report',
      ok && got.fires.length === 1 && got.soft && got.top === 'base1-58', JSON.stringify(got));
    await app.close();
  });

  /* ==================================================================== */
  // Cinderace V: the busiest card in the fixtures, held with the same
  // one-pixel tremor as every other feed.
  await onFeed('stillness is the card\'s, not its printing\'s', feed('swsh45-18', { fill: 0.84 }), async (browser) => {
    const app = await openAndTap(browser, () => {
      window.__fires = [];
      window.fireCapture = async (how) => { window.__fires.push({ how, n: CAM.framesSeen }); };   // record, do not capture
      window.__states = [];
      const assess = assessFrame;
      window.assessFrame = function (f) { const st = assess(f); window.__states.push(st); return st; };
    });
    await until(app.page, () => window.__fires.length > 0 || CAM.framesSeen > 30);
    const got = await app.page.evaluate(() => ({ first: window.__fires[0] || null, states: window.__states.slice() }));
    const settled = got.states.slice(8, got.first ? got.first.n : 30);
    s.check('Cinderace V held steady is captured by the eager path, not the patience timer',
      got.first && got.first.how === 'auto', got.first ? got.first.how + ' at tick ' + got.first.n : 'no capture in 30 ticks');
    s.check('and once settled it is not told to hold still', settled.length > 0 && !settled.includes('moving'),
      JSON.stringify(tally(settled)));
    await app.close();
  });

  // A card being slid across the guide, steadily, at 8px a frame.
  await onFeed('a card being moved', feed('base1-4', { fill: 0.8, slide: 8, jitter: 'none', frames: 24 }), async (browser) => {
    const app = await openAndTap(browser, recordTicks);
    await sleep(3000);
    const ticks = await app.page.evaluate(() => window.__ticks.slice());
    const states = tally(ticks.map((t) => t.s));
    s.check('a card being slid across the guide is told to hold still, and never locks',
      ticks.length >= 15 && (states.moving || 0) >= ticks.length * 0.5 && !states.locked, JSON.stringify(states));
    await app.close();
  });

  // An empty desk, then a card arriving that is still moving (4px a frame,
  // kept within the guide's centring tolerance) — once per loop of the feed.
  await onFeed('a card arriving', feed('base1-4', { fill: 0.8, lead: 20, slide: 4, span: 0.03, jitter: 'none', frames: 24 }), async (browser) => {
    const app = await openAndTap(browser, recordTicks);
    await sleep(6500);
    const ticks = await app.page.evaluate(() => window.__ticks.slice());
    // An arrival: a big change after at least six ticks of an unchanging desk.
    const arrivals = [];
    for (let i = 6; i < ticks.length - 4; i++) {
      const calm = ticks.slice(i - 6, i).every((t) => t.motion != null && t.motion < 0.05);
      if (calm && ticks[i].motion >= 0.35) arrivals.push(ticks.slice(i, i + 4).map((t) => t.s));
    }
    s.check('a card that arrives moving is told to hold still at once, not waved through on the empty desk\'s votes',
      arrivals.length > 0 && arrivals.every((a) => a.filter((x) => x === 'moving').length >= 3),
      arrivals.length ? arrivals.map((a) => a.join(',')).join(' / ') : 'no arrival seen in ' + ticks.length + ' ticks');
    await app.close();
  });

  // A steady card arriving in a running viewfinder. Stillness and the focus
  // readings now fill together after the arrival (five ticks), then the lock
  // needs four of six: eight ticks after the arrival tick. The page before took
  // nine, and only because stale votes from the empty desk stood in for the
  // stillness it had not measured; with the waits in series it would be twelve.
  await onFeed('a steady card arriving', feed('base1-4', { fill: 0.8, lead: 20, frames: 30 }), async (browser) => {
    const app = await openAndTap(browser, () => {
      window.__ticks = [];
      window.__fires = [];
      const scout = scoutFrame, assess = assessFrame;
      window.scoutFrame = function (v, sc) { const f = scout(v, sc); window.__motion = f.motion; return f; };
      window.assessFrame = function (f) { const st = assess(f); window.__ticks.push({ n: CAM.framesSeen, s: st, motion: window.__motion }); return st; };
      window.fireCapture = async (how) => { window.__fires.push({ how, n: CAM.framesSeen }); };   // record, do not capture
    });
    await sleep(7000);
    const { ticks, fires } = await app.page.evaluate(() => ({ ticks: window.__ticks.slice(), fires: window.__fires.slice() }));
    const waits = [];
    for (let i = 6; i < ticks.length; i++) {
      const calm = ticks.slice(i - 6, i).every((t) => t.motion != null && t.motion < 0.05);
      if (!calm || ticks[i].motion < 0.35) continue;
      const fire = fires.find((f) => f.n >= ticks[i].n);
      if (fire && fire.n - ticks[i].n <= 25) waits.push({ ticks: fire.n - ticks[i].n, how: fire.how });
    }
    // The median of the arrivals, not the slowest: the claim is about the gates,
    // and one tick delivered late by a busy machine restarts them. Measured on
    // an idle one, eleven arrivals of eleven took eight ticks; beside another
    // suite, one of three took twenty.
    const middle = waits.map((w) => w.ticks).sort((a, b) => a - b)[Math.floor(waits.length / 2)];
    s.check('is taken by the eager path within nine ticks of arriving (about a second)',
      waits.length > 0 && waits.every((w) => w.how === 'auto') && middle <= 9,
      waits.length ? waits.map((w) => w.how + ' after ' + w.ticks + ' ticks').join(', ') : 'no arrival followed by a capture in ' + ticks.length + ' ticks');
    await app.close();
  });

  // And a card held well short of the guide is still a card: the empty-view
  // test must not swallow it.
  await onFeed('a card held far back', feed('base1-4', { fill: 0.45, frames: 6 }), async (browser) => {
    const app = await openAndTap(browser, recordTicks);
    await sleep(1800);
    const ticks = await app.page.evaluate(() => window.__ticks.slice());
    const h = await hint(app.page);
    s.check('is told to come closer, not that there is nothing there',
      ticks.length >= 8 && ticks.slice(2).every((t) => t.s === 'far') && /Move closer/.test(h),
      JSON.stringify(tally(ticks.map((t) => t.s))) + ' "' + h + '"');
    await app.close();
  });
} finally {
  await server.close();
}
s.finish();
