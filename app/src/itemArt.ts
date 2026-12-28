import { CATEGORY_GROUPS } from '@shared/catalog';
import { brandHueFor, type BrandHue } from './format';
import bags from './assets/kinds/bags.webp';
import beauty from './assets/kinds/beauty.webp';
import books from './assets/kinds/books.webp';
import cards from './assets/kinds/cards.webp';
import electronics from './assets/kinds/electronics.webp';
import figures from './assets/kinds/figures.webp';
import home from './assets/kinds/home.webp';
import models from './assets/kinds/models.webp';
import tech from './assets/kinds/tech.webp';
import wear from './assets/kinds/wear.webp';

/**
 * What stands in for an item with no photo: a picture of the kind of thing it
 * is, on a stage lit in that category's colour. The pictures are the Shop
 * category row's (design/zones), one file each, so a page fetches only the
 * ones it draws.
 */
const PICTURES: Record<string, string> = { figures, models, cards, wear, tech, electronics, beauty, bags, books, home };

/**
 * The kind a title names, for the places that know an item only by its name
 * (an order, a purchase). Only words that say plainly what the thing is: a
 * title that says nothing gets the plain box, not a guess. First match wins,
 * so the narrower kinds come before the wider ones.
 */
const NAMED: readonly [kind: string, words: RegExp][] = [
  ['models', /\b(model kits?|gunpla|resin kit|plamo|[hrms]g gundam)\b/i],
  ['cards', /\b(cards?|tcg|booster|slab|psa \d+)\b/i],
  ['wear', /\b(sneakers?|shoes?|hoodie|jersey|t-?shirt|jacket|dunk|jordans?|high-top)\b/i],
  ['tech', /\b(nintendo|playstation|ps[345]|xbox|console|controller|video game)\b/i],
  ['electronics', /\b(headphones?|earphones?|earbuds|iem|keyboard|charger|speaker)\b/i],
  ['beauty', /\b(perfume|lipstick|serum|sheet mask|skincare)\b/i],
  ['bags', /\b(handbag|crossbody|backpack|tote|wallet)\b/i],
  ['books', /\b(manga|books?|comics?|artbook)\b/i],
  ['figures', /\b(figures?|figurine|statue|nendoroid|figma|figuarts|plush|funko|marvel legends|hot toys)\b/i],
  ['home', /\b(planter|vase|lamp|mug|poster)\b/i],
];

export interface ItemArt { hue: BrandHue; picture: string | null }

/** The stand-in for an item: from its category when that is known, else from its name. */
export function itemArt(seed: string, title: string, category?: string | null): ItemArt {
  const kind = category
    ? CATEGORY_GROUPS.find((group) => group.members.includes(category))?.id
    : NAMED.find(([, words]) => words.test(title))?.[0];
  const group = CATEGORY_GROUPS.find((entry) => entry.id === kind);
  return { hue: group?.hue ?? brandHueFor(seed), picture: (kind && PICTURES[kind]) || null };
}
