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
//   spedizione (ritiro|cinque|sette) + destinatario, indirizzo, cap, citta, provincia, note_consegna, privacy.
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
// gratis da 200 euro di camicie compresi (confermato dal proprietario il 2026-11-26), contati dopo lo sconto (quello
// che il cliente spende davvero: interpretazione nostra).

import testi from '../../contenuti/it/configuratore.json';
import promo from '../../contenuti/it/promo.json';
import { controlla, senzaInvisibili } from '../controlli.mjs';

const S = testi.scheda;
const CAMPI = S.camicia.campi;
const campo = (nome) => CAMPI.find((c) => c.nome === nome);
const pulito = (v) => senzaInvisibili(v).replace(/\s+/g, ' ').trim();
const ID = /^[a-z0-9_-]{1,32}$/;

/** I nomi delle voci che fanno salire il prezzo, nell'ordine della pagina. */
export const PERSONALIZZAZIONI = CAMPI.filter((c) => c.personalizzazione).map((c) => c.nome);
export const MISURE = S.misure.campi;
export const COLORI = S.colori_filo;
export const SPEDIZIONI = S.spedizione.opzioni;
/** I campi di una camicia (il passo Camicia, con i sotto-campi), nell'ordine della pagina. */
export const CAMPI_CAMICIA = CAMPI.flatMap((c) => [c.nome, ...(c.se_si || []).map((f) => f.nome)]);
/** Quante camicie diverse al più in un ordine. */
export const MASSIMO_CAMICIE = S.carrello.massimo;
/** Quante camicie in tutto, al più, si ordinano online: oltre si chiede un'offerta dedicata (proprietario, 2026-11-29:
 *  «Contattaci per ordini superiori ai 100 pz per un'offerta dedicata», «Si ferma: solo contatto»). */
export const MASSIMO_PEZZI = S.carrello.massimo_pezzi;
export const PROMO = promo;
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
/** La sigla di una provincia scritta come sigla («na», «NA») o per esteso («Napoli»); vuota se non la si riconosce. */
export function provincia(v) {
  const s = pulito(v).toUpperCase();
  return PROVINCE.has(s) ? s : (PER_NOME.get(soloLettere(v)) || '');
}

/**
 * L'avviso di una misura fuori dai limiti, con i decimali scritti all'italiana («tra 5 e 24,5»: i massimi del
 * proprietario, 2026-12-08, hanno il mezzo centimetro). Lo stesso testo lo scrive il build nella pagina
 * (`campoMisura` in src/pagine/configuratore.mjs): le due scritture devono restare uguali.
 */
export function erroreMisura(m) {
  const cifra = (n) => String(n).replace('.', ',');
  return S.misure.errore_misura.replace('{min}', cifra(m.min)).replace('{max}', cifra(m.max));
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
  if (n >= PERSONALIZZAZIONI.length) return p.tutte;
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

/** La Promo Natale vale in questo momento (`adesso` in millisecondi; di serie, ora). */
export function promoAttiva(adesso = Date.now()) {
  return promo.attiva !== false && adesso < Date.parse(promo.fine);
}

/**
 * Lo sconto per `n` camicie nell'ordine: { percento, promo } (percento 0 se non c'è sconto; promo vero se è quello
 * della Promo Natale).
 */
export function sconto(n, adesso = Date.now()) {
  let percento = 0;
  for (const x of S.prezzi.sconti || []) if (n >= x.da && x.sconto > percento) percento = x.sconto;
  const conPromo = promoAttiva(adesso) && n >= promo.da && promo.sconto > percento;
  return { percento: conPromo ? promo.sconto : percento, promo: conPromo };
}

/**
 * I conti dell'ordine, in centesimi. `spedizione` è null finché non si è scelto tra ritiro e spedizione.
 *   righe       una per camicia: { personalizzazioni, prezzo (euro, a listino), unitario (centesimi, scontato), quantita, importo }
 *   quantita    tutte le camicie dell'ordine
 *   sconto      { percento, promo }
 *   pieno       le camicie a listino; capi: le camicie scontate; risparmio: la differenza
 *   spedizione, gratis, totale
 */
export function conti(d, { adesso = Date.now() } = {}) {
  const lista = camicieDi(d);
  const quantita = lista.reduce((n, c) => n + quanteDi(c), 0);
  const sc = sconto(quantita, adesso);
  const righe = lista.map((c) => {
    const quante = personalizzazioni(c);
    const prezzo = prezzoCamicia(quante.length);
    const q = quanteDi(c);
    const unitario = prezzo * (100 - sc.percento);
    return { personalizzazioni: quante, prezzo, unitario, quantita: q, importo: unitario * q };
  });
  const pieno = righe.reduce((t, r) => t + r.prezzo * 100 * r.quantita, 0);
  const capi = righe.reduce((t, r) => t + r.importo, 0);
  const modo = SPEDIZIONI.find((x) => x.id === d?.spedizione);
  const gratis = !!modo && modo.prezzo > 0 && capi >= S.spedizione.gratis_da * 100;
  const spedizione = modo ? (gratis ? 0 : modo.prezzo * 100) : null;
  return { righe, quantita, sconto: sc, pieno, capi, risparmio: pieno - capi, spedizione, gratis, totale: capi + (spedizione || 0) };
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
    if (!v || !ID.test(v) || (tessuti && !tessuti.has(v))) e[nome] = E[nome] || E.tessuto;
  };
  const tra = (nome, opzioni) => { if (!opzioni.some((x) => x.id === d[nome])) e[nome] = E[nome] || E.scelta; };
  const c = campo('quantita');
  const q = pulito(d.quantita);
  // (tante cifre quante ne ha il massimo: oltre 100 non è un errore del campo, è l'offerta dedicata)
  if (!/^\d+$/.test(q) || q.length > String(c.max).length || Number(q) < c.min || Number(q) > c.max) e.quantita = E.quantita;
  tessuto('tessuto');
  tra('collo', campo('collo').opzioni);
  if (d.taschino === 'si') tessuto('taschino_tessuto'); else if (d.taschino !== 'no') e.taschino = E.scelta;
  if (d.asola === 'si') tra('asola_colore', COLORI); else if (d.asola !== 'no') e.asola = E.scelta;
  tra('bottone', campo('bottone').opzioni);
  if (pulito(d.filato_bottone)) tra('filato_bottone', COLORI);
  if (d.iniziali === 'si') {
    tra('iniziali_posizione', campo('iniziali').se_si[0].opzioni);
    if (!/^\p{L}{1,3}$/u.test(lettere(d.iniziali_lettere))) e.iniziali_lettere = E.iniziali_lettere;
    tra('iniziali_colore', COLORI);
  } else if (d.iniziali !== 'no') e.iniziali = E.scelta;
  for (const nome of ['interno_collo', 'interno_polso', 'polsino', 'fintone']) {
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
  const quali = new Set(campo('bottone').opzioni.filter((o) => o.su_richiesta).map((o) => o.id));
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
      if (!(n >= m.min && n <= m.max)) e[m.nome] = erroreMisura(m);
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
    if (!modo) e.spedizione = E.spedizione;
    else if (modo.prezzo > 0 || modo.giorni) {
      const chi = controlla('nome', d.destinatario, { obbligatorio: true });
      if (chi) e.destinatario = chi;
      const via = pulito(d.indirizzo);
      if (via.length < 5 || !/\p{L}/u.test(via) || /https?:|www\./i.test(via)) e.indirizzo = E.indirizzo;
      if (!/^\d{5}$/.test(pulito(d.cap))) e.cap = E.cap;
      const citta = controlla('citta', d.citta, { obbligatorio: true });
      if (citta) e.citta = citta;
      if (!provincia(d.provincia)) e.provincia = E.provincia;
      if (/https?:|www\./i.test(pulito(d.note_consegna))) e.note_consegna = E.note_consegna;
    }
  }
  if (tutto || passo === 'pagamento') {
    if (!(d.privacy === 'si' || d.privacy === 'on' || d.privacy === true)) e.privacy = E.privacy;
  }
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
    bottone: d.bottone,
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
export function ordinePulito(d, { adesso = Date.now() } = {}) {
  const o = {
    camicie: camicieDi(d).map(camiciaPulita),
    misure: Object.fromEntries(MISURE.map((m) => [m.nome, numero(d[m.nome])])),
    cliente: { nome: pulito(d.nome), telefono: pulito(d.telefono), email: pulito(d.email) },
    spedizione: { modo: d.spedizione },
  };
  const modo = SPEDIZIONI.find((s) => s.id === d.spedizione);
  if (modo && (modo.prezzo > 0 || modo.giorni)) {
    o.spedizione.indirizzo = {
      destinatario: pulito(d.destinatario), indirizzo: pulito(d.indirizzo), cap: pulito(d.cap), citta: pulito(d.citta),
      provincia: provincia(d.provincia), note: pulito(d.note_consegna),
    };
  }
  o.conti = conti(d, { adesso });
  return o;
}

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
