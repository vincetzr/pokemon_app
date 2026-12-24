# Pokémon card scanner

Point a phone or tablet at a Pokémon card and it answers four questions:

- **What is it?** The card, its set, its number and its printing, checked against the official picture.
- **What is it worth?** Today's market price, for every printing and condition, with a price chart back to 2024.
- **Is it real?** What on the card does not match the official one, and four quick tests by hand for what no photo can show.
- **What grade would it get?** An estimate for PSA, Beckett, CGC, SGC, TAG and Ace, from a photo of each side and what you find on its surface.

It is one web page, `docs/index.html`. There is no server and nothing to install. The photo stays on the device.

**Use it:** open the page over HTTPS in a browser that may use the camera. The copy served from this repository is at
`https://raw.githack.com/vincetzr/pokemon_app/claude/pokemon-card-auth-pricing-rpx6ib/docs/index.html`. That host shows a notice of its own first:
tap "Open the page". Add it to the Home Screen to give the viewfinder the whole screen. [docs/README.md](docs/README.md) covers hosting it
elsewhere, which does away with the notice.

---

## What it does, and how well

The figures below are measured, but mostly on *simulated* photos: official and sellers' pictures of real cards, put through blur, glare, warm and
cool light, noise, bends, tilt, sleeves and foil. No set of real phone photos with known answers was available. Expect real photos to be somewhat
harder. The grades were measured on scans of real cards that PSA had graded.

### What is it

1. The card is found in the photo, flattened, and matched on the device against 23,146 cards: 21,494 English ones, which is nearly every one
   printed, and 1,652 Japanese ones from ten sets.
2. The official pictures of the best candidates are fetched, and the photo is laid over each one to within half a pixel. That settles which of
   several printings of the same artwork it is, by the number, the set symbol and the wording. It also puts the frame right where the edges
   were found a little out.

| | right card and printing | settled without asking | settled wrongly |
|---|---|---|---|
| 101 cards in 18 kinds of trouble, 606 photos | 606 | 603 | 0 |
| one card from each of 201 sets, from sellers' pictures | 195 | 193 | 0 |
| lying off to one side, small, or tilted, 56 photos | 56 | 56 | 0 |

Five of the six misses are Trainer Kit cards that share one picture with others of the kit; there the page asks instead of guessing. Without a
network it matches by artwork alone, and settles only cards whose artwork was never reprinted. Where no card can be made out it says so.

Two things on old cards decide most of the price, and it reads both:

- **The 1st Edition stamp.** Seen on 523 of 524 photos of stamped cards; never claimed on 724 photos of cards without one.
- **Base Set or Base Set (Shadowless).** Every publisher's scans of Base Set are of the rare Shadowless print, so the page uses TCGplayer's own
  picture of the common one. 40 of 40 common, 24 of 24 Shadowless and 16 of 16 Base Set 2 cards came out right.

### What is it worth

- **Today's price** is TCGplayer's market price, by way of the free [TCGdex](https://tcgdex.dev) database. It is worked out from completed sales
  and sits on the Near Mint asking price. Cardmarket's euro trend is shown beside it.
- **Every printing** is offered with its own price: Unlimited, Shadowless, 1st Edition, reverse holo, Poké Ball patterns, stamped promos, World
  Championship decks. The one the photo shows comes first, otherwise the common one.
- **The right product.** Every card's TCGplayer number was checked against TCGplayer's own lists by set, number and name. All but 16 cards have one,
  and 23,049 have a price history.
- **Condition** is an estimate. Asking prices by condition were read for 5,031 cards in August 2026. Cards up to 2003 lose far more with wear than
  cards since 2015; there was no data in between, so 2004 to 2014 is taken half way. Where a card had enough listings of its own, they count too.
  If the photo shows white along the edges, the page says which condition that suggests.
- **The chart** is TCGplayer's market price from the [TCGCSV](https://tcgcsv.com) archive: monthly from February 2024, weekly over the last year.
- **A price that looks wrong is not repeated.** One card in 250 has a figure today that is nothing like its last few weeks (one went from $299.95 to
  $0.53 overnight). Then the middle of its last five readings is shown, and the page says so.
- **A rough price is marked "≈", with the reason beside it.** One printing in 23 has swung by a factor of 1.8 or more within three months; its range
  is given. Of those worth $5 or more, one in 12 has not moved in two months. A link opens the copies that actually sold, on eBay.
- **A pile of photos** is ranked by worth. Tapping a card opens its full report, and what is chosen there is kept in the pile.

No graded prices: no free source publishes them. Beside the grade there is a link to copies sold with that grade on eBay. A card in a grading holder
is recognised, and the page says its price is for the card alone.

### Is it real

The photo is compared with the official picture part by part: artwork, name, attack text, number line, and colours with the light taken out.
What does not match is outlined, down to a single word or figure, and the enlarged view switches between the card and the official picture at the
same zoom. Before anything is doubted, another publisher's picture of the card is asked.

| simulated | flagged |
|---|---|
| genuine cards in 18 kinds of trouble and seven lights (152 photos) | 0 |
| genuine cards under five foil patterns (252 photos) | 0 |
| genuine cards with dust, hairs, scratches, glints or creases (303 photos) | 0 |
| genuine cards with a rainbow of light over all of them (51 photos) | 4 |
| genuine cards with a finger over the edge (50 photos) | 3 |
| another Pokémon's name | 98% |
| attack text moved by 0.7 mm, or squeezed by 4% | 94% |
| another card's number line | 92% |
| another card's HP | 76% |
| one word of the text replaced / three or four letters | 71% / 70% |
| colours turned by 50° / 25° | 90% / 66% |
| colours half as strong | 40% |
| **text one pixel bolder, or a copy a fifth as sharp** | **not detected** |

A card with another's artwork pasted in is taken for neither. So the page catches altered cards and poor copies. **It does not catch a copy printed
from a good scan, and it never calls a card genuine from a photo.** Paper is what copies get wrong, and only the person holding the card can check
it. The page asks for four tests that take a minute — a light behind the card, the edge, the feel, a card you trust beside it — and what they find
outranks everything the photo says.

It can also compare the back of the card, before the front or after it, check a foil surface from a few seconds of video, and, with a key of your
own, have an AI model read the fine print. That last one is off until you turn it on, and it is the only thing that sends the photo anywhere.

### What grade would it get

All six companies score the same four things. The page measures three of them and asks you about the fourth.

- **Centering.** The photo is laid over the official picture, which says where the printed border ends; the card's cut edge is found outside it. The
  borders are measured at three places along each side and held against each company's own limits, front and back.
- **Corners and edges.** Where the ink is gone, paper shows. The page counts it: square millimetres at each corner, tenths of a millimetre in along
  each edge. The back says the most, because its border is dark blue on every English card, so it asks for a photo of that too.
- **Surface.** Scratches, dents and creases are changes in shape, which a photo does not show. You look for them under a lamp and tap what you find;
  each company's own words say how far that takes a card down.

No company prints how much white makes an 8. So it was measured, on scans of real cards that PSA had graded: the odds of each grade were fitted to
1,142 of them, and 538 others were kept aside to test the estimate on.

| 538 cards kept aside | exactly PSA's grade | within one | within two |
|---|---|---|---|
| from the back | 46% | 88% | 95% |
| from the back, counting as many cards of each grade | 41% | 81% | 91% |
| from the front alone, where its border shows white | 43% | 81% | 91% |
| from the front alone, as many of each | 26% | 61% | 76% |

The first and third rows count the grades the way they fall among cards people send in, mostly 9s and 10s. The range shown beside the grade, three
grades wide on average, held PSA's for 9 cards in 10. Adding the front's corners to the back's did not make it better, so the back decides and the front
adds its centering. It is weakest on the worst cards: what PSA gave a 3 or less it mostly calls a 4 to 6, most likely because creases put those cards
there, and a scan hides them.

Those are flat scans. The backs of 59 of these cards were also photographed again in simulation: tilted, lit unevenly, blurred and grained, on four kinds
of table. On dark wood, a wooden desk and pale linen the estimate came within a grade of PSA's for 75 to 77 in 100, beside 80 from the scans of the
same cards; on grey cloth, whose colour is close to worn paper's, for 72. The photos read about a third of a grade kinder than the scans.

What to know before you rely on it:

- **It is an estimate with a range, not a grade.** Most of its misses are cards that look perfect and have a dent or a faint crease no scan shows.
- **Only PSA's grades were measured.** The other five are taken to see the same wear the same way. Their centering limits, their steps, what they say
  of each flaw, and Beckett's way of making one grade of four sub-grades are their own.
- **Lay the card on something dark and plain.** Against a table as pale as paper a worn corner looks like a rounder one; the page then widens the
  range and says so.
- **White is read on coloured borders only**: the yellow of older fronts and the blue of the back. On silver frames, foil and full-art cards the back
  decides.
- **Centering agrees with PSA.** Of 206 fronts that got a 10, 96% measured inside what it lets through for one (55/45, and 5 points more for a card that
  pleases the eye); so did all 222 backs. Of 201 fronts that got a 9, 96% were inside its 60/40.

The rules are in `GRADERS` and `FLAWS` in the template, read in October and December 2026: [PSA](https://www.psacard.com/gradingstandards),
[CGC](https://www.cgcgrading.com/grading-scales/), [SGC](https://gosgc.com/card-grading/scale), [TAG](https://taggrading.com/en-ca/pages/rubric),
[Ace](https://acegrading.com/grading-scale), and [Beckett](https://www.beckett.com/grading) from a copy of May 2026 and
[a guide to its words](https://rarecandy.com/blog/collectors-guide-grading-with-beckett), because its own site was offline.

The graded cards are a public collection of scans on Hugging Face,
[jyesr/pokemon-tcg-grading](https://huggingface.co/datasets/jyesr/pokemon-tcg-grading). It states no licence, so it was only used to measure with:
no picture, or part of one, is in this repository, only the few dozen numbers fitted to them (`GRADE_ODDS`).

---

## Working on it

`docs/index.html` is generated. Edit `scripts/scanner-template.html`, which holds all the code, then:

```bash
npm install
npm install --no-save playwright && npx playwright install chromium   # for the browser suites
npm run rebuild:scanner            # template + the cards in the last commit → docs/index.html
npm run rebuild:scanner -- --check # is the built page up to date?
npm run verify:scanner             # every browser suite in scripts/verify/suites
npm run verify:scanner -- --only pricing,summary
npm run typecheck && npm test
```

The suites drive the real page in Chromium. They never reach the network: pictures come from `test-fixtures/cache` (filled on first use), prices
from frozen records in `scripts/verify/live`. The runner compares each suite's total with `scripts/verify/counts.json`, so that a check cannot go
missing unnoticed.

### The data beside the page

| | what | refreshed by |
|---|---|---|
| in `docs/index.html` | 2,148 cards with thumbnails, fingerprints and August's asking prices | `npm run build:scanner` from a full bake; `scripts/retouch-corpus.mjs` afterwards |
| `docs/corpus/` | 2,883 more, from Scarlet & Violet and seven Japanese sets | `scripts/build-shards.mjs` |
| `docs/catalogue/` | the rest of the English catalogue, 18,115 cards, 5.9 MB | `node scripts/bake-catalogue.mjs --db <clone of tcgdex/cards-database>`, then `node scripts/match-products.mjs` |
| `docs/history/` | price history of 23,049 cards to 22 December 2026 | `npm run backfill:history` (needs `python3 -m pip install py7zr`) |
| `docs/pictures/` | two official pictures of the back of a card | by hand |

Each has a version in the template (`SHARDS_VERSION`, `CATALOGUE_VERSION`, `HISTORY_VERSION`). Browsers keep their copy until it changes.

New sets: pull the database clone, run `bake-catalogue`, then `match-products` (it puts each card beside the TCGplayer product it is sold as, and
lists what it could not place), then the backfill, bump `CATALOGUE_VERSION` and rebuild. The backfill can be run weekly; it downloads only the days it
does not have.

---

## Known limits

- **Card pictures from other people's servers.** Settling a printing and checking a card need TCGdex, TCGplayer or pokemontcg.io to answer. If none
  does, the page says so and concludes nothing.
- **The odd wrong picture.** About one catalogue card in 200 is shown by its publisher with another printing's picture. Those are asked about, or
  not found.
- **Japanese cards** are covered in part: 1,652 of them, from ten sets. A card in any other language is recognised by its artwork, called "in another
  language", and not priced.
- **Double cards** such as LEGEND halves are photographed sideways by their publishers and are not matched.
- **A card cut off by the edge of the photo** by more than a few percent is not recognised. The page asks for the whole card.
- **Holding a card too close.** Past about nine tenths of the frame nothing of the table is left to tell the card from, and the viewfinder asks for
  more room.
- **Price history** starts in February 2024 for English cards and January 2025 for Japanese ones. No free source goes back further.

## The other app

`src/` holds an earlier Next.js version with a server, a database and on-device text recognition (`npm run dev`). It is not maintained, and it knows
nothing of what is described above.
