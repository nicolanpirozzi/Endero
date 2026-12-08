// La pagina del backoffice (/gestione/): un guscio vuoto, il resto lo fa src/gestione/gestione.js con i dati delle API
// (worker/gestione/). Nessun dato dentro: si può servire a chiunque, i dati arrivano solo a chi è entrato.
import { esc, foglioSimboli } from '../parti/base.mjs';

export default function paginaGestione({ css, js }) {
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#faf9f7">
<meta name="referrer" content="same-origin">
<title>Gestione · Endero</title>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icona-180.png">
<link rel="preload" href="/font/archivo-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${esc(css)}">
<script type="module" src="${esc(js)}"></script>
</head>
<body>
${foglioSimboli()}
<div class="g" id="gestione"><noscript><p class="g-noscript">Per la gestione del sito serve JavaScript.</p></noscript></div>
</body>
</html>
`;
}
