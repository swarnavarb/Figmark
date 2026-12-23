import { config, runningInAzure } from './config.js';
import { error } from './functions/http.js';

/**
 * Whether money may be recorded as moved through a payment gateway that does
 * not exist yet.
 *
 * There is no gateway: a "gateway" payment, a Buyer Protection hold, Pro or
 * fees are granted the moment they are asked for, on the payer's word. That is
 * right for a test site and wrong for the real one, where it lets anybody mark
 * an order paid, buy Pro or clear their fees for nothing. So production
 * refuses until a gateway is wired in, or an operator deliberately sets
 * FIGMARK_SIMULATED_BILLING=on. Direct payments (UPI to the seller, confirmed
 * by the seller) never pass through here.
 *
 * It fails closed: only a site that says by name that it is for testing allows
 * it. A deployment with the setting missing or misspelled is treated as real;
 * a copy running on somebody's own machine is not a deployment at all.
 */
const TEST_SITES = new Set(['development', 'dev', 'preview', 'staging', 'test', 'local']);

export function simulatedMoneyAllowed(): boolean {
  if (process.env.FIGMARK_SIMULATED_BILLING === 'on') return true;
  const site = config.siteEnvironment;
  return site ? TEST_SITES.has(site) : !runningInAzure();
}

/** The refusal to send when simulated money is not allowed here, else null. */
export function simulatedMoneyRefused() {
  if (simulatedMoneyAllowed()) return null;
  return error(503, 'payments_unavailable', 'Online payment is not available yet. Please try again later.');
}
