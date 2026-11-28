// Il telaio di ogni pagina: intestazione HTML, testata, piè di pagina, pillola fissa.
import { esc, t, piano, logo, foglioSimboli, icona } from './base.mjs';

/**
 * La testata, uguale in tutte le pagine: scritta a sinistra; a destra Collezione e Rivenditori (solo su computer),
 * "La tua camicia" e, sul telefono, il pulsante Menu. Su computer i tre pulsanti mostrano un'icona e, al passaggio
 * del mouse o con il fuoco, la scritta intera; la scritta c'è sempre, così è il nome letto dai lettori di schermo.
 * Senza JavaScript "Menu" è un link al piè di pagina e "La tua camicia" un link alla pagina del su misura.
 */
export function testata(sito) {
  const s = sito.testata;
  // la scritta intera; sul telefono e sugli schermi a tocco si vede solo la parte breve, alla fine: il resto
  // (.testata__prima) resta per i lettori di schermo, così il nome letto contiene sempre quello che si vede
  const giro = (intera, breve = '') => {
    const k = breve ? intera.toLowerCase().lastIndexOf(breve.toLowerCase()) : -1;
    const dentro = k > 0 && k + breve.length === intera.length
      ? `<span class="testata__prima">${esc(intera.slice(0, k))}</span>${esc(intera.slice(k))}`
      : esc(intera);
    return `<span class="testata__giro"><span class="testata__scritta">${dentro}</span></span>`;
  };
  return `<header class="testata" data-testata>
  <a class="testata__marchio" href="/" aria-label="${esc(s.home)}">${logo('scritta')}</a>
  <nav class="testata__azioni" aria-label="Azioni principali">
    <a class="pillola pillola--vetro testata__secondaria testata__icona" href="/collezione/">${icona.gruccia}${giro(s.collezione, s.collezione_breve)}</a>
    <a class="pillola pillola--vetro testata__secondaria testata__icona" href="/diventa-rivenditore/">${icona.vetrina}${giro(s.rivenditori, s.rivenditori_breve)}</a>
    <a class="pillola pillola--chiara testata__principale testata__icona" href="${esc(s.camicia_link)}" data-camicia-apri>${icona.camicia}${giro(s.camicia, s.camicia_breve)}</a>
    <a class="pillola pillola--vetro testata__menu" href="#dove-siamo" data-menu-apri>${esc(s.menu)}</a>
  </nav>
</header>`;
}

/**
 * La barra della promozione, fissa in cima a ogni pagina sopra la testata (Promo Natale, proprietario 2026-11-28:
 * «sempre visibile», non si chiude, fino al 6 gennaio compreso). Testi e scadenza in contenuti/it/promo.json: il build
 * la mette solo se la promo è «attiva» e la sua «fine» non è passata (build/costruisci.mjs, `sito.promo`).
 * Se la pagina si apre dopo la fine, lo script in linea di <head> toglie `data-promo` da <html> prima di disegnare
 * (niente lampo né spostamento) e src/sito.js la toglie del tutto.
 * Sul computer: etichetta, frase intera, scadenza e tasto; sul telefono una riga sola con la frase breve e il tasto
 * breve. La frase intera e la scadenza restano per i lettori di schermo; il nome del tasto contiene sempre ciò che
 * si vede. Nella pagina del configuratore il tasto non c'è: porterebbe alla pagina in cui si è già.
 */
export function barraPromo(promo, percorso = '') {
  const b = promo?.barra;
  if (!b) return '';
  // nella pagina del configuratore l'invito non serve: porterebbe dove si è già
  const qui = b.href === percorso;
  const punto = logo('simbolo', { classe: 'promo__punto' });
  // il nastro (versione B): un giro con etichetta, frase, scadenza e invito, ripetuto per chiudere il movimento. È solo
  // da guardare: chi usa un lettore di schermo legge la riga
  const giro = `<span class="promo__giro"><b>${esc(b.etichetta)}</b>${punto}<span>${esc(b.testo)}</span>${punto}<span>${esc(b.scadenza)}</span>${punto}${qui ? '' : `<span class="promo__invito">${esc(b.invito)}${icona.destra}</span>${punto}`}</span>`;
  const invito = qui ? '' : `
    <a class="promo__link" href="${esc(b.href)}"><span class="promo__link-intero">${esc(b.invito)}</span><span class="promo__link-breve" aria-hidden="true">${esc(b.invito_breve)}</span>${icona.destra}</a>`;
  return `<section class="promo promo--a${qui ? ' promo--senza-invito' : ''}" aria-label="${esc(b.regione)}" data-promo-barra data-fine="${esc(promo.fine)}">
  <span class="promo__nastro" aria-hidden="true"><span class="promo__binario">${giro}${giro}${giro}</span></span>
  <p class="promo__riga">
    <span class="promo__sconto" aria-hidden="true">−${esc(promo.sconto)}%</span>
    <span class="promo__etichetta">${esc(b.etichetta)}</span>
    <span class="promo__frase">${esc(b.testo)}</span>${b.breve ? `<span class="promo__frase-breve" aria-hidden="true">${esc(b.breve)}</span>` : ''}
    <span class="promo__scadenza">${esc(b.scadenza)}</span>${invito}
  </p>
</section>`;
}

/** La finestra "La tua camicia": due strade, configuratore online o presa misure in sede. Si apre solo con lo script. */
export function finestraCamicia(sito) {
  const c = sito.camicia;
  return `<dialog class="finestra" id="finestra-camicia" aria-labelledby="finestra-camicia-titolo" data-camicia>
  <div class="vetro finestra__corpo">
    <div class="finestra__testa">
      <div>
        <h2 class="finestra__titolo" id="finestra-camicia-titolo">${esc(c.titolo)}</h2>
        <p class="finestra__testo">${t(c.testo)}</p>
      </div>
      <button class="pillola pillola--vetro finestra__chiudi" type="button" data-camicia-chiudi autofocus aria-label="${esc(c.chiudi_etichetta)}">${icona.chiudi}<span>${esc(c.chiudi)}</span></button>
    </div>
    <ul class="finestra__strade">
      ${c.strade.map((v) => `<li><a class="finestra__strada" href="${esc(v.href)}">
        <span class="finestra__icona">${icona[v.icona] || ''}</span>
        <span class="finestra__nome">${t(v.titolo)}</span>
        <span class="finestra__riga">${t(v.testo)}</span>
        <span class="finestra__vai">${icona.destra}</span>
      </a></li>`).join('\n      ')}
    </ul>
  </div>
</dialog>`;
}

/** Il pannello del menu sul telefono: si apre solo con lo script (src/sito.js), altrimenti resta chiuso. */
export function menu(sito, percorso = "") {
  const m = sito.menu;
  const fuori = (link) => (/^https?:/.test(link) ? ' target="_blank" rel="noopener"' : '');
  return `<dialog class="menu" id="menu" aria-label="${esc(m.etichetta)}" data-menu>
  <div class="menu__testa">
    <a class="testata__marchio" href="/" aria-label="${esc(sito.testata.home)}">${logo('scritta')}</a>
    <button class="pillola pillola--vetro menu__chiudi" type="button" data-menu-chiudi autofocus aria-label="${esc(sito.testata.menu_chiudi)}">${esc(m.chiudi || 'Chiudi')}</button>
  </div>
  <nav class="menu__corpo" aria-label="${esc(m.etichetta)}">
    <ul class="menu__voci">
      ${m.voci.map((v) => `<li><a href="${esc(v.link)}"${v.link === percorso ? ' aria-current="page"' : ''}>${esc(v.testo)}</a></li>`).join('\n      ')}
    </ul>
  </nav>
  <ul class="menu__contatti">
    ${m.contatti.map((v) => `<li><a href="${esc(v.link)}"${fuori(v.link)}>${esc(v.testo)}</a></li>`).join('\n    ')}
  </ul>
</dialog>`;
}

export function pillolaFissa(sito) {
  return `<a class="pillola pillola--blu pillola-fissa" data-pillola-fissa href="${esc(sito.contatti.whatsapp_link)}" target="_blank" rel="noopener">${esc(sito.pillola_fissa)}</a>`;
}

export function piede(sito, percorso = "") {
  const p = sito.piede;
  const colonne = p.colonne.map((c) => `<div class="piede__colonna">
      <h2 class="nascosto">${esc(c.titolo)}</h2>
      <ul>${c.voci.map((v) => {
        const fuori = /^https?:/.test(v.link) ? ' target="_blank" rel="noopener"' : '';
        return `<li><a href="${esc(v.link)}"${fuori}${v.link === percorso ? ' aria-current="page"' : ''}>${esc(v.testo)}</a></li>`;
      }).join('')}</ul>
    </div>`).join('\n    ');
  const s = p.sede;
  return `<footer class="piede" id="dove-siamo" data-gruppo="dove-siamo">
  <a class="piede__marchio" href="/" aria-label="${esc(sito.testata.home)}">${logo('completo')}</a>
  <div class="piede__colonne">
    <nav class="piede__link" aria-label="Collegamenti del sito">
    ${colonne}
    </nav>
    <div class="piede__colonna piede__sede">
      <h2 class="nascosto">${esc(s.titolo)}</h2>
      <address>${s.righe.map((r) => `<span>${esc(r)}</span>`).join(' ')}</address>
      <p>${t(s.orari)}</p>
      <a href="${esc(sito.contatti.mappa)}" target="_blank" rel="noopener">${esc(s.indicazioni)}${icona.freccia}</a>
    </div>
  </div>
  <div class="piede__fondo">
    <p class="piede__legale">${p.legale.split(' · ').map((x) => `<span>${t(x)}</span>`).join(' <span class="piede__punto" aria-hidden="true">·</span> ')}</p>
  </div>
</footer>`;
}

/** Una voce delle briciole: il nome è quello del menu, se la pagina ci sta, altrimenti quello dato. */
export function briciola(sito, percorso, nome = '') {
  return { nome: nome || sito.menu.voci.find((v) => v.link === percorso)?.testo || percorso, percorso };
}

// I tipi di schema.org che descrivono una pagina: se la pagina ne porta già uno, è quello che si completa
// (una pagina con le domande frequenti è una FAQPage, non una WebPage con una FAQPage accanto).
const TIPI_PAGINA = ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'ItemPage', 'FAQPage'];

/**
 * Completa i dati strutturati di una pagina con ciò che vale per tutte: il nodo della pagina (titolo, descrizione,
 * lingua, immagine, a quale sito appartiene) e le briciole, cioè il percorso dalla pagina iniziale fin qui, che
 * Google mostra al posto dell'indirizzo. Le pagine senza dati strutturati (privacy, cookie) restano senza.
 */
function datiDiPagina(dati, { sito, meta, url, briciole }) {
  if (!dati.length) return dati;
  const d = sito.dominio;
  const tutti = [...dati];
  let percorso = null;
  if (briciole.length) {
    percorso = {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': `${url}#briciole`,
      itemListElement: [{ nome: sito.nome, percorso: '/' }, ...briciole].map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: piano(b.nome), item: d + b.percorso })),
    };
    tutti.push(percorso);
  }
  let nodo = tutti.find((x) => TIPI_PAGINA.includes(x['@type']) && (!x.url || x.url === url));
  if (!nodo) { nodo = { '@context': 'https://schema.org', '@type': 'WebPage' }; tutti.push(nodo); }
  // il nome è sempre il titolo della pagina, come in <title>; se la pagina ne aveva dato uno suo (il titolo che si
  // legge in cima), resta come titolo breve
  const suo = nodo.name && nodo.name !== piano(meta.titolo) ? nodo.name : '';
  Object.assign(nodo, {
    '@id': nodo['@id'] || `${url}#pagina`,
    url,
    name: piano(meta.titolo),
    ...(suo ? { headline: suo } : {}),
    description: piano(meta.descrizione),
    inLanguage: 'it-IT',
    isPartOf: { '@id': `${d}/#sito` },
    ...(meta.immagine ? { primaryImageOfPage: { '@type': 'ImageObject', url: d + meta.immagine } } : {}),
    ...(percorso ? { breadcrumb: { '@id': percorso['@id'] } } : {}),
  });
  return tutti;
}

// L'unico script in linea delle pagine: la Content-Security-Policy ammette solo lui, con la sua impronta
// (worker/intestazioni.mjs; se cambia, il build si ferma e dice quella nuova). Mette la classe "js" su <html> e, se la
// promozione è già finita (data-promo porta la sua fine), toglie data-promo prima che la pagina si disegni: la barra
// non compare nemmeno per un attimo e il suo spazio non c'è. Niente «<» qui dentro: il build lo legge fino al primo.
const SCRIPT_IN_LINEA = "(function(h){h.classList.add('js');var f=h.getAttribute('data-promo');if(f&&!(Date.parse(f)>Date.now()))h.removeAttribute('data-promo')})(document.documentElement)";

/**
 * La pagina intera.
 * @param {object} o
 * @param {object} o.sito       testi comuni
 * @param {object} o.meta       { titolo, descrizione, immagine, immagine_alt }
 * @param {string} o.percorso   indirizzo della pagina, per esempio "/"
 * @param {string} o.corpo      HTML del contenuto, tra testata e piè di pagina
 * @param {object} o.risorse    { css: [], js: [], precarica: [] } percorsi già con l'impronta
 * @param {object[]} o.dati     dati strutturati JSON-LD
 * @param {boolean} o.anteprima se vero, la pagina non va indicizzata
 * @param {string} o.classe     classe del <body>; `pagina-chiara` per le pagine senza foto in cima
 * @param {boolean} o.servizio  pagina di servizio (404, conferma): senza indirizzo canonico
 * @param {object[]} o.briciole il percorso dalla pagina iniziale a questa, lei compresa: [{ nome, percorso }]
 */
export function pagina({ sito, meta, percorso, corpo, risorse, dati = [], anteprima = true, classe = '', servizio = false, briciole = [] }) {
  const url = sito.dominio + percorso;
  // la barra della promozione (sito.promo la mette il build solo se la promo vale ancora): la sua fine sta anche su
  // <html>, dove la legge lo script in linea qui sotto per toglierla prima di disegnare la pagina, se è già passata
  const promo = barraPromo(sito.promo, percorso);
  dati = datiDiPagina(dati, { sito, meta, url, briciole });
  // le misure dell'immagine di anteprima le legge il build dal file: i social la mostrano grande solo se le conoscono
  const misure = (meta.immagine && risorse.misure?.(meta.immagine)) || null;
  // in anteprima la scheda del link punta all'indirizzo provvisorio, così immagine e titolo si vedono; canonical resta sul dominio vero (sito.json, dominio)
  const origine = (anteprima && risorse.origineAnteprima) || sito.dominio;
  const immagine = meta.immagine ? origine + meta.immagine : '';
  const ld = dati.length
    ? `<script type="application/ld+json">${JSON.stringify(dati.length === 1 ? dati[0] : { '@context': 'https://schema.org', '@graph': dati.map(({ '@context': _, ...d }) => d) }).replace(/</g, '\\u003c')}</script>`
    : '';
  return `<!doctype html>
<html lang="${esc(sito.lingua)}"${promo ? ` data-promo="${esc(sito.promo.fine)}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>${SCRIPT_IN_LINEA}</script>
<title>${esc(piano(meta.titolo))}</title>
<meta name="description" content="${esc(piano(meta.descrizione))}">
${anteprima ? '<meta name="robots" content="noindex, nofollow">\n' : '<meta name="robots" content="max-image-preview:large, max-snippet:-1">\n'}${servizio ? '' : `<link rel="canonical" href="${esc(url)}">
<link rel="alternate" hreflang="it" href="${esc(url)}">
<link rel="alternate" hreflang="x-default" href="${esc(url)}">`}
<meta name="theme-color" content="#0a1b45">
<meta property="og:type" content="website">
<meta property="og:locale" content="it_IT">
<meta property="og:site_name" content="${esc(sito.nome)}">
<meta property="og:title" content="${esc(piano(meta.titolo))}">
<meta property="og:description" content="${esc(piano(meta.descrizione))}">
${servizio ? '' : `<meta property="og:url" content="${esc(origine + percorso)}">`}
${immagine ? `<meta property="og:image" content="${esc(immagine)}">
${misure ? `<meta property="og:image:width" content="${misure[0]}">\n<meta property="og:image:height" content="${misure[1]}">\n` : ''}<meta property="og:image:alt" content="${esc(meta.immagine_alt || '')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(immagine)}">
` : ''}<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icona-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/icona-180.png">
<link rel="preload" href="/font/archivo-var.woff2" as="font" type="font/woff2" crossorigin>
${(risorse.precarica || []).join('\n')}
${risorse.css.map((h) => `<link rel="stylesheet" href="${h}">`).join('\n')}
${ld}
</head>
<body class="${esc(classe)}">
<a class="salta-al-contenuto" href="#contenuto">Vai al contenuto</a>
${promo}${promo ? '\n' : ''}${testata(sito)}
${corpo}
${piede(sito, percorso)}
${pillolaFissa(sito)}
${menu(sito, percorso)}
${finestraCamicia(sito)}
${foglioSimboli()}
${risorse.js.map((h) => `<script type="module" src="${h}"></script>`).join('\n')}
</body>
</html>
`;
}
