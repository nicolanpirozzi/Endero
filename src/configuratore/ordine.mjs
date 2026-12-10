// Le regole dell'ordine del configuratore (proprietario, 2026-11-25): cosa si può scegliere, cosa manca, quanto costa.
// Le usano la pagina mentre si compila (prezzo in vista, avvisi sotto i campi) e il Worker quando l'ordine arriva:
// il prezzo che conta è sempre quello rifatto dal Worker. Opzioni, prezzi e frasi stanno in
// contenuti/it/configuratore.json; qui c'è solo la logica.
//
// I dati arrivano "piatti", come li manda un modulo: un nome di campo, un valore di testo.
//   quantita, tessuto, collo,
//   taschino (si|no) + taschino_tessuto, asola (si|no) + asola_colore, bottone (tinta|contrasto|personalizzato),
//   filato_bottone (un colore, o vuoto), iniziali (si|no) + iniziali_posizione + iniziali_lettere + iniziali_colore,
//   interno_collo, interno_polso, polsino, fintone (standard|personalizzato) + …_tessuto,
//   le dodici misure, nome, telefono, email,
//   spedizione (ritiro|sette|cinque|ue_quindici|ue_sette) + paese, destinatario, indirizzo, cap, citta, provincia (solo
//   Italia), note_consegna, privacy; codice (il codice sconto, se c'è).
//
// Prezzo (parole sue): «prezzo base 90 euro, con 1 personalizzazione 100 euro, con 3 personalizzazioni 120 euro, con
// tutte le personalizzazioni 150 euro»; dal 2026-11-28 la base è 80 euro («Prezzo di partenza camicia 80 euro»), il
// resto non cambia. Le personalizzazioni sono le nove voci segnate in configuratore.json: taschino, asola colorata,
// bottone non tinta su tinta, filato bottone, iniziali, interno collo, interno polso, polsino, fintone (dal
// 2026-12-03, «Sì, come le altre»); con due si paga come con una (confermato il 2026-11-26), da tre a otto come con
// tre, con tutte e nove 150 euro.
// Più camicie in un ordine, anche diverse (2026-11-28, «Anche diverse»): con lo script arrivano in `camicie`, un elenco
// di camicie piatte; senza script c'è una camicia sola, nei campi piatti. Misure, dati e spedizione valgono per tutte.
// Sconti per quantità (2026-11-28, «Applica tu una logica sensata»; sua scelta, rivista il 29): da 3 camicie −10%, da 4 −15%, da 10
// −20%, contando tutte le camicie dell'ordine; durante la Promo Natale (contenuti/it/promo.json) da 5 camicie −30%.
// Lo sconto vale sulle camicie, non sulla spedizione, e si applica al prezzo di ogni camicia: con prezzi in euro interi
// e percentuali intere i centesimi tornano esatti (80 € −15% = 68 €; 150 € −15% = 127,50 €). I conti sono in centesimi.
// Spedizione: «5 gg lavorativi 15 euro… oppure 7 gg lavorativi 30 euro (spedizione gratis sopra 200 euro di spesa)»:
// gratis da 200 euro di camicie compresi (confermato dal proprietario il 2026-11-26). Dal 2026-12-08 anche nell'Unione
// Europea: 15 giorni lavorativi 30 euro, 7 giorni lavorativi 50 euro, gratis da 300 euro; le soglie si contano dopo
// tutti gli sconti, codice compreso («Dopo tutti gli sconti»).
// Codice sconto (2026-12-08): in percentuale, a importo fisso o spedizione gratuita. La percentuale si somma a quella
// per quantità o della Promo («Somma semplice»: −30% e −10% fanno −40%); l'importo fisso si toglie dalle camicie già
// scontate. La spesa minima del codice si guarda sulle camicie scontate prima del codice (interpretazione nostra).
// Esistenza, scadenza e usi del codice li controlla il Worker (worker/codici.mjs): qui arriva già letto.

import testiFile from '../../contenuti/it/configuratore.json';
import promoFile from '../../contenuti/it/promo.json';
import { controlla, senzaInvisibili } from '../controlli.mjs';
import { conImpostazioni, FRASI } from './impostazioni.mjs';

// Prezzi, sconti, spedizioni, scelte accese e promo si cambiano dal backoffice (2026-12-08, src/configuratore/
// impostazioni.mjs): qui valgono quelli «in vigore», che `usaImpostazioni` mette al posto di quelli dei file. La pagina li
// legge dal blocco #impostazioni-configuratore (scritto dal Worker con la pagina), il Worker dal database a ogni ordine.
// Senza impostazioni restano quelli dei file. Ciò che non si cambia dal backoffice (misure, colori) resta dei file.
let testi = testiFile;
let promo = promoFile;
let S = testi.scheda;
let CAMPI = S.camicia.campi;
let SPENTE = new Set();          // le personalizzazioni spente dal backoffice
let TESSUTI_SPENTI = new Set();
let COLLI_SPENTI = new Set();
let CONSEGNE_SPENTE = new Set();
const CAMPI_FILE = testiFile.scheda.camicia.campi;
const campo = (nome) => CAMPI.find((c) => c.nome === nome);
const campoFile = (nome) => CAMPI_FILE.find((c) => c.nome === nome);
const pulito = (v) => senzaInvisibili(v).replace(/\s+/g, ' ').trim();
const ID = /^[a-z0-9_-]{1,32}$/;

/** I testi del configuratore in vigore (configuratore.json con le impostazioni del backoffice). */
export let TESTI = testi;
/** I nomi delle voci che fanno salire il prezzo, nell'ordine della pagina (solo quelle accese). */
export let PERSONALIZZAZIONI = [];
export const MISURE = testiFile.scheda.misure.campi;
export const COLORI = testiFile.scheda.colori_filo;
/** I modi di consegna accesi (quelli spenti dal backoffice non ci sono). */
export let SPEDIZIONI = S.spedizione.opzioni;
/** Tutti i modi di consegna dei file, anche quelli spenti: per leggere gli ordini già fatti (nome e dettaglio del modo). */
export const SPEDIZIONI_TUTTE = testiFile.scheda.spedizione.opzioni;
/** I Paesi dove si spedisce ({ id, nome, zona, cap }: solo quelli delle zone con una consegna accesa) e le zone
 *  ({ italia: { gratis_da }, ue: { gratis_da } }). */
export let PAESI = S.spedizione.paesi;
/** Tutti i Paesi dei file: per gli ordini già fatti (il nome del Paese di un indirizzo, la correzione di un indirizzo). */
export const PAESI_TUTTI = testiFile.scheda.spedizione.paesi;
export let ZONE = S.spedizione.zone;
/** I campi di una camicia (il passo Camicia, con i sotto-campi), nell'ordine della pagina: tutti, anche quelli spenti dal
 *  backoffice (il Worker li legge per accorgersi di una scelta spenta mentre la pagina era aperta). */
export const CAMPI_CAMICIA = CAMPI_FILE.flatMap((c) => [c.nome, ...(c.se_si || []).map((f) => f.nome)]);
/** Quante camicie diverse al più in un ordine. */
export const MASSIMO_CAMICIE = testiFile.scheda.carrello.massimo;
/** Quante camicie in tutto, al più, si ordinano online: oltre si chiede un'offerta dedicata (proprietario, 2026-11-29:
 *  «Contattaci per ordini superiori ai 100 pz per un'offerta dedicata», «Si ferma: solo contatto»). */
export let MASSIMO_PEZZI = S.carrello.massimo_pezzi;
export let PROMO = promo;

/**
 * Mette in vigore le impostazioni del backoffice (`grezze`: { chiave: valore }, come nel database; {} per tornare ai
 * file). Il Worker la chiama a ogni ordine, subito prima delle regole.
 */
export function usaImpostazioni(grezze = {}) {
  const e = conImpostazioni(testiFile, promoFile, grezze);
  testi = TESTI = e.testi;
  promo = PROMO = e.promo;
  S = testi.scheda;
  CAMPI = S.camicia.campi;
  PERSONALIZZAZIONI = CAMPI.filter((c) => c.personalizzazione).map((c) => c.nome);
  SPEDIZIONI = S.spedizione.opzioni;
  PAESI = S.spedizione.paesi;
  ZONE = S.spedizione.zone;
  MASSIMO_PEZZI = S.carrello.massimo_pezzi;
  SPENTE = e.personalizzazioniSpente;
  TESSUTI_SPENTI = e.tessutiSpenti;
  COLLI_SPENTI = e.colliSpenti;
  CONSEGNE_SPENTE = e.consegneSpente;
}
// nella pagina del configuratore le impostazioni arrivano con l'HTML (un blocco di dati, non uno script)
usaImpostazioni((() => {
  try { return typeof document === 'undefined' ? {} : JSON.parse(document.getElementById('impostazioni-configuratore')?.textContent || '{}'); } catch { return {}; }
})());
// Le province italiane, sigla e nome (per il campo «Provincia»). Il nome serve a chi scrive «Roma» al posto di «RM»:
// con il campo fermo a due lettere restava «RO», che è Rovigo, e l'ordine partiva così (revisione del 2026-11-26).
const PROVINCE_NOMI = {
  AG: 'Agrigento', AL: 'Alessandria', AN: 'Ancona', AO: 'Aosta', AP: 'Ascoli Piceno', AQ: "L'Aquila", AR: 'Arezzo', AT: 'Asti', AV: 'Avellino',
  BA: 'Bari', BG: 'Bergamo', BI: 'Biella', BL: 'Belluno', BN: 'Benevento', BO: 'Bologna', BR: 'Brindisi', BS: 'Brescia', BT: 'Barletta-Andria-Trani',
  BZ: 'Bolzano', CA: 'Cagliari', CB: 'Campobasso', CE: 'Caserta', CH: 'Chieti', CL: 'Caltanissetta', CN: 'Cuneo', CO: 'Como', CR: 'Cremona',
  CS: 'Cosenza', CT: 'Catania', CZ: 'Catanzaro', EN: 'Enna', FC: 'Forlì-Cesena', FE: 'Ferrara', FG: 'Foggia', FI: 'Firenze', FM: 'Fermo',
  FR: 'Frosinone', GE: 'Genova', GO: 'Gorizia', GR: 'Grosseto', IM: 'Imperia', IS: 'Isernia', KR: 'Crotone', LC: 'Lecco', LE: 'Lecce', LI: 'Livorno',
  LO: 'Lodi', LT: 'Latina', LU: 'Lucca', MB: 'Monza-Brianza', MC: 'Macerata', ME: 'Messina', MI: 'Milano', MN: 'Mantova', MO: 'Modena',
  MS: 'Massa-Carrara', MT: 'Matera', NA: 'Napoli', NO: 'Novara', NU: 'Nuoro', OR: 'Oristano', PA: 'Palermo', PC: 'Piacenza', PD: 'Padova',
  PE: 'Pescara', PG: 'Perugia', PI: 'Pisa', PN: 'Pordenone', PO: 'Prato', PR: 'Parma', PT: 'Pistoia', PU: 'Pesaro-Urbino', PV: 'Pavia', PZ: 'Potenza',
  RA: 'Ravenna', RC: 'Reggio Calabria', RE: 'Reggio Emilia', RG: 'Ragusa', RI: 'Rieti', RM: 'Roma', RN: 'Rimini', RO: 'Rovigo', SA: 'Salerno',
  SI: 'Siena', SO: 'Sondrio', SP: 'La Spezia', SR: 'Siracusa', SS: 'Sassari', SU: 'Sud Sardegna', SV: 'Savona', TA: 'Taranto', TE: 'Teramo',
  TN: 'Trento', TO: 'Torino', TP: 'Trapani', TR: 'Terni', TS: 'Trieste', TV: 'Treviso', UD: 'Udine', VA: 'Varese', VB: 'Verbano-Cusio-Ossola',
  VC: 'Vercelli', VE: 'Venezia', VI: 'Vicenza', VR: 'Verona', VT: 'Viterbo', VV: 'Vibo Valentia',
};
const PROVINCE = new Set(Object.keys(PROVINCE_NOMI));
const soloLettere = (v) => pulito(v).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z]/g, '');
// il nome intero e, per le province con più città nel nome, ognuna («Monza», «Forlì», «Pesaro»); più qualche modo di dire
const PER_NOME = new Map(Object.entries(PROVINCE_NOMI).flatMap(([s, n]) => [n, ...(n.includes('-') ? n.split('-') : [])].map((x) => [soloLettere(x), s])));
for (const [nome, s] of [['Monza e Brianza', 'MB'], ['Monza e della Brianza', 'MB'], ['Pesaro e Urbino', 'PU'], ['Massa e Carrara', 'MS'], ['Verbania', 'VB'],
  ["Reggio nell'Emilia", 'RE'], ['Reggio di Calabria', 'RC'], ['Aquila', 'AQ'], ['Spezia', 'SP'], ["Valle d'Aosta", 'AO'], ['Bolzano Bozen', 'BZ'], ['Carbonia', 'SU']]) PER_NOME.set(soloLettere(nome), s);
/** Il nome di una provincia dalla sua sigla («NA» → «Napoli»), '' se la sigla non c'è. */
export const nomeProvincia = (sigla) => PROVINCE_NOMI[sigla] || '';
/** La sigla di una provincia scritta come sigla («na», «NA») o per esteso («Napoli»); vuota se non la si riconosce. */
export function provincia(v) {
  const s = pulito(v).toUpperCase();
  return PROVINCE.has(s) ? s : (PER_NOME.get(soloLettere(v)) || '');
}

/** Il Paese di consegna scritto nel modulo; l'Italia se non c'è (una pagina di prima del 2026-12-08 non lo manda).
 *  null se non è uno dei Paesi dove si spedisce (anche l'Italia, con le spedizioni in Italia spente). */
export function paeseDi(d) {
  const v = pulito(d?.paese).toUpperCase();
  if (!v) return PAESI.find((p) => p.id === 'IT') || null;
  return PAESI.find((p) => p.id === v) || null;
}

// La forma del CAP in ogni Paese dell'Unione (dopo pulisciCap: maiuscole, spazi semplici). Dove si scrive con la sigla
// del Paese davanti («LV-1010») la sigla è facoltativa.
const FORMA_CAP = {
  AT: /^\d{4}$/, BE: /^\d{4}$/, BG: /^\d{4}$/, CY: /^\d{4}$/, HR: /^\d{5}$/, DK: /^\d{4}$/, EE: /^\d{5}$/, FI: /^\d{5}$/,
  FR: /^\d{5}$/, DE: /^\d{5}$/, GR: /^\d{3} ?\d{2}$/, IE: /^[A-Z]\d[\dW] ?[A-Z\d]{4}$/, IT: /^\d{5}$/, LV: /^(LV-?)?\d{4}$/,
  LT: /^(LT-?)?\d{5}$/, LU: /^(L-?)?\d{4}$/, MT: /^[A-Z]{3} ?\d{2,4}$/, NL: /^\d{4} ?[A-Z]{2}$/, PL: /^\d{2}-?\d{3}$/,
  PT: /^\d{4}-?\d{3}$/, CZ: /^\d{3} ?\d{2}$/, RO: /^\d{6}$/, SK: /^\d{3} ?\d{2}$/, SI: /^(SI-?)?\d{4}$/, ES: /^\d{5}$/,
  SE: /^\d{3} ?\d{2}$/, HU: /^\d{4}$/,
};
// Le zone fuori dall'area doganale e IVA dell'Unione, dove una spedizione diventa un'esportazione (dogana, dazi): non ci
// si spedisce (interpretazione nostra, da far vedere al proprietario). Per Paese, l'inizio del CAP (solo cifre).
const FUORI = {
  ES: ['35', '38', '51', '52'],          // Canarie, Ceuta, Melilla
  FR: ['97', '986', '987', '988'],       // dipartimenti d'oltremare, Wallis e Futuna, Polinesia, Nuova Caledonia
  FI: ['22'],                            // Åland
  DE: ['78266', '27498'],                // Büsingen, Helgoland
  GR: ['63086'],                         // Monte Athos
  DK: ['39'],                            // Groenlandia (le Fær Øer hanno tre cifre e non passano già)
  IT: ['23041', '22061', '4789', '00120'], // Livigno, Campione d'Italia, San Marino, Città del Vaticano
};
/** Il CAP come si scrive: maiuscole, uno spazio solo tra i pezzi. */
export const pulisciCap = (v) => pulito(v).toUpperCase().replace(/\s+/g, ' ');
/** Il CAP per il Paese `paese` (un elemento di PAESI): '' se va bene, 'forma' se non ha la forma giusta, 'fuori' se
 *  è in una zona dove non si spedisce. */
export function capGiusto(v, paese) {
  const c = pulisciCap(v);
  if (!paese || !(FORMA_CAP[paese.id] || /^\d{5}$/).test(c)) return 'forma';
  const cifre = c.replace(/^[A-Z]+-?/, '').replace(/\D/g, '');
  return (FUORI[paese.id] || []).some((x) => cifre.startsWith(x)) ? 'fuori' : '';
}

/** Un codice sconto come si confronta: maiuscole, senza spazi. */
export const normaleCodice = (v) => pulito(v).toUpperCase().replace(/\s+/g, '');
/** La forma di un codice sconto: da 3 a 24 tra lettere, cifre e trattini, che comincia con una lettera o una cifra. */
export const FORMA_CODICE = /^[A-Z0-9][A-Z0-9-]{2,23}$/;

/**
 * L'avviso di una misura sbagliata. Dal 2026-12-10 le misure non hanno un minimo (proprietario: «Elimina le min e le
 * max le arrotondi per eccesso», alla decina sopra): va un numero più grande di zero e fino al massimo, con al più
 * due decimali. Tre frasi, ognuna vera per ciò che si è scritto: zero o un numero con il meno → «più grande di zero»;
 * un numero sopra il massimo → «fino a 30»; il resto («41 cm», «,5», «0,001») → «Scrivi solo il numero, al più con due
 * decimali: per esempio 12,5.» (12,5 va in tutti i campi: il massimo più basso è il polso, 20). Il massimo si scrive all'italiana, con la virgola, se mai avrà un decimale. È l'unico posto in cui si
 * scrive: la pagina lo mostra sotto il campo, il Worker lo rimanda a chi ordina senza script. `v`: ciò che si è
 * scritto, già pulito.
 */
export function erroreMisura(m, v = '') {
  const t = pulito(String(v)).replace(',', '.');
  const x = Number(t);
  if (/^[-−–]/.test(t) || (t !== '' && x === 0)) return S.misure.errore_zero;
  if (Number.isFinite(x) && x > m.max) return S.misure.errore_misura.replace('{max}', String(m.max).replace('.', ','));
  return S.misure.errore_numero;
}

/** Un numero scritto con la virgola o con il punto; NaN se non è un numero. */
export function numero(v) {
  const s = pulito(v).replace(',', '.');
  return /^\d{1,3}(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

/** Quali personalizzazioni ha l'ordine (i nomi dei campi). */
export function personalizzazioni(o) {
  const attive = {
    taschino: o.taschino === 'si',
    asola: o.asola === 'si',
    bottone: !!o.bottone && o.bottone !== 'tinta',
    // ripulito come in controllaOrdine e ordinePulito: uno spazio solo non è un colore, e non deve far salire il prezzo
    filato_bottone: !!pulito(o.filato_bottone),
    iniziali: o.iniziali === 'si',
    interno_collo: o.interno_collo === 'personalizzato',
    interno_polso: o.interno_polso === 'personalizzato',
    polsino: o.polsino === 'personalizzato',
    fintone: o.fintone === 'personalizzato',
  };
  return PERSONALIZZAZIONI.filter((n) => attive[n]);
}

/** Il prezzo di una camicia con `n` personalizzazioni. */
export function prezzoCamicia(n) {
  const p = S.prezzi;
  // («tutte» sono quelle accese: proprietario, 2026-12-08, «Con tutte quelle accese»)
  if (PERSONALIZZAZIONI.length && n >= PERSONALIZZAZIONI.length) return p.tutte;
  let prezzo = p.base;
  for (const s of p.scaglioni) if (n >= s.da) prezzo = s.prezzo;
  return prezzo;
}

/** Le camicie dell'ordine: l'elenco `camicie` (con lo script) o la camicia dei campi piatti (senza). */
export function camicieDi(d) {
  return Array.isArray(d?.camicie) && d.camicie.length ? d.camicie : [d || {}];
}

/** Quante camicie di una voce: la quantità scritta, o 1 se non è un numero giusto. */
const quanteDi = (c) => {
  const q = Number.parseInt(c?.quantita, 10);
  return Number.isFinite(q) && q >= 1 ? q : 1;
};

/** La Promo Natale vale in questo momento (`adesso` in millisecondi; di serie, ora). Una promo creata dal backoffice
 *  può avere anche un `inizio`. */
export function promoAttiva(adesso = Date.now()) {
  return promo.attiva !== false && !(adesso < Date.parse(promo.inizio)) && adesso < Date.parse(promo.fine);
}

/**
 * Lo sconto per `n` camicie nell'ordine: { percento, promo } (percento 0 se non c'è sconto; promo vero se è quello
 * della Promo Natale).
 */
export function sconto(n, adesso = Date.now()) {
  let percento = 0;
  for (const x of S.prezzi.sconti || []) if (n >= x.da && x.sconto > percento) percento = x.sconto;
  const conPromo = promoAttiva(adesso) && n >= promo.da && promo.sconto > percento;
  // (con la promo, anche il suo nome: dal backoffice cambia, e l'ordine salvato dice quale era)
  return conPromo ? { percento: promo.sconto, promo: true, nome: promo.nome } : { percento, promo: false };
}

/** La soglia della spedizione gratuita di un modo, in centesimi (Italia 200 €, Unione Europea 300 €). */
export const sogliaGratis = (modo) => (ZONE[modo?.zona]?.gratis_da ?? ZONE.italia.gratis_da) * 100;

/**
 * I conti dell'ordine, in centesimi. `spedizione` è null finché non si è scelto tra ritiro e spedizione.
 *   righe       una per camicia: { personalizzazioni, prezzo (euro, a listino), unitario (centesimi, scontato), quantita, importo }
 *   quantita    tutte le camicie dell'ordine
 *   sconto      { percento, promo, importo }: lo sconto per quantità o della Promo (importo: quanto toglie)
 *   percento    lo sconto in percentuale sulle camicie, codice compreso (quello che si scrive accanto al prezzo)
 *   codice      il codice sconto applicato, o null: { codice, tipo, valore, importo (quanto toglie dalle camicie),
 *               spedizione (vero se rende gratuita la spedizione) }; se c'era ma non vale per questo ordine,
 *               { codice, …, applicato: false, minimo, motivo }: 'minimo' (la spesa non arriva al suo minimo),
 *               'totale' (si pagherebbe meno di 50 centesimi), 'aumenta' (con il codice la spesa scende sotto la
 *               soglia della spedizione gratuita e si paga di più), 'inutile' (non toglie niente: la spedizione
 *               gratuita con il ritiro, o quando è già gratis)
 *   pieno       le camicie a listino; capi: le camicie scontate; risparmio: la differenza
 *   spedizione, gratis, totale
 * `codice` è il codice letto dal Worker: { codice, tipo: 'percento'|'importo'|'spedizione', valore (percento, o
 * centesimi), minimo (centesimi, 0 se non c'è) }.
 */
/** Il totale più piccolo che si paga con carta, in centesimi (Stripe vuole almeno 50 centesimi in euro). */
export const MINIMO_PAGAMENTO = 50;

export function conti(d, { adesso = Date.now(), codice = null } = {}) {
  const lista = camicieDi(d);
  const quantita = lista.reduce((n, c) => n + quanteDi(c), 0);
  const sc = sconto(quantita, adesso);
  const base = lista.map((c) => {
    const quante = personalizzazioni(c);
    return { personalizzazioni: quante, prezzo: prezzoCamicia(quante.length), quantita: quanteDi(c) };
  });
  const pieno = base.reduce((t, r) => t + r.prezzo * 100 * r.quantita, 0);
  // le camicie scontate prima del codice: su queste si guarda la spesa minima del codice
  const primaDelCodice = base.reduce((t, r) => t + r.prezzo * (100 - sc.percento) * r.quantita, 0);
  const valido = !!codice && ['percento', 'importo', 'spedizione'].includes(codice.tipo);
  const minimo = valido ? Math.max(0, Math.round(Number(codice.minimo) || 0)) : 0;
  const applicato = valido && primaDelCodice >= minimo;
  const piu = applicato && codice.tipo === 'percento' ? Math.max(0, Math.min(100, Math.round(Number(codice.valore) || 0))) : 0;
  const percento = Math.min(100, sc.percento + piu);
  const righe = base.map((r) => {
    const unitario = r.prezzo * (100 - percento);
    return { ...r, unitario, importo: unitario * r.quantita };
  });
  let capi = righe.reduce((t, r) => t + r.importo, 0);
  if (applicato && codice.tipo === 'importo') capi -= Math.min(capi, Math.max(0, Math.round(Number(codice.valore) || 0)));
  const modo = SPEDIZIONI.find((x) => x.id === d?.spedizione);
  const spedizioneGratis = applicato && codice.tipo === 'spedizione';
  const gratis = !!modo && modo.prezzo > 0 && (spedizioneGratis || capi >= sogliaGratis(modo));
  const spedizione = modo ? (gratis ? 0 : modo.prezzo * 100) : null;
  // un codice che porterebbe il totale sotto il minimo che si paga con carta (Stripe: 50 centesimi) non vale per questo
  // ordine: i conti tornano quelli senza codice, e il codice dice perché
  const no = (motivo, senza = conti(d, { adesso })) => ({ ...senza, codice: { codice: codice.codice, tipo: codice.tipo, valore: codice.valore, importo: 0, spedizione: false, applicato: false, minimo, motivo } });
  if (applicato && capi + (spedizione || 0) < MINIMO_PAGAMENTO) return no('totale');
  // un codice si applica solo se fa risparmiare: uno sconto che porta la spesa sotto la soglia della spedizione
  // gratuita farebbe pagare di più, e un codice di spedizione gratuita con il ritiro, o con la spedizione già gratis,
  // non toglie niente e si consumerebbe lo stesso (revisione del 2026-12-08; le soglie restano dopo tutti gli sconti,
  // come ha scelto il proprietario). Finché non si è scelto come avere le camicie, il confronto aspetta
  if (applicato && spedizione !== null) {
    const senza = conti(d, { adesso });
    if (capi + spedizione >= senza.totale) return no(capi + spedizione > senza.totale ? 'aumenta' : 'inutile', senza);
  }
  const daCodice = !valido ? null : applicato
    ? { codice: codice.codice, tipo: codice.tipo, valore: codice.valore, importo: primaDelCodice - capi, spedizione: spedizioneGratis }
    : { codice: codice.codice, tipo: codice.tipo, valore: codice.valore, importo: 0, spedizione: false, applicato: false, minimo, motivo: 'minimo' };
  return {
    righe, quantita, sconto: { ...sc, importo: pieno - primaDelCodice }, percento, codice: daCodice,
    pieno, capi, risparmio: pieno - capi, spedizione, gratis, totale: capi + (spedizione || 0),
  };
}

const scritturaEuro = new Map();
/** Un importo in centesimi come si scrive: «80 €», «127,50 €». */
export function euro(centesimi) {
  const n = Math.round(Number(centesimi) || 0);
  const decimali = n % 100 ? 2 : 0;
  if (!scritturaEuro.has(decimali)) scritturaEuro.set(decimali, new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: decimali, maximumFractionDigits: decimali }));
  return scritturaEuro.get(decimali).format(n / 100);
}

/** Le lettere delle iniziali: maiuscole, senza spazi né punti. */
export const lettere = (v) => pulito(v).toUpperCase().replace(/[\s.]/g, '');

/**
 * Controlla una camicia: i campi del passo Camicia. Restituisce { campo: frase } (vuoto se va bene). Il bottone su
 * richiesta e il massimo di camicie si guardano sull'ordine intero (controllaOrdine), non qui.
 * @param {object} d   la camicia, piatta (i campi della pagina)
 * @param {object} [quali]  { tessuti: un Set con gli id dei tessuti che esistono (solo il Worker lo passa) }
 */
export function controllaCamicia(d, { tessuti = null } = {}) {
  const e = {};
  const E = S.errori;
  const tessuto = (nome) => {
    const v = pulito(d[nome]);
    // (un tessuto spento dal backoffice mentre la pagina era aperta: lo si dice, invece di «scegli un tessuto»)
    if (v && TESSUTI_SPENTI.has(v)) e[nome] = FRASI.tessuto_spento;
    else if (!v || !ID.test(v) || (tessuti && !tessuti.has(v))) e[nome] = E[nome] || E.tessuto;
  };
  const tra = (nome, opzioni) => { if (!opzioni.some((x) => x.id === d[nome])) e[nome] = E[nome] || E.scelta; };
  // Una personalizzazione spenta dal backoffice: nella pagina non c'è, e vale solo com'è senza (nessun valore, o quello
  // di partenza); una scelta diversa arriva da una pagina aperta prima che si spegnesse, e l'ordine si ferma lì.
  const spenta = (nome, ...senza) => {
    if (!SPENTE.has(nome)) return false;
    const v = typeof d[nome] === 'string' ? pulito(d[nome]) : d[nome];
    if (!(v === undefined || v === null || v === '' || senza.includes(v))) e[nome] = FRASI.scelta_spenta;
    return true;
  };
  const c = campoFile('quantita');
  const q = pulito(d.quantita);
  // (tante cifre quante ne ha il massimo: oltre 100 non è un errore del campo, è l'offerta dedicata)
  if (!/^\d+$/.test(q) || q.length > String(c.max).length || Number(q) < c.min || Number(q) > c.max) e.quantita = E.quantita;
  tessuto('tessuto');
  if (COLLI_SPENTI.has(d.collo)) e.collo = FRASI.scelta_spenta; else tra('collo', campo('collo').opzioni);
  if (spenta('taschino', 'no')) { /* resta senza */ } else if (d.taschino === 'si') tessuto('taschino_tessuto'); else if (d.taschino !== 'no') e.taschino = E.scelta;
  if (spenta('asola', 'no')) { /* resta senza */ } else if (d.asola === 'si') tra('asola_colore', COLORI); else if (d.asola !== 'no') e.asola = E.scelta;
  if (!spenta('bottone', campoFile('bottone').predefinita || 'tinta')) tra('bottone', campoFile('bottone').opzioni);
  if (!spenta('filato_bottone') && pulito(d.filato_bottone)) tra('filato_bottone', COLORI);
  if (spenta('iniziali', 'no')) { /* resta senza */ } else if (d.iniziali === 'si') {
    tra('iniziali_posizione', campoFile('iniziali').se_si[0].opzioni);
    if (!/^\p{L}{1,3}$/u.test(lettere(d.iniziali_lettere))) e.iniziali_lettere = E.iniziali_lettere;
    tra('iniziali_colore', COLORI);
  } else if (d.iniziali !== 'no') e.iniziali = E.scelta;
  for (const nome of ['interno_collo', 'interno_polso', 'polsino', 'fintone']) {
    if (spenta(nome, 'standard')) continue;
    // (una pagina rimasta aperta da prima del 3 dicembre non manda il fintone: era standard, e l'ordine non si ferma
    // su una voce che quella pagina non ha)
    if (nome === 'fintone' && (d[nome] === undefined || d[nome] === null || d[nome] === '')) continue;
    if (d[nome] === 'personalizzato') tessuto(`${nome}_tessuto`); else if (d[nome] !== 'standard') e[nome] = E.scelta;
  }
  return e;
}

/**
 * Il bottone che si fa solo su richiesta (il personalizzato, dal 2026-11-29; prima «Ordine minimo 600 pz»): basta una
 * camicia dell'ordine che lo ha e l'ordine online si ferma. La frase da mostrare, '' se va bene.
 */
export function bottoneSuRichiesta(lista) {
  // il bottone personalizzato si fa solo su richiesta (proprietario, 2026-11-29: «Solo su richiesta»; prima si ordinava
  // da 600 pezzi, ma oltre 100 camicie si chiede un'offerta e online non sarebbe mai arrivato)
  const quali = new Set(campoFile('bottone').opzioni.filter((o) => o.su_richiesta).map((o) => o.id));
  return lista.some((c) => quali.has(c?.bottone)) ? S.errori.bottone_richiesta : '';
}
/** Quante camicie in tutto, sommando le quantità valide. */
export const pezziDi = (lista) => lista.reduce((t, c) => t + quanteDi(c), 0);

/**
 * Controlla un passo, o tutto l'ordine. Restituisce { campo: frase } per ciò che non va (vuoto se va tutto bene).
 * Con più camicie (`d.camicie`), quelle che non vanno sono in `camicie`: un elenco con, per ogni camicia, i suoi
 * { campo: frase } (o, se le camicie sono zero o troppe, una frase sola); il bottone su richiesta è in `bottone`, le
 * camicie oltre MASSIMO_PEZZI in `pezzi`.
 * @param {object} d        i dati piatti del modulo (e `camicie`, se ce ne sono più d'una)
 * @param {object} [quali]  { passo: 'camicia'|'misure'|'dati'|'spedizione'|'pagamento' (niente: tutti),
 *                           tessuti: un Set con gli id dei tessuti che esistono (solo il Worker lo passa) }
 */
export function controllaOrdine(d, { passo = '', tessuti = null } = {}) {
  const e = {};
  const E = S.errori;
  const tutto = !passo;

  if (tutto || passo === 'camicia') {
    if (Array.isArray(d.camicie)) {
      const lista = d.camicie.map((c) => (c && typeof c === 'object' && !Array.isArray(c) ? c : {}));
      if (!lista.length || lista.length > MASSIMO_CAMICIE) e.camicie = E.camicie_troppe.replace('{n}', MASSIMO_CAMICIE);
      else {
        const per = lista.map((c) => controllaCamicia(c, { tessuti }));
        if (per.some((x) => Object.keys(x).length)) e.camicie = per;
        const b = bottoneSuRichiesta(lista);
        if (b) e.bottone = b;
        if (pezziDi(lista) > MASSIMO_PEZZI) e.pezzi = E.pezzi_troppi;
      }
    } else {
      Object.assign(e, controllaCamicia(d, { tessuti }));
      const b = !e.bottone ? bottoneSuRichiesta([d]) : '';
      if (b) e.bottone = b;
      if (!e.quantita && pezziDi([d]) > MASSIMO_PEZZI) e.pezzi = E.pezzi_troppi;
    }
  }
  if (tutto || passo === 'misure') {
    for (const m of MISURE) {
      const v = pulito(d[m.nome]);
      if (!v) { e[m.nome] = E.misura_vuota; continue; }
      const n = numero(v);
      if (!(n > 0 && n <= m.max)) e[m.nome] = erroreMisura(m, v);
    }
  }
  if (tutto || passo === 'dati') {
    for (const nome of ['nome', 'telefono', 'email']) {
      const frase = controlla(nome, d[nome], { obbligatorio: true });
      if (frase) e[nome] = frase;
    }
  }
  if (tutto || passo === 'spedizione') {
    const modo = SPEDIZIONI.find((s) => s.id === d.spedizione);
    const paese = paeseDi(d);
    // (un modo spento dal backoffice mentre la pagina era aperta: lo si dice, invece di «scegli ritiro o spedizione»)
    if (!modo) e.spedizione = CONSEGNE_SPENTE.has(d.spedizione) ? FRASI.consegna_spenta : E.spedizione;
    else if (modo.prezzo > 0 || modo.giorni) {
      // il Paese, e un modo di spedire che vale per il suo Paese (senza script si vedono tutti i modi)
      if (!paese) e.paese = E.paese;
      else if (modo.zona && modo.zona !== paese.zona) e.spedizione = E.spedizione_paese;
      Object.assign(e, controllaIndirizzo(d, paese));
    }
  }
  if (tutto || passo === 'pagamento') {
    if (!(d.privacy === 'si' || d.privacy === 'on' || d.privacy === true)) e.privacy = E.privacy;
    // il codice sconto, se c'è: qui solo la forma (se esiste, se vale ancora, lo dice il Worker)
    const cod = normaleCodice(d.codice);
    if (cod && !FORMA_CODICE.test(cod)) e.codice = E.codice;
  }
  return e;
}

/**
 * L'indirizzo di consegna: chi riceve, via, CAP (per il Paese `paese`, un elemento di PAESI_TUTTI), città, provincia
 * (in Italia), note. { campo: frase } per ciò che non va. Lo usano controllaOrdine e la correzione di un ordine già fatto
 * nel backoffice (worker/gestione/ordini-cambia.mjs), che non guarda se il suo modo di consegna è ancora acceso.
 */
export function controllaIndirizzo(d, paese) {
  const e = {};
  const E = S.errori;
  const chi = controlla('nome', d.destinatario, { obbligatorio: true });
  if (chi) e.destinatario = chi;
  const via = pulito(d.indirizzo).replace(/[\s,]+$/, '');
  if (via.length < 5 || !/\p{L}/u.test(via) || /https?:|www\./i.test(via)) e.indirizzo = E.indirizzo;
  const cap = paese ? capGiusto(d.cap, paese) : 'forma';
  if (cap === 'fuori') e.cap = E.cap_escluso;
  else if (cap) e.cap = !paese || paese.id === 'IT' ? E.cap : E.cap_estero.replace('{esempio}', paese.cap);
  const citta = controlla('citta', d.citta, { obbligatorio: true });
  if (citta) e.citta = citta;
  if (paese?.id === 'IT' && !provincia(d.provincia)) e.provincia = E.provincia;
  if (/https?:|www\./i.test(pulito(d.note_consegna))) e.note_consegna = E.note_consegna;
  return e;
}

/** Una camicia ripulita: solo i campi che contano per le scelte fatte (il tessuto del taschino sparisce se il taschino
 *  è «no»), numeri al posto dei testi. */
export function camiciaPulita(d) {
  return {
    quantita: quanteDi(d),
    tessuto: pulito(d.tessuto),
    collo: d.collo,
    taschino: d.taschino === 'si' ? { tessuto: pulito(d.taschino_tessuto) } : null,
    asola: d.asola === 'si' ? { colore: d.asola_colore } : null,
    // (con il bottone spento dal backoffice la pagina non lo manda: è quello di partenza, tinta su tinta)
    bottone: d.bottone || campoFile('bottone').predefinita || 'tinta',
    filato_bottone: pulito(d.filato_bottone) || null,
    iniziali: d.iniziali === 'si' ? { posizione: d.iniziali_posizione, lettere: lettere(d.iniziali_lettere), colore: d.iniziali_colore } : null,
    interno_collo: d.interno_collo === 'personalizzato' ? { tessuto: pulito(d.interno_collo_tessuto) } : null,
    interno_polso: d.interno_polso === 'personalizzato' ? { tessuto: pulito(d.interno_polso_tessuto) } : null,
    polsino: d.polsino === 'personalizzato' ? { tessuto: pulito(d.polsino_tessuto) } : null,
    fintone: d.fintone === 'personalizzato' ? { tessuto: pulito(d.fintone_tessuto) } : null,
  };
}

/**
 * L'ordine ripulito, come lo salva e lo manda il Worker: le camicie (camiciaPulita), le misure, il cliente, la
 * spedizione e i conti (in centesimi). Da chiamare dopo `controllaOrdine` senza errori.
 */
export function ordinePulito(d, { adesso = Date.now(), codice = null } = {}) {
  const o = {
    camicie: camicieDi(d).map(camiciaPulita),
    misure: Object.fromEntries(MISURE.map((m) => [m.nome, numero(d[m.nome])])),
    cliente: { nome: pulito(d.nome), telefono: pulito(d.telefono), email: pulito(d.email) },
    spedizione: { modo: d.spedizione },
  };
  const modo = SPEDIZIONI.find((s) => s.id === d.spedizione);
  if (modo && (modo.prezzo > 0 || modo.giorni)) {
    const paese = paeseDi(d) || PAESI[0] || PAESI_TUTTI[0];
    o.spedizione.indirizzo = {
      destinatario: pulito(d.destinatario), indirizzo: pulito(d.indirizzo).replace(/[\s,]+$/, ''), cap: pulisciCap(d.cap), citta: pulito(d.citta),
      provincia: paese.id === 'IT' ? provincia(d.provincia) : '', paese: paese.id, note: pulito(d.note_consegna),
    };
  }
  o.conti = conti(d, { adesso, codice });
  return o;
}

/** Il nome del Paese di un indirizzo salvato («FR» → «Francia»); l'Italia per gli ordini di prima del 2026-12-08. */
export const nomePaese = (id) => (PAESI_TUTTI.find((p) => p.id === (id || 'IT')) || { nome: id }).nome;

/**
 * Un ordine salvato prima del 2026-11-28 (una camicia sola nei campi in cima, conti in euro) nella forma di oggi
 * (`camicie`, conti in centesimi). Quelli nuovi passano come sono.
 */
export function ordineDiOggi(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o.camicie)) return o;
  const { quantita, tessuto, collo, taschino, asola, bottone, filato_bottone, iniziali, interno_collo, interno_polso, polsino, fintone = null, conti: c = {}, ...resto } = o;
  const q = Number(quantita) || 1;
  const prezzo = Number(c.camicia) || 0;
  return {
    ...resto,
    camicie: [{ quantita: q, tessuto, collo, taschino, asola, bottone, filato_bottone, iniziali, interno_collo, interno_polso, polsino, fintone }],
    conti: {
      righe: [{ personalizzazioni: c.personalizzazioni || [], prezzo, unitario: prezzo * 100, quantita: q, importo: prezzo * 100 * q }],
      quantita: q, sconto: { percento: 0, promo: false }, pieno: prezzo * 100 * q, capi: prezzo * 100 * q, risparmio: 0,
      spedizione: c.spedizione === null || c.spedizione === undefined ? null : Number(c.spedizione) * 100, gratis: !!c.gratis,
      totale: Math.round((Number(c.totale) || 0) * 100),
    },
  };
}
