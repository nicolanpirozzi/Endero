// Pagina /chi-siamo/: come lavora Endero e i suoi valori. È nata come /storia/, poi /cultura-e-artigianato/
// (punto 10 della direzione creativa); dal 2026-11-19 il proprietario la chiama "Chi siamo", e "Cultura e artigianato"
// resta come riga piccola sopra il titolo. Gli stessi capitoli della pagina iniziale, qui a foto e testo alternati;
// il nastro dei fatti, fermo, con il richiamo ai rivenditori sotto "2.500 negozi serviti".
import { esc, t, attesa, foto, nascosta } from '../parti/base.mjs';
import { pagina, briciola } from '../parti/telaio.mjs';
import { eroePagina, intesta, nastroFermo, chiusura, datiBase } from '../parti/sezioni.mjs';

export const PERCORSO = '/chi-siamo/';

/**
 * Il capitolo che nella pagina non si ripete perché ha la foto dell'apertura (oggi «coppole»): il suo numero, o -1.
 * Lo decidono le foto di partenza; quando il backoffice cambia le foto resta lo stesso capitolo (il riquadro, non il
 * file: worker/gestione/applica-sezioni.mjs lo fissa in `capitolo_saltato` prima di cambiarle).
 */
export function capitoloSaltato(c) {
  return (c.capitoli || []).findIndex((k) => k.immagine && c.eroe?.immagine && k.immagine.file === c.eroe.immagine.file);
}

export default function paginaCultura({ sito, testi: c, nastro, richiamo, risorse, anteprima }) {
  // la foto che fa da apertura alla pagina non si ripete tra i capitoli; i numeri si contano su quelli che restano.
  // Qui il riquadro è sempre orizzontale (quattro per tre), anche sul telefono: basta il ritaglio orizzontale
  const salta = c.capitolo_saltato ?? capitoloSaltato(c);
  const visti = c.capitoli.filter((k, i) => i !== salta);
  const capitoli = visti.map((k, i) => `<article class="capitolo">
      <div class="capitolo__foto">${foto(k.immagine, sito.foto?.artigianato, { sizes: '(max-width: 899px) 100vw, 55vw', verticale: false }) || attesa({ nota: k.foto, tono: 'scuro', etichetta: sito.foto_in_arrivo })}</div>
      <div class="capitolo__testo">
        <p class="capitolo__etichetta">${String(i + 1).padStart(2, '0')}</p>
        <h2 class="titolo">${t(k.titolo)}</h2>
        <p class="testo">${t(k.testo)}</p>
      </div>
    </article>`).join('\n    ');
  // (le sezioni che il backoffice può nascondere: «Mostra sul sito», src/sezioni-sito.mjs)
  const vede = (sezione) => !nascosta(sito, `chi-siamo:${sezione}`);
  const corpo = `<main>
  ${eroePagina(c.eroe, sito)}
  ${vede('nastro') ? nastroFermo(nastro, { posto: c.fatti.richiamo_posto ?? nastro.indexOf(c.fatti.richiamo_dopo), testo: richiamo.testo, href: richiamo.href }) : ''}
  <div class="corpo">
    ${vede('introduzione') ? `<section class="sezione">
      ${intesta(c.introduzione)}
    </section>` : ''}
    ${vede('capitoli') ? `<section class="capitoli" aria-label="${esc(c.introduzione.titolo)}">
    ${capitoli}
    </section>` : ''}
    ${vede('chiusura') ? chiusura(c.chiusura, sito, { href: sito.testata.prenota_link }) : ''}
  </div>
</main>`;
  const d = sito.dominio;
  const dati = [
    ...datiBase(sito, c.meta),
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: c.eroe.titolo, url: d + PERCORSO, about: { '@id': `${d}/#organizzazione` }, isPartOf: { '@id': `${d}/#sito` } },
  ];
  return pagina({ sito, meta: c.meta, percorso: PERCORSO, corpo, risorse, anteprima, dati, classe: 'pagina-cultura', briciole: [briciola(sito, PERCORSO)] });
}
