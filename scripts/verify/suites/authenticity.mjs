/**
 * Is it real: the comparison with the official picture, the back, the tests by
 * hand and the paid inspection, and the one verdict made of them.
 *
 * There are two ways to fail a reader here. One is to vouch for a copy: a
 * green-dyed Charizard, a washed-out reprint, a text box set too low and
 * another card's artwork all once got "Nothing looks wrong". The other is to
 * doubt a genuine card because of the light it was photographed in, which
 * teaches people to ignore the page. So each part of the comparison is tried on
 * genuine cards in every kind of trouble a photo has, and on altered ones,
 * where it has to say WHICH part is wrong and draw its outline there.
 *
 * And what it cannot do is held in place too: a copy printed from a good scan
 * has the official print, passes, and has to be told that it could.
 *
 * The paid inspection had faults of its own, each with a check below: an
 * unparseable score became 0, a guess at the card was stated to the model as a
 * fact, a refused request threw its reason away, the report waited on the
 * provider with no limit, the card was sent upside down, the summary was never
 * redrawn when the answer landed, and the key was kept where any other project
 * served from raw.githack.com could read it.
 */
import { createRequire } from 'node:module';
import { launch, openApp, scan, serve, setAside, suite, textOf, visionReply, waitForApp } from '../lib.mjs';
import { altered, cardBack, cardImage, counterfeit, darkBand, dirty, feed, foil, lamp, lit, otherHolo, overprinted, paler, photo, PRICIER, refigured, relit, scanOf, setLogo, shopStamp } from '../fixtures.mjs';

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
  const r = LAST_RESULT, t = (id) => ((document.getElementById(id) || {}).textContent || '').replace(/\s+/g, ' ').trim();
  const sig = (id) => r.report.signals.find((x) => x.id === id) || {};
  const ref = sig('reference'), vis = sig('vision');
  return {
    top: (r.candidates[0] || { card: {} }).card.id, name: t('sum-name'), what: t('sum-what'), verdict: r.report.verdict, pill: t('verdict-pill'),
    blurb: t('verdict-blurb'), real: t('sum-real'), next: t('sum-next'), limits: r.report.limitations.join(' | '),
    rows: Object.fromEntries([...document.querySelectorAll('#checks li')].map((li) => [li.querySelector('b').textContent,
      { state: li.dataset.state, say: li.lastElementChild.textContent }])),
    ref: { status: ref.status, flag: ref.flag || null, colour: ref.colour, colourOff: ref.colourOff || null, summary: ref.summary || '',
      parts: Object.fromEntries((ref.parts || []).map((p) => [p.part, p.state])), boxes: ref.outliers || [],
      kept: (ref.measurements || {}).printPresent, strength: (ref.measurements || {}).colourStrength, turned: (ref.measurements || {}).coloursTurned },
    back: r.back ? r.back.state : null, shownBack: !!r.shownBack,
    vision: { status: vis.status, score: vis.score, whyShort: vis.whyShort || null, pending: !!vis.pending,
      providerError: !!vis.providerError, summary: vis.summary || '', identityConfirmed: vis.identityConfirmed },
  };
});
/** A few words of it, for a check's detail. */
const brief = (x) => x.top + ' | ' + x.pill + ' | ' + Object.entries(x.ref.parts).map(([p, v]) => p + ' ' + v).join(', ') + ' | ' + (x.ref.colourOff || x.ref.colour);
/** The page saying that all is well with the card, in any of the ways it has. */
const vouched = (x) => /nothing looks wrong|consistent with genuine|passes every/i.test(x.pill + ' ' + x.real);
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


/** These one after the other, and what came of each. */
async function each(jobs, work) {
  const out = [];
  for (const job of jobs) out.push(await work(job));
  return out;
}
/** Every report read here, for what has to hold of all of them. */
const reports = [];
const scanned = async (page, file) => {
  const from = await file, o = await scan(page, from);
  if (o.outcome !== 'report') throw new Error('no report for ' + from.split('/').pop() + ', but ' + o.outcome);
  const x = await state(page);
  reports.push(x);
  return x;
};
/** The parts that the sentence under the name calls this card's, and the checks do not. */
const CALLED = { art: /the artwork|its artwork/i, name: /the name\b|its name|the wording/i, text: /the attack text|the wording/i, strip: /the number/i };
const overclaimed = (x) => {
  const said = (/([^.:]*) (?:is|are) this card's/i.exec(x.what) || [])[1] || '';
  return Object.keys(CALLED).filter((p) => CALLED[p].test(said) && x.ref.parts[p] !== 'match');
};
/** A phone's photo of a card filling most of the frame. */
const NEAR = { width: 2400, height: 1800, fill: 0.8 };
const under = async (id, name, light, opts = NEAR) => photo(id, { source: await lit(name + '-' + id, await scanOf(id), light(name)), ...opts });
const hand = (page, test, answer) => page.click('#hands .hand[data-key="' + test + '-' + answer + '"]');
/** What the page's list of checks calls each part of a card. */
const ROW = { name: 'Name and HP', art: 'Artwork', text: 'Attacks and text', strip: 'Number and set symbol' };
const HANDS = { light: /light shines through/, edge: /no dark layer/, feel: /card stock/, beside: /card you trust/ };
/** Photograph the back, through the button, as the reader does. */
async function turnOver(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-back')]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => !document.getElementById('btn-back').disabled, null, { timeout: 30000 });
  return { ...await state(page), note: await textOf(page, '#back-state') };
}

/** A provider that never answers, asked while everything else is looked at: thirty seconds is a long time to watch. */
async function neverAnswered() {
  const app = await openApp(browser, server, { shards: true, storage: ANTHROPIC, vision: () => new Promise(() => {}) });
  await scan(app.page, await photo('base1-2'));
  const from = Date.now(), answered = await visionSettled(app.page, 45000), st = await state(app.page), errors = app.errors.slice();
  const after = Date.now() - from;
  await app.close();
  return { answered, after, st, errors };
}

/**
 * The sections, each with a page of its own. Three are worked at a time, for
 * most of what one does is wait; what each found is kept, and told in order.
 */
const sections = [];
const section = (title, work) => sections.push({ title, work, said: [] });
async function workThrough() {
  let next = 0;
  const run = async (x) => {
    try { await x.work({ check: (...told) => x.said.push(told) }); } catch (err) { x.said.push(['it ran to its end', false, err.message.split('\n')[0]]); }
  };
  await Promise.all([0, 1, 2].map(async () => { while (next < sections.length) await run(sections[next++]); }));
  for (const x of sections) { s.section(x.title); for (const told of x.said) s.check(...told); }
}

try {
  const hanging = neverAnswered();
  hanging.catch(() => {});   // looked at where it is awaited

  /* ---------------------------------------------------------------- */
  section('a genuine card is never doubted for its light', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    const cases = [
      ...[['base1-4', 'warm'], ['base1-2', 'cool'], ['sv3pt5-6', 'dim'], ['xy7-54', 'vivid'], ['swsh45-18', 'muted'], ['sm12-241', 'muted']]
        .map(([id, light]) => ({ kind: light + ' light', id, file: relit(id, light, NEAR) })),
      { kind: 'glare on the art', id: 'swsh45-18', file: photo('swsh45-18', { ...NEAR, glare: { x: 0.6, y: 0.3, r: 0.35, strength: 0.95 } }) },
      { kind: 'glare on the text', id: 'swsh45-18', gone: 'text', file: under('swsh45-18', 'text', lamp) },
      { kind: 'glare on the text', id: 'sv3pt5-6', gone: 'text', file: under('sv3pt5-6', 'text', lamp) },
      { kind: 'glare on the number', id: 'base1-4', gone: 'strip', file: under('base1-4', 'number', lamp) },
      { kind: 'glare on the number', id: 'sv3pt5-6', gone: 'strip', file: under('sv3pt5-6', 'number', lamp) },
      { kind: 'blur', id: 'base1-2', file: photo('base1-2', { ...NEAR, blur: 5 }) },
      { kind: 'blur', id: 'swsh4-188', file: photo('swsh4-188', { ...NEAR, blur: 3 }) },
      { kind: 'foil', id: 'base1-4', file: under('base1-4', 'stars', foil) },
      { kind: 'foil', id: 'swsh4-188', file: under('swsh4-188', 'lines', foil) },
      { kind: 'foil', id: 'swsh45-18', file: under('swsh45-18', 'reverse', foil) },
    ];
    const seen = await each(cases, async (c) => ({ ...c, ...await scanned(page, c.file) }));
    for (const kind of [...new Set(cases.map((c) => c.kind))]) {
      const of = seen.filter((x) => x.kind === kind);
      const wrong = of.filter((x) => !(x.top === x.id && x.ref.status === 'ok' && !x.ref.flag && !x.ref.boxes.length && !x.ref.colourOff &&
        /nothing looks wrong/i.test(x.pill) && !Object.values(x.rows).some((r) => /warn|bad/.test(r.state))));
      s.check(kind + ': the card is compared, and nothing about it is doubted', wrong.length === 0, wrong.map(brief).join('; ') || of.map((x) => x.id).join(', '));
    }
    const gone = seen.filter((x) => x.gone), named = { text: /hid the attack text/i, strip: /hid the number line/i };
    s.check('what the glare took is said to be hidden, not to match', gone.length === 4 &&
      gone.every((x) => x.ref.parts[x.gone] === 'hidden' && /hidden by glare/i.test(x.rows[ROW[x.gone]].say)) && gone.filter((x) => named[x.gone].test(x.ref.summary)).length >= 3,
      gone.map((x) => x.id + ' ' + x.gone + ' ' + x.ref.parts[x.gone]).join(', '));

    // The number of a modern card taken by a lamp, from further off. Its name
    // and all of its text are plain English, and the build has a Japanese twin.
    const far = await scanned(page, under('sv3pt5-6', 'number', lamp, {}));
    s.check('an English card with its number in a lamp is not taken for the Japanese one', far.top === 'sv3pt5-6' && !/another language/.test(far.name) && far.ref.status === 'ok',
      far.name + ' | ' + brief(far));

    // Of 950 genuine cards that had been graded, one in five was told that its
    // artwork is wrong because its foil has its stars elsewhere, and one in
    // twenty that its colours are, because the published picture is too strong.
    const holos = await each([1, 2, 3], async (seed) => scanned(page, photo('base1-4', { ...NEAR, source: await otherHolo('base1-4', seed) })));
    s.check('an old holo whose stars are not where the picture has them is not a different print', holos.every((x) => x.top === 'base1-4' && x.ref.parts.art === 'match' && !x.ref.flag && !x.ref.boxes.length &&
      /nothing looks wrong/i.test(x.pill)), holos.map(brief).join('; '));
    const weak = await scanned(page, photo('sm12-241', { ...NEAR, source: await paler('sm12-241', 0.5) }));
    s.check('a card with weaker colours than its picture is not told that they are wrong, nor that they match', !weak.ref.flag && !weak.ref.colourOff && weak.ref.colour === 'hidden' &&
      /a little off/i.test(weak.rows.Colours.say) && !/colours match/i.test(weak.real), brief(weak) + ', ' + weak.ref.strength + ' as strong');

    // A haze takes the strength out of any card's colours; one that measured the right hue was "a little off, as many genuine cards are".
    const hazy = await scanned(page, relit('base1-4', 'haze', NEAR));
    s.check('nor is one under a haze told that its colours are off: they cannot be judged', hazy.top === 'base1-4' && !hazy.ref.flag && hazy.rows.Colours.state === 'none' && /cannot be judged/i.test(hazy.rows.Colours.say), hazy.rows.Colours.say + ', turned ' + hazy.ref.turned + ', ' + hazy.ref.strength + ' as strong');

    const plain = await scanned(page, photo('base1-4', NEAR));
    s.check('a plain photo of one matches in every part and in its colours', Object.keys(plain.ref.parts).length === 4 &&
      Object.values(plain.ref.parts).every((v) => v === 'match') && plain.ref.colour === 'match', brief(plain));
    s.check('and that is not called proof: the verdict is not green, and says that a good copy could match too',
      plain.verdict === 'no_contradiction' && /good copy can match too/i.test(plain.real) && /tests by hand/i.test(plain.real) &&
        await page.evaluate(() => document.getElementById('verdict-pill').classList.contains('tone-unknown')), plain.real);
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('an altered card: which part, and where', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    // Where on the card each alteration was made: left, top, right, bottom, as shares of it.
    const TEXT = [0.06, 0.56, 0.94, 0.89], NAME = [0.15, 0.02, 0.95, 0.115], ART = [0.3, 0.18, 0.7, 0.44], NUMBER = [0.06, 0.9, 0.95, 1];
    const fakes = [
      { is: 'Charizard dyed by 60 degrees', id: 'base1-4', off: 'turned', make: ['hue', { deg: 60 }], says: /colours are not/i },
      { is: 'Cinderace V dyed by 180', id: 'swsh45-18', off: 'turned', make: ['hue', { deg: 180 }], says: /colours are not/i },
      { is: 'a washed-out Cinderace V', id: 'swsh45-18', off: 'weak', make: ['washed', {}], says: /colours are much paler/i },
      { is: 'a washed-out Pikachu', id: 'sm12-241', off: 'weak', make: ['washed', {}], says: /colours are much paler/i },
      { is: 'Charizard with its text 2.6 mm low', id: 'base1-4', part: 'text', at: TEXT, make: ['shifttext', { dy: 0.03 }], says: /attack text does not match/i },
      { is: 'Pikachu VMAX with its text 1.3 mm low', id: 'swsh4-188', part: 'text', at: TEXT, make: ['shifttext', { dy: 0.015 }], says: /attack text does not match/i },
      { is: 'Pikachu VMAX with the name of Cinderace V', id: 'swsh4-188', part: 'name', at: NAME, from: 'swsh45-18', says: /name line does not match/i },
      { is: 'Charizard with a patch of Blastoise in its art', id: 'base1-4', part: 'art', at: ART, from: 'base1-2', says: /artwork does not match/i },
      { is: 'Pikachu VMAX with another card\'s number', id: 'swsh4-188', part: 'strip', at: NUMBER, from: 'swsh45-18', says: /number line does not match/i },
    ];
    const file = async (f) => photo(f.id, { ...NEAR, source: f.make ? await counterfeit(f.id, ...f.make) : await altered(f.id, f.part, f.from) });
    const seen = await each(fakes, async (f) => ({ ...f, ...await scanned(page, file(f)) }));
    for (const f of seen) {
      const others = Object.entries(f.ref.parts).filter(([p]) => p !== f.part);
      s.check(f.is + ': it says so, of that and of nothing else', f.says.test(f.ref.summary) && f.says.test(f.real) && others.every(([, v]) => v !== 'differs') &&
        (f.part ? f.ref.parts[f.part] === 'differs' && !f.ref.colourOff && (f.rows[ROW[f.part]] || {}).state === 'warn'
          : f.ref.colourOff === f.off && !f.ref.boxes.length && f.rows.Colours.state === 'warn'), brief(f));
      if (!f.part) continue;
      const out = 0.04, inside = (b) => b.x >= f.at[0] - out && b.y >= f.at[1] - out && b.x + b.w <= f.at[2] + out && b.y + b.h <= f.at[3] + out;
      const wide = Math.max(...f.ref.boxes.map((b) => b.x + b.w)) - Math.min(...f.ref.boxes.map((b) => b.x));
      s.check('  and its outline lies on it', f.ref.boxes.length > 0 && f.ref.boxes.every(inside) && wide >= 0.3 * (f.at[2] - f.at[0]),
        f.ref.boxes.map((b) => [b.x, b.y, b.x + b.w, b.y + b.h].map((v) => v.toFixed(2)).join(' ')).join('; '));
    }
    // The top of the report has one sentence for it. It named only the worst of two, and ended at the first full stop: "does not match the official Mr."
    const both = await scanned(page, photo('base1-58', { ...NEAR, source: await refigured('base1-58', cardImage('base1-58'), cardImage('base1-4'), PRICIER) }));
    s.check('a Pikachu with Charizard\'s HP and damage: both are named at the top', both.top === 'base1-58' && /^look closer\. The attack text does not match the official Pikachu, nor does one place in the name line\.$/i.test(both.real), both.real);
    s.check('  and its name is not said to be another\'s: the attack text is, and something in the name line', /^The artwork and the number are this card's\. The attack text is not, nor is something in the name line: see “Is it real\?”\./.test(both.what), both.what);
    const worth = async () => { await page.waitForFunction(() => !WORTH.pending && /\$/.test(document.getElementById('sum-worth').textContent), null, { timeout: 30000 }); return textOf(page, '#sum-worth'); };
    const doubted = await worth();
    await scanned(page, photo('base1-58', { ...NEAR }));
    const sound = await worth();
    s.check('  and the price beside the doubt is said to be a genuine one\'s, beside the genuine card it stands alone', /That is what a genuine one sells for\./.test(doubted) && !/genuine/.test(sound) && /\$/.test(sound), doubted + ' | ' + sound);
    const mime = await scanned(page, photo('base2-22', { ...NEAR, source: await refigured('base2-22', await scanOf('base2-22'), cardImage('base1-4'), [{ box: [0.8, 0.752, 0.15, 0.05], from: [0.815, 0.75] }]) }));
    s.check('a Mr. Mime with its damage is told so by its whole name', mime.top === 'base2-22' && /the attack text .* the official Mr\. Mime\.$/i.test(mime.real), mime.real);
    const cut = await page.evaluate(() => ['The photo and the official picture of Mr. Mime do not line up. Either', 'The artwork is the official artwork of Pichu Bros., but not the words. Its', 'The official picture of Mime Jr. could not be made.', 'The name line does not match the official Lt. Surge\'s Raichu. A finger', 'Laid over Pow! Hand Extension, the name line matches. It'].map(firstSentence));
    s.check('  and no sentence ends at the full stop in a name', cut.join('|') === 'The photo and the official picture of Mr. Mime do not line up.|The artwork is the official artwork of Pichu Bros., but not the words.|The official picture of Mime Jr. could not be made.|The name line does not match the official Lt. Surge\'s Raichu.|Laid over Pow! Hand Extension, the name line matches.' &&
      await page.evaluate(() => ended('the official Mime Jr.') === 'the official Mime Jr.' && ended('the official Mr. Mime') === 'the official Mr. Mime.'), cut.join(' | '));
    s.check('each of them is somewhere to look: "Look closer", never "Red flags" and never vouched for',
      seen.every((f) => f.verdict === 'look_closer' && /^look closer/i.test(f.pill) && /^look closer/i.test(f.real) && !vouched(f)),
      [...new Set(seen.map((f) => f.verdict + ' / ' + f.pill))].join(', '));
    s.check('and the innocent reasons for it are given: a finger, a sticker, a lamp', seen.every((f) => (f.part ? /finger|sticker/ : /lamp|filter/).test(f.blurb)));
    s.check('with what to do about it: the outlined places, or daylight', seen.every((f) => (f.part ? /outlined/ : /daylight/).test(f.next)), seen[0].next);

    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  section('one wrong word, one wrong figure', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    // Six millimetres of print at most: the classic slip of a copy, and next to nothing in a comparison of the whole card.
    const slips = [
      { is: 'Charizard with one word of its Power another', id: 'base1-4', from: [0.135, 0.609], to: [0.245, 0.636], w: 0.12, h: 0.024 },
      { is: 'Cinderace V with "Pokémon" where "Stadium" belongs', id: 'swsh45-18', from: [0.465, 0.747], to: [0.128, 0.747], w: 0.118, h: 0.028 },
      { is: 'Charizard ex doing 60+ damage instead of 330', id: 'sv3pt5-6', from: [0.86, 0.58], to: [0.83, 0.7], w: 0.095, h: 0.04 },
    ];
    const seen = await each(slips, async ({ is, id, ...at }) => ({ is, at, ...await scanned(page, photo(id, { ...NEAR, source: await counterfeit(id, 'word', at) })) }));
    for (const f of seen) {
      s.check(f.is + ': one place in the text is said to differ, and nothing else', f.ref.parts.text === 'differs' && ['art', 'name', 'strip'].every((p) => f.ref.parts[p] === 'match') &&
        /^One place in the attack text is not printed as on the official/.test(f.ref.summary) && f.verdict === 'look_closer' && /one place/i.test(f.real) &&
        /in one place/.test(f.rows[ROW.text].say) && /hair|scratch/.test(f.blurb) && !vouched(f), brief(f) + ' | ' + f.real);
      const [b] = f.ref.boxes, { to: [x, y], w, h } = f.at, near = 0.05;
      s.check('  and it is the right place that is outlined', f.ref.boxes.length === 1 && b.x < x + w && b.x + b.w > x && b.y < y + h && b.y + b.h > y &&
        b.x > x - near && b.x + b.w < x + w + near && b.y > y - near && b.y + b.h < y + h + near, f.ref.boxes.map((q) => [q.x, q.y, q.x + q.w, q.y + q.h].map((v) => v.toFixed(2)).join(' ')).join('; '));
    }
    // A word is not to be found on a card two inches high, so the comparison opens on it.
    const view = () => page.evaluate(() => {
      const st = document.getElementById('inspect-stage'), [b] = LAST_RESULT.report.signals.find((x) => x.id === 'reference').outliers;
      return { zoom: document.getElementById('zoom-label').textContent, x: (INSPECT.x + (b.x + b.w / 2) * INSPECT.w * INSPECT.zoom) / st.clientWidth, y: (INSPECT.y + (b.y + b.h / 2) * INSPECT.h * INSPECT.zoom) / st.clientHeight };
    });
    const mid = (v) => v.zoom === '300%' && Math.abs(v.x - 0.5) < 0.02 && Math.abs(v.y - 0.5) < 0.02;
    await page.click('#btn-compare');
    const mine = await view();
    await page.click('#btn-view-official');
    const theirs = await view();
    await page.click('#btn-zoom-fit');
    const whole = await view();
    await page.click('#btn-inspect-close');
    s.check('comparing opens with that place in the middle, enlarged, on the card and on the official picture alike', mid(mine) && mid(theirs), JSON.stringify([mine, theirs]));
    s.check('and "Fit" shows the whole card again', whole.zoom === '100%', whole.zoom);

    const kept = await each(['base1-4', 'sv3pt5-6', 'swsh45-18', 'sm12-241'], async (id) => scanned(page, photo(id, { ...NEAR, source: await dirty(id) })));
    s.check('dust, hairs and scratches on a genuine card are not taken for other print', kept.every((x) => x.ref.status === 'ok' && !x.ref.flag && !x.ref.boxes.length && /nothing looks wrong/i.test(x.pill)),
      kept.map(brief).join('; '));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  section('a pale copy, a small wrong name, and two cards made into one', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    // The commonest crude copy of all is a pale one. Haze fades a print too, so
    // the page may not be able to call it wrong, but it cannot call it right.
    const pale = await each(['base1-4'], async (id) => scanned(page, photo(id, { ...NEAR, source: await counterfeit(id, 'washed', {}) })));
    s.check('a washed-out Charizard is not told that its colours match', pale.every((x) => x.ref.colour !== 'match' && !/colours match/i.test(x.real)),
      pale.map((x) => x.top + ' ' + (x.ref.colourOff || x.ref.colour) + ', ' + x.ref.strength + ' as strong').join('; '));
    // Nor one with no colour at all. Fitting the light channel by channel turned its greys into red and yellow, at seven tenths of the strength they should have.
    const grey = await each([['base1-4', 0, null], ['base1-58', 0, 'warm'], ['base1-2', 0.12, 'cool'], ['base1-4', 0, 'cool']], async ([id, colour, light]) => {
      const opts = { ...NEAR, source: await paler(id, colour) };
      return { id, light, ...await scanned(page, light ? relit(id, light, opts) : photo(id, opts)) };
    });
    s.check('a black and white copy, or one with an eighth of its colour, is told so, in white, warm or cool light', grey.every((x) => x.top === x.id && x.ref.colourOff === 'weak' && x.rows.Colours.state === 'warn' && /colours are much paler/i.test(x.real)),
      grey.map((x) => x.id + ' ' + (x.light || 'white') + ': ' + (x.ref.colourOff || x.ref.colour) + ' ' + x.ref.strength).join('; '));
    const green = await scanned(page, photo('base1-4', { ...NEAR, source: await counterfeit('base1-4', 'hue', { deg: 44 }) }));
    s.check('a Charizard with a green border is not put down to the light: its colours are off, a little or more, and nothing says they are ruled out as wrong', /little off|Not the official|paler/.test(green.rows.Colours.say) && !/rules out[^.]*wrong colours/.test(green.blurb) && !/colours match/i.test(green.real),
      green.rows.Colours.say + ' | ' + green.blurb.slice(0, 140));
    const named = await scanned(page, photo('swsh45-18', { ...NEAR, source: await altered('swsh45-18', 'name', 'swsh4-188') }));
    s.check('nor is Cinderace V under the name "Pikachu VMAX, HP 310" told that its name matches', named.ref.parts.name !== 'match', brief(named) + ' | ' + named.ref.kept);

    // Another card's artwork in this one's frame: that it is no one card is
    // what can be said, and that is refused rather than flagged.
    const mixed = await each([['base1-4', 'artswap', 'base1-2', 'Blastoise'], ['base1-4', 'textswap', 'base1-2', 'Charizard']],
      async ([id, kind, other, art]) => ({ art, kind, ...await scanned(page, photo(id, { ...NEAR, source: await counterfeit(id, kind, { other }) })) }));
    for (const m of mixed) {
      s.check(m.kind + ' (' + m.art + '\'s artwork, another card\'s words): refused, saying that the words are not that card\'s',
        m.ref.status !== 'ok' && m.ref.summary.includes(m.art) && /words are not/i.test(m.ref.summary) && m.ref.parts.text === 'other' && m.ref.parts.name === 'other' &&
          !vouched(m) && m.verdict !== 'red_flags', brief(m));
    }

    // Drawn, in the enlarged view: on the card and on the official picture alike.
    const low = await scanned(page, photo('base1-4', { ...NEAR, source: await counterfeit('base1-4', 'shifttext', { dy: 0.03 }) }));
    const amber = () => page.evaluate(() => {
      const c = document.getElementById('inspect-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 240) + Math.abs(d[i + 1] - 178) + Math.abs(d[i + 2] - 60) < 24) n++;
      return n / c.width;
    });
    const both = async () => {
      const out = [];
      for (const view of ['card', 'official']) { await page.click('#btn-view-' + view); out.push(await amber()); }
      return out;
    };
    await page.click('#btn-compare');
    const views = await both(), note = await textOf(page, '#inspect-note');
    // The card has some of that amber in its own print, so what counts is what goes when the outlines do.
    await page.evaluate(() => { referenceOf(LAST_RESULT).outliers = []; });
    const bare = await both();
    s.check('“Compare with the official card” shows either of them, one laid over the other, with the outlines drawn on both', low.ref.boxes.length > 0 &&
      /official picture, laid/i.test(note) && /dashed/i.test(note) && views.every((v, i) => v - bare[i] > 1), views.map((v, i) => (v - bare[i]).toFixed(1) + ' widths of outline').join(', '));
    await page.evaluate(() => closeInspector());
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('what it cannot see, and says so', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    const copies = await each([['base1-4', 'lowres', { k: 3 }], ['swsh4-188', 'blursharp', {}]],
      async ([id, kind, o]) => ({ kind, ...await scanned(page, photo(id, { ...NEAR, source: await counterfeit(id, kind, o) })) }));
    for (const c of copies) {
      s.check('a copy made from a scan (' + c.kind + ') is not told from the card, and the page says that it could be one',
        c.ref.status === 'ok' && !c.ref.flag && /cannot see a copy made from a good scan/i.test(c.ref.summary) && /good copy/i.test(c.real) && /does not rule out a good copy/i.test(c.blurb) &&
          c.verdict !== 'consistent_with_genuine', brief(c));
    }
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the tests by hand outrank the photo, both ways', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    const before = await scanned(page, photo('base1-4', NEAR));
    const green = () => page.evaluate(() => document.getElementById('verdict-pill').classList.contains('tone-good') && !!document.querySelector('#sum-real .tone-good'));
    const wrong = [];
    for (const [test, why] of Object.entries(HANDS)) {
      await hand(page, test, 'bad');
      const x = await state(page);
      if (!/red flags/i.test(x.pill) || !/red flags/i.test(x.real) || !why.test(x.real)) wrong.push(test + ': ' + x.real);
      await hand(page, test, 'bad');
      if ((await state(page)).real !== before.real) wrong.push(test + ' was not taken back');
    }
    s.check('any one of them wrong is red flags, says which, and tapped again is taken back', wrong.length === 0, wrong.join('; '));
    for (const test of ['light', 'edge', 'feel']) await hand(page, test, 'good');
    const three = await state(page), threeGreen = await green();
    await hand(page, 'beside', 'good');
    const four = await state(page);
    s.check('all four right, and not three, give the green verdict', !threeGreen && three.real === before.real && await green() && /all four tests/i.test(four.real), four.real);
    s.check('which still does not say that the card is genuine', !/\bis (?:genuine|real|authentic)\b/i.test(four.real + four.blurb) && /grading company/i.test(four.blurb), four.blurb);
    await hand(page, 'beside', 'good');
    s.check('one of them taken back takes the green back', !await green() && (await state(page)).real === before.real);
    await hand(page, 'beside', 'bad');
    s.check('one wrong among three right is red flags, though the print matches', /red flags/i.test((await state(page)).pill));
    const flagged = await scanned(page, photo('base1-4', { ...NEAR, source: await counterfeit('base1-4', 'shifttext', { dy: 0.03 }) }));
    const clean = await page.evaluate(() => document.querySelectorAll('#hands [aria-pressed="true"]').length);
    for (const test of Object.keys(HANDS)) await hand(page, test, 'good');
    const still = await state(page);
    s.check('the next card starts with none of them answered; and all four right do not clear a print that differs',
      clean === 0 && /look closer/i.test(flagged.pill) && /look closer/i.test(still.pill) && !vouched(still), clean + ' answered | ' + still.real);
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('a doubt is never shown under "nothing looks wrong"', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    await scanned(page, photo('base1-4', NEAR));
    const said = await page.evaluate(() => {
      const r = LAST_RESULT, out = [];
      for (const doubted of r.report.signals) {
        for (const score of [20, 50, 69]) {
          for (const rest of [r.report.signals, r.report.signals.map((s) => ({ ...s, status: 'ok', score: 100, pending: false }))]) {
            const report = buildReport(rest.map((s) => (s.id === doubted.id ? { ...s, status: 'ok', score, pending: false, summary: 'A doubt from ' + s.id + '.' } : s)), []);
            const hands = Object.fromEntries(HANDS.map((h) => [h.id, 'good']));
            for (const result of [{ ...r, report }, { ...r, report, hands }, { ...r, report, back: { state: 'match', say: 'The back matches.' } }]) {
              const line = verdictLine(result);
              out.push({ id: doubted.id, score, label: line.label, tone: line.tone, short: line.short });
            }
          }
        }
      }
      return out;
    });
    const hidden = said.filter((x) => !['warn', 'bad'].includes(x.tone) || /nothing looks|consistent|passes/i.test(x.label) || !x.short.includes('A doubt from ' + x.id));
    s.check('whichever check has it, however mild, whatever the others and the hands say: the doubt itself leads', said.length >= 90 && hidden.length === 0,
      hidden.slice(0, 3).map((x) => x.id + ' at ' + x.score + ': ' + x.label).join('; ') || said.length + ' reports');
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the back', async (s) => {
    const app = await openApp(browser, server, { shards: true });
    const { page } = app;
    // The photos are made from one of the page's two pictures of the back, so
    // here the page is left with only the other.
    await page.route('**/pictures/back-1.webp', (route) => route.fulfill({ status: 404, body: '' }));
    const back = async (o = {}, how = {}) => photo('back', { ...NEAR, ...how, source: await cardBack(o) });
    const row = (x) => x.rows['Back of the card'] || {};
    const front = await scanned(page, photo('base1-4', NEAR));
    s.check('before it is asked for, nothing is said of it', front.back === null && !front.rows['Back of the card'] && !/front and back/.test(front.real));
    const asFront = await turnOver(page, await photo('base1-2', NEAR));
    s.check('a front is not taken for a back, and is not held against the card', asFront.back === 'unread' && /does not look like the back/i.test(asFront.note) &&
      row(asFront).state === 'none' && asFront.real === front.real, asFront.note);
    const right = await turnOver(page, await back());
    s.check('the right back: it matches, and the verdict says front and back', right.back === 'match' && row(right).state === 'good' && /front and back/i.test(right.real) && !/tone-good/.test(right.pill), right.real);
    const again = await turnOver(page, await photo('base1-2', NEAR));
    s.check('and a poor photo after it does not undo that', again.back === 'match' && /does not look like/i.test(again.note), again.back + ' | ' + again.note);
    const over = await turnOver(page, await back({}, { angle: 180 }));
    s.check('upside down it is the same back', over.back === 'match' && /matches/i.test(over.note), over.note);
    const lights = [];
    for (const light of ['warm', 'cool', 'dim']) lights.push(await turnOver(page, await relit('back', light, { ...NEAR, source: await cardBack() })));
    s.check('and under warm, cool and dim light', lights.every((x) => x.back === 'match'), lights.map((x) => x.back).join(', '));
    const dark = await turnOver(page, await back({ covered: '#101010' }));
    s.check('with a dark block over part of it, it does not match: look closer, not red flags', dark.back === 'differs' && row(dark).state === 'warn' && /look closer/i.test(dark.pill) &&
      /look closer/i.test(dark.real) && /cover/i.test(dark.note), dark.real);
    const label = await turnOver(page, await back({ covered: '#c9b79a' }));
    s.check('with a pale label over part of it, that is said, and it is not called a match', label.back !== 'match' || /cover|hid/i.test(label.note), label.back + ' | ' + label.note);
    // Wear is white in small places everywhere; what covers a back is one area.
    // And the pale half of the ball is fainter than the grain of old card stock.
    const played = await each([[1, 'dark'], [2, 'desk'], [3, 'cloth'], [4, 'pale']], async ([worn, bg]) => turnOver(page, await back({ worn }, { bg })));
    s.check('a genuine back after years of play, faded, scuffed and creased, matches', played.every((x) => x.back === 'match' && row(x).state === 'good' && !/look closer/i.test(x.pill)),
      played.map((x) => x.back + ' ' + x.note.slice(0, 50)).join('; '));
    const stuck = await each(['#c9b79a', '#efefec', '#101010'], async (covered) => turnOver(page, await back({ worn: 2, covered, size: [0.4, 0.25] })));
    s.check('and with a sticker over a tenth of it, pale, white or black, it does not, and that is said', stuck.every((x) => x.back === 'differs' && /covers part of the back/i.test(x.note) && /look closer/i.test(x.pill)),
      stuck.map((x) => x.back + ' ' + x.note.slice(0, 50)).join('; '));
    const brown = await turnOver(page, await back({ hue: 180 }));
    s.check('a brown back is not the official one', brown.back === 'differs' && /colours/i.test(brown.note), brown.back + ' | ' + brown.note);
    const purple = await turnOver(page, await back({ hue: -60 }));
    s.check('nor is a teal one, and its colours are what is said to be wrong', purple.back === 'differs' && /design of the back is right but its colours are not/i.test(purple.note), purple.back + ' | ' + purple.note);
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('printed on the card and not on its picture', async (s) => {
    // Of 402 genuine graded cards, 35 were told to look closer. These four reasons were behind half of them.
    const app = await openApp(browser, server, { shards: true });
    const { page } = app, near = async (source) => scanned(page, photo('x', { ...NEAR, source: await source }));
    const price = async () => {
      await page.waitForFunction(() => { const p = document.getElementById('sec-price'); return !p.hidden && p.dataset.state !== 'pending'; }, null, { timeout: 30000 });
      return { on: await textOf(page, '#price-printings .chip[aria-pressed=true] span'), why: await textOf(page, '#price-why'), all: await page.evaluate(() => [...document.querySelectorAll('#price-printings .chip span')].map((x) => x.textContent)) };
    };
    const rare = await scanOf('ex14-4'), plain = await near(rare), plainly = await price();
    s.check('a later EX card as it is pictured is the holo, and where the reverse holo has its logo is said', plain.top === 'ex14-4' && vouched(plain) && /^Holo/.test(plainly.on) && plainly.all.includes('Reverse holo') &&
      /lower right corner of its artwork/.test(plainly.why), plainly.on + ' | ' + plainly.why);
    const logo = await near(overprinted('logo', rare, setLogo)), logoed = await price();
    s.check('with the set\'s logo on its artwork it is the reverse holo, priced as one, and nothing is doubted', logo.top === 'ex14-4' && vouched(logo) && !logo.ref.flag && logo.ref.parts.art === 'match' && logoed.on === 'Reverse holo' && /logo is on the artwork/.test(logoed.why),
      brief(logo) + ' | ' + logoed.on + ' | ' + logoed.why);
    const promo = await scanOf('svp-159'), shop = await near(overprinted('shop', promo, shopStamp)), shopped = await price();
    s.check('a promo that was also sold with a shop\'s stamp, stamped: it is said to look like that stamp, and priced as that release', shop.top === 'svp-159' && vouched(shop) && !shop.ref.flag && /Pok\u00e9mon Center/.test(shop.ref.summary) && /but for what looks like a stamp/i.test(shop.real) &&
      /Pok\u00e9mon Center/.test(shopped.on) && /Pok\u00e9mon Center/.test(shopped.why), brief(shop) + ' | ' + shopped.on + ' | ' + shopped.why);
    s.check('the place is outlined, for the reader to see that it is that and nothing else', shop.ref.boxes.length === 1 && shop.ref.boxes[0].x > 0.55 && shop.ref.boxes[0].y > 0.72 && shop.ref.boxes[0].y < 0.86, JSON.stringify(shop.ref.boxes.map((b) => [b.x, b.y, b.w, b.h].map((v) => +v.toFixed(2)))));
    const other = await near(overprinted('shop', cardImage('sm12-241'), shopStamp));
    s.check('the same words on a card that was never sold with them are not explained away', other.top === 'sm12-241' && other.ref.flag === 'print' && !vouched(other), brief(other));
    const band = await each(['sv3pt5-39', 'dp1-3', 'base1-58'], async (id) => near(overprinted('band', await scanOf(id), darkBand, 'darken')));
    s.check('words in a band of foil gone dark are hidden, not different', band.every((x) => !x.ref.flag && vouched(x)) && band[0].ref.parts.strip === 'hidden', band.map(brief).join('; '));
    const line = await near(altered('xy7-54', 'strip', 'swsh4-188')), unsettled = await page.evaluate(async () => {
      // The page settles a printing by its number. Not settled between two, a number that is not the first one's says nothing against the card.
      const R = LAST_RESULT, id = identify(R.rectifiedRaw, 5), look = await lookCloser(id, 5), of = async (ctx, picked) => { const g = await referenceSignal({ image: id.image, alternate: id.alternate }, picked ? { card: id.candidates[0].card, picked } : id.candidates[0], ctx); return { flag: g.flag || null, strip: g.parts.find((p) => p.part === 'strip').state, say: g.summary }; };
      // The likelier of two need not be the one that was laid over the photo first, and either may be tapped.
      const second = { ...look, card: CARDS[0], ties: [id.candidates[0].card] };
      return { alone: await of({ look: { ...look, ties: [] } }), tied: await of({ look: { ...look, ties: [CARDS[0]] } }), second: await of({ look: second }), tapped: await of({ open: second }, true) };
    });
    s.check('another card\'s number is doubted when the printing is settled, and not while it is not: then it is the printing that is asked for', line.ref.parts.strip === 'differs' && unsettled.alone.flag === 'print' && unsettled.alone.strip === 'differs' && unsettled.tied.flag === null &&
      unsettled.tied.strip === 'hidden' && /tap the one you are holding/.test(unsettled.tied.say), JSON.stringify([unsettled.alone.strip, unsettled.tied.strip]) + ' ' + unsettled.tied.say.slice(-120));
    s.check('whichever of the two it is held against, and when the reader taps one', [unsettled.second, unsettled.tapped].every((r) => r.flag === null && r.strip === 'hidden' && /tap the one you are holding/.test(r.say)), JSON.stringify([unsettled.second, unsettled.tapped].map((r) => [r.flag, r.strip])));
    // The foot of the card is not in the photo: it was filled in black, and half a number line "did not match the official one".
    // (Painted black it still does, on one of the three at least: that is what shows the check can tell.)
    const feet = [];
    for (const [id, from] of [['xy7-54', 0.965], ['swsh45-18', 0.94], ['swsh45-18', 0.965]]) {
      await scanned(page, photo(id, { fill: 0.62, bg: 'dark' }));
      feet.push([id, ...await page.evaluate(async (from) => {
        const R = LAST_RESULT, src = R.rectifiedRaw, out = [];
        for (const alpha of [255, 0]) {
          const d = new Uint8ClampedArray(src.data);
          for (let i = Math.floor(from * src.height) * src.width * 4; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = alpha; }
          const cut = new ImageData(d, src.width, src.height), g = await referenceSignal({ image: cut, alternate: rotate180(cut) }, { card: R.referenceCard, picked: true }, { subject: 'card' });
          out.push(g.flag || 'fine');
        }
        // And that is how it is marked where a card is cut out over the edge of its photo.
        const paper = new ImageData(new Uint8ClampedArray(400 * 400 * 4).fill(200), 400, 400), over = rectifyCard(paper, [{ x: 50, y: 50 }, { x: 350, y: 50 }, { x: 350, y: 470 }, { x: 50, y: 470 }], 300, 420);
        return [...out, over.data[(300 * 300 + 150) * 4 + 3], over.data[(400 * 300 + 150) * 4 + 3]];
      }, from)]);
    }
    s.check('nor is a card doubted for the part of it that is not in the photo', feet.some(([, black]) => black === 'print') && feet.every(([, , clear, inside, outside]) => clear === 'fine' && inside === 255 && outside === 0), JSON.stringify(feet));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the back scanned first, then the front', async (s) => {
    const app = await openApp(browser, server, { shards: true, storage: ANTHROPIC, vision: () => ({ body: visionReply.anthropic(reply({})) }) });
    const { page } = app;
    const first = await scanned(page, photo('back', { ...NEAR, source: await cardBack() }));
    s.check('it is known for a back, and what to do next is its front', first.shownBack && first.back === 'match' && /back of a card/i.test(first.name) && /scan its front/i.test(first.next), first.name + ' | ' + first.next);
    s.check('no card is priced from it, and nothing is sent to be inspected', !/[$€]\s?\d/.test(await textOf(page, '#sum-worth')) && !first.vision.pending && app.net.vision.length === 0,
      app.net.vision.length + ' request(s)');
    s.check('what the back can say is said, and no more', /this back matches/i.test(first.real) && /good copy can match too/i.test(first.real), first.real);
    const then = await scanned(page, photo('base1-4', NEAR)), carried = then.rows['Back of the card'] || {};
    s.check('the front scanned next takes the back with it, and says where it is from', then.top === 'base1-4' && then.back === 'match' && carried.state === 'good' && /photo before/i.test(carried.say) &&
      /front and back/i.test(then.real), carried.say);
    const after = await scanned(page, photo('base1-58', NEAR));
    s.check('and the card after that does not', after.back === null && !after.rows['Back of the card'], String(after.back));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the detailed inspection: what is sent', async (s) => {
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
      /^Consistent with genuine/.test(st.real) && /fine print/.test(st.real) && (st.rows['Fine print'] || {}).state === 'good', st.real.slice(0, 120));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the detailed inspection: an identity that is not confirmed', async (s) => {
    const app = await openApp(browser, server, {
      shards: true, storage: ANTHROPIC,
      vision: () => ({ body: visionReply.anthropic(reply({ concerns: [serious], consistencyScore: 10 })) }),
    });
    const { page } = app;
    await setAside(page, ['sm12-241']);   // a card this build does not know
    await scan(page, await photo('sm12-241'));
    await visionSettled(page);
    const req = app.net.vision.find((r) => /\/v1\/messages/.test(r.url));
    const brief = briefOf(req);
    s.check('a card the build does not carry is not named to the model', /not been reliably identified/.test(brief) && !/identified as/.test(brief),
      brief.slice(0, 100));
    const st = await state(page);
    s.check('and a low score given without a confirmed identity cannot make it "Red flags"', st.verdict !== 'red_flags',
      st.verdict + ' (vision ' + st.vision.score + ', identity confirmed ' + st.vision.identityConfirmed + ')');
    s.check('the concern is still put in front of the reader', /^Look closer/.test(st.real) && /holo pattern/.test(st.real) && /not told for certain which card/.test(st.blurb),
      st.real.slice(0, 160));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('the detailed inspection: replies that are not a clean 0–100', async (s) => {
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
      ['a middling score, with its reason', { consistencyScore: 60, concerns: [{ ...serious, severity: 'moderate' }] },
        (st) => st.vision.score === 60 && /^Look closer/.test(st.real) && /holo pattern/.test(st.real)],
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
  });

  /* ---------------------------------------------------------------- */
  section('the detailed inspection: a provider that fails or is slow', async (s) => {
    let mode = 'slow';
    const app = await openApp(browser, server, {
      shards: true, storage: ANTHROPIC,
      vision: async () => {
        if (mode === 'slow') { await new Promise((r) => setTimeout(r, 6000)); return { body: visionReply.anthropic(reply({})) }; }
        if (mode === 'rejected') return { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } };
        if (mode === 'rate') return { status: 429, body: { type: 'error', error: { type: 'rate_limit_error', message: 'Number of requests has exceeded your rate limit' } } };
        return { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'output_config.format.schema: maxItems is not supported' } } };
      },
    });
    const { page } = app;
    const file = await photo('base1-2');

    const t0 = Date.now();
    await scan(page, file);
    const shownAfter = Date.now() - t0;
    const early = await state(page);
    s.check('the report is on screen without waiting for the provider', early.vision.pending,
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

    const hung = await hanging;
    s.check('a provider that never answers is abandoned after 30 seconds and says so',
      hung.answered && hung.after > 25000 && /did not answer within 30 seconds/.test(hung.st.vision.whyShort || '') && !hung.errors.length,
      hung.st.vision.whyShort + ', after ' + (hung.after / 1000).toFixed(0) + ' s');
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('entering a key', async (s) => {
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
      await page.evaluate(() => { document.getElementById('deeper').open = true; });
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
      /^Consistent with genuine/.test(r.real) && /fine print/.test(r.real) && r.real !== before, r.real.slice(0, 100));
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
  });

  /* ---------------------------------------------------------------- */
  section('a local model server that answers with a web page', async (s) => {
    const app = await openApp(browser, server, {});
    const { page } = app;
    await page.route('http://localhost:11434/**', (route) => route.fulfill({
      status: 200, headers: { 'content-type': 'text/html', 'access-control-allow-origin': '*' }, body: '<html>captive portal</html>' }));
    await scan(page, await photo('base1-4'));   // the key panel lives in the report
    await page.evaluate(() => { document.getElementById('deeper').open = true; });
    await page.fill('#vision-key', 'http://localhost:11434');
    await page.click('#btn-vision-save');
    const done = await page.waitForFunction(() => !/Checking/.test(document.getElementById('vision-state').textContent), null, { timeout: 20000 })
      .then(() => true).catch(() => false);
    const text = await textOf(page, '#vision-state');
    s.check('the panel does not hang on "Checking…"', done, text.slice(0, 80));
    s.check('and says the address answered with something other than a model list', /not with a list of models/.test(text), text.slice(0, 140));
    s.check('without a page error', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  /* ---------------------------------------------------------------- */
  section('a key on a host that serves other people\'s pages', async (s) => {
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
  });

  /* ---------------------------------------------------------------- */
  section('picking a different card moves the authenticity half with it', async (s) => {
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
      /Blastoise/.test(before.ref.summary) && /Charizard/.test(after.ref.summary) && !/Blastoise/.test(after.ref.summary) && !vouched(after),
      'before: ' + before.ref.summary.slice(0, 70) + ' | after: ' + after.ref.summary.slice(0, 70));
    s.check('and the summary is redrawn for it', after.real !== before.real && after.name === 'Charizard',
      after.verdict + ' / ' + after.real.slice(0, 100));
    s.check('no page errors', app.errors.length === 0, app.errors[0]);
    await app.close();
  });

  await workThrough();
  s.section('what it is, beside is it real');
  const loud = reports.filter((x) => overclaimed(x).length), doubted = reports.filter((x) => Object.values(x.ref.parts).includes('differs'));
  s.check('of every card above, no part is called this card\'s that its own checks doubt or could not see', reports.length > 60 && doubted.length > 8 && loud.length === 0,
    loud.slice(0, 3).map((x) => x.top + ': "' + x.what + '" beside ' + overclaimed(x).map((p) => p + ' ' + x.ref.parts[p]).join(', ')).join(' | ') || reports.length + ' reports, ' + doubted.length + ' with a part in doubt');
  s.check('and a part in doubt is named as one, with where to read about it', doubted.filter((x) => /this card's\./.test(x.what)).every((x) => /(is not|are not|nor is something in [^.:]+): see “Is it real\?”/.test(x.what)), doubted.slice(0, 2).map((x) => x.what).join(' | '));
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
    await page.evaluate(() => { document.getElementById('deeper').open = true; });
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
