const FROM_THIS_SITE = [
  "script-src",
  "style-src",
  "font-src",
  "img-src",
  "connect-src",
  "form-action",
].map((kind) => `${kind} 'self'`);

/** The page loads nothing from other sites, and other sites cannot show it in a frame. */
export const SECURITY_HEADERS = {
  "Content-Security-Policy": [
    "default-src 'none'",
    ...FROM_THIS_SITE,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Strict-Transport-Security": "max-age=31536000",
};
