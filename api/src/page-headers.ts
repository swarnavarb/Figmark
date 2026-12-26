/**
 * What a page is served with, for the pages the API answers itself.
 *
 * Azure puts `globalHeaders` from `app/public/staticwebapp.config.json` on the
 * files it serves and not on an answer from a function, so a shared item's
 * address came back as the whole app with none of them: it could be framed by
 * another site and ran without the content policy. The same set, copied, since
 * the config is not in the API's build; `scripts/check-swa-config.mjs` fails
 * when the two differ.
 */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://js.puter.com https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    "img-src 'self' data: blob: https://*.blob.core.windows.net",
    "media-src 'self' data: blob: https://*.blob.core.windows.net",
    "font-src 'self' data:",
    "connect-src 'self' data: blob: https://*.blob.core.windows.net https://challenges.cloudflare.com https://api.puter.com wss://api.puter.com https://puter.com https://accounts.google.com/gsi/",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src https://challenges.cloudflare.com https://puter.com https://accounts.google.com/gsi/",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "upgrade-insecure-requests",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), display-capture=(), browsing-topics=(), clipboard-write=(self), web-share=(self)',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
};
