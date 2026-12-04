/**
 * What the summary says a card is worth — on the actual cards where it was
 * wrong.
 *
 *  - Hitmonlee (151, priced Normal) was quoted beside the Reverse Holofoil's
 *    sales, and Gust of Wind (Shadowless, priced Unlimited) beside the 1st
 *    Edition's: the "last paid" figure came from whichever printing's series
 *    happened to be first in the bucket.
 *  - Jungle Jigglypuff is catalogued at its 1st Edition printing; the summary
 *    quoted $8 as "a Near Mint Jigglypuff" while most copies are Unlimited at
 *    about $1.23.
 *  - The Legendary Collection Charizard's Near Mint row is two listings at
 *    $22,000 against a $430 market, and the summary, the expert-opinion advice
 *    and the condition chart's scale all took it at face value.
 *  - Nothing said the prices were four months old.
 */
import { launch, openApp, scan, serve, suite, textOf } from '../lib.mjs';
import { photo } from '../fixtures.mjs';

const s = suite('pricing');
const server = await serve();
const browser = await launch();

try {
  const app = await openApp(browser, server, { shards: true, device: 'iPad Pro 11' });
  const { page } = app;
  await scan(page, await photo('base1-4'));   // a report to hang the summary on

  /** Choose a card the way a tap does, wait for its history, and read the result. */
  const choose = (id) => page.evaluate(async (cid) => {
    const card = CARDS.find((c) => c.id === cid);
    if (!card) return { missing: cid };
    await selectCard(card, null);
    const hist = historyPrintings(card) || [];
    const paid = latestPaid(card);
    // Each condition row is a full-width track followed by its cheapest-to-typical
    // range bar; where the bar ENDS, as a share of the track, is the typical price
    // against the chart's scale.
    const rects = [...document.querySelectorAll('#price-chart svg > rect')].map((r) => ({
      x: +r.getAttribute('x'), w: +r.getAttribute('width') }));
    const bars = [];
    for (let i = 0; i + 1 < rects.length; i += 2) bars.push((rects[i + 1].x + rects[i + 1].w - rects[i].x) / rects[i].w);
    return {
      worth: document.getElementById('sum-worth').textContent.replace(/\s+/g, ' '),
      next: document.getElementById('sum-next').textContent,
      intro: document.getElementById('price-intro').textContent,
      foot: document.getElementById('price-foot').textContent,
      printing: pricedPrinting(card),
      paid: paid && { name: paid.name, amount: paid.amount },
      hist: hist.map((p) => p.name + '=' + p.amount),
      bars,
    };
  }, id);
  const dollars = (t) => (t.match(/\$[\d,]+(\.\d+)?/g) || []).map((x) => Number(x.replace(/[$,]/g, '')));

  s.section('the sales figure is the priced printing\'s own');
  const hit = await choose('sv3pt5-106');
  s.check('Hitmonlee (151) is priced as its Normal printing', hit.printing === 'Normal', hit.printing + ' | history ' + hit.hist.join(' '));
  const hitRev = Number((hit.hist.find((x) => x.startsWith('Reverse Holofoil=')) || '=NaN').split('=')[1]);
  s.check('and its sales figure is the Normal one, not the Reverse Holofoil\'s',
    hit.paid && hit.paid.name === 'Normal' && !dollars(hit.worth).some((d) => Math.abs(d - hitRev) < 0.005),
    hit.worth.slice(0, 140) + ' | ' + hit.hist.join(' '));
  s.check('and the summary names the printing it is quoting', /\(Normal\)/.test(hit.worth));

  const gust = await choose('tcg-107090');
  const gustHist = Object.fromEntries(gust.hist.map((x) => x.split('=')));
  s.check('Gust of Wind (Shadowless, Unlimited) is not quoted beside the 1st Edition\'s sales',
    !gust.paid || gust.paid.name === gust.printing, gust.worth.slice(0, 140) + ' | ' + gust.hist.join(' '));
  const gustFirst = Object.entries(gustHist).find(([k]) => /^1st Edition/.test(k));
  s.check('and where a 1st Edition exists it is named as the other printing, with its own figure',
    !gustFirst || /A 1st Edition copy/.test(gust.worth), gustFirst ? gustFirst.join('=') : 'no 1st Edition series');

  s.section('1st Edition is said, and Unlimited is given beside it');
  const jig = await choose('base2-54');
  s.check('Jungle Jigglypuff is quoted as the 1st Edition printing, by name', /\(1st Edition\)/.test(jig.worth), jig.worth.slice(0, 120));
  const jigUnl = Number((jig.hist.find((x) => x.startsWith('Unlimited=')) || '=NaN').split('=')[1]);
  s.check('and the Unlimited printing\'s figure is given, with how to tell them apart',
    /without the 1st Edition stamp/i.test(jig.worth) && /Unlimited/.test(jig.worth) &&
      dollars(jig.worth).some((d) => Math.abs(d - jigUnl) < 0.01),
    'Unlimited ' + jigUnl + ' | ' + jig.worth.slice(-200));

  s.section('two listings are not a price');
  const lc = await choose('base6-3');
  s.check('the Legendary Collection Charizard is not headlined at $22,000', !dollars(lc.worth).includes(22000) || /not a price|too few/.test(lc.worth),
    lc.worth.slice(0, 160));
  s.check('it leads with what the priced printing has been selling for',
    lc.paid && Math.abs(dollars(lc.worth)[0] - lc.paid.amount) / lc.paid.amount < 0.01,
    'paid ' + (lc.paid && lc.paid.amount) + ' | ' + lc.worth.slice(0, 80));
  s.check('and says how thin the Near Mint listings were', /Only 2 Near Mint copies were listed/.test(lc.worth));
  s.check('the "expert opinion" advice is not keyed on the anecdote', !/22,000/.test(lc.next), lc.next.slice(0, 90));
  // Rows in table order: NM (2 listings) first, then LP, MP, HP, DMG.
  const others = lc.bars.slice(1);
  s.check('the condition chart is scaled to the rows with enough listings, not the two-listing one',
    lc.bars.length >= 3 && Math.max(...others) > 0.9 && lc.bars[0] <= 1.02,
    'typical-price ends as a share of the track: ' + lc.bars.map((b) => b.toFixed(2)).join(' '));

  s.section('how old the prices are');
  const cz = await choose('base1-4');
  s.check('the summary says when the prices are from, and how long ago', /(Prices|Asking prices) as of \d{1,2} [A-Z][a-z]{2} \d{4}/.test(cz.worth) && /days ago|sales to/.test(cz.worth),
    (cz.worth.match(/(Asking prices|Prices) as of[^.]*\./) || [''])[0]);
  s.check('and, at this age, to check a current listing', /check a current listing/.test(cz.worth));
  s.check('the price notes date the capture the same way on every device', /Captured \d{1,2} [A-Z][a-z]{2} \d{4}/.test(cz.foot), (cz.foot.match(/Captured[^—]*/) || [''])[0]);
  s.check('the printing is named in TCGplayer\'s words, not the stored key', /\(Holofoil\)/.test(cz.intro) && !/\(holofoil\)/.test(cz.intro), cz.intro.slice(0, 80));

  s.section('the cards with less to go on');
  const mach = await choose('base1-8');
  s.check('a card whose only price is Cardmarket\'s says so, in euros', /Cardmarket's trend price/.test(mach.worth) && /€/.test(mach.worth), mach.worth.slice(0, 120));
  // Every such card in the build has a sales history or a catalogue price, so
  // the "no Near Mint copy was listed" sentence is a backstop; what matters is
  // that the summary never claims no price exists while the panel lists one.
  const abra = await choose('tcg-576996');
  s.check('a card with no Near Mint listing still gets a real figure, never "no price is baked in"',
    !/no price is baked in/.test(abra.worth) && dollars(abra.worth).length > 0, abra.worth.slice(0, 120));

  s.section('isolation');
  s.check('no uncaught errors or unhandled rejections', app.errors.length === 0, app.errors[0]);
  await app.close();
} finally {
  await browser.close();
  await server.close();
}
s.finish();
