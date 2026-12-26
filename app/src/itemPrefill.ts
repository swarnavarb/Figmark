import type { Listing } from '@shared/models';
import type { RouteStep } from '@shared/routes';

type Source = Pick<Listing, 'title' | 'description' | 'category' | 'attributes' | 'tags' | 'priceMinor'
  | 'quantityMode' | 'shippingMinor' | 'shippingBands' | 'advancePercent' | 'advanceFlatMinor' | 'offers'> & {
    condition: string;
    photos: { blobName: string; url?: string; isPrimary: boolean }[];
    preLotSteps?: RouteStep[] | null;
    lotRouteId?: string | null;
    costSheet?: Listing['costSheet'];
  };

/**
 * What the sell form starts from when it is opened on an item the shop already
 * has: a private deal made from it, or another one like it.
 *
 * Everything the shop filled in, except where the item is and how long it takes
 * to arrive. Those are true of one particular piece at one particular time - the
 * last one was on the shelf, the next is still abroad - so the form leaves them
 * blank and will not go on until both are answered again. Not its end date
 * either: the new one runs from today.
 */
export function itemPrefill(item: Source) {
  return {
    title: item.title,
    description: item.description,
    category: item.category,
    condition: item.condition,
    // An item from before categories had questions has only its grade.
    attributes: item.attributes && Object.keys(item.attributes).length > 0 ? item.attributes : undefined,
    tags: item.tags,
    photos: item.photos.map(({ blobName, url, isPrimary }) => ({ blobName, url, isPrimary })),
    priceMinor: item.priceMinor,
    terms: {
      quantityMode: item.quantityMode,
      shippingMinor: item.shippingMinor, shippingBands: item.shippingBands,
      advancePercent: item.advancePercent, advanceFlatMinor: item.advanceFlatMinor,
      // A reward for bookings filling up belongs to the pre-order it was set for.
      offers: (item.offers ?? []).filter((offer) => offer.kind !== 'fill_tiers' && offer.kind !== 'group_fill'),
    },
    preLot: item.preLotSteps ?? undefined,
    lotRouteId: item.lotRouteId,
    costSheet: item.costSheet?.steps.length
      ? { templateId: item.costSheet.templateId, templateName: item.costSheet.templateName, steps: item.costSheet.steps } : null,
  };
}
