# The scanner, as served

`index.html` is the whole app: the camera, the matcher, the checks, the report and 2,149 cards. Nothing here needs a server. What the page is for,
how it is built and how well it does are in the [main README](../README.md).

## What is in this folder

| | size | loaded |
|---|---|---|
| `index.html` | 8.6 MB, 5.1 MB compressed | first |
| `version.json` | the number of the newest `index.html` | right after it, to see whether the host has handed out an old copy |
| `corpus/`, `catalogue/` | 16 MB, 12 MB compressed: 20,998 more cards | in the background, once the page runs |
| `history/` | 18 MB in 193 files | one file per card looked up |
| `pictures/` | two pictures of the back of a card | when a photo of a back is checked |

Without the folders beside it the page still works on its own 2,149 cards.

`index.html` and `version.json` are generated. Do not edit them: edit `scripts/scanner-template.html` and run `npm run rebuild:scanner`.

## Where it can be opened

A browser only gives a camera to a page served over **HTTPS**, and only if the page is not embedded in another one that refuses. So the page works
opened by its own address, and shows a note with that address when it finds itself in a preview pane.

- **From this repository, as it is:** `https://raw.githack.com/<owner>/<repo>/<branch>/docs/index.html`. A copy just pushed can take a few minutes
  to appear, and this host answers the first visit after that with the copy it had before. The page notices, and loads the new one by itself; if it is
  in use by then, it offers to. Since late 2026 the host also puts a notice with an advertisement in front of a page on the first visit of the day:
  tap "Open the page".
- **GitHub Pages:** Settings → Pages → *Deploy from a branch*, then the branch and `/docs`. No notice, an address of its own, and there the page can
  remember a key for the AI inspection from one visit to the next.
- **Any other static host.** Serve the folder as it is. Set `SCANNER_URL` to the address when running `npm run build:scanner`, so that the note above
  names the right one.

Added to the Home Screen it opens without the browser's bars, which gives the viewfinder the whole screen.

## What it asks the network for

| host | what for | what it learns |
|---|---|---|
| the page's own | cards, price history | |
| `api.tcgdex.net` | today's prices of a card | which card |
| `assets.tcgdex.net`, `tcgplayer-cdn.tcgplayer.com`, `images.pokemontcg.io` | the official pictures a photo is compared with | which cards were candidates |
| Google, Anthropic, Groq, OpenRouter or a server of your own, whichever you chose | the AI inspection, only if you turned it on and gave it a key | the photo |

Your key is kept in that browser and sent only to the company it belongs to. No key may ever be put in this folder: everything in it is public.
