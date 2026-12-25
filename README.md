# Pokémon card scanner

Point a phone or tablet at a Pokémon card. The page finds out which card it is, holds it against the official one, estimates the grade it would get,
and gives the price for the condition it is in.

**[Open the scanner](https://raw.githack.com/vincetzr/pokemon_app/claude/pokemon-card-auth-pricing-rpx6ib/docs/index.html)** – one web page, nothing to
install, and the photo stays on your device. (The host shows a notice of its own first: tap "Open the page".)

<img align="right" width="400" src="docs/showcase/tour.gif" alt="A tour of the app on a phone. The viewfinder asks for a card, says move closer, and takes the picture. The page names it: Pikachu, Base Set 58/102. It finds nothing wrong with it, and marks two forged figures on a copy. Its back is scanned, it is graded PSA 4 for white corners, and priced at about $80 instead of $209.">

### One card, five steps

**1. Scan.** Hold a card in the frame. The page says what it still needs and takes the picture by itself.

**2. Know the card.** Its name, set, number and printing, out of 23,147 cards.

**3. Authenticate it.** Every part is laid over the official picture, and what differs is outlined.

**4. Grade its condition.** The white on its corners and edges and its centering, front and back, by the rules of PSA, Beckett, CGC, SGC, TAG and Ace.

**5. Price it as it is.** Today's market price for that condition, with the chart, and for every other condition beside it.

<br clear="right">

## The five steps, close up

### 1. Scan

<img src="docs/showcase/1-scan.webp" alt="Three moments of the viewfinder: Line the card up inside the frame. Move closer, fill the frame. Captured, reading the card.">

The camera's picture is watched until a card fills the frame, lies still and is sharp. A photo you already have works too, and so does a whole pile of
them: the pile is ranked by worth.

### 2. Know the card

<img src="docs/showcase/2-know.webp" alt="Left, the photo: a Pikachu lying askew on a table. Right, the report: Pikachu, Base Set, 58/102, Common, 1999, beside the official picture.">

The card is matched on the device, and then held against the official pictures, which tells printings of the same artwork apart by their number and
set symbol. Of 536 real cards that PSA had graded, 530 were named rightly, 480 of them without a question. None was settled wrongly.

### 3. Authenticate it

<img src="docs/showcase/3-authenticate.webp" alt="Left, a forged Pikachu with 120 HP and 100 damage, both outlined, and the words: Look closer. The attack text does not match the official Pikachu, nor does one place in the name line. Right, the official card with 40 HP and 30 damage, and what is said of a genuine one: Nothing looks wrong.">

Print, wording and colours are compared part by part. That finds altered cards and poor copies. It does not find a good copy printed from a good scan,
and the page says so: for those it has four tests by hand that take a minute, and what you find in them outranks the photo.

### 4. Grade its condition

<img src="docs/showcase/4-grade.webp" alt="Left, the back of the card with its four corners enlarged, three of them white. Right, the estimate: PSA 4, most likely 2 to 5, and the same for five other companies, with the centering, corners and edges it was made of.">

The back shows wear first, so the grade is read off it. On 862 graded cards kept aside for the test it came within one grade of PSA's for 88 in 100. What
no photo shows, scratches, dents and creases, you look for yourself and tap.

### 5. Price it as it is

<img src="docs/showcase/5-price.webp" alt="Left, the price: about $80, Moderately Played, where near mint it is $209, with a chart of the last year. Right, the price in each of five conditions, and why this one was chosen.">

TCGplayer's market price, for the condition the photos show: a card that would get a PSA 7 or better counts as Near Mint, a 5 or 6 as Lightly Played, a 3
or 4 as Moderately Played, less as Heavily Played. Find a crease, or tap another condition, and the price follows.

<sub>These are screens of the page itself. The card, its wear and the forgery were made for them from official pictures, on a simulated table; the prices
are those of 22 December 2026. `npm run showcase` makes them again.</sub>

---

## What it does, and how well

The figures below are measured, but mostly on *simulated* photos: official and sellers' pictures of real cards, put through blur, glare, warm and
cool light, noise, bends, tilt, sleeves and foil. No set of real phone photos with known answers was available. Expect real photos to be somewhat
harder. The grades were measured on scans of real cards that PSA had graded.

### What is it

1. The card is found in the photo, flattened, and matched on the device against 23,147 cards: 21,495 English ones, which is nearly every one
   printed, and 1,652 Japanese ones from ten sets.
2. The official pictures of the best candidates are fetched, and the photo is laid over each one to within half a pixel. That settles which of
   several printings of the same artwork it is, by the number, the set symbol and the wording. It also puts the frame right where the edges
   were found a little out.

| | right card and printing | settled without asking | settled wrongly |
|---|---|---|---|
| 101 cards in 18 kinds of trouble, 1,818 photos | 1,817 | 1,809 | 0 |
| 249 cards of all 201 sets, from sellers' pictures | 243 | 238 | 0 |
| lying off to one side, small, or tilted, 56 photos | 56 | 56 | 0 |
| lying on a notebook, an index card or a sheet of paper, 60 photos | 57 | 57 | 0 |
| scans of 536 real cards that PSA had graded, laid on a table | 530 | 480 | 0 |
| 268 of these scans as they are, the card filling the picture to its edges | 268 | 251 | 0 |

The misses in the second row are five cards of Trainer Kits, which share one picture with others, and a Trainer reprinted for the 30th anniversary.
There the page asks instead of guessing, as it did for the other misses. Without a network it matches by artwork alone, and settles only cards whose
artwork was never reprinted. Where no card can be made out it says so.

Some small things decide most of the price, and it looks for them:

- **The 1st Edition stamp.** Seen on 523 of 524 photos of stamped cards; never claimed on 724 photos of cards without one.
- **Base Set or Base Set (Shadowless).** Every publisher's scans of Base Set are of the rare Shadowless print, so the page uses TCGplayer's own
  picture of the common one. 40 of 40 common, 24 of 24 Shadowless and 16 of 16 Base Set 2 cards came out right. So did 11 common and 4 Shadowless
  copies of the Machamp that came with the starter deck, which everybody had: the one sells for $24, the other for $100.
- **Holo or not.** Jungle to Skyridge print the same picture twice, as a holo and as a plain card under another number. The number decides. Where it
  cannot be read, foil in plain sight does; no foil in sight does not, and the page asks. Of 80 real cards with such a twin 74 were settled, all rightly.
- **Which printing of the same artwork.** 69 cards whose picture was printed again in another set, each with a lamp on its number, out of focus, and
  small in the photo: 186 of the 207 photos were settled, all rightly, and for the other 21 the page asked.
- **Reverse holo or plain, from 2023 on.** The reverse holo has the set's code, at the bottom left, dark on a white box; the plain card and every
  published picture have it white on black. Seen on 12 of 12 real ones and never claimed on 197 others, and that printing's price then comes first.
  Reverse holos of 2004 to 2007 have the set's logo on the artwork: seen on 23 of 28, never claimed on 83 others. For the years between, you say.
- **A shop's or an event's stamp** on a card that was also sold with one is told as that, and that release's price is shown.

### What is it worth

- **Today's price** is TCGplayer's market price, by way of the free [TCGdex](https://tcgdex.dev) database. It is worked out from completed sales
  and sits on the Near Mint asking price. Cardmarket's euro trend is shown beside it.
- **Every printing** is offered with its own price: Unlimited, Shadowless, 1st Edition, reverse holo, Poké Ball patterns, stamped promos, World
  Championship decks. The one the photo shows comes first, otherwise the common one.
- **The right product.** Every card's TCGplayer number was checked against TCGplayer's own lists by set, number and name. All but 15 cards have one,
  and 23,051 have a price history.
- **The chart** stands under the price at the top of the report: TCGplayer's market price from the [TCGCSV](https://tcgcsv.com) archive, monthly from
  February 2024, weekly over the last year.
- **Condition** is an estimate. Asking prices by condition were read for 5,031 cards in August 2026. Cards up to 2003 lose far more with wear than
  cards since 2015; there was no data in between, so 2004 to 2014 is taken half way. Where a card had enough listings of its own, they count too.
  Once its back has been scanned, the price is for the condition both photos show, and a crease, a stain or writing you tap takes it down further. You
  can always choose another yourself.
- **From grade to condition.** There is no official table. PSA calls its 7 Near Mint, its 6 and 5 Excellent, its 4 and 3 Very Good; eBay calls a Lightly
  Played card Excellent and a Moderately Played one Very Good, and that is how they are put together here. Held against PSA's own grades of 534 cards
  kept aside, the condition was right for 78 in 100 and within a step for 97. Of the 285 good ones, an 8 or better, 4 were put lower than Near Mint.
  When it is out it is mostly too kind.
- **A price that looks wrong is not repeated.** One card in 250 has a figure today that is nothing like its last few weeks (one went from $299.95 to
  $0.53 overnight). Then the middle of its last five readings is shown, and the page says so.
- **A rough price is marked "≈", with the reason beside it.** One printing in 23 has swung by a factor of 1.8 or more within three months; its range
  is given. Of those worth $5 or more, one in 12 has not moved in two months. A link opens the copies that actually sold, on eBay.
- **A doubt is not priced over.** Beside a card that was told to look closer the page says that the price is a genuine one's; beside one that failed a
  test by hand, that a copy is worth next to nothing.
- **A pile of photos** is ranked by worth. Tapping a card opens its full report, and what is chosen there is kept in the pile. A card in another
  language is named in it and has no price.

No graded prices: no free source publishes them. Beside the grade there is a link to copies sold with that grade on eBay. Where a grading holder stands
out from the table the page says that the card is in one, and that its price is for the card alone. It did on 17 of 28 simulated photos; a clear holder
it mostly does not see.

### Is it real

The photo is compared with the official picture part by part: artwork, name, attack text, number line, and colours with the light taken out.
What does not match is outlined, down to a single word or figure, and the enlarged view switches between the card and the official picture at the
same zoom. Before anything is doubted, another publisher's picture of the card is asked.

Real cards first, 536 scans of cards that PSA had graded, from worn out to perfect. The page told 14 of them to look closer, three of those rightly:
they have an autograph across the print. The other 11, or 2 in 100, were scans with a tint, and foil or wear taken for a change to a name or a line.
Three German cards among the 536 were called that. Of 534 of their backs none was doubted. The last of the rules were set with these fronts in view, so
expect a few more on yours.

Then altered ones: simulated photos of official and sellers' pictures of 101 cards, and the same done to 51 of the real ones, scratches and all.

| what was done to the card | told, on simulated photos | told, on real cards |
|---|---|---|
| nothing, in 18 kinds of trouble and seven lights (505 photos) | 0 | |
| nothing, under five foil patterns (1,010 photos) | 1 | |
| nothing, with dust, hairs, scratches, glints or creases (606 photos) | 0 | |
| nothing, with a rainbow of light over all of it (202 photos) | 5 | |
| nothing, with a finger over the edge (303 photos) | 7 | |
| another Pokémon's name | 95% | 76% |
| attack text moved by 0.7 mm, or squeezed by 4% | 90% | 87% |
| another card's number line | 90% | 27% |
| another card's HP | 69% | |
| one word of the text replaced / three or four letters | 70% / 63% | 39% |
| another card's artwork over two fifths / a quarter of its width | | 60% / 29% |
| printed in black and white, or with 15% of its colour | | 100% |
| colours turned by 50° / 25° | 83% / 52% | |
| colours half as strong | 15% | |
| **text one pixel bolder, or a copy a fifth as sharp** | **not detected** | |

A card with another's artwork pasted in is taken for neither. So the page catches altered cards and poor copies. **It does not catch a copy printed
from a good scan, and it never calls a card genuine from a photo.** Paper is what copies get wrong, and only the person holding the card can check
it. The page asks for four tests that take a minute — a light behind the card, the edge, the feel, a card you trust beside it — and what they find
outranks everything the photo says: a card that fails one is no longer priced or graded as the genuine one.

A card in a toploader is found inside it, front or back. Where the case stands out from the table the page says that the card is in one and asks for it to
be taken out, because a grade needs its edges; a clear case it can overlook, as it did on 4 of 8 simulated photos.

It can also compare the back of the card, before the front or after it. Japanese cards have a back of their own, and it is told from the English
one: each of 381 real ones was, in the design of today and in that before 2001, and none of 1,497 English ones was taken for it, nor any of fifty in
sixteen kinds of light, with a lamp or a hand over part of them. There is no official picture of it here to compare with, so nothing is held against
it, unless you say that it is the back of an English card. The page can also check a foil surface from a few seconds of video, and, with a key of your
own, have an AI model read the fine print. That last one is off until you turn it on, and it is the only thing that sends the photo anywhere.

### What grade would it get

All six companies score the same four things. The page measures three of them and asks you about the fourth.

- **Centering.** The photo is laid over the official picture, which says where the printed border ends; the card's cut edge is found outside it. The
  borders are measured at three places along each side and held against each company's own limits, front and back.
- **Corners and edges.** Where the ink is gone, paper shows. The page counts it: square millimetres at each corner, tenths of a millimetre in along
  each edge.
- **Surface.** Scratches, print lines, dents and creases are changes in shape, which a photo does not show. You look for them under a lamp, and for
  stains and writing in daylight, and tap what you find. How far each takes a card down follows each company's own words, where it has any: one faint
  print line leaves a 10 open at PSA, TAG and Ace and makes a 9 elsewhere; PSA grades the rest of a card that is written on and puts "MK" beside the
  number, CGC gives it a 2.5. Only TAG says how far a dent goes, and neither TAG nor Ace speaks of writing: there the limits of others are used.

**The grade is read off the back**, whose border is dark blue on every English card. From a front alone there is no number, only how high its centering
still lets the card go at each company. That is on purpose: on graded cards a front by itself came within a grade no more often than a guess by the
card's age did, 81 times in 100 both.

No company prints how much white makes an 8. So it was measured, on scans of real cards that PSA had graded: the odds of each grade were fitted to
1,793 backs, and 862 others were kept aside to test the estimate on. In brackets is what a guess by the card's age alone gets, because that does well
too: most of today's cards that are sent in get a 9 or a 10.

| cards kept aside | n | exactly PSA's grade | within one | within two |
|---|---|---|---|---|
| as English cards are sent in | 862 | 46% (35%) | 88% (81%) | 96% (93%) |
| only those of 1999 to 2003 | 194 | 36% (24%) | 83% (59%) | 93% (84%) |
| only those of 2004 to 2017 | 272 | 39% (23%) | 85% (66%) | 96% (91%) |
| only those since 2018 | 396 | 56% (43%) | 93% (95%) | 98% (97%) |
| with every grade as common as the next | 862 | 30% (15%) | 57% (41%) | 75% (53%) |

"As sent in" means that each grade counts for as much as it is common among the 11,914 English cards of the collection these come from, age by age.
For a card of today, always saying 9 is within a grade 95 times in 100; what the page adds there is which of them are the 10s.

- **The chance of a 10 can be believed.** Cards told about 30, 40, 50, 60 and 70 in 100 got one 35, 43, 52, 64 and 78 times in 100; those told 1
  got one once. It goes by the back's white and the front's centering: of today's cards, those centred better than 55/45 got a 10 51 times in 100,
  those from there to 60/40 29 times. These are cards somebody had looked over and thought worth sending in; look yours over too.
- **When it is out by more than a grade it is nearly always too kind**: 170 times of 180. A crease, a dent or a dull surface takes a card down, and a
  scan does not show it. So it is weakest on the worst cards: a 9 or a 10 was called within one 97 times in 100, a 4 to 6 on 57, and what PSA gave
  a 3 or less was called a 4 to 6 as a rule.
- **The range beside the grade**, three grades wide on average, held PSA's for 90 in 100 as cards are sent in, and for 70 with every grade as common.
- **A lamp on part of the back does little harm.** From two of its corners it did as well as from four, 89 in 100 within one; from one, 86.

Those are flat scans. The backs of 59 of these cards were also photographed again in simulation: tilted, lit unevenly, blurred and grained, on four kinds
of table. On something dark or a wooden desk the estimate came within a grade of PSA's for 84 and 79 in 100, beside 83 from the scans of the same cards;
on pale linen for 75, and on grey cloth, whose colour is close to worn paper's, for 72, where it was nearly a whole grade too kind. On all four the photos
read a quarter to half a grade kinder than the scans, and put the chance of a 10 7 to 11 points higher. Part of that is the simulation's own doing, since its
pictures are blurred twice; how much, only real photos of graded cards could tell.

What to know before you rely on it:

- **It is an estimate with a range, not a grade**, and this page is no grading company.
- **Only PSA's grades were measured.** The other five are taken to see the same wear the same way. Their centering limits, their steps, what they say
  of each flaw, Beckett's way of making one grade of four sub-grades, and the "OC" that Ace writes beside a card that is only off centre are their own.
  PSA writes "OC" too, and so does the page where a card is centred worse than the 90/10 of PSA's last figure: the number beside it is for the rest of
  the card, a 9 at best. Inside that figure it gives the number the centering allows, and says that PSA may give a better one with "OC". PSA's half
  grades are left out: it gives few. So is the tier above a plain 10 at Beckett, CGC, SGC and TAG, which is decided under a magnifier.
- **Front and back go together by the order they are scanned in**, whichever comes first. The report says which photo it took for the back and offers to
  scan another. A photo without a card in it changes nothing, and one of the same front taken again, because it was soft or a lamp lay on it, keeps the
  back, your answers and the condition you chose. The next card starts afresh. Dealt 650 stacks of cards in random order, French and Japanese ones among
  them and some in a holder, with photos that failed in between, it never gave one card another's back. One thing it cannot know: a second copy of the same
  card can look like the first taken again. The report then says it was taken for that one, and a tap on "It is another card" starts it afresh.
- **Lay the card on something dark and plain.** Against a table as pale as paper a worn corner looks like a rounder one; the page then widens the
  range and says so. A seller's picture cut to the card's very edges is recognised and checked, but not graded: nothing sets the edges off.
- **PSA's centering limits show in what it gives, but loosely.** Of 288 fronts that got a 10, 74% measured inside the 55/45 it prints for one and 95%
  inside the 60/40 it may let through; of 331 that got a 9, 55% were inside 55/45. All 364 backs of 10s were inside 75/25.
- **No grade for Japanese cards.** The page knows their back when it sees it, but has nothing to read its wear by. Cards in the other European languages
  have the English one, and are graded once it has been scanned.

The rules are in `GRADERS` and `FLAWS` in the template, read in October and December 2026: [PSA](https://www.psacard.com/gradingstandards),
[CGC](https://www.cgcgrading.com/grading-scales/), [SGC](https://gosgc.com/card-grading/scale), [TAG](https://taggrading.com/pages/scale),
[Ace](https://acegrading.com/grading-scale), and [Beckett](https://www.beckett.com/grading) from a copy of May 2026 and
[a guide to its words](https://rarecandy.com/blog/collectors-guide-grading-with-beckett), because its own site was offline.

The graded cards are a public collection of scans on Hugging Face,
[jyesr/pokemon-tcg-grading](https://huggingface.co/datasets/jyesr/pokemon-tcg-grading). It states no licence, so it was only used to measure with:
no picture, or part of one, is in this repository, only the few dozen numbers fitted to them (`GRADE_ODDS`) and the colour layout of the three backs
there are, in ten by fourteen fields, each the middle of ninety scans or more (`BACK_FIELDS`).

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
| in `docs/index.html` | 2,149 cards with thumbnails, fingerprints and August's asking prices | `npm run build:scanner` from a full bake; `scripts/retouch-corpus.mjs` afterwards |
| `docs/corpus/` | 2,883 more, from Scarlet & Violet and seven Japanese sets | `scripts/build-shards.mjs` |
| `docs/catalogue/` | the rest of the English catalogue, 18,115 cards, 5.9 MB | `node scripts/bake-catalogue.mjs --db <clone of tcgdex/cards-database>`, then `node scripts/match-products.mjs` |
| `docs/history/` | price history of 23,051 cards to 22 December 2026 | `npm run backfill:history` (needs `python3 -m pip install py7zr`) |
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
- **Japanese cards** are covered in part: 1,652 of them, from ten sets, and without a grade.
- **Cards in other languages** are recognised by their artwork, called "in another language", and not priced. Of 201 simulated photos of German, French,
  Italian, Spanish and Portuguese ones 169 came out so; 21 were told to look closer, 8 were left open, and 3 were taken for the English card.
- **Double cards** such as LEGEND halves are photographed sideways by their publishers and are not matched.
- **A card cut off by the edge of the photo** by more than a few percent is not recognised. The page asks for the whole card.
- **Holding a card too close.** Past about nine tenths of the frame nothing of the table is left to tell the card from, and the viewfinder asks for
  more room.
- **Price history** starts in February 2024 for English cards and January 2025 for Japanese ones. No free source goes back further.

## The other app

`src/` holds an earlier Next.js version with a server, a database and on-device text recognition (`npm run dev`). It is not maintained, and it knows
nothing of what is described above.
