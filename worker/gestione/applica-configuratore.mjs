// Backoffice, «Camicia su misura» e «Promo e barra»: come le impostazioni salvate (worker/gestione/configuratore.mjs)
// cambiano le pagine del sito (worker/pagine.mjs). `c` è il contesto delle pagine (già copiato: si può cambiare),
// `dati` ciò che è nel database (worker/gestione/applica.mjs, leggiDati).
//   - il configuratore: prezzi, spedizioni, scelte, colli e consegne accesi, tessuti accesi, nomi sul sito
//     (src/configuratore/impostazioni.mjs);
//     le impostazioni vanno anche nella pagina, in un blocco di dati (#impostazioni-configuratore), così i conti della
//     pagina sono quelli del Worker (src/configuratore/ordine.mjs);
//   - la promo e la sua barra in cima a ogni pagina;
//   - il «A partire da 80 €» della pagina del su misura, se è ancora la cifra dei file, e nelle domande frequenti
//     cambiate dal backoffice la cifra del prezzo di partenza, che nel database è un segnaposto (PREZZO, sotto);
//   - nella scheda del su misura in pagina iniziale: la riga sotto il numero dei colli, se nomina un collo spento o
//     rinominato; i nomi nuovi delle personalizzazioni e dei campioni dei tessuti;
//   - le frasi delle condizioni di vendita con prezzi, sconti, promo, massimo e spedizioni (build/pagine.mjs le rifà con
//     i numeri in vigore, src/pagine/condizioni.mjs: qui si lascia nel contesto da quali numeri sono scritte).
// I testi della barra della promo li scrive il proprietario, con la promo.
// Senza impostazioni del configuratore cambia solo il segnaposto delle domande (con il prezzo dei file).
import contestoBuild from '../generato/contesto.json';
import { conImpostazioni, prezziDi, scelteLette, CHIAVI } from '../../src/configuratore/impostazioni.mjs';
import { DOMANDE, PARTI } from './sito-testi.mjs';

// I testi dei file, per riconoscere le cifre che sono ancora quelle di partenza. Il contesto del build non si cambia mai:
// la promo in vigore la tiene worker/pagine.mjs (per sapere quando la barra deve comparire o sparire, promoInCima).
const TESTI_FILE = contestoBuild.testiConfiguratore;

/**
 * Il prezzo di partenza nelle risposte delle domande frequenti (revisione dal telefono del 2026-12-09: cambiato il
 * prezzo, una risposta ritoccata dal backoffice diceva per sempre quello di prima, anche a Google). Nel database la
 * cifra scritta dopo «A partire da» è questo segnaposto (worker/gestione/sito.mjs lo mette salvando e lo toglie per
 * mostrarla); nelle pagine diventa il prezzo in vigore.
 */
export const PREZZO = '{prezzo}';
/** La risposta con il segnaposto al posto delle cifre `prezzi` scritte dopo «A partire da» («A partire da 85 €»). */
export function conSegnaposto(risposta, prezzi) {
  const cifre = [...new Set(prezzi.filter((n) => Number.isInteger(n) && n > 0).flatMap((n) => [String(n), n.toLocaleString('it-IT', { useGrouping: 'always' })]))];
  if (typeof risposta !== 'string' || !cifre.length) return risposta;
  return risposta.replace(new RegExp(`(a partire da\\s+)(${cifre.map((x) => x.replace('.', '\\.')).join('|')})(?=\\s*(€|euro\\b))`, 'gi'), `$1${PREZZO}`);
}
/** La risposta con il prezzo `prezzo` al posto del segnaposto. */
export const conPrezzo = (risposta, prezzo) => (typeof risposta === 'string' ? risposta.split(PREZZO).join(String(prezzo)) : risposta);

/**
 * I colli nominati in una frase (ids), dai loro nomi come parole intere, senza badare alle maiuscole: prima i nomi più
 * lunghi, così «Mezzo francese» non conta anche come «Francese».
 */
export function colliNominati(frase, opzioni) {
  return nominati(frase, opzioni).map((o) => o.id);
}

/** Le voci `voci` ({ nome }) nominate in `frase`, come colliNominati (a parità di lunghezza, vince la prima voce). */
function nominati(frase, voci) {
  let resto = String(frase || '').toLowerCase();
  const out = [];
  for (const o of [...voci].sort((a, b) => String(b.nome || '').length - String(a.nome || '').length)) {
    const nome = String(o.nome || '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!nome) continue;
    const parola = new RegExp(`(^|[^\\p{L}])${nome}(?![\\p{L}])`, 'gu');
    if (parola.test(resto)) { out.push(o); resto = resto.replace(parola, '$1 '); }
  }
  return out;
}

/**
 * Vero se la riga dei colli della scheda del su misura in pagina iniziale (`frase`, «Dal francese al coreano») va
 * nascosta: nomina un collo spento (`spenti`, Set di id), o uno rinominato (`nomi`: { id: nome sul sito }) con il nome
 * di prima. Un nome nuovo che contiene quello di prima («Coreano classico») conta come nome nuovo: prima la riga
 * riscritta con i nomi nuovi spariva lo stesso (verifica del 2026-12-09). `opzioni`: i colli dei file ({ id, nome }).
 */
export function rigaColliNascosta(frase, opzioni, spenti, nomi = {}) {
  if (!frase) return false;
  const rinominato = (o) => typeof nomi[o.id] === 'string' && nomi[o.id] && nomi[o.id] !== o.nome;
  // (prima i nomi nuovi: a parità di lunghezza, «coreano» scritto è il nome nuovo, non quello di prima)
  const voci = [
    ...opzioni.filter(rinominato).map((o) => ({ id: o.id, nome: nomi[o.id], vecchio: false })),
    ...opzioni.map((o) => ({ id: o.id, nome: o.nome, vecchio: rinominato(o) })),
  ];
  return nominati(frase, voci).some((v) => spenti.has(v.id) || v.vecchio);
}

export function applica(c, dati) {
  const imp = Object.fromEntries(Object.entries(dati?.impostazioni || {}).filter(([k, v]) => k.startsWith('configuratore.') && v !== null));
  if (Object.keys(imp).length) conLeImpostazioni(c, imp);
  // il segnaposto delle domande frequenti: il prezzo di partenza in vigore (o quello dei file)
  const base = prezziDi(c.testiConfiguratore || TESTI_FILE).base;
  for (const d of DOMANDE) {
    const dove = PARTI[d.parte]?.(c)?.domande;
    if (Array.isArray(dove?.voci) && dove.voci.some((v) => v?.risposta?.includes?.(PREZZO))) dove.voci = dove.voci.map((v) => ({ ...v, risposta: conPrezzo(v.risposta, base) }));
  }
  return null;
}

/** Le impostazioni del configuratore (`imp`: { chiave: valore }) nel contesto `c`. */
function conLeImpostazioni(c, imp) {
  // (testi e promo: quelli già passati da applica-sito.mjs, che viene prima, con i dati dell'azienda, i testi e le domande
  // cambiati dal backoffice: partendo da quelli dei file si perderebbero; revisione del 2026-12-09)
  const e = conImpostazioni(c.testiConfiguratore || TESTI_FILE, c.promo || contestoBuild.promo, imp);
  c.venditaFile = { testi: c.testiConfiguratore || TESTI_FILE, promo: c.promo || contestoBuild.promo };
  c.testiConfiguratore = e.testi;
  c.promo = e.promo;
  // l'id del tessuto di un campione della scheda del su misura in pagina iniziale (…/mini/t0101.webp)
  const idCampione = (x) => /\/mini\/([a-z0-9_-]+)\./.exec(String(x?.src || ''))?.[1] || '';
  if (e.tessutiSpenti.size) {
    c.tessuti = { ...c.tessuti, tessuti: c.tessuti.tessuti.filter((t) => !e.tessutiSpenti.has(t.id)) };
    // (e i campioni della scheda del su misura in pagina iniziale: un tessuto spento non si mostra)
    if (Array.isArray(c.camicia?.campioni)) c.camicia.campioni = c.camicia.campioni.filter((x) => ![...e.tessutiSpenti].some((id) => String(x.src).includes(`/mini/${id}.`)));
  }
  // i nomi sul sito dei tessuti (proprietario, 2026-12-09): nel configuratore e nei campioni della scheda
  if (e.nomiTessuti.size) {
    c.tessuti = { ...c.tessuti, tessuti: c.tessuti.tessuti.map((t) => (e.nomiTessuti.has(t.id) ? { ...t, nome: e.nomiTessuti.get(t.id) } : t)) };
    if (Array.isArray(c.camicia?.campioni)) c.camicia.campioni = c.camicia.campioni.map((x) => (e.nomiTessuti.has(idCampione(x)) ? { ...x, nome: e.nomiTessuti.get(idCampione(x)) } : x));
  }
  const s = c.testiHome?.porta_su_misura?.scelte;
  const scelte = scelteLette(imp[CHIAVI.scelte], TESTI_FILE);
  // la riga sotto il numero dei colli, nella scheda del su misura in pagina iniziale («Dal francese al coreano»): se
  // nomina un collo spento, o rinominato, non si mostra (src/parti/sezioni.mjs, portaSuMisura); il numero lo conta già
  // il build
  // (la pagina del backoffice lo dice accanto alla riga: worker/gestione/sito.mjs, nonSiVedono)
  const colli = s?.colli;
  const opzioniCollo = TESTI_FILE.scheda.camicia.campi.find((x) => x.nome === 'collo')?.opzioni || [];
  if (colli?.dettaglio && rigaColliNascosta(colli.dettaglio, opzioniCollo, e.colliSpenti, scelte.nomi.colli)) colli.dettaglio = '';
  // le personalizzazioni rinominate: nella scheda il loro nome nuovo, al posto di quello scritto per il cliente
  // (dettagli_nomi). Due voci con un nome solo («Interno di collo e polsi»): se una cambia nome, l'altra torna al suo
  const nomiP = scelte.nomi.personalizzazioni;
  if (s && Object.keys(nomiP).length) {
    const dn = { ...(s.dettagli_nomi || {}) };
    for (const [nome, nuovo] of Object.entries(nomiP)) {
      const prima = dn[nome];
      dn[nome] = nuovo;
      if (prima) for (const [altro, x] of Object.entries(dn)) if (altro !== nome && x === prima && !nomiP[altro]) delete dn[altro];
    }
    s.dettagli_nomi = dn;
    // il riquadro delle iniziali («EDR iniziali»): il nome nuovo, minuscolo come gli altri riquadri
    if (nomiP.iniziali && s.iniziali) s.iniziali = { ...s.iniziali, nome: nomiP.iniziali.charAt(0).toLocaleLowerCase('it') + nomiP.iniziali.slice(1) };
  }
  // (src/pagine/configuratore.mjs lo scrive nella pagina come dati, non come script)
  c.impostazioniConfiguratore = imp;
  // il prezzo «a partire da» della pagina del su misura, dove dice ancora quello dei file (le domande cambiate dal
  // backoffice hanno il segnaposto: applica, sopra)
  const prima = prezziDi(TESTI_FILE).base, dopo = e.testi.scheda.prezzi.base;
  if (prima !== dopo && c.testi?.suMisura) {
    const m = c.testi.suMisura;
    if (m.prezzo?.cifra === `${prima} €`) m.prezzo.cifra = `${dopo} €`;
    for (const q of m.domande?.voci || []) if (q?.risposta === `A partire da ${prima} €.`) q.risposta = `A partire da ${dopo} €.`;
  }
}
