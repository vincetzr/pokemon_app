/**
 * The number a build of the page goes by, shared by the scripts that write it.
 *
 * It is made from the page itself, so it changes when the page does and only
 * then. It stands in the page (BUILD in the template) and in docs/version.json
 * beside it: a page that finds another number there is an old copy its host has
 * handed out, and loads the new one (newestPage in the template).
 */
import { createHash } from 'node:crypto';

const AT = /(const BUILD = ')[^']*(';)/;

/** The page without its number, as the template has it. */
export const unnumbered = (page) => page.replace(AT, '$1__BUILD__$2');

/** The page with its number put in: { build, page }. */
export function numbered(page) {
  const bare = unnumbered(page);
  if (!bare.includes('__BUILD__')) throw new Error('the page has no BUILD to put its number in');
  const build = createHash('sha1').update(bare).digest('hex').slice(0, 10);
  return { build, page: bare.replace(AT, '$1' + build + '$2') };
}

/** What docs/version.json says of it. */
export const versionOf = (build) => JSON.stringify({ build }) + '\n';
