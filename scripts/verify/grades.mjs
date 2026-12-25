/**
 * Cards cut and handled to order, and what the grade section makes of them.
 * Shared by the grading suite (is it read right, and what is it worth?) and
 * the grading-sides suite (which back goes with which front?).
 *
 * The cards are cut to size from the official pictures, off centre by a known
 * amount, with nicks and frayed corners drawn on and their area counted
 * (fixtures.cutCard, wornCard).
 */
import { openDetails, scan } from './lib.mjs';
import { cutCard, photo, wornCard } from './fixtures.mjs';

export const CORNERS = { tl: 'top left', tr: 'top right', bl: 'bottom left', br: 'bottom right' };
/** What the two borders add up to, across and down, in mm. */
const BORDERS = { 'base1-4': [6.55, 7.5], back: [6.35, 7.33] };

/** A card as it was cut and handled, lying on a table: { file, truth, share }, share being the left and the top border's part of the two. */
export async function made(id, { off = [0, 0], grade = null, seed = 1, ...scene } = {}) {
  const card = await wornCard(id, { source: await cutCard(id, { off }), radius: 3.12, grade, seed }), [w, h] = BORDERS[id] || [1, 1];
  return { file: await photo(id, { source: card.path, fill: 0.6, bg: 'dark', ...scene }), truth: card.truth, share: { across: 50 + 100 * off[0] / w, down: 50 + 100 * off[1] / h } };
}

/** What a side's corners and edges showed, in a line. */
export const whites = (r) => (r && r.corners ? 'corners ' + Object.values(r.corners).map((v) => v.toFixed(2)).join(' ') + ', edges ' + Object.values(r.edges).map((v) => v.toFixed(2)).join(' ') : r ? r.why : 'none');

/** The grade section of one page: scan a front, turn it over, read what is said. */
export function grades(page) {
  /** Until the section has read what there is to read. */
  const settled = () => page.waitForFunction(() => LAST_RESULT && LAST_RESULT.rim && !document.getElementById('grade-none').textContent.startsWith('Reading') &&
    !document.getElementById('sum-grade').textContent.startsWith('Reading'), null, { timeout: 60000 });
  /** Everything the section says, and what it was made of. */
  const state = () => page.evaluate(() => {
    const R = LAST_RESULT, el = (id) => document.getElementById(id), t = (id) => (el(id).textContent || '').replace(/\s+/g, ' ').trim(), shown = (id) => el(id).getClientRects().length > 0;
    const rim = (r) => (!r ? null : r.why ? { why: r.why } : {
      centre: r.centre && { across: r.centre.across && r.centre.across.first, down: r.centre.down && r.centre.down.first, worst: r.centre.worst },
      corners: Object.fromEntries(r.corners.map((c) => [c.where, c.white])), edges: Object.fromEntries(r.edges.map((e) => [e.where, e.deep])), plain: r.plain, pale: r.pale });
    const est = gradeOf(R), psa = est && est.all[0];
    return {
      top: R.candidates[0] && R.candidates[0].card.id, name: t('sum-name'), front: rim(R.rim.front), back: rim(R.back && R.back.rim), from: (R.back && R.back.from) || '',
      est: est && { fit: est.name, level: est.level, low: est.low, high: est.high, torn: est.torn, odds: Array.from(est.odds), grades: Object.fromEntries(est.all.map((g) => [g.grader.id, g.grade])), subs: est.all[1].subs,
        psa: { low: psa.low, high: psa.high, held: psa.held, atBest: psa.atBest, beside: psa.beside } },
      none: shown('grade-none') ? t('grade-none') : '', now: shown('grade-now') ? t('grade-now') : '', side: shown('grade-side') ? t('grade-side') : '',
      tiles: [...document.querySelectorAll('#grade-tiles .chip')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()),
      company: t('grade-company'), links: [...document.querySelectorAll('#grade-company a')].filter((a) => a.getClientRects().length).map((a) => a.href),
      parts: Object.fromEntries([...document.querySelectorAll('#grade-parts li')].map((li) => [li.querySelector('b').textContent, { state: li.dataset.state, say: li.lastElementChild.textContent }])),
      captions: [...document.querySelectorAll('#grade-shots figcaption')].map((c) => c.textContent), table: shown('grade-table') ? t('grade-table') : '',
      backAsked: shown('btn-grade-back') && shown('btn-sum-back'), ask: shown('btn-sum-back') ? t('btn-sum-back') : '', backSay: shown('grade-back-say') ? t('grade-back-say') : '',
      bars: document.querySelectorAll('#grade-odds .odds').length, oddsSay: t('grade-odds-say'), facts: t('grade-borders'),
      sum: el('sum-grade-box').hidden ? '' : t('sum-grade'), wear: shown('price-wear') ? t('price-wear') : '', worth: t('sum-worth'),
      real: t('sum-real'), reframe: shown('sec-reframe'), graded: shown('sec-grade'),
    };
  });
  /** Lay the card face down: scan its back, from its own report. */
  async function turned(back) {
    await page.evaluate(() => { window.__back = LAST_RESULT.backLast || null; });
    await page.setInputFiles('#file-back', back.file || back);
    await page.waitForFunction(() => LAST_RESULT.backLast && LAST_RESULT.backLast !== window.__back && !document.getElementById('btn-back').disabled, null, { timeout: 60000 });
    await settled();
    return state();
  }
  /** Scan a card's front, and its back after it. */
  async function look(front, back) {
    const r = await scan(page, front.file || front);
    if (r.outcome !== 'report') return { outcome: r.outcome, error: r.error, none: '', sum: '', side: '', parts: {} };
    await settled();
    await openDetails(page);
    return { outcome: 'report', ...(back ? await turned(back) : await state()) };
  }
  return { settled, state, turned, look };
}
