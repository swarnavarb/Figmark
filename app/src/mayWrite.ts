import { createContext } from 'react';

/** Whether this person may write to the shop's buyers: the owner, or a helper who posts as the shop. */
export const MayWriteToBuyers = createContext(true);
