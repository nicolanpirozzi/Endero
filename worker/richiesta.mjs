// I campi di una richiesta dei moduli del sito (presa misure, messaggio, rivenditore): come si puliscono e come si
// controllano. Le stesse regole per il modulo pubblico (worker/index.js, contatto) e per la correzione dal backoffice
// (worker/gestione/richieste.mjs: proprietario, 2026-12-09, «Tutto quello che è presente sul sito può essere…
// aggiornato, modificato e cancellato»). Le frasi degli avvisi sono quelle di src/controlli.mjs.
// Questo file non è il punto d'ingresso del Worker: può esportare anche costanti.
import rivenditori from '../contenuti/it/diventa-rivenditore.json';
import { controlla, senzaInvisibili, testi as avvisi } from '../src/controlli.mjs';

export const TIPI_RICHIESTA = ['presa-misure', 'contatto', 'rivenditore'];
export const FASCE = ['Mattina', 'Pomeriggio', 'Indifferente'];
// i campi propri delle richieste dei rivenditori: nomi, scelte ammesse e lunghezze vengono dai contenuti della pagina,
// così modulo e Worker non si possono disallineare. Quelli comuni hanno già le loro colonne.
const COMUNI = ['nome', 'telefono', 'email', 'messaggio'];
export const CAMPI_RIVENDITORE = rivenditori.modulo.campi.filter((c) => !COMUNI.includes(c.nome));
// le lunghezze dei campi comuni (le stesse del modulo)
export const MASSIMI = { tipo: 40, nome: 120, telefono: 40, email: 160, giorno: 10, fascia: 40, messaggio: 2000 };

const GIORNO = /^\d{4}-\d{2}-\d{2}$/;
/** Vero se la data esiste davvero (non basta la forma AAAA-MM-GG). */
export function dataVera(s) {
  if (!GIORNO.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Solo testo (mai file), senza caratteri di controllo né invisibili (arrivano incollando dalla rubrica del telefono),
 * tagliato alla lunghezza prevista. '' per ciò che non è testo.
 */
export function pulisci(valore, max, righe = false) {
  if (typeof valore !== 'string') return '';
  const v = senzaInvisibili(valore);
  const pulito = righe ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : v.replace(/[\u0000-\u001F\u007F]+/g, ' ');
  return pulito.trim().slice(0, max);
}

/**
 * I campi comuni puliti: { tipo, nome, telefono, email, giorno, fascia, messaggio }. `leggi(nome)` dà il valore scritto
 * (dal modulo o dal corpo della richiesta). Un tipo, una fascia o un giorno che non vanno diventano vuoti (il tipo:
 * «contatto»).
 */
export function comuniPuliti(leggi) {
  const r = {
    tipo: pulisci(leggi('tipo'), MASSIMI.tipo),
    nome: pulisci(leggi('nome'), MASSIMI.nome),
    telefono: pulisci(leggi('telefono'), MASSIMI.telefono),
    email: pulisci(leggi('email'), MASSIMI.email),
    giorno: pulisci(leggi('giorno'), MASSIMI.giorno),
    fascia: pulisci(leggi('fascia'), MASSIMI.fascia),
    messaggio: pulisci(leggi('messaggio'), MASSIMI.messaggio, true),
  };
  if (!TIPI_RICHIESTA.includes(r.tipo)) r.tipo = 'contatto';
  if (!FASCE.includes(r.fascia)) r.fascia = '';
  if (!dataVera(r.giorno)) r.giorno = '';
  return r;
}

/**
 * Ciò che non va nei campi comuni, nell'ordine del modulo: { campo: frase } (vuoto se va tutto bene). `paese`: il Paese
 * del telefono (conta solo nel modulo dei rivenditori, gli altri sono italiani). `giornoDiPrima`: il giorno già salvato,
 * che resta buono anche se ormai è passato (una correzione dal backoffice di una richiesta vecchia); un giorno nuovo
 * deve essere da oggi in poi.
 */
export function sbagliComuni(r, { paese = '', giornoDiPrima = null } = {}) {
  const e = {};
  const prova = (campo, valore, contesto) => { const t = controlla(campo, valore, contesto); if (t) e[campo] = t; };
  prova('nome', r.nome);
  prova('telefono', r.telefono, { paese });
  prova('email', r.email, { obbligatorio: r.tipo === 'rivenditore' });
  prova('messaggio', r.messaggio, { obbligatorio: r.tipo === 'contatto' });
  if (r.tipo === 'presa-misure' && !(giornoDiPrima !== null && r.giorno === giornoDiPrima)) prova('giorno', r.giorno);
  return e;
}

/**
 * I campi propri di un rivenditore: solo quelli previsti, con le loro lunghezze e scelte. `leggi(nome)` dà un valore,
 * `tutti(nome)` l'elenco delle scelte (le caselle «Cosa ti interessa»). `diPrima`: i dettagli già salvati (una correzione
 * dal backoffice): una scelta che non c'è più fra quelle del modulo resta buona se era già scelta («Marchio», diventato
 * «Brand» il 28 novembre); una nuova deve essere fra quelle di oggi.
 */
export function dettagliRivenditore(leggi, tutti, { diPrima = {} } = {}) {
  const d = {};
  for (const c of CAMPI_RIVENDITORE) {
    const prima = diPrima?.[c.nome];
    if (c.tipo === 'scelta-multipla') {
      const gia = Array.isArray(prima) ? prima : [];
      d[c.nome] = [...new Set(tutti(c.nome).filter((v) => typeof v === 'string' && (c.opzioni.includes(v) || gia.includes(v))))];
    } else if (c.tipo === 'scelta-singola') {
      const v = leggi(c.nome);
      d[c.nome] = typeof v === 'string' && (c.opzioni.includes(v) || (v !== '' && v === prima)) ? v : '';
    } else d[c.nome] = pulisci(leggi(c.nome), c.max || 160, c.tipo === 'area');
  }
  return d;
}

/**
 * Ciò che non va nei campi di un rivenditore, nell'ordine del modulo: { campo: frase }. Listino e condizioni partono
 * per email, quindi l'email serve (la guarda sbagliComuni); qui città, Paese, partita IVA, sito e almeno un interesse.
 */
export function sbagliRivenditore(d) {
  const e = {};
  for (const [campo, contesto] of [['citta'], ['nazione'], ['partita_iva', { paese: d.nazione }], ['profilo']]) {
    const t = controlla(campo, d[campo], contesto);
    if (t) e[campo] = t;
  }
  const interesse = CAMPI_RIVENDITORE.find((c) => c.nome === 'interesse');
  if (interesse && !d.interesse.length) e.interesse = interesse.errore || avvisi.scelta;
  return e;
}
