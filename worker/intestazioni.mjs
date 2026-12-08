// Intestazioni di sicurezza del sito, in un posto solo: il build le scrive in dist/_headers (sito vero),
// il Worker dell'anteprima le aggiunge a ogni pagina.
//
// La Content-Security-Policy ammette un solo script in linea: quello di src/parti/telaio.mjs (SCRIPT_IN_LINEA) che
// mette la classe "js" su <html> e, a promozione finita, toglie la sua barra prima che la pagina si disegni.
// Se quello script cambia, il build si ferma e chiede di aggiornare l'impronta qui sotto.
export const IMPRONTA_SCRIPT_IN_LINEA = 'sha256-wrf69jq7V9pUZBw7I+DocW+7nT1FcLTwOxdENkvvGlw=';

export const CSP = [
  "default-src 'self'",
  `script-src 'self' '${IMPRONTA_SCRIPT_IN_LINEA}' https://challenges.cloudflare.com`,   // Turnstile, quando ci saranno le chiavi
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  'frame-src https://challenges.cloudflare.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  // l'ordine senza script: /api/ordine risponde con un rimando alla pagina di pagamento di Stripe, e form-action vale
  // anche per i rimandi (worker/ordine.mjs)
  "form-action 'self' https://checkout.stripe.com",
  "object-src 'none'",
].join('; ');

export const INTESTAZIONI = {
  'Content-Security-Policy': CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

// La pagina del backoffice (/gestione/, src/gestione/): nessuno script esterno, nessun antispam; le foto scelte dal
// telefono si vedono prima di caricarle (blob:).
export const CSP_GESTIONE = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');
