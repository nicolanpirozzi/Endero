// Le pagine del sito e le loro sezioni, nell'ordine in cui si vedono: l'elenco unico che usa il backoffice
// («Pagine del sito», proprietario 2026-12-09: «tutto quello che è presente sul sito può essere aggiornato, modificato
// e cancellato»). Da qui il Worker ricava quali testi si cambiano (worker/gestione/sito-testi.mjs) e la schermata li
// mostra pagina per pagina, sezione per sezione (src/gestione/sezioni/testi.js).
//
// Niente JSON qui dentro: solo dove stanno i testi. I testi veri sono in contenuti/it/ (nel Worker:
// worker/generato/contesto.json), e l'elenco dei testi di una sezione si fa da lì, foglia per foglia.
//
// Una pagina:   { id, nome, indirizzo, gruppo, google?: { parte, radici }, sezioni: [ … ] }
// Una sezione:  {
//   id          stabile (il backoffice e il database lo usano: non cambiarlo una volta in uso)
//   nome        semplice, per il proprietario («Presa misure in sede»); nel registro esce «Su misura · Presa misure in sede»
//   parte       dove stanno i suoi testi: una chiave di PARTI (sotto)
//   radici      i percorsi, dentro la parte, da cui prendere i testi: «a.b», oppure [parte, 'a.b'] per un'altra parte.
//               Un elemento di un elenco si nomina con il suo numero (da 0) o, se ha un `id`, con quello
//   escludi     percorsi da lasciare fuori (oltre alle regole di sito-testi.mjs: link, file, nomi tecnici, html…);
//               `*` vale un pezzo qualsiasi del percorso, `**` più pezzi
//   etichette   { percorso: 'Nome' } dove il nome fatto con il vocabolario (sito-testi.mjs, NOMI) non basta
//   liste       { percorso dell'elenco: 'Nome di una voce' } (per esempio { 'strade.voci': 'Strada' } → «Strada 2 · Nome»)
//   facoltativi percorsi che si possono svuotare: solo dove la pagina, vuoti, non li stampa (verificato nel codice
//               della pagina, src/parti e src/pagine: `${x ? … : ''}`). Gli altri restano obbligatori
//   ancheIn     dove altro si vedono gli stessi testi (sono gli stessi nel file: si cambiano una volta sola)
//   nota        una riga per il proprietario, in cima alla sezione
//   domande     l'id della pagina in DOMANDE (sito-testi.mjs): la sezione ha anche le domande frequenti
//   perOgni     un elenco (per esempio 'privacy.sezioni'): una sezione per ogni sua voce, con il suo titolo come nome
//   nascondibile  null: la sezione resta sempre; true, o { effetto }: c'è «Mostra sul sito» (la pagina che la disegna
//               la salta quando è spenta: src/parti/base.mjs, nascosta). `effetto` è la riga che dice cosa cambia sul sito
//   foto        i riquadri con una foto che si cambia (riquadro(), sotto): [] = nessuno
//   video       solo l'apertura della pagina iniziale: la scelta «Video», «Solo immagine ferma», «Una foto al posto del video»
// }
//
// Come si estende:
// - Nascondere una sezione: metti `nascondibile: true` sulla sezione e fai in modo che la pagina che la disegna la salti
//   quando `nascosta(sito, '<pagina>:<sezione>')` (src/parti/base.mjs). Lo stato lo salva worker/gestione/sezioni.mjs
//   (impostazione «sezioni.nascoste») e lo porta nelle pagine worker/gestione/applica-sezioni.mjs (sito.nascoste).
//   Se qualcosa porta alla sezione (un'ancora, una voce del selettore, i dati per Google), va adattato anche quello.
// - Foto: metti in `foto` i riquadri, con riquadro(parte, percorso, nome, archivio, ritagli). La foto e «Cosa si vede
//   nella foto» (`immagine.alt`) si cambiano nel riquadro, non fra i testi. Le forme dei ritagli sono quelle della
//   foto di oggi, così cornici e altezze sul sito non cambiano.
// - Una sezione nuova sul sito: aggiungila qui, nel punto in cui si vede, con un id nuovo. I suoi testi compaiono da soli.
// - Un testo che non deve cambiare: `escludi`. Un nome che non si capisce: `etichette`.

/** Dove stanno i testi di una parte nel contesto delle pagine (build/pagine.mjs). */
export const PARTI = {
  home: (c) => c.testiHome,
  sito: (c) => c.sito,
  servizio: (c) => c.servizio,
  'su-misura': (c) => c.testi?.suMisura,
  configuratore: (c) => c.testiConfiguratore,
  collezione: (c) => c.testi?.collezione,
  'chi-siamo': (c) => c.testi?.cultura,
  rivenditori: (c) => c.testi?.rivenditori,
  'dove-siamo': (c) => c.testi?.doveSiamo,
  legale: (c) => c.testi?.legale,
};

/** Dove può portare il link sotto la risposta di una domanda frequente (la tendina del backoffice). */
export const LINK_DOMANDE = [
  { href: '/camicie-su-misura/#prenota', nome: 'Prenota la presa misure' },
  { href: '/camicie-su-misura/configuratore/', nome: 'Configuratore' },
  { href: '/camicie-su-misura/', nome: 'Su misura' },
  { href: '/collezione/', nome: 'Collezione' },
  { href: '/diventa-rivenditore/', nome: 'Diventa rivenditore' },
  { href: '/dove-siamo/', nome: 'Dove siamo' },
];

/** I gruppi dell'elenco delle pagine, nell'ordine in cui si vedono. */
export const GRUPPI = [
  { id: 'pagine', nome: 'Le pagine' },
  { id: 'tutte', nome: 'Parti comuni' },
  { id: 'servizio', nome: 'Pagine di servizio' },
  { id: 'legali', nome: 'Pagine legali', avviso: 'Testi approvati dal consulente. Se li cambi, faglieli rileggere.' },
];

// i campi dei moduli: i nomi dei campi e le scelte che il Worker controlla restano come sono; e `fatto_titolo`, che
// nessuna pagina mostra (dopo l'invio si vede solo `fatto_testo`)
const CAMPI_MODULO = ['modulo.nome', 'modulo.telefono', 'modulo.email', 'modulo.giorno', 'modulo.fascia', 'modulo.note', 'modulo.campi', 'modulo.fatto_titolo'];
const sezione = (s) => ({ escludi: [], etichette: {}, liste: {}, facoltativi: [], ancheIn: [], nota: '', domande: '', nascondibile: null, foto: [], ...s });

// ---- le foto delle sezioni (proprietario, 2026-12-09: «Testi, foto e sezioni»)
// I ritagli di un riquadro: `verso` 'o' (schermi larghi) o 'v' (telefono in piedi), la forma (larghezza su altezza) e
// le larghezze in cui si salva, come le foto di oggi (tools/comprimi-foto.py). Si ritaglia uno dopo l'altro, nella
// stessa finestra.
const LARGO = 'Schermi larghi', TELEFONO = 'Telefono';
const RITAGLI = {
  // aperture di Chi siamo e Collezione, capitoli di Chi siamo: come le foto «artigianato»
  aperturaQuadri: [{ verso: 'o', nome: LARGO, forma: 3 / 2, larghezze: [960, 1600, 2400] }, { verso: 'v', nome: TELEFONO, forma: 2 / 3, larghezze: [640, 1080] }],
  // aperture di Su misura, Rivenditori e Dove siamo; presa misure, prezzo, sede: come le foto «sede»
  aperturaSede: [{ verso: 'o', nome: LARGO, forma: 16 / 9, larghezze: [960, 1600, 2000] }, { verso: 'v', nome: TELEFONO, forma: 4 / 5, larghezze: [640, 1080] }],
  // riquadri della pagina iniziale e capitoli dei rivenditori: solo il ritaglio largo (anche sul telefono)
  largo: [{ verso: 'o', nome: LARGO, forma: 3 / 2, larghezze: [960, 1600, 2400] }],
  // in piedi: i sei dettagli del su misura (3:5), la camicia della scheda misure (3:4), le due strade (2:3)
  dettaglio: [{ verso: 'v', nome: TELEFONO, forma: 3 / 5, larghezze: [400, 800] }],
  scheda: [{ verso: 'v', nome: TELEFONO, forma: 3 / 4, larghezze: [400, 800] }],
  strada: [{ verso: 'v', nome: TELEFONO, forma: 2 / 3, larghezze: [400, 800] }],
  // la foto al posto del video della pagina iniziale: a tutto schermo
  fondo: [{ verso: 'o', nome: LARGO, forma: 16 / 9, larghezze: [1280, 1920, 2560] }, { verso: 'v', nome: TELEFONO, forma: 9 / 16, larghezze: [720, 1080] }],
};
/**
 * Un riquadro con una foto: `id` = «<parte>:<percorso>» (nel database: non cambiarlo una volta in uso); `percorso` è
 * l'oggetto { file, alt, fuoco } nei testi della parte; `archivio` la cartella delle foto di oggi (c.sito.foto[archivio]).
 */
const riquadro = (parte, percorso, nome, archivio, ritagli, altro = {}) => ({ id: `${parte}:${percorso}`, parte, percorso, nome, archivio, ritagli: RITAGLI[ritagli], ancheIn: [], nota: '', ...altro });

/** La scelta in cima alla pagina iniziale (impostazione «sezioni.apertura»). */
export const APERTURA = [
  { id: 'video', nome: 'Video', riga: 'Com\'è oggi: il video, con l\'immagine ferma finché non parte.' },
  { id: 'ferma', nome: 'Solo immagine ferma', riga: 'La prima immagine del video, senza video.' },
  { id: 'foto', nome: 'Una foto al posto del video', riga: 'La foto qui sotto, a tutto schermo.' },
];
/** Il riquadro della foto al posto del video (non c'è nei testi dei file: la aggiunge applica-sezioni.mjs). */
export const FONDO = riquadro('home', 'eroe.fondo', 'Foto al posto del video', 'sezioni', 'fondo', { nota: 'Si vede solo con «Una foto al posto del video».' });
// la parte di un modulo che si cambia: titolo, schede, tasti e messaggi (non i nomi dei campi, né le scelte)
const modulo = (radice) => CAMPI_MODULO.map((x) => `${radice}.${x}`);

export const PAGINE = [
  {
    id: 'home', nome: 'Pagina iniziale', indirizzo: '/', gruppo: 'pagine',
    google: { parte: 'home', radici: ['meta'] },
    sezioni: [
      sezione({
        id: 'eroe', nome: 'In cima, sul video', parte: 'home', radici: ['eroe'],
        escludi: ['eroe.filmato.telefono', 'eroe.filmato.computer', 'eroe.filmato.lento', 'eroe.video'],
        etichette: { 'eroe.titolo.0': 'Titolo, prima riga', 'eroe.titolo.1': 'Titolo, seconda riga', 'eroe.filmato.alt': 'Cosa si vede nel video', 'eroe.filmato.ferma': 'Tasto che ferma il video (si legge, non si vede)', 'eroe.filmato.riparti': 'Tasto che lo fa ripartire (si legge, non si vede)' },
        liste: { 'eroe.pillole': 'Tasto' },
        nota: 'Il film dell\'apertura, prima del video, non cambia da qui.',
        video: true, foto: [FONDO],
      }),
      sezione({
        id: 'nastro', nome: 'Nastro dei numeri', parte: 'home', radici: ['nastro'], liste: { nastro: 'Fatto' },
        nota: 'Il film dell\'apertura resta con i numeri ricamati.', ancheIn: ['Chi siamo', 'Diventa rivenditore'],
        nascondibile: { effetto: 'Sparisce solo dalla pagina iniziale.' },
      }),
      sezione({ id: 'selettore', nome: 'Barra delle sezioni', parte: 'home', radici: ['selettore'], liste: { 'selettore.voci': 'Voce' }, etichette: { 'selettore.etichetta': 'Nome della barra (si legge, non si vede)' } }),
      sezione({
        id: 'collezione', nome: 'La collezione', parte: 'home', radici: ['vetrina', 'categorie'],
        escludi: ['vetrina.attesa'], facoltativi: ['vetrina.testo'], liste: { 'categorie.riquadri': 'Riquadro' },
        etichette: { 'vetrina.tutti.testo': 'Link sotto le foto' },
        nota: 'Le foto dei look si cambiano in Prodotti. Qui le foto dei tre riquadri.',
        nascondibile: { effetto: 'Spariscono i look e i tre riquadri. Il tasto «Vedi la collezione» in cima porta alla pagina Collezione.' },
        foto: [0, 1, 2].map((i) => riquadro('home', `categorie.riquadri.${i}.immagine`, `Riquadro ${i + 1}`, 'collezione', 'largo')),
      }),
      sezione({
        id: 'chi-siamo', nome: 'Chi siamo', parte: 'home', radici: ['chi_siamo'], facoltativi: ['chi_siamo.testo', 'chi_siamo.occhiello'],
        nota: 'I sei capitoli con le foto si cambiano nella pagina Chi siamo.',
        nascondibile: { effetto: 'Sparisce dalla pagina iniziale. La pagina Chi siamo resta.' },
      }),
      sezione({
        id: 'su-misura', nome: 'Su misura', parte: 'home', radici: ['porta_su_misura'],
        // (i nomi dei dettagli e quello delle iniziali si cambiano in un posto solo, «Camicia su misura»: il configuratore
        // li scrive sopra a questi, worker/gestione/applica-configuratore.mjs; verifica del 2026-12-09)
        escludi: ['porta_su_misura.invito', 'porta_su_misura.scelte.dettagli_nomi', 'porta_su_misura.scelte.iniziali.nome'],
        facoltativi: ['porta_su_misura.testo', 'porta_su_misura.occhiello', 'porta_su_misura.scelte.*.dettaglio', 'porta_su_misura.scelte.tessuti.prima'],
        etichette: {
          'porta_su_misura.scelte.titolo': 'Scheda: titolo', 'porta_su_misura.scelte.tessuti.prima': 'Tessuti: parola prima del numero',
          'porta_su_misura.scelte.tessuti.nome': 'Tessuti: nome', 'porta_su_misura.scelte.tessuti.dettaglio': 'Tessuti: riga',
          'porta_su_misura.scelte.colli.nome': 'Colli: nome', 'porta_su_misura.scelte.colli.dettaglio': 'Colli: riga',
          'porta_su_misura.scelte.iniziali.esempio': 'Iniziali: esempio ricamato', 'porta_su_misura.scelte.iniziali.dettaglio': 'Iniziali: riga',
          'porta_su_misura.scelte.misure.nome': 'Misure: nome', 'porta_su_misura.scelte.misure.dettaglio': 'Misure: riga',
          'porta_su_misura.scelte.dettagli': 'Titolo sopra gli altri dettagli', 'porta_su_misura.in_sede.testo': 'Link per prenotare in sede',
        },
        nota: 'I numeri (tessuti, colli, misure) li conta il sito. I nomi dei dettagli e delle iniziali si cambiano in Camicia su misura, «Personalizzazioni e colli». Il tasto grande è quello della pagina Su misura, «Crea la tua camicia».',
        nascondibile: { effetto: 'Sparisce dalla pagina iniziale. La pagina Su misura e il configuratore restano.' },
      }),
      sezione({
        id: 'rivenditori', nome: 'Rivenditori', parte: 'rivenditori', radici: ['richiami.home'], facoltativi: ['richiami.home.testo', 'richiami.home.occhiello'],
        etichette: { 'richiami.home.link.testo': 'Testo del tasto' },
        nota: 'Le due schede con le foto si cambiano nella pagina Diventa rivenditore.',
        nascondibile: { effetto: 'Sparisce dalla pagina iniziale. La pagina Diventa rivenditore resta.' },
      }),
    ],
  },
  {
    id: 'su-misura', nome: 'Su misura', indirizzo: '/camicie-su-misura/', gruppo: 'pagine',
    google: { parte: 'su-misura', radici: ['meta', 'servizio'] },
    sezioni: [
      sezione({ id: 'eroe', nome: 'In cima', parte: 'su-misura', radici: ['eroe'], facoltativi: ['eroe.sottotitolo'], foto: [riquadro('su-misura', 'eroe.immagine', 'Foto in cima', 'sede', 'aperturaSede')] }),
      sezione({
        id: 'configuratore', nome: 'Crea la tua camicia', parte: 'su-misura', radici: ['configuratore'], facoltativi: ['configuratore.testo'],
        etichette: { 'configuratore.invito': 'Testo del tasto' }, ancheIn: ['Pagina iniziale · Su misura (il tasto)'],
        nascondibile: { effetto: 'Sparisce il riquadro con il tasto. Il configuratore resta raggiungibile dalla testata.' },
      }),
      sezione({
        id: 'dettagli', nome: 'Fatta sulle tue misure', parte: 'su-misura', radici: ['dettagli'], facoltativi: ['dettagli.testo', 'dettagli.occhiello'], liste: { 'dettagli.griglia': 'Foto' },
        nascondibile: true, foto: [0, 1, 2, 3, 4, 5].map((i) => riquadro('su-misura', `dettagli.griglia.${i}.immagine`, `Foto ${i + 1}`, 'su-misura', 'dettaglio')),
      }),
      sezione({
        id: 'presa-misure', nome: 'Presa misure in sede', parte: 'su-misura', radici: ['presa_misure'], facoltativi: ['presa_misure.testo', 'presa_misure.occhiello'],
        liste: { 'presa_misure.scheda.gruppi': 'Gruppo', 'presa_misure.scheda.gruppi.*.voci': 'Misura' },
        etichette: { 'presa_misure.scheda.titolo': 'Scheda: titolo', 'presa_misure.scheda.unita': 'Scheda: accanto a ogni misura', 'presa_misure.scheda.invito': 'Scheda: testo del tasto', 'presa_misure.scheda.immagine.alt': 'Scheda: cosa si vede nella foto' },
        nascondibile: { effetto: 'Sparisce con la scheda delle misure. La prenotazione, sotto, resta.' },
        foto: [riquadro('su-misura', 'presa_misure.immagine', 'Foto grande', 'sede', 'aperturaSede'), riquadro('su-misura', 'presa_misure.scheda.immagine', 'Foto della scheda misure', 'su-misura', 'scheda')],
      }),
      sezione({
        id: 'prenota', nome: 'Come funziona e prenotazione', parte: 'su-misura', radici: ['come_funziona'], escludi: modulo('come_funziona'),
        nota: 'I nomi dei campi del modulo e le fasce orarie restano come sono.',
      }),
      sezione({ id: 'domande', nome: 'Domande frequenti', parte: 'su-misura', radici: ['domande.titolo'], domande: 'su-misura', etichette: { 'domande.titolo': 'Titolo' }, nascondibile: { effetto: 'Spariscono anche da Google.' } }),
      sezione({
        id: 'prezzo', nome: 'Prezzo', parte: 'su-misura', radici: ['prezzo'], escludi: ['prezzo.cifra'],
        etichette: { 'prezzo.a_partire': 'Parole prima del prezzo', 'prezzo.invito': 'Testo del tasto' },
        nota: 'Il prezzo segue quello della camicia (Camicia su misura, «Prezzi»).',
        nascondibile: true, foto: [riquadro('su-misura', 'prezzo.immagine', 'Foto', 'sede', 'aperturaSede')],
      }),
    ],
  },
  {
    id: 'configuratore', nome: 'Configuratore', indirizzo: '/camicie-su-misura/configuratore/', gruppo: 'pagine',
    google: { parte: 'configuratore', radici: ['meta.titolo', 'meta.descrizione', 'meta.immagine_alt'] },
    sezioni: [
      sezione({ id: 'riquadro', nome: 'Il riquadro con i passi', parte: 'configuratore', radici: ['scheda.titolo'], etichette: { 'scheda.titolo': 'Titolo' }, nota: 'Le scelte della camicia, i prezzi e le spedizioni si cambiano in Camicia su misura.' }),
      sezione({ id: 'domande', nome: 'Domande frequenti', parte: 'configuratore', radici: ['domande.titolo'], domande: 'configuratore', etichette: { 'domande.titolo': 'Titolo' } }),
    ],
  },
  {
    id: 'collezione', nome: 'Collezione', indirizzo: '/collezione/', gruppo: 'pagine',
    google: { parte: 'collezione', radici: ['meta'] },
    sezioni: [
      sezione({ id: 'eroe', nome: 'In cima', parte: 'collezione', radici: ['eroe'], facoltativi: ['eroe.sottotitolo'], foto: [riquadro('collezione', 'eroe.immagine', 'Foto in cima', 'collezione', 'aperturaQuadri')] }),
      sezione({
        id: 'lookbook', nome: 'Il lookbook', parte: 'collezione', radici: ['lookbook'], escludi: ['lookbook.tipi'], facoltativi: ['lookbook.testo'],
        etichette: {
          'lookbook.percorso': 'Nome del percorso in cima (si legge, non si vede)', 'lookbook.collezione': 'Percorso: «Collezione»', 'lookbook.filtro': 'Nome della barra dei filtri (si legge, non si vede)', 'lookbook.tutti': 'Filtro: tutte le foto',
          'lookbook.visore.titolo': 'Foto grande: nome (si legge, non si vede)', 'lookbook.visore.chiudi': 'Foto grande: tasto «Chiudi»', 'lookbook.visore.prima': 'Foto grande: freccia indietro', 'lookbook.visore.dopo': 'Foto grande: freccia avanti',
          'lookbook.visore.di': 'Foto grande: «1 di 46»', 'lookbook.visore.chiedi': 'Foto grande: testo del tasto', 'lookbook.visore.messaggio': 'Foto grande: messaggio su WhatsApp', 'lookbook.visore.foto': 'Foto grande: «Foto» (si legge, non si vede)', 'lookbook.visore.capo': 'Foto grande: tasto per il prodotto',
        },
        ancheIn: ['Pagina iniziale · La collezione (la foto grande)'],
        nota: 'Le foto, le categorie e i prodotti si cambiano in Prodotti.',
      }),
      sezione({ id: 'prodotto', nome: 'Pagina di un prodotto', parte: 'collezione', radici: ['scheda.colori', 'scheda.taglie'], etichette: { 'scheda.colori': 'Titolo sopra i colori', 'scheda.taglie': 'Titolo sopra le taglie' }, nota: 'Si vedono solo nei prodotti che hanno colori o taglie.' }),
      sezione({ id: 'invito', nome: 'In fondo: il su misura', parte: 'collezione', radici: ['invito'], facoltativi: ['invito.testo', 'invito.occhiello'], etichette: { 'invito.link.testo': 'Testo del link' }, nascondibile: { effetto: 'Sparisce anche dalle pagine delle categorie.' } }),
    ],
  },
  {
    id: 'chi-siamo', nome: 'Chi siamo', indirizzo: '/chi-siamo/', gruppo: 'pagine',
    google: { parte: 'chi-siamo', radici: ['meta'] },
    sezioni: [
      sezione({ id: 'eroe', nome: 'In cima', parte: 'chi-siamo', radici: ['eroe'], facoltativi: ['eroe.sottotitolo', 'eroe.occhiello'], foto: [riquadro('chi-siamo', 'eroe.immagine', 'Foto in cima', 'artigianato', 'aperturaQuadri')] }),
      sezione({
        id: 'nastro', nome: 'Nastro dei numeri', parte: 'rivenditori', radici: ['richiami.cultura'], etichette: { 'richiami.cultura.testo': 'Link sotto il terzo numero' },
        nota: 'I numeri si cambiano nella Pagina iniziale, «Nastro dei numeri».', nascondibile: true,
      }),
      sezione({ id: 'introduzione', nome: 'Introduzione', parte: 'chi-siamo', radici: ['introduzione'], facoltativi: ['introduzione.testo', 'introduzione.occhiello'], nascondibile: true }),
      sezione({
        id: 'capitoli', nome: 'I capitoli', parte: 'chi-siamo', radici: ['capitoli'], liste: { capitoli: 'Capitolo' }, ancheIn: ['Pagina iniziale · Chi siamo'],
        nascondibile: { effetto: 'Spariscono dalla pagina Chi siamo. Nella pagina iniziale restano.' },
        // (il capitolo 1 ha la stessa foto di «In cima»: nella pagina Chi siamo non si ripete, si vede nella pagina iniziale)
        foto: [0, 1, 2, 3, 4, 5].map((i) => riquadro('chi-siamo', `capitoli.${i}.immagine`, `Capitolo ${i + 1}`, 'artigianato', 'aperturaQuadri', {
          ancheIn: ['Pagina iniziale · Chi siamo'], nota: i === 0 ? 'Nella pagina Chi siamo questo capitolo non si vede (ha la foto in cima): si vede nella pagina iniziale.' : '',
        })),
      }),
      sezione({ id: 'chiusura', nome: 'In fondo', parte: 'chi-siamo', radici: ['chiusura'], facoltativi: ['chiusura.testo'], etichette: { 'chiusura.prenota': 'Tasto blu', 'chiusura.whatsapp': 'Tasto WhatsApp' }, nascondibile: true }),
    ],
  },
  {
    id: 'rivenditori', nome: 'Diventa rivenditore', indirizzo: '/diventa-rivenditore/', gruppo: 'pagine',
    google: {
      parte: 'rivenditori', radici: ['meta', 'servizi'],
      etichette: Object.fromEntries([0, 1, 2].flatMap((i) => [[`servizi.${i}.nome`, `Servizio ${i + 1} per Google: nome`], [`servizi.${i}.descrizione`, `Servizio ${i + 1} per Google: descrizione`]])),
    },
    sezioni: [
      sezione({ id: 'eroe', nome: 'In cima', parte: 'rivenditori', radici: ['eroe'], facoltativi: ['eroe.sottotitolo'], foto: [riquadro('rivenditori', 'eroe.immagine', 'Foto in cima', 'sede', 'aperturaSede')] }),
      sezione({
        id: 'nastro', nome: 'Nastro dei numeri', parte: 'rivenditori', radici: [],
        nota: 'I numeri si cambiano nella Pagina iniziale, «Nastro dei numeri».', nascondibile: true,
      }),
      sezione({
        id: 'offerta', nome: 'Le due strade', parte: 'rivenditori', radici: ['offerta', 'strade'], escludi: ['strade.vai'],
        facoltativi: ['offerta.testo', 'offerta.occhiello'], liste: { 'strade.voci': 'Scheda' }, etichette: { 'offerta.link.testo': 'Testo del tasto' },
        ancheIn: ['Pagina iniziale · Rivenditori (le due schede)'],
        nascondibile: { effetto: 'Sparisce da questa pagina. Nella pagina iniziale le due schede restano.' },
        foto: [['rivenditore-endero', 1], ['conto-terzi', 2]].map(([id, n]) => riquadro('rivenditori', `strade.voci.${id}.immagine`, `Scheda ${n}`, 'collezione', 'strada', { ancheIn: ['Pagina iniziale · Rivenditori'] })),
      }),
      sezione({
        id: 'capitoli', nome: 'I capitoli', parte: 'rivenditori', radici: ['capitoli', 'capitolo_invito'], liste: { capitoli: 'Capitolo' },
        etichette: { capitolo_invito: 'Link sotto ogni capitolo' },
        nascondibile: { effetto: 'Le due schede (anche nella pagina iniziale) portano al modulo di richiesta.' },
        foto: [['rivenditore-endero', 1], ['conto-terzi', 2], ['su-misura', 3]].map(([id, n]) => riquadro('rivenditori', `capitoli.${id}.immagine`, `Capitolo ${n}`, 'sede', 'largo')),
      }),
      sezione({
        id: 'richiesta', nome: 'Come funziona e richiesta', parte: 'rivenditori', radici: ['come_funziona', 'modulo'], escludi: ['modulo.campi', 'modulo.fatto_titolo'],

        nota: 'I nomi dei campi del modulo e le scelte di «Cosa ti interessa» restano come sono.',
      }),
      sezione({ id: 'domande', nome: 'Domande frequenti', parte: 'rivenditori', radici: ['domande.titolo'], domande: 'rivenditori', etichette: { 'domande.titolo': 'Titolo' }, nascondibile: { effetto: 'Spariscono anche da Google.' } }),
      sezione({ id: 'chiusura', nome: 'In fondo', parte: 'rivenditori', radici: ['chiusura'], facoltativi: ['chiusura.testo'], etichette: { 'chiusura.prenota': 'Tasto blu', 'chiusura.whatsapp': 'Tasto WhatsApp' }, nascondibile: true }),
    ],
  },
  {
    id: 'dove-siamo', nome: 'Dove siamo', indirizzo: '/dove-siamo/', gruppo: 'pagine',
    google: { parte: 'dove-siamo', radici: ['meta'] },
    sezioni: [
      sezione({ id: 'eroe', nome: 'In cima', parte: 'dove-siamo', radici: ['eroe'], facoltativi: ['eroe.sottotitolo'], foto: [riquadro('dove-siamo', 'eroe.immagine', 'Foto in cima', 'sede', 'aperturaSede')] }),
      sezione({
        id: 'sede', nome: 'La sede', parte: 'dove-siamo', radici: ['sede'], escludi: ['sede.pannello.orari'], facoltativi: ['sede.testo'],
        etichette: { 'sede.pannello.titolo': 'Riquadro: titolo', 'sede.pannello.orari_titolo': 'Riquadro: titolo degli orari', 'sede.pannello.contatti_titolo': 'Riquadro: titolo dei contatti', 'sede.pannello.indicazioni': 'Riquadro: link per le indicazioni', 'sede.pannello.chiusure.titolo': 'Riquadro: titolo delle chiusure', 'sede.pannello.chiusure.oggi': 'Riquadro: quando oggi è chiuso' },
        nota: 'Indirizzo, orari e chiusure si cambiano in Azienda e orari. Le frasi delle chiusure si vedono solo quando c\'è una chiusura.',
        nascondibile: { effetto: 'È l\'unico posto del sito con gli orari per esteso e le chiusure: nascosta, restano solo nel piè di pagina.' },
        foto: [riquadro('dove-siamo', 'sede.immagine', 'Foto della sede', 'sede', 'aperturaSede')],
      }),
      sezione({
        id: 'contatti', nome: 'Scrivici', parte: 'dove-siamo', radici: ['contatti'], escludi: modulo('contatti'),
        liste: { 'contatti.voci': 'Contatto' },
        nota: 'Numero ed email si cambiano in Azienda e orari.',
      }),
    ],
  },
  {
    id: 'tutte', nome: 'Tutte le pagine', indirizzo: '/', gruppo: 'tutte',
    google: { parte: 'sito', radici: ['descrizione'] },
    sezioni: [
      sezione({
        id: 'testata', nome: 'Testata', parte: 'sito', radici: ['testata'],
        etichette: {
          'testata.home': 'Logo (si legge, non si vede)', 'testata.collezione': 'Tasto della collezione', 'testata.collezione_breve': 'Tasto della collezione, sul telefono',
          'testata.rivenditori': 'Tasto dei rivenditori', 'testata.rivenditori_breve': 'Tasto dei rivenditori, sul telefono', 'testata.camicia': 'Tasto della camicia', 'testata.camicia_breve': 'Tasto della camicia, sul telefono',
          'testata.menu': 'Tasto «Menu» (telefono)', 'testata.menu_chiudi': 'Tasto che chiude il menu (si legge, non si vede)',
        },
        nota: 'Sul telefono i tasti mostrano solo la fine della scritta: deve essere uguale alla scritta «sul telefono».',
      }),
      sezione({
        id: 'camicia', nome: 'Finestra «La tua camicia»', parte: 'sito', radici: ['camicia'], liste: { 'camicia.strade': 'Scelta' },
        etichette: { 'camicia.chiudi': 'Tasto «Chiudi»', 'camicia.chiudi_etichetta': 'Tasto «Chiudi» (si legge, non si vede)' },
      }),
      sezione({
        id: 'menu', nome: 'Menu del telefono', parte: 'sito', radici: ['menu'], liste: { 'menu.voci': 'Voce', 'menu.contatti': 'Contatto' },
        etichette: { 'menu.etichetta': 'Nome del menu (si legge, non si vede)', 'menu.chiudi': 'Tasto «Chiudi»' },
      }),
      sezione({ id: 'whatsapp', nome: 'Tasto WhatsApp', parte: 'sito', radici: ['pillola_fissa'], etichette: { pillola_fissa: 'Testo del tasto' }, nascondibile: { effetto: 'Sparisce il tasto fisso in basso, in tutte le pagine. WhatsApp resta nel menu e nel piè di pagina.' } }),
      sezione({
        id: 'piede', nome: 'Piè di pagina', parte: 'sito', radici: ['piede'], escludi: ['piede.sede.righe', 'piede.sede.orari'],
        liste: { 'piede.colonne': 'Colonna', 'piede.colonne.*.voci': 'Link' },
        etichette: { 'piede.legale': 'Riga in fondo', 'piede.sede.titolo': 'Sede: titolo (si legge, non si vede)', 'piede.sede.indicazioni': 'Sede: link per le indicazioni', 'piede.colonne.0.titolo': 'Colonna 1: titolo (si legge, non si vede)', 'piede.colonne.1.titolo': 'Colonna 2: titolo (si legge, non si vede)' },
        nota: 'Indirizzo e orari si cambiano in Azienda e orari.',
      }),
    ],
  },
  {
    id: 'grazie', nome: 'Grazie', indirizzo: '/grazie/', gruppo: 'servizio',
    google: { parte: 'servizio', radici: ['grazie.meta'] },
    sezioni: [sezione({ id: 'testo', nome: 'Il testo', parte: 'servizio', radici: ['grazie'], escludi: ['grazie.meta'], etichette: { 'grazie.invito.testo': 'Testo del tasto' }, nota: 'Si vede dopo aver mandato un modulo, se il browser non ha gli script.' })],
  },
  {
    id: 'non-trovata', nome: 'Pagina non trovata', indirizzo: '/404', gruppo: 'servizio',
    google: { parte: 'servizio', radici: ['non_trovata.meta'] },
    sezioni: [sezione({ id: 'testo', nome: 'Il testo', parte: 'servizio', radici: ['non_trovata'], escludi: ['non_trovata.meta'], etichette: { 'non_trovata.invito.testo': 'Testo del tasto' } })],
  },
  ...[['privacy', 'Informativa privacy', '/privacy/'], ['cookie', 'Cookie', '/cookie/'], ['condizioni', 'Condizioni di vendita', '/condizioni-di-vendita/']].map(([id, nome, indirizzo]) => ({
    id, nome, indirizzo, gruppo: 'legali',
    google: { parte: 'legale', radici: [`${id}.meta`] },
    sezioni: [
      sezione({ id: 'titolo', nome: 'Titolo', parte: 'legale', radici: [`${id}.titolo`], etichette: { [`${id}.titolo`]: 'Titolo' } }),
      sezione({ id: 'parte', nome: 'Parte', parte: 'legale', radici: [''], perOgni: `${id}.sezioni`, liste: { paragrafi: 'Paragrafo', elenco: 'Punto' } }),
      // (l'informativa e le condizioni hanno la loro data; i cookie quella comune)
      sezione({ id: 'data', nome: 'In fondo', parte: 'legale', radici: [id === 'cookie' ? 'aggiornamento' : `${id}.aggiornamento`], etichette: { aggiornamento: 'Data dell\'aggiornamento', [`${id}.aggiornamento`]: 'Data dell\'aggiornamento' } }),
    ],
  })),
];

/** Tutti i riquadri con una foto, per id. */
export const RIQUADRI = new Map(PAGINE.flatMap((p) => p.sezioni.flatMap((x) => x.foto.map((r) => [r.id, { ...r, pagina: p.id, sezione: x.id, nomePagina: p.nome, nomeSezione: x.nome }]))));
/** Le sezioni che si possono nascondere, per chiave «<pagina>:<sezione>». */
export const NASCONDIBILI = new Map(PAGINE.flatMap((p) => p.sezioni.filter((x) => x.nascondibile).map((x) => [`${p.id}:${x.id}`, { pagina: p.id, sezione: x.id, nomePagina: p.nome, nomeSezione: x.nome, effetto: x.nascondibile.effetto || '' }])));
