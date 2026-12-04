/**
 * The live camera, on the four faults found with a fake camera feed:
 *
 *  - a sharp card held a little closer than the guide was detected by its own
 *    artwork window, and the capture could not be identified;
 *  - the too-close warning was painted and replaced in the same tick by
 *    "Hold it — capturing" for yet another capture that would come back soft;
 *  - every capture later thrown away as soft had already been sent to the
 *    paid vision provider;
 *  - a capture still being analysed when the camera closed finished anyway
 *    and replaced the report of the photo the reader picked next.
 */
import { launch, openApp, scan, serve, suite, visionReply } from '../lib.mjs';
import { feed, photo } from '../fixtures.mjs';

const s = suite('camera-fixes');
const server = await serve();

/** Run one camera session on a feed. */
async function withCamera(video, opts, body) {
  const browser = await launch({ video });
  try {
    const app = await openApp(browser, server, { shards: true, contextOptions: { permissions: ['camera'] }, ...opts });
    // With the camera permission already granted the page opens the viewfinder
    // by itself and hides the target; otherwise it is the reader's tap.
    await app.page.waitForTimeout(800);
    if (!(await app.page.evaluate(() => CAM.running))) await app.page.click('#capture-target', { timeout: 5000 }).catch(() => {});
    await app.page.waitForFunction(() => CAM.running && CAM.stream, null, { timeout: 20000 });
    return await body(app);
  } finally {
    await browser.close();
  }
}

const waitReport = (page, ms) => page.waitForFunction(() => !document.getElementById('results').hidden && LAST_RESULT,
  null, { timeout: ms }).then(() => true).catch(() => false);

try {
  s.section('a sharp card held a little closer than the guide');
  for (const [id, fill] of [['sv3pt5-6', 0.88], ['base1-4', 0.86]]) {
    const got = await withCamera(await feed(id, { fill }), {}, async (app) => {
      const ok = await waitReport(app.page, 45000);
      return { ok, top: ok ? await app.page.evaluate(() => LAST_RESULT.candidates[0].card.id) : null, errors: app.errors };
    });
    s.check(id + ' at ' + fill + ' of the frame is captured and named, not read as its artwork',
      got.ok && got.top === id, got.ok ? 'named ' + got.top : 'no report');
  }

  s.section('too close: the warning stays up, and nothing is spent on it');
  // 0.90 of the frame, soft throughout: overhanging the guide with surface
  // still in view around it. Past about 0.92 the card covers the whole band the
  // surface is learned from, there is no surface left to tell it from, and the
  // stand-down note (which says to back off first) is all that can be said.
  await withCamera(await feed('base1-4', { fill: 0.90, blur: 5.5 }), {
    storage: { 'pcs.anthropic.key': 'sk-ant-verify-0000', 'pcs.vision.model': 'claude-verify' },
    vision: () => ({ body: visionReply.anthropic('{"verdict":"genuine"}') }),
  }, async (app) => {
    const { page } = app;
    await page.evaluate(() => {
      window.__fires = 0;
      const real = fireCapture;
      window.fireCapture = (how) => { window.__fires++; return real(how); };
    });
    // Let it reach the diagnosis, then watch the hint for several seconds.
    await page.waitForFunction(() => CAM.softCrowded >= TOO_CLOSE_SOFT_CAPTURES, null, { timeout: 60000 }).catch(() => {});
    const crowded = await page.evaluate(() => CAM.softCrowded);
    const firesAtDiagnosis = await page.evaluate(() => window.__fires);
    const hints = [];
    for (let i = 0; i < 25; i++) {
      hints.push(await page.evaluate(() => document.getElementById('cam-hint').textContent));
      await page.waitForTimeout(200);
    }
    const firesAfter = await page.evaluate(() => window.__fires);
    const warned = hints.filter((h) => /further away/.test(h)).length;
    s.check('two soft, overfilled captures are diagnosed as too close', crowded >= 2, 'softCrowded ' + crowded);
    s.check('and the warning stays on screen while the card stays there', warned >= 20, warned + ' of 25 samples: ' + hints[hints.length - 1]);
    s.check('with no further automatic captures fired into it', firesAfter === firesAtDiagnosis,
      firesAtDiagnosis + ' captures at the diagnosis, ' + firesAfter + ' after five seconds');
    s.check('and not one discarded capture was sent to the paid vision provider', app.net.vision.length === 0,
      app.net.vision.length + ' vision request(s)');
    s.check('no page errors in the viewfinder', app.errors.length === 0, app.errors[0]);
  });

  s.section('closing the camera cancels a capture in flight');
  await withCamera(await feed('base1-4', { fill: 0.6 }), {}, async (app) => {
    const { page } = app;
    // Slow the live capture's analysis so there is a capture to be in flight.
    await page.evaluate(() => {
      const real = analyzeSource;
      window.analyzeSource = async (src, step, opts) => {
        if (opts && 'discardIf' in opts) await new Promise((r) => setTimeout(r, 4000));
        return real(src, step, opts);
      };
    });
    await page.waitForFunction(() => CAM.firing, null, { timeout: 40000 }).catch(() => {});
    const wasFiring = await page.evaluate(() => CAM.firing);
    await page.click('#btn-cam-close');
    const r = await scan(page, await photo('base1-58'));
    await page.waitForTimeout(6000);   // longer than the slowed capture
    const after = await page.evaluate(() => ({ top: LAST_RESULT.candidates[0].card.id, running: CAM.running, stream: !!CAM.stream }));
    s.check('a capture was in flight when the camera closed', wasFiring);
    s.check('the photo picked afterwards keeps its report', r.summary && r.summary.top[0].id === 'base1-58' && after.top === 'base1-58',
      'photo ' + (r.summary && r.summary.top[0].id) + ', report now ' + after.top);
    s.check('and the camera is left closed, not "running" with no stream', !after.running && !after.stream, JSON.stringify(after));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
  });
} finally {
  await server.close();
}
s.finish();
