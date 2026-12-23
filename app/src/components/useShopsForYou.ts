import { useEffect, useState } from 'react';
import { api, lastRead, type ShopCard } from '../api';


/**
 * Shops for you: the shops this buyer's likes, purchases and follows point to,
 * on the street band. One section, drawn the same on the Shop tab and at the
 * foot of every shop's page - change it here and both change.
 */
export function useShopsForYou(): ShopCard[] | null {
  // Last shown this visit, drawn at once on coming back while they are asked again.
  const [shops, setShops] = useState<ShopCard[] | null>(() => lastRead<{ shops: ShopCard[] }>('/shops/for-you')?.shops ?? null);
  useEffect(() => {
    let live = true;
    void api.shopsForYou().then((result) => { if (live) setShops(result.shops); }).catch(() => { if (live) setShops([]); });
    return () => { live = false; };
  }, []);
  return shops;
}
