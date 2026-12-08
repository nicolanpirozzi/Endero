// Backoffice, «Testi e domande» (proprietario, 2026-12-08: «testi delle pagine, domande frequenti»): quali testi si
// cambiano e dove stanno. Non tutto il JSON dei testi: un elenco curato di ciò che conta (titolo e descrizione per
// Google di ogni pagina, titoli e righe delle sezioni principali). Le categorie e i prodotti della collezione hanno la
// loro sezione (Prodotti): qui non ci sono.
//
// Nel database: impostazioni «testi» = { '<parte>:<percorso>': 'testo' } (solo quelli cambiati) e «domande» =
// { '<pagina>': [{ domanda, risposta, link? }] } (l'elenco intero di una pagina, quando è cambiato).

/** Dove stanno i testi di una parte nel contesto delle pagine (build/pagine.mjs). */
export const PARTI = {
  home: (c) => c.testiHome,
  'su-misura': (c) => c.testi?.suMisura,
  configuratore: (c) => c.testiConfiguratore,
  collezione: (c) => c.testi?.collezione,
  'chi-siamo': (c) => c.testi?.cultura,
  rivenditori: (c) => c.testi?.rivenditori,
  'dove-siamo': (c) => c.testi?.doveSiamo,
  legale: (c) => c.testi?.legale,
};

/** I limiti per tipo. Titolo e descrizione per Google: quelli che controlla tools/prova-seo.mjs. */
export const TIPI = {
  google_titolo: { min: 10, max: 60, nome: 'Titolo su Google', dove: 'Nella scheda del browser e nei risultati di Google. Deve dire «Endero».' },
  google_descrizione: { min: 70, max: 160, nome: 'Descrizione su Google', dove: 'Sotto il titolo, nei risultati di Google.', area: true },
  titolo: { min: 2, max: 70 },
  sottotitolo: { min: 2, max: 140 },
  testo: { min: 2, max: 400, area: true },
};

// [parte, percorso, tipo, etichetta, dove]; titolo e descrizione per Google hanno etichetta e dove del loro tipo
const g = (parte, prefisso = 'meta') => [[parte, `${prefisso}.titolo`, 'google_titolo'], [parte, `${prefisso}.descrizione`, 'google_descrizione']];
export const PAGINE = [
  { id: 'home', nome: 'Pagina iniziale', indirizzo: '/', testi: [
    ...g('home'),
    ['home', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'In cima, sotto «Camicie e abbigliamento uomo»'],
    ['home', 'vetrina.titolo', 'titolo', 'Collezione: titolo', 'Le foto della collezione'],
    ['home', 'vetrina.testo', 'testo', 'Collezione: testo', 'Le foto della collezione'],
    ['home', 'chi_siamo.titolo', 'titolo', 'Chi siamo: titolo', 'Le sei foto che scorrono'],
    ['home', 'chi_siamo.testo', 'testo', 'Chi siamo: testo', 'Le sei foto che scorrono'],
    ['home', 'porta_su_misura.titolo', 'titolo', 'Su misura: titolo', 'La camicia con la scheda'],
    ['home', 'porta_su_misura.testo', 'testo', 'Su misura: testo', 'La camicia con la scheda'],
    ['rivenditori', 'richiami.home.titolo', 'titolo', 'Rivenditori: titolo', 'In fondo, prima del piè di pagina'],
    ['rivenditori', 'richiami.home.testo', 'testo', 'Rivenditori: testo', 'In fondo, prima del piè di pagina'],
  ] },
  { id: 'su-misura', nome: 'Su misura', indirizzo: '/camicie-su-misura/', testi: [
    ...g('su-misura'),
    ['su-misura', 'eroe.titolo', 'titolo', 'Titolo in cima', 'Sulla foto in cima'],
    ['su-misura', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'Sulla foto in cima'],
    ['su-misura', 'configuratore.titolo', 'titolo', 'Configuratore: titolo', 'Il riquadro «Crea la tua camicia»'],
    ['su-misura', 'configuratore.testo', 'testo', 'Configuratore: testo', 'Il riquadro «Crea la tua camicia»'],
    ['su-misura', 'presa_misure.titolo', 'titolo', 'Presa misure: titolo', 'La sezione della presa misure in sede'],
    ['su-misura', 'presa_misure.testo', 'testo', 'Presa misure: testo', 'La sezione della presa misure in sede'],
    ['su-misura', 'come_funziona.titolo', 'titolo', 'Come funziona: titolo', 'Accanto al modulo per prenotare'],
    ['su-misura', 'come_funziona.testo', 'testo', 'Come funziona: testo', 'Accanto al modulo per prenotare'],
    ['su-misura', 'domande.titolo', 'titolo', 'Domande frequenti: titolo', 'Sopra le domande frequenti'],
    ['su-misura', 'prezzo.titolo', 'titolo', 'Prezzo: titolo', 'In fondo, accanto al prezzo'],
    ['su-misura', 'prezzo.testo', 'testo', 'Prezzo: testo', 'In fondo, accanto al prezzo'],
  ] },
  { id: 'configuratore', nome: 'Configuratore', indirizzo: '/camicie-su-misura/configuratore/', testi: [
    ...g('configuratore'),
    ['configuratore', 'scheda.titolo', 'titolo', 'Titolo del riquadro', 'In cima al riquadro con i passi'],
    ['configuratore', 'domande.titolo', 'titolo', 'Domande frequenti: titolo', 'Sotto il riquadro'],
  ] },
  { id: 'collezione', nome: 'Collezione', indirizzo: '/collezione/', testi: [
    ...g('collezione'),
    ['collezione', 'eroe.titolo', 'titolo', 'Titolo in cima', 'Sulla foto in cima'],
    ['collezione', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'Sulla foto in cima'],
    ['collezione', 'lookbook.titolo', 'titolo', 'Lookbook: titolo', 'Sopra le foto'],
    ['collezione', 'lookbook.testo', 'testo', 'Lookbook: testo', 'Sopra le foto'],
    ['collezione', 'invito.titolo', 'titolo', 'Invito al su misura: titolo', 'In fondo alla pagina'],
    ['collezione', 'invito.testo', 'testo', 'Invito al su misura: testo', 'In fondo alla pagina'],
  ] },
  { id: 'chi-siamo', nome: 'Chi siamo', indirizzo: '/chi-siamo/', testi: [
    ...g('chi-siamo'),
    ['chi-siamo', 'eroe.titolo', 'titolo', 'Titolo in cima', 'Sulla foto in cima'],
    ['chi-siamo', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'Sulla foto in cima'],
    ['chi-siamo', 'introduzione.titolo', 'titolo', 'Introduzione: titolo', 'Subito sotto la foto in cima'],
    ['chi-siamo', 'introduzione.testo', 'testo', 'Introduzione: testo', 'Subito sotto la foto in cima'],
    ['chi-siamo', 'chiusura.titolo', 'titolo', 'In fondo: titolo', 'L\'invito a venire in sede'],
    ['chi-siamo', 'chiusura.testo', 'testo', 'In fondo: testo', 'L\'invito a venire in sede'],
  ] },
  { id: 'rivenditori', nome: 'Rivenditori', indirizzo: '/diventa-rivenditore/', testi: [
    ...g('rivenditori'),
    ['rivenditori', 'eroe.titolo', 'titolo', 'Titolo in cima', 'Sulla foto in cima'],
    ['rivenditori', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'Sulla foto in cima'],
    ['rivenditori', 'offerta.titolo', 'titolo', 'Le due scelte: titolo', 'Sopra «Rivenditore Endero» e «Conto terzi»'],
    ['rivenditori', 'offerta.testo', 'testo', 'Le due scelte: testo', 'Sopra «Rivenditore Endero» e «Conto terzi»'],
    ['rivenditori', 'come_funziona.titolo', 'titolo', 'Come funziona: titolo', 'Accanto al modulo di richiesta'],
    ['rivenditori', 'come_funziona.testo', 'testo', 'Come funziona: testo', 'Accanto al modulo di richiesta'],
    ['rivenditori', 'domande.titolo', 'titolo', 'Domande frequenti: titolo', 'Sopra le domande frequenti'],
    ['rivenditori', 'chiusura.titolo', 'titolo', 'In fondo: titolo', 'L\'ultima sezione, con WhatsApp'],
    ['rivenditori', 'chiusura.testo', 'testo', 'In fondo: testo', 'L\'ultima sezione, con WhatsApp'],
  ] },
  { id: 'dove-siamo', nome: 'Dove siamo', indirizzo: '/dove-siamo/', testi: [
    ...g('dove-siamo'),
    ['dove-siamo', 'eroe.titolo', 'titolo', 'Titolo in cima', 'Sulla foto in cima'],
    ['dove-siamo', 'eroe.sottotitolo', 'sottotitolo', 'Riga sotto il titolo', 'Sulla foto in cima'],
    ['dove-siamo', 'sede.titolo', 'titolo', 'La sede: titolo', 'Sopra la foto del negozio'],
    ['dove-siamo', 'sede.testo', 'testo', 'La sede: testo', 'Sopra la foto del negozio'],
    ['dove-siamo', 'contatti.titolo', 'titolo', 'Contatti: titolo', 'Accanto al modulo «Scrivici»'],
    ['dove-siamo', 'contatti.testo', 'testo', 'Contatti: testo', 'Accanto al modulo «Scrivici»'],
  ] },
  { id: 'legali', nome: 'Pagine legali', indirizzo: '/privacy/', testi: [
    ['legale', 'privacy.meta.titolo', 'google_titolo', 'Privacy: titolo su Google'],
    ['legale', 'privacy.meta.descrizione', 'google_descrizione', 'Privacy: descrizione su Google'],
    ['legale', 'cookie.meta.titolo', 'google_titolo', 'Cookie: titolo su Google'],
    ['legale', 'cookie.meta.descrizione', 'google_descrizione', 'Cookie: descrizione su Google'],
    ['legale', 'condizioni.meta.titolo', 'google_titolo', 'Condizioni di vendita: titolo su Google'],
    ['legale', 'condizioni.meta.descrizione', 'google_descrizione', 'Condizioni di vendita: descrizione su Google'],
  ] },
].map((p) => ({ ...p, testi: p.testi.map(([parte, percorso, tipo, etichetta, dove]) => ({
  id: `${parte}:${percorso}`, parte, percorso, tipo, etichetta: etichetta || TIPI[tipo].nome, dove: dove || TIPI[tipo].dove || '', min: TIPI[tipo].min, max: TIPI[tipo].max, area: !!TIPI[tipo].area,
})) }));

/** Tutti i testi dell'elenco, per id. */
export const TESTI = new Map(PAGINE.flatMap((p) => p.testi.map((t) => [t.id, { ...t, pagina: p.id }])));

/** Le pagine con le domande frequenti. */
export const DOMANDE = [
  { id: 'su-misura', nome: 'Su misura', indirizzo: '/camicie-su-misura/', parte: 'su-misura' },
  { id: 'configuratore', nome: 'Configuratore', indirizzo: '/camicie-su-misura/configuratore/', parte: 'configuratore' },
  { id: 'rivenditori', nome: 'Rivenditori', indirizzo: '/diventa-rivenditore/', parte: 'rivenditori' },
];
export const MAX_DOMANDE = 30;

/** Il valore al percorso «a.b.c» di un oggetto. */
export const leggi = (o, percorso) => percorso.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
/** Scrive al percorso «a.b.c» (gli oggetti di mezzo ci sono già: si cambia solo una foglia che esiste). */
export function scrivi(o, percorso, v) {
  const k = percorso.split('.');
  const dentro = k.slice(0, -1).reduce((x, y) => (x && typeof x === 'object' ? x[y] : undefined), o);
  if (dentro && typeof dentro === 'object' && typeof dentro[k.at(-1)] === 'string') dentro[k.at(-1)] = v;
}

/** Il testo `id` nel contesto `c`. */
export function testoDi(c, id) {
  const t = TESTI.get(id);
  const parte = t && PARTI[t.parte]?.(c);
  const v = parte ? leggi(parte, t.percorso) : undefined;
  return typeof v === 'string' ? v : '';
}

/** Le domande della pagina `id` nel contesto `c`: [{ domanda, risposta, link? }]. */
export function domandeDi(c, id) {
  const d = DOMANDE.find((x) => x.id === id);
  const v = d && PARTI[d.parte]?.(c)?.domande?.voci;
  return Array.isArray(v) ? v : [];
}

/** Applica i testi e le domande salvati (`testi`, `domande` dal database) al contesto `c`, già copiato. */
export function applicaTesti(c, testi, domande) {
  for (const [id, v] of Object.entries(testi && typeof testi === 'object' ? testi : {})) {
    const t = TESTI.get(id);
    const parte = t && PARTI[t.parte]?.(c);
    if (parte && typeof v === 'string' && v) scrivi(parte, t.percorso, v);
  }
  for (const [id, voci] of Object.entries(domande && typeof domande === 'object' ? domande : {})) {
    const d = DOMANDE.find((x) => x.id === id);
    const dove = d && PARTI[d.parte]?.(c)?.domande;
    if (dove && Array.isArray(voci) && voci.length) dove.voci = voci.filter((x) => x && typeof x.domanda === 'string' && typeof x.risposta === 'string');
  }
}
