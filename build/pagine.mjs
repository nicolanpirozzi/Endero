// Le pagine del sito: chi le chiama passa tutto ciò che serve (testi, foto, risorse) e riceve l'HTML di ogni pagina.
// Le usano il build (build/costruisci.mjs, che le scrive in dist/) e il Worker (worker/pagine.mjs, che le rifà quando
// dal backoffice cambia qualcosa): per questo qui non si leggono file né si guarda l'orologio del computer.
import home from '../src/pagine/home.mjs';
import paginaSuMisura from '../src/pagine/su-misura.mjs';
import paginaConfiguratore from '../src/pagine/configuratore.mjs';
import paginaCollezione, { paginaCapo, paginaCategoria, indirizzoCapo, indirizzoCategoria } from '../src/pagine/collezione.mjs';
import paginaCultura, { PERCORSO as PERCORSO_CULTURA } from '../src/pagine/chi-siamo.mjs';
import paginaRivenditori, { PERCORSO as PERCORSO_RIVENDITORI } from '../src/pagine/rivenditori.mjs';
import paginaDoveSiamo from '../src/pagine/dove-siamo.mjs';
import paginaLegale from '../src/pagine/legale.mjs';
import semplice from '../src/pagine/semplice.mjs';
import { chiusureDa, giornoInItalia } from '../src/parti/orari.mjs';

// gli elenchi delle foto, cartella per cartella: se cambiano le foto di una pagina, cambia la sua data (mappa del sito)
export const FOTO = { collezione: 'public/foto/collezione/foto.json', artigianato: 'public/foto/artigianato/foto.json', sede: 'public/foto/sede/foto.json', suMisura: 'public/foto/su-misura/foto.json' };

/** La barra della promozione in cima a ogni pagina: solo se la promo è «attiva» e la sua «fine» non è ancora passata. */
export const promoInCima = (promo, adesso) => (promo?.attiva && promo.barra && adesso < Date.parse(promo.fine) ? promo : null);

/**
 * Tutte le pagine: [{ percorso, file, html, fonti, mappa }]. `fonti`: i testi e gli elenchi di foto da cui dipende
 * (per la data della mappa del sito); `mappa`: falso per le pagine che non vanno nella mappa (grazie, 404).
 * @param {object} c  { sito, promo, testiHome, servizio, testi, prodotti, testiConfiguratore, tessuti, camicia, risorsa, base, anteprima }
 * @param {number} adesso  l'ora per la barra della promo (millisecondi)
 */
export function pagineDelSito(c, adesso) {
  const { testiHome, servizio, testi, prodotti, testiConfiguratore, tessuti, camicia, risorsa, anteprima } = c;
  // le misure delle immagini di anteprima: nel build una funzione che legge il file; nel Worker (contesto.json) l'elenco
  // di quelle lette dal build, che qui torna una funzione (senza, ogni pagina rifatta dal Worker si fermava con un errore)
  const base = typeof c.base?.misure === 'function' ? c.base : { ...c.base, misure: (indirizzo) => c.base?.misure?.[indirizzo] || null };
  const sito = { ...c.sito, promo: promoInCima(c.promo, adesso) };
  // le chiusure della sede scritte dal backoffice (worker/gestione/applica-sito.mjs): solo quelle che non sono finite
  if (c.sito.chiusure) Object.assign(sito, { oggi: giornoInItalia(adesso), chiusure: chiusureDa(c.sito.chiusure, giornoInItalia(adesso)) });
  const uscita = [];
  const genera = (percorso, html, fonti = [], { mappa = true, file = '' } = {}) => uscita.push({ percorso, file: file || (percorso === '/' ? 'index.html' : percorso.slice(1) + 'index.html'), html, fonti, mappa });
  genera('/', home({
    sito,
    testi: testiHome,
    cultura: testi.cultura,
    suMisura: testi.suMisura,
    configuratore: testiConfiguratore,
    camicia: camicia.ferma,
    campioni: camicia.campioni,
    quantiTessuti: tessuti.tessuti.length,
    rivenditori: testi.rivenditori,
    prodotti,
    collezione: testi.collezione,
    anteprima,
    risorse: {
      ...base,
      js: [risorsa.sito, risorsa.apertura],
      precarica: ['<link rel="preload" href="/film/film.json" as="fetch" crossorigin>'],
    },
  }), ['home.json', 'collezione.json', 'chi-siamo.json', 'configuratore.json', 'tessuti.json', 'su-misura.json', 'diventa-rivenditore.json', 'prodotti.json', FOTO.collezione, FOTO.artigianato]);
  genera('/camicie-su-misura/', paginaSuMisura({ sito, testi: testi.suMisura, risorse: base, anteprima }), ['su-misura.json', FOTO.sede, FOTO.suMisura]);
  genera('/camicie-su-misura/configuratore/', paginaConfiguratore({ sito, testi: testiConfiguratore, tessuti, camicia, risorse: base, anteprima }), ['configuratore.json', 'tessuti.json']);
  genera('/collezione/', paginaCollezione({ sito, testi: testi.collezione, prodotti, risorse: base, anteprima }), ['collezione.json', 'prodotti.json', FOTO.collezione]);
  // una pagina per ogni categoria della collezione che ha i suoi testi (collezione.json, "categorie") e almeno una foto
  const visti = new Set();
  for (const tipo of testi.collezione.lookbook.tipi) {
    if (!testi.collezione.categorie?.[tipo.id] || !sito.foto.collezione || !testi.collezione.look.some((k) => k.tipo === tipo.id)) continue;
    visti.add(tipo.id);
    genera(indirizzoCategoria(tipo.id), paginaCategoria({ sito, testi: testi.collezione, tipo, risorse: base, anteprima }), ['collezione.json', FOTO.collezione]);
  }
  for (const capo of prodotti) {
    // l'indirizzo del capo diventa una cartella: solo minuscole, cifre e trattini, e mai due uguali
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(capo.slug || '')) throw new Error(`prodotti.json: slug non valido per "${capo.nome}": "${capo.slug}"`);
    if (visti.has(capo.slug)) throw new Error(`prodotti.json: slug doppio, o uguale al nome di una categoria: "${capo.slug}"`);
    visti.add(capo.slug);
  }
  for (const capo of prodotti) genera(indirizzoCapo(capo), paginaCapo({ sito, testi: testi.collezione, capo, risorse: base, anteprima }), ['prodotti.json']);
  genera(PERCORSO_CULTURA, paginaCultura({ sito, testi: testi.cultura, nastro: testiHome.nastro, richiamo: testi.rivenditori.richiami.cultura, risorse: base, anteprima }), ['chi-siamo.json', FOTO.artigianato]);
  genera(PERCORSO_RIVENDITORI, paginaRivenditori({ sito, testi: testi.rivenditori, nastro: testiHome.nastro, risorse: base, anteprima }), ['diventa-rivenditore.json', FOTO.sede]);
  genera('/dove-siamo/', paginaDoveSiamo({ sito, testi: testi.doveSiamo, risorse: base, anteprima }), ['dove-siamo.json', FOTO.sede]);
  genera('/privacy/', paginaLegale({ sito, testi: testi.legale, quale: 'privacy', risorse: base, anteprima }), ['legale.json']);
  genera('/cookie/', paginaLegale({ sito, testi: testi.legale, quale: 'cookie', risorse: base, anteprima }), ['legale.json']);
  genera('/condizioni-di-vendita/', paginaLegale({ sito, testi: testi.legale, quale: 'condizioni', percorso: '/condizioni-di-vendita/', risorse: base, anteprima }), ['legale.json']);
  genera('/grazie/', semplice({ sito, testi: servizio.grazie, percorso: '/grazie/', risorse: base }), [], { mappa: false });
  genera('/404', semplice({ sito, testi: servizio.non_trovata, percorso: '/404', risorse: base }), [], { mappa: false, file: '404.html' });
  return uscita;
}
