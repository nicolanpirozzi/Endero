// Il riquadro del configuratore in cinque passi (proprietario, 2026-11-25: «Dividi così la configurazione a step:
// Configurazione prodotto, misure, dati clienti, dati spedizione e pagamento. Divisi a step in modo chiaro»).
// L'HTML esce completo dal build (src/pagine/configuratore.mjs): senza script è un modulo solo, con tutti i passi uno
// sotto l'altro. Qui:
// - un passo alla volta, «Passo n di 5» e i nomi dei passi in cima (quelli già fatti si riaprono); «Continua»
//   controlla solo il passo in cui si è (le regole sono quelle del Worker: src/configuratore/ordine.mjs) e porta al
//   primo campo sbagliato, con l'avviso sotto, come negli altri moduli del sito; «Indietro» non perde nulla;
// - i sotto-campi che compaiono con «Sì» o «Personalizzato»; il prezzo sempre in vista, rifatto a ogni scelta;
// - le finestre dei tessuti e dei colori del filo (una per tipo, per tutti i campi);
// - la camicia che segue le scelte: a ogni cambio l'avviso `endero:camicia` (lo ascolta vesti.js) con il collo, il
//   taschino, le iniziali con il colore del filo, i tessuti (della camicia, del taschino, dei polsini, del fintone,
//   dell'interno collo e dell'interno polso) e i colori del filo di asola e bottoni; e l'avviso `endero:parte` con la
//   parte della camicia su cui fare lo zoom mentre la si sceglie (dal 2026-12-03);
// - ciò che si scrive resta nella scheda del browser (sessionStorage): ricaricando non si perde, chiudendola sì;
// - più camicie nello stesso ordine, anche diverse (2026-11-28): i campi del passo Camicia sono quelli della camicia che
//   si sta creando; le altre stanno in `elenco`, con l'elenco in cima al passo (e «Togli», che per qualche secondo si
//   può annullare) e «Aggiungi un'altra camicia» in fondo; misure, dati e spedizione valgono per tutte. Il prezzo tiene
//   conto degli sconti per quantità e della Promo Natale, e si rifà da solo quando la Promo finisce a pagina aperta (vedi
//   «l'ora dei conti»);
// - l'invio a /api/ordine, che apre il pagamento di Stripe (o dice che non è ancora attivo); subito prima di aprirlo,
//   la miniatura di ogni camicia va a /api/miniatura, una per richiesta. Se il totale del Worker non è quello in vista
//   (l'orologio del telefono è sbagliato), il pagamento non si apre: prima il cliente vede il totale giusto (e se non
//   è l'orologio, gli si chiede di ricaricare la pagina).
// Per i controlli automatici: ?passo=misure (o un altro passo) apre direttamente quel passo.
import { controllaOrdine, controllaCamicia, conti as contiDi, lettere as maiuscole, SPEDIZIONI, provincia, CAMPI_CAMICIA, MASSIMO_CAMICIE, MASSIMO_PEZZI, pezziDi, bottoneSuRichiesta, sconto as scontoPer, euro, PROMO, promoAttiva, paeseDi, capGiusto, sogliaGratis, normaleCodice, FORMA_CODICE, TESTI } from './ordine.mjs';
import { voce, finestraAperta, finestraChiusa, voceFinestraTolta, indietroZitto } from './cronologia.mjs';
import { suggerisciEmail, testi as avvisi } from '../controlli.mjs';
import { miniatura } from './miniatura.js';
import { avvisoCapPagina } from './avviso-cap.js';
import { suggerimentiIndirizzo } from './indirizzo.js';

// (i testi in vigore: configuratore.json con le impostazioni del backoffice, se la pagina le ha; src/configuratore/ordine.mjs)
const S = TESTI.scheda;
const PASSI = S.passi.map((p) => p.id);
const CHIAVE = 'endero-configuratore';
const ridotto = matchMedia('(prefers-reduced-motion: reduce)');
const K = S.carrello;
const riempi = (modello, valori) => String(modello).replace(/\{(\w+)\}/g, (_, k) => valori[k] ?? '');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// come t() del build: ciò che non è confermato, tra [[ ]], si vede evidenziato
const testo = (v) => esc(v).replace(/\[\[(.+?)\]\]/g, '<span class="da-confermare">$1</span>');
const piano = (v) => String(v ?? '').replace(/\[\[|\]\]/g, '');
const perCercare = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
const leggi = () => { try { return JSON.parse(sessionStorage.getItem(CHIAVE) || 'null'); } catch { return null; } };
const scrivi = (v) => { try { if (v) sessionStorage.setItem(CHIAVE, JSON.stringify(v)); else sessionStorage.removeItem(CHIAVE); } catch { /* scheda privata: si va avanti senza */ } };
/** Sposta la pagina di `di` punti: lo fa src/sito.js, passando dallo scorrimento morbido (che se no lo annullerebbe). */
const scorri = (di, subito = false) => document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di, subito } }));
/** Ferma la pagina sotto una finestra (src/sito.js ascolta l'avviso), come fa guida.js. */
function blocca(si) {
  document.documentElement.classList.toggle('dialogo-aperto', si);
  document.dispatchEvent(new CustomEvent('endero:blocca', { detail: si }));
}

/**
 * @param {HTMLFormElement} form   il riquadro (form.configura__scheda)
 * @param {object} o
 * @param {() => Promise} o.passi  la finestra «Come prendere le misure» di guida.js: si chiama la prima volta che si
 *                                 entra nel passo Misure (la apre, se l'indirizzo non dice ?senza-passi)
 * @returns {Promise} si compie quando la camicia può salutare: subito, o alla chiusura della finestra delle misure se
 *                    la pagina si apre proprio sul passo Misure
 */
export function scheda(form, { passi: apriPassi = () => Promise.resolve(), tavolo = () => null } = {}) {
  const cerca = new URLSearchParams(location.search);
  const sezioni = Object.fromEntries([...form.querySelectorAll('[data-passo]')].map((s) => [s.dataset.passo, s]));
  const tappe = [...form.querySelectorAll('[data-vai]')];
  const conta = form.querySelector('[data-conta]');
  const indietro = form.querySelector('[data-indietro]');
  const avanti = form.querySelector('[data-avanti]');
  const esito = form.querySelector('[data-esito]');
  const fondo = form.querySelector('[data-fondo]');
  form.noValidate = true;     // gli avvisi li dà la pagina, sotto i campi, non le nuvolette del browser
  // i campi nascosti dei tessuti e dei colori: senza script vale il <select>, con lo script questi
  for (const x of form.querySelectorAll('[data-valore]')) x.disabled = false;

  // i tessuti e i colori, letti una volta dalle finestre (l'elenco sta nell'HTML una volta sola)
  const campioni = new Map([...document.querySelectorAll('#finestra-tessuti [data-id]')].map((el) => [el.dataset.id, { nome: el.querySelector('.campione__nome').textContent, foto: el.querySelector('img')?.getAttribute('src') || '' }]));
  const tinte = new Map([...document.querySelectorAll('#finestra-colori [data-id]')].map((el) => [el.dataset.id, { nome: el.querySelector('.tinta__nome').textContent, tinta: el.dataset.tinta }]));

  /** I dati piatti del modulo, come li legge il Worker (ordine.mjs), con le camicie dell'ordine in `camicie` (`solo`:
   *  senza, solo i campi del modulo). */
  function dati(solo = false) {
    const d = {};
    for (const [k, v] of new FormData(form)) if (!(k in d) && typeof v === 'string') d[k] = v;
    if (!solo) d.camicie = camicieOra(d);
    return d;
  }
  // ------------------------------------------------------------------ le camicie dell'ordine
  let elenco = [];               // le camicie dell'ordine, piatte (i campi del passo Camicia)
  let corrente = 0;              // quella che si sta creando: i campi del passo Camicia sono i suoi
  let ciclo = null;              // le miniature si stanno facendo mostrando le camicie una dopo l'altra (fotoDiTutte)
  let rimandata = false;         // intanto una scelta è cambiata: alla fine del giro la camicia in vista si aggiorna
  const NOMI_CAMICIA = new Set(CAMPI_CAMICIA);
  /** I campi del passo Camicia, dal modulo: la camicia che si sta creando. */
  function valoriCamicia(d = dati(true)) {
    return Object.fromEntries(CAMPI_CAMICIA.filter((n) => n in d).map((n) => [n, d[n]]));
  }
  /** Le camicie dell'ordine, con quella che si sta creando com'è adesso nel modulo. */
  function camicieOra(d) {
    const ora = valoriCamicia(d || dati(true));
    if (!elenco.length) return [ora];
    return elenco.map((c, i) => (i === corrente ? ora : c));
  }
  /** Scrive una camicia nei campi del passo Camicia. */
  function scriviCamicia(v) {
    for (const el of form.elements) {
      if (!el.name || !NOMI_CAMICIA.has(el.name) || el.disabled) continue;
      const x = String(v?.[el.name] ?? '');
      if (el.type === 'radio') el.checked = el.value === x;
      else if (el.tagName === 'SELECT') { if ([...el.options].some((o) => o.value === x)) el.value = x; } else if (el.type !== 'checkbox' && el.type !== 'button' && el.type !== 'submit') el.value = x;
    }
    for (const n of NOMI_CAMICIA) segna(n, '');
  }

  let attivo = PASSI[0];
  let inviando = false;          // l'ordine sta partendo: i passi restano fermi (revisione del 2026-11-27)
  let partito = false;           // la pagina del pagamento si sta aprendo
  let fino = 0;                  // il passo più avanti raggiunto: fin lì i nomi in cima si riaprono
  let misureViste = false;       // la finestra «Come prendere le misure» si apre la prima volta che si entra nel passo
  let forseVisto = false;        // «Forse intendevi…» ferma «Continua» una volta sola
  let capVisto = false;          // l'avviso sul CAP italiano (avviso-cap.js) pure, finché CAP, città e provincia non cambiano
  const notaCap = avvisoCapPagina(form);
  // i suggerimenti di indirizzo di Google, solo dove il build li accende (data-suggerimenti sul modulo)
  const suggerimenti = suggerimentiIndirizzo(form);
  let salutare = Promise.resolve();

  // ------------------------------------------------------------------ avvisi sotto i campi
  const rigaDi = (nome) => document.getElementById(`campo-${nome}-errore`);
  const campoDi = (nome) => form.querySelector(`[data-campo="${CSS.escape(nome)}"]`);
  const nomeDi = (el) => el?.closest?.('[data-campo]')?.dataset.campo || el?.name || '';
  const passoDi = (el) => el?.closest?.('[data-passo]')?.dataset.passo || '';
  const visibile = (el) => !!el && !el.closest('[hidden]');
  /** Scrive (o toglie) l'avviso sotto un campo. */
  function segna(nome, frase = '') {
    // (l'avviso del codice sconto resta finché lo decide il codice, anche quando i controlli del passo, che con la
    // casella vuota non lo contano più, ripuliscono i campi: verifica del 2026-12-08)
    if (nome === 'codice' && !frase && avvisoCodice) frase = avvisoCodice;
    const riga = rigaDi(nome), el = campoDi(nome);
    if (riga && riga.textContent !== frase) riga.textContent = frase;
    if (!el) return;
    if (frase) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
  }
  /** I campi (con l'avviso) di un passo, nell'ordine della pagina, solo quelli in vista. */
  const campiDi = (passo) => [...(sezioni[passo]?.querySelectorAll('[data-campo]') || [])].filter((el) => visibile(el) || el.matches('[aria-invalid]'));
  // L'avviso sotto la casella del codice sconto lo decide solo il codice (provaCodice, togliCodice, la risposta del
  // Worker): i conti del passo guardano il codice applicato, non la casella, e toccando un altro campo l'avviso spariva
  // con il codice sbagliato ancora scritto (revisione del 2026-12-08)
  let avvisoCodice = '';
  /** Gli avvisi di un passo. Per il passo Camicia, quelli della camicia che si sta creando; ciò che riguarda le altre
   *  camicie o l'ordine intero sta nelle voci che cominciano per «_» (nessun campo le mostra: le guarda controllaPasso). */
  function errori(passo) {
    if (passo !== 'camicia') {
      const e = controllaOrdine(dati(), { passo });
      // (con la casella vuota l'avviso resta in vista ma non ferma l'ordine: si paga senza codice. Prima «Scrivi il
      // codice.» bloccava chi aveva aperto la casella per sbaglio: verifica del 2026-12-08)
      if (passo === 'pagamento' && avvisoCodice && !e.codice && cod && normaleCodice(cod.casella.value)) e.codice = avvisoCodice;
      return e;
    }
    const d = dati();
    const e = controllaOrdine(d, { passo: 'camicia' });
    const qui = Array.isArray(e.camicie) ? { ...(e.camicie[corrente] || {}) } : {};
    if (Array.isArray(e.camicie) && e.camicie.some((x, i) => i !== corrente && x && Object.keys(x).length)) qui._altre = '1';
    if (typeof e.camicie === 'string') qui._camicie = e.camicie;
    if (e.pezzi) qui._pezzi = e.pezzi;
    // il bottone su richiesta non diventa un avviso rosso sotto il campo: lo dice il riquadro con i tasti, che sta già
    // lì sotto (revisione del 2026-11-29: tre frasi quasi uguali una sotto l'altra)
    if (e.bottone) qui._bottone = e.bottone;
    return qui;
  }

  // l'email con un dominio quasi giusto: «Forse intendevi …@gmail.com?», con il tasto che la corregge (come src/sito.js)
  function forse(el) {
    let nota = el.closest('.misura').querySelector('.campo__forse');
    const giusta = el.getAttribute('aria-invalid') ? '' : suggerisciEmail(el.value);
    if (!giusta) { nota?.remove(); return false; }
    if (nota?.dataset.email === giusta) return true;
    if (!nota) {
      nota = document.createElement('p');
      nota.className = 'campo__forse';
      rigaDi('email').after(nota);
    }
    const [prima, dopo = ''] = avvisi.email.forse.split('{email}');
    const tasto = Object.assign(document.createElement('button'), { type: 'button', className: 'campo__correggi', textContent: giusta });
    tasto.setAttribute('aria-label', `${avvisi.email.correggi}: ${giusta}`);
    tasto.addEventListener('click', () => {
      el.value = giusta;
      nota.remove();
      segna('email', errori('dati').email || '');
      salva();
      el.focus();
    });
    nota.dataset.email = giusta;
    nota.replaceChildren(prima, tasto, dopo);
    return true;
  }

  // Uscendo da un campo con il clic su un tasto, l'avviso che compare sposta in giù ciò che sta sotto e il clic va
  // perso (revisione del 2026-11-25, src/sito.js): gli avvisi dell'uscita dal campo aspettano la fine del clic.
  let premuto = false;
  const rimandati = [];
  const sciogli = () => setTimeout(() => { premuto = false; rimandati.splice(0).forEach((f) => f()); });
  document.addEventListener('pointerdown', () => { premuto = true; }, true);
  document.addEventListener('pointerup', sciogli, true);
  document.addEventListener('pointercancel', sciogli, true);
  const dopoIlClic = (f) => (premuto ? rimandati.push(f) : setTimeout(f));

  form.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!el.matches?.('input[type="text"], input[type="tel"], input[type="email"], input:not([type])')) return;
    const nome = nomeDi(el), passo = passoDi(el);
    if (!nome || !passo) return;
    dopoIlClic(() => {
      // un campo solo attraversato non si segna: si segnala a «Continua»
      if (el.value.trim() || el.hasAttribute('aria-invalid')) segna(nome, errori(passo)[nome] || '');
      if (nome === 'email') forse(el);
      if (nome === 'cap' || nome === 'citta' || nome === 'provincia') notaCap.mostra();
    });
  });
  // i dati del CAP italiano si scaricano entrando in un campo dell'indirizzo (avviso-cap.js)
  form.addEventListener('focusin', (e) => {
    if (e.target.closest?.('.indirizzo') && paeseDi({ paese: form.elements.paese?.value })?.id === 'IT') notaCap.carica();
  });
  /** Dopo ogni cambio: gli avvisi già in vista si aggiornano, e spariscono appena il valore è giusto. */
  function riguarda() {
    const e = errori(attivo);
    for (const el of form.querySelectorAll(`[data-passo="${attivo}"] [aria-invalid="true"]`)) {
      const nome = nomeDi(el);
      if (nome) segna(nome, visibile(el) ? (e[nome] || '') : '');
    }
  }

  // ------------------------------------------------------------------ sotto-campi, parti, camicia, prezzo
  let scoperti = [];             // i sotto-campi appena comparsi per una scelta (vedi `scopri`)
  function condizioni() {
    const d = dati();
    for (const el of form.querySelectorAll('[data-se]')) {
      const si = el.dataset.seValore.split(' ').includes(d[el.dataset.se] || '');
      if (el.hidden === si) { el.hidden = !si; if (si) scoperti.push(el); }
    }
  }
  /** I campi comparsi con «Sì» o «Personalizzato» non restano dietro la barra con i tasti: la pagina sale di quanto
   *  serve, senza mandare la riga toccata sotto la testata (revisione del 2026-11-26). */
  function scopri() {
    const el = scoperti.pop();
    scoperti = [];
    if (!el || !visibile(el)) return;
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(), riga = (el.closest('.voce') || el).getBoundingClientRect();
      const su = Math.max(testata(), 0) + 16, giu = fondoLibero();
      const di = Math.min(r.bottom - giu, riga.top - su);
      if (di > 1) scorri(di);
    });
  }

  let vestita = '';
  /** Il colore di un filo, '#rrggbb' minuscolo ('' se non c'è o non è un colore). */
  const tintaDi = (id) => { const x = String(tinte.get(id || '')?.tinta || '').toLowerCase(); return /^#[0-9a-f]{6}$/.test(x) ? x : ''; };
  let avviata = false;           // il primo avviso parte una volta sola, dopo l'avvio (vesti.js ascolta da allora)
  /** Ciò che si vede sulla camicia, dai dati del modulo: l'avviso `endero:camicia`, e la scelta della miniatura. */
  function dettaglioCamicia(d) {
    const l = maiuscole(d.iniziali_lettere || '').replace(/[^\p{L}]/gu, '').slice(0, 3);
    return {
      collo: d.collo || '',
      taschino: d.taschino === 'si',
      // (il colore del filo: finché non lo si sceglie, sulla camicia il ricamo è blu Endero)
      iniziali: d.iniziali === 'si' && d.iniziali_posizione && l ? { posizione: d.iniziali_posizione, lettere: l, colore: tinte.get(d.iniziali_colore)?.tinta || '' } : null,
      // i tessuti che colorano la camicia (vesti.js): il suo, quello del taschino e quello dei polsini; dal 2026-12-03
      // anche fintone, interno collo e interno polso (proprietario: li vuole vedere sulla camicia; il 26 novembre
      // interno collo e polso non c'erano, «così semplifichiamo»). Un tessuto vale solo con «Personalizzato».
      tessuto: d.tessuto || '',
      taschino_tessuto: d.taschino === 'si' ? d.taschino_tessuto || '' : '',
      polsino_tessuto: d.polsino === 'personalizzato' ? d.polsino_tessuto || '' : '',
      fintone_tessuto: d.fintone === 'personalizzato' ? d.fintone_tessuto || '' : '',
      interno_collo_tessuto: d.interno_collo === 'personalizzato' ? d.interno_collo_tessuto || '' : '',
      interno_polso_tessuto: d.interno_polso === 'personalizzato' ? d.interno_polso_tessuto || '' : '',
      // i colori del filo dell'asola e dei bottoni, '#rrggbb' ('' finché non sono scelti)
      asola_colore: d.asola === 'si' ? tintaDi(d.asola_colore) : '',
      filato_colore: tintaDi(d.filato_bottone),
      // dove andranno le iniziali, anche prima di scriverle (lo zoom ci va appena si sceglie il posto)
      iniziali_posto: d.iniziali === 'si' ? d.iniziali_posizione || '' : '',
    };
  }
  function camicia(sempre = false) {
    if (!avviata && !sempre) return;
    // durante il giro delle miniature la camicia in vista è quella da fotografare: alla fine torna questa
    if (ciclo && !sempre) { rimandata = true; return; }
    avviata = true;
    const detail = dettaglioCamicia(dati());
    const ora = JSON.stringify(detail);
    if (!sempre && ora === vestita) return;
    vestita = ora;
    document.dispatchEvent(new CustomEvent('endero:camicia', { detail }));
  }

  // ------------------------------------------------------------------ l'ora dei conti
  // La Promo Natale finisce a un'ora precisa (contenuti/it/promo.json). A pagina aperta la barra in cima se ne andava,
  // ma riepilogo e totale restavano al 30% e il Worker faceva pagare di più (revisione del 2026-11-29): i conti si
  // rifanno da soli quando la Promo finisce. Non con un'attesa sola fino alla fine (oltre 24,8 giorni il browser non la
  // conta, e un computer in sospensione la ritarda): un controllo ogni minuto e quando la pagina torna in vista, che li
  // rifà solo se la Promo è cambiata. L'ora è quella del telefono finché il Worker non dice che i suoi conti sono
  // diversi (l'orologio del telefono è sbagliato): da lì in poi vale la sua, perché quanto si paga lo decide lui.
  let scarto = 0;                // l'ora del Worker meno quella del telefono, in millisecondi
  const adesso = () => Date.now() + scarto;
  let promoVista = null;         // la Promo valeva negli ultimi conti in vista (null: non ancora fatti)
  let totaleVisto = null;        // il totale in vista, in centesimi
  let promoFinita = false;       // si è già detto a src/sito.js che la Promo è finita (l'avviso `endero:promo-finita`)
  let prezziVecchi = false;      // i conti della pagina non tornano con quelli del Worker nemmeno alla sua ora
  function guardaPromo() {
    if (promoVista === null || promoAttiva(adesso()) === promoVista || form.dataset.fatto) return;
    const prima = totaleVisto, eraAttiva = promoVista;
    aggiorna();
    // al passo Pagamento il cliente sta per pagare: gli si dice perché il totale è cambiato (senza spostare la pagina)
    if (attivo === 'pagamento' && totaleVisto !== prima && !inviando) esito.innerHTML = testo(fraseCambiato(eraAttiva && !promoVista));
  }
  if (PROMO.attiva !== false) {
    setInterval(guardaPromo, 60 * 1000);
    addEventListener('pageshow', guardaPromo);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') guardaPromo(); });
  }
  /** La frase per un totale cambiato: per la fine della Promo, o (dal Worker) con il totale nuovo. */
  // (con il nome del tasto da premere: «conferma di nuovo» rimandava a un tasto che si chiama «Vai al pagamento»)
  const fraseCambiato = (finita, totale = totaleVisto) => riempi(finita ? S.pagamento.cambiato_promo : S.pagamento.cambiato, { totale: euro(totale), tasto: S.pagamento.paga });

  const contoCamicia = form.querySelector('[data-conto-camicia]');
  const contoTotale = form.querySelector('[data-conto-totale]');
  const contoFuori = form.querySelector('[data-conto-fuori]');
  const contoListino = form.querySelector('[data-conto-listino]');
  const contoListinoCifra = form.querySelector('[data-conto-listino-cifra]') || contoListino;
  const contoSconto = form.querySelector('[data-conto-sconto]');
  const scriviSe = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };

  // ------------------------------------------------------------------ il codice sconto (2026-12-08)
  // Si scrive al passo Pagamento e si prova con «Applica»: lo controlla il Worker (/api/codice, worker/codici.mjs), che
  // dice com'è fatto ({ codice, tipo, valore, minimo }); da lì i conti della pagina lo contano. Con l'ordine parte solo
  // il codice applicato (in un campo nascosto: la casella non ha più il nome), e il Worker lo ricontrolla. Senza script
  // la casella è un campo del modulo e il codice parte con l'ordine.
  const KC = S.pagamento.codice || null;
  let codiceAttivo = null;       // il codice letto dal Worker, o null
  // il codice ricordato (ricaricando la pagina) finché il Worker non ha detto se vale: si ricorda ancora, così una
  // ricarica durante la prova, o dopo una prova finita male per la rete, non lo perde (verifica del 2026-12-08)
  let codiceRicordato = '';
  const conti = (d, { adesso: ora = adesso() } = {}) => contiDi(d, { adesso: ora, codice: codiceAttivo });
  const boxCodice = KC && form.querySelector('[data-codice]');
  const cod = boxCodice ? {
    apri: boxCodice.querySelector('[data-codice-apri]'),
    dentro: boxCodice.querySelector('[data-codice-box]'),
    casella: boxCodice.querySelector('#campo-codice'),
    applica: boxCodice.querySelector('[data-codice-applica]'),
    fatto: boxCodice.querySelector('[data-codice-fatto]'),
    frase: boxCodice.querySelector('[data-codice-frase]'),
    togli: boxCodice.querySelector('[data-codice-togli]'),
    nascosto: Object.assign(document.createElement('input'), { type: 'hidden', name: 'codice', value: '' }),
    annuncio: boxCodice.querySelector('[data-codice-annuncio]'),
  } : null;
  if (cod) {
    cod.casella.removeAttribute('name');
    boxCodice.append(cod.nascosto);
    cod.apri.hidden = false;
    cod.dentro.hidden = true;
    cod.applica.hidden = false;
  }
  /** Mostra la casella del codice (vuota o con `valore`), con il fuoco dentro se `fuoco`. */
  function apriCodice({ valore = null, fuoco = true } = {}) {
    if (!cod) return;
    cod.apri.hidden = true;
    cod.apri.setAttribute('aria-expanded', 'true');
    cod.fatto.hidden = true;
    cod.dentro.hidden = false;
    if (valore !== null) cod.casella.value = valore;
    if (fuoco) cod.casella.focus();
  }
  const segnaCodice = (frase) => { avvisoCodice = frase; segna('codice', frase); };
  /** Toglie il codice applicato. `frase`: l'avviso da mostrare sotto la casella (il Worker l'ha rifiutato). */
  function togliCodice({ frase = '', fuoco = false } = {}) {
    if (!cod) return;
    codiceAttivo = null;
    codiceRicordato = '';
    cod.nascosto.value = '';
    // il codice rifiutato dal Worker non resta nella casella: l'ordine dopo parte senza (prima il «Paga» lo riprovava
    // da solo, /api/codice lo accettava e il Worker lo rifiutava di nuovo, in un giro senza uscita: verifica del
    // 2026-12-08). La frase sotto la casella dice perché
    if (frase) { apriCodice({ valore: '', fuoco }); segnaCodice(frase); } else {
      cod.fatto.hidden = true;
      cod.dentro.hidden = true;
      cod.apri.hidden = false;
      cod.apri.setAttribute('aria-expanded', 'false');
      cod.casella.value = '';
      segnaCodice('');
      if (cod.annuncio) cod.annuncio.textContent = '';
      if (fuoco) cod.apri.focus();
    }
    aggiorna();
    salva();
  }
  /** Dopo i conti: il codice applicato, o perché non vale ancora (la spesa minima). Parte con l'ordine solo se vale. */
  function mostraCodice(c) {
    if (!cod || !codiceAttivo) return;
    const no = c.codice?.applicato === false;
    cod.nascosto.value = no ? '' : codiceAttivo.codice;
    cod.fatto.classList.toggle('codice__fatto--no', no);
    const frase = !no ? riempi(KC.applicato, { codice: codiceAttivo.codice })
      : c.codice.motivo === 'minimo' ? riempi(KC.errori.minimo, { minimo: euro(c.codice.minimo) })
        : KC.errori[c.codice.motivo] || KC.errori.non_valido;
    scriviSe(cod.frase, frase);
    // chi usa un lettore di schermo sente com'è andata (il paragrafo compare insieme alla frase, e non si annuncia), e
    // il tasto dice quale codice toglie
    if (cod.annuncio) scriviSe(cod.annuncio, frase);
    if (KC.togli_nome) cod.togli.setAttribute('aria-label', riempi(KC.togli_nome, { codice: codiceAttivo.codice }));
  }
  let provaInCorso = null;
  /** Prova il codice scritto nella casella: vero se il Worker l'ha accettato. Durante una prova si ha la stessa
   *  (l'invio dell'ordine la aspetta: prima si fermava senza dire niente). `fuoco`: falso quando la prova parte da sola
   *  (il codice ricordato, ricaricando la pagina o tornando dal pagamento), che non deve spostare il fuoco. */
  function provaCodice({ fuoco = true } = {}) {
    if (!cod) return Promise.resolve(false);
    if (provaInCorso) return provaInCorso;
    const v = normaleCodice(cod.casella.value);
    if (!v) { segnaCodice(KC.errori.vuoto); if (fuoco) cod.casella.focus(); return Promise.resolve(false); }
    if (!FORMA_CODICE.test(v)) { segnaCodice(KC.errori.non_valido); if (fuoco) cod.casella.focus(); return Promise.resolve(false); }
    provaInCorso = prova(v, fuoco).finally(() => { provaInCorso = null; });
    return provaInCorso;
  }
  async function prova(v, fuoco) {
    cod.applica.disabled = true;
    cod.applica.textContent = KC.attesa;
    try {
      const r = await fetch('/api/codice', { method: 'POST', body: JSON.stringify({ codice: v, email: form.elements.email?.value || '' }), headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
      const x = await r.json().catch(() => ({}));
      const k = x?.codice;
      if (r.ok && x.ok && k && typeof k.codice === 'string' && ['percento', 'importo', 'spedizione'].includes(k.tipo)) {
        codiceAttivo = { codice: k.codice, tipo: k.tipo, valore: Number(k.valore) || 0, minimo: Number(k.minimo) || 0 };
        codiceRicordato = '';
        segnaCodice('');
        cod.dentro.hidden = true;
        cod.fatto.hidden = false;
        aggiorna();
        salva();
        if (fuoco) cod.togli.focus();
        return true;
      }
      const motivo = x?.errore || (r.status === 429 ? 'troppi' : r.ok || r.status === 404 || r.status === 422 ? 'non_valido' : 'rete');
      if (motivo !== 'rete' && motivo !== 'troppi') codiceRicordato = '';
      segnaCodice(KC.errori[motivo] || KC.errori.rete);
      if (fuoco) cod.casella.focus();
      return false;
    } catch {
      segnaCodice(KC.errori.rete);
      return false;
    } finally {
      cod.applica.disabled = false;
      cod.applica.textContent = KC.applica;
    }
  }
  if (cod) {
    // (mentre l'ordine parte, aprire, applicare e togliere non fanno niente: l'ordine è già partito con i conti di
    // prima, e la pagina avrebbe mostrato un totale diverso da quello da pagare: verifica del 2026-12-08)
    cod.apri.addEventListener('click', () => { if (!inviando) apriCodice(); });
    cod.applica.addEventListener('click', () => { if (!inviando) provaCodice(); });
    cod.togli.addEventListener('click', () => { if (!inviando) togliCodice({ fuoco: true }); });
    // Invio nella casella prova il codice (non manda l'ordine né passa alla casella dopo)
    cod.casella.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (!inviando) provaCodice();
    });
    // scrivendo, l'avviso di prima se ne va
    cod.casella.addEventListener('input', () => { codiceRicordato = ''; segnaCodice(''); });
  }

  function prezzi() {
    const d = dati();
    const ora = adesso();
    const c = conti(d, { adesso: ora });
    promoVista = promoAttiva(ora);
    totaleVisto = c.totale;
    // per l'ora dei conti la Promo è finita: anche la barra in cima se ne va (la toglie src/sito.js), che con l'ora del
    // Worker diceva ancora «Promo Natale» sopra un riepilogo senza (seconda verifica del 2026-11-29)
    if (!promoVista && !promoFinita && PROMO.attiva !== false) {
      promoFinita = true;
      document.dispatchEvent(new CustomEvent('endero:promo-finita'));
    }
    // la camicia che si sta creando: quanto costa una, già scontata, e (con lo sconto) il prezzo pieno barrato. Nel
    // barrato c'è anche «Prezzo pieno», nascosto, per chi usa un lettore di schermo (che lo leggeva come un secondo
    // prezzo: revisione del 2026-11-29); qui si scrive solo la cifra, accanto
    const riga = c.righe[elenco.length ? corrente : 0] || c.righe[0];
    scriviSe(contoCamicia, euro(riga.unitario));
    // (lo sconto in percentuale è quello per quantità o della Promo più quello del codice, se è in percentuale)
    if (contoListino) { contoListino.hidden = !c.percento; scriviSe(contoListinoCifra, c.percento ? euro(riga.prezzo * 100) : ''); }
    if (contoSconto) { contoSconto.hidden = !c.percento; scriviSe(contoSconto, c.percento ? `−${c.percento}%` : ''); }
    // (sul telefono, al passo Pagamento, la pillola dello sconto prende il posto della parola «Totale»: configuratore.css)
    form.classList.toggle('configura__scheda--sconto', !!c.percento);
    scriviSe(contoTotale, euro(c.totale));
    // con un CAP dove non si spedisce (Livigno, Campione, San Marino, Vaticano e le altre zone di FUORI in ordine.mjs)
    // la barra non mostra un totale con una spedizione che non c'è: dice che lì non si spedisce (proprietario,
    // 2026-12-10). Oltre le 100 camicie vale «Offerta dedicata» (mostraRichiesta), che resta sola. Nei passi prima di
    // Spedizione, dove il CAP non si vede, «Qui non spediamo» non si capirebbe: lì il totale è quello delle sole camicie
    // (revisione del 2026-12-10, da far vedere al proprietario)
    if (contoFuori) {
      const modo = SPEDIZIONI.find((s) => s.id === d.spedizione);
      const fuori = !!modo && (modo.prezzo > 0 || !!modo.giorni) && capGiusto(d.cap, paeseDi(d)) === 'fuori' && pezziDi(camicieOra()) <= MASSIMO_PEZZI;
      const prima = PASSI.indexOf(attivo) < PASSI.indexOf('spedizione');
      contoFuori.hidden = !fuori || prima;
      contoFuori.parentElement.classList.toggle('conto--fuori', fuori && !prima);
      if (fuori && prima) scriviSe(contoTotale, euro(c.capi));
    }
    mostraCodice(c);
    // il prezzo di ogni modo di ricevere la camicia, con le camicie scelte («Gratis» sopra la soglia della sua zona, o
    // con un codice di spedizione gratuita)
    // (i conti rifatti con quel modo: un codice può valere con uno e non con un altro, verifica del 2026-12-08)
    for (const el of form.querySelectorAll('[data-prezzo-modo]')) {
      const modo = SPEDIZIONI.find((s) => s.id === el.dataset.prezzoModo);
      // (un modo che la pagina ha ma le impostazioni no: spento dal backoffice mentre la pagina era in cache)
      if (!modo) continue;
      const cm = modo.id === d.spedizione ? c : conti({ ...d, spedizione: modo.id }, { adesso: ora });
      const gratis = !modo.prezzo || (cm.spedizione === null ? !!c.codice?.spedizione || c.capi >= sogliaGratis(modo) : cm.spedizione === 0);
      const scritta = gratis ? S.spedizione.gratis : euro(modo.prezzo * 100);
      if (el.textContent !== scritta) el.textContent = scritta;
      el.classList.toggle('modo__prezzo--gratis', gratis && !!modo.prezzo);
    }
    return c;
  }

  // ------------------------------------------------------------------ quantità
  const quantita = form.elements.quantita;
  const qMin = Number(quantita?.dataset.min || 1), qMax = Number(quantita?.dataset.max || 999);
  const tastiQ = [...form.querySelectorAll('[data-quanti]')];
  function tastiQuantita() {
    const q = Number.parseInt(quantita.value, 10);
    for (const b of tastiQ) b.disabled = Number(b.dataset.quanti) < 0 ? !(q > qMin) : (Number.isFinite(q) && q >= qMax);
  }
  for (const b of tastiQ) {
    b.addEventListener('click', () => {
      const q = Number.parseInt(quantita.value, 10);
      const nuovo = Math.min(qMax, Math.max(qMin, (Number.isFinite(q) ? q : qMin - Number(b.dataset.quanti)) + Number(b.dataset.quanti)));
      quantita.value = String(nuovo);
      quantita.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  // solo cifre, anche incollando «3 camicie»
  quantita?.addEventListener('input', () => {
    // (tante cifre quante ne ammette il campo: con tre, 1000 diventava 100 e l'ordine andava avanti; revisione del 29)
    const solo = (quantita.value.match(/\d+/)?.[0] || '').slice(0, quantita.maxLength > 0 ? quantita.maxLength : 4);
    if (solo !== quantita.value) quantita.value = solo;
  });

  // ------------------------------------------------------------------ tessuti e colori scelti
  function mostraScelta(box) {
    const input = box.querySelector('[data-valore]');
    const scritta = box.querySelector('.scegli__testo');
    const campione = box.querySelector('.scegli__campione');
    const tessuto = box.dataset.scegli === 'tessuto';
    const v = input.value;
    const voce = tessuto ? campioni.get(v) : tinte.get(v);
    if (v && !voce) input.value = '';
    box.classList.toggle('scegli--fatto', !!voce);
    scritta.textContent = voce ? voce.nome : scritta.dataset.vuoto;
    box.querySelector('.scegli__cambia').hidden = !voce;
    const togli = box.querySelector('[data-togli]');
    if (togli) togli.hidden = !voce;
    const chiave = voce ? (tessuto ? voce.foto : voce.tinta) : '';
    if (campione.dataset.chiave === chiave) return;
    campione.dataset.chiave = chiave;
    if (!voce) campione.innerHTML = '<svg class="icona" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M8 3.5v9M3.5 8h9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    else if (tessuto) campione.innerHTML = voce.foto ? `<img src="${esc(voce.foto)}" alt="" width="320" height="214" decoding="async" draggable="false">` : '';
    else campione.innerHTML = `<i class="scegli__tinta" style="--tinta: ${esc(voce.tinta)}"></i>`;
  }
  const scelte = [...form.querySelectorAll('[data-scegli]')];
  for (const box of scelte) {
    box.querySelector('[data-togli]')?.addEventListener('click', () => {
      const input = box.querySelector('[data-valore]');
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      box.querySelector('.scegli__tasto').focus();
    });
  }

  // ------------------------------------------------------------------ ricordare
  // (il codice sconto non si ricorda: ricaricando la pagina lo si prova di nuovo, così il Worker lo ricontrolla)
  const NON = new Set(['privacy', 'sito_web', 'cf-turnstile-response', 'cerca', 'codice']);
  function valori() {
    const v = {};
    for (const el of form.elements) {
      if (!el.name || NON.has(el.name) || el.disabled) continue;
      if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; } else if (el.type !== 'checkbox' && el.type !== 'submit' && el.type !== 'button') v[el.name] = el.value;
    }
    return v;
  }
  const salva = () => { if (!form.dataset.fatto) scrivi({ v: valori(), passo: attivo, fino, camicie: camicieOra(), corrente, codice: codiceAttivo?.codice || codiceRicordato }); };
  function ripristina(v) {
    for (const el of form.elements) {
      if (!el.name || !(el.name in v) || NON.has(el.name)) continue;
      const x = String(v[el.name]);
      if (el.type === 'radio') el.checked = el.value === x;
      else if (el.tagName === 'SELECT') { if ([...el.options].some((o) => o.value === x)) el.value = x; } else if (el.type !== 'checkbox') el.value = x.slice(0, el.maxLength > 0 ? el.maxLength : 400);
    }
    // un radio senza valore ricordato resta com'era (i valori predefiniti dell'HTML)
  }

  /** Tutto ciò che dipende dalle scelte. */
  function aggiorna() {
    condizioni();
    for (const box of scelte) mostraScelta(box);
    if (quantita) tastiQuantita();
    if (elenco.length) elenco[corrente] = valoriCamicia();
    const c = prezzi();
    mostraCarrello(c);
    mostraRichiesta();
    camicia();
    if (attivo === 'pagamento') riepilogo();
  }

  // ------------------------------------------------------------------ l'offerta dedicata
  // Oltre MASSIMO_PEZZI camicie nell'ordine, o con il bottone personalizzato, l'ordine online si ferma e il riquadro
  // dice di contattare Endero, con WhatsApp (il messaggio dice già quante camicie) ed email (proprietario, 2026-11-29:
  // «Contattaci per ordini superiori ai 100 pz per un'offerta dedicata», «Si ferma: solo contatto», bottone «Solo su
  // richiesta»). Lo stesso controllo lo fa il Worker (controllaOrdine).
  // I riquadri stanno sotto il campo che li fa scattare: quello dei pezzi sotto la Quantità, quello del bottone sotto il
  // Bottone, e compare con «Personalizzato» come i sotto-campi (`condizioni`). Oltre 100 camicie la barra in fondo dice
  // «Offerta dedicata» al posto di sconto e totale: un prezzo che online non si può pagare non si mostra (revisione del
  // 2026-11-29).
  const R = S.richiesta || {};
  const boxPezzi = form.querySelector('[data-richiesta="pezzi"]');
  const boxBottone = form.querySelector('[data-richiesta="bottone"]');
  const contoRichiesta = form.querySelector('[data-conto-richiesta]');
  const notaUna = form.querySelector('[data-nota-una]');
  const notaPiu = form.querySelector('[data-nota-piu]');
  let richiestaPrima = '';
  function mostraRichiesta() {
    const n = pezziDi(camicieOra());
    const troppe = n > MASSIMO_PEZZI;
    if (boxPezzi) {
      if (boxPezzi.hidden === troppe) { boxPezzi.hidden = !troppe; if (troppe) scoperti.push(boxPezzi); }
      const wa = boxPezzi.querySelector('[data-richiesta-wa]');
      if (troppe) wa.href = `${wa.dataset.wa}?text=${encodeURIComponent(R.wa_pezzi.replace('{n}', n))}`;
    }
    if (contoRichiesta) {
      contoRichiesta.hidden = !troppe;
      contoRichiesta.parentElement.classList.toggle('conto--richiesta', troppe);
    }
    // oltre le 100 camicie vale l'offerta dedicata: la riga che dice quanto manca allo sconto non serve
    if (troppe && spinta) spinta.hidden = true;
    // il pagamento di prova: «la camicia non viene cucita», o «le camicie» se sono più di una
    if (notaUna && notaPiu) { notaUna.hidden = n > 1; notaPiu.hidden = n <= 1; }
    const quale = troppe ? 'pezzi' : boxBottone && !boxBottone.hidden ? 'bottone' : '';
    if (quale && quale !== richiestaPrima) annuncia(R[quale]);
    richiestaPrima = quale;
  }
  /** «Continua» fermato da un riquadro: il riquadro in vista con il campo che lo ha fatto scattare, il fuoco su
   *  WhatsApp, e la frase detta a chi usa un lettore di schermo (revisione del 2026-11-29). */
  function fermaSuRichiesta(box, fuoco) {
    if (!box) return;
    if (fuoco) {
      box.querySelector('[data-richiesta-wa]')?.focus({ preventScroll: true });
      // la voce intera se ci sta fra testata e barra in fondo, se no il riquadro, se no i suoi tasti (telefono di
      // traverso: i tasti restavano sotto la barra; revisione del 2026-11-29)
      // (la barra in fondo misurata con la sua altezza: in fondo alla pagina non è ancora attaccata al bordo dello
      // schermo, e la sua posizione di quel momento faceva sembrare lo spazio più piccolo)
      const spazio = (innerHeight - (fondo?.offsetHeight || 0) - 12) - (Math.max(testata(), 0) + 16);
      const quale = [box.closest('.voce'), box, box.querySelector('.richiesta__tasti')].find((x) => x && x.getBoundingClientRect().height <= spazio);
      portaInVista(quale || box.querySelector('[data-richiesta-wa]') || box);
    }
    scoperti = [];
    annuncia(box.querySelector('.richiesta__testo')?.textContent || '');
  }

  // ------------------------------------------------------------------ l'elenco delle camicie, «Aggiungi»
  const boxCarrello = form.querySelector('[data-carrello]');
  const listaCarrello = form.querySelector('[data-carrello-elenco]');
  const boxAggiungi = form.querySelector('[data-aggiungi-box]');
  const tastoAggiungi = form.querySelector('[data-aggiungi]');
  const notaAggiungi = form.querySelector('[data-aggiungi-nota]');
  const spinta = form.querySelector('[data-spinta]');
  let scaglioneVisto = null;     // lo sconto dell'ultima frase in vista (vedi mostraCarrello)
  let tolta = null;              // la camicia appena tolta, finché si può rimettere: { camicia, i, alta, timer } (togliCamicia)
  const annuncio = form.querySelector('[data-annuncio]');
  // (le frasi che arrivano nello stesso momento, come lo sconto nuovo e «Camicia 3 aggiunta», si leggono insieme)
  let daDire = [];
  const annuncia = (frase) => {
    if (!annuncio || !frase) return;
    if (!daDire.length) { annuncio.textContent = ''; requestAnimationFrame(() => { annuncio.textContent = daDire.join(' '); daDire = []; }); }
    daDire.push(frase);
  };
  const nomeCollo = (id) => S.camicia.campi.find((x) => x.nome === 'collo')?.opzioni?.find((o) => o.id === id)?.nome || '';
  /** Una riga che dice com'è una camicia: tessuto e collo. (Quante, sulla riga del nome: in fondo a questa, che con un
   *  tessuto dal nome lungo si taglia, spariva dietro i puntini: revisione del 2026-11-29.) */
  const riassunto = (x) => [campioni.get(x.tessuto)?.nome || K.senza_tessuto, nomeCollo(x.collo) && `collo ${nomeCollo(x.collo).toLowerCase()}`].filter(Boolean).join(' · ');
  /** La riga che dice quanto manca al prossimo sconto, o lo sconto che c'è già. */
  function fraseSconto(c) {
    const ora = c.sconto.percento, t = adesso();
    for (let n = c.quantita + 1; n <= c.quantita + 20; n++) {
      const s = scontoPer(n, t);
      if (s.percento <= ora) continue;
      const manca = n - c.quantita;
      const modello = s.promo ? (manca === 1 ? K.spinta_promo_una : K.spinta_promo) : (manca === 1 ? K.spinta_una : K.spinta);
      return riempi(modello, { n: manca, sconto: s.percento });
    }
    return ora ? riempi(c.sconto.promo ? K.con_promo : K.con_sconto, { sconto: ora }) : '';
  }
  function mostraCarrello(c) {
    if (!boxAggiungi) return;
    const lista = camicieOra();
    boxAggiungi.hidden = false;
    const pieno = lista.length >= MASSIMO_CAMICIE;
    tastoAggiungi.disabled = pieno;
    scriviSe(notaAggiungi, pieno ? riempi(K.pieno, { n: MASSIMO_CAMICIE }) : K.aggiungi_nota);
    const frase = fraseSconto(c);
    spinta.hidden = !frase;
    scriviSe(spinta, frase);
    spinta.classList.toggle('carrello__spinta--promo', !!(c.sconto.promo || /Promo/.test(frase)));
    // chi usa un lettore di schermo sente la frase quando lo sconto cambia (non a ogni + o −: parlerebbe di continuo)
    const scaglione = `${c.sconto.percento}${c.sconto.promo ? 'p' : ''}`;
    // oltre 100 camicie sconti e prezzi non si mostrano (vale l'offerta dedicata): non si annunciano nemmeno
    const troppe = pezziDi(lista) > MASSIMO_PEZZI;
    if (scaglioneVisto !== null && scaglione !== scaglioneVisto && !troppe) annuncia(frase);
    scaglioneVisto = scaglione;
    // (mentre c'è «Camicia tolta · Annulla» l'elenco resta, anche se di camicie ne è rimasta una)
    boxCarrello.hidden = lista.length < 2 && !tolta;
    // al passo Pagamento, con più camicie, la barra non dice «a camicia» (sarebbe il prezzo di quella aperta per ultima:
    // «80 € 72 € a camicia» con camicie da 120 e da 80 €): i prezzi di ognuna sono nel riepilogo
    form.classList.toggle('configura__scheda--piu', lista.length > 1);
    // (l'elenco nascosto si svuota: non restano tasti di camicie che non ci sono più)
    if (boxCarrello.hidden) { if (listaCarrello.dataset.html) { listaCarrello.innerHTML = ''; listaCarrello.dataset.html = ''; } return; }
    const voci = lista.map((x, i) => {
      const foto = campioni.get(x.tessuto)?.foto;
      const nome = riempi(K.camicia, { n: i + 1 });
      const azioni = (i === corrente ? `<span class="carrello__stato">${esc(K.corrente)}</span>`
        : `<button class="carrello__azione" type="button" data-apri-camicia="${i}" aria-label="${esc(riempi(K.modifica_etichetta, { n: i + 1 }))}">${esc(K.modifica)}</button>`)
        + (lista.length > 1 ? `<button class="carrello__azione" type="button" data-togli-camicia="${i}" aria-label="${esc(riempi(K.togli_etichetta, { n: i + 1 }))}">${esc(K.togli)}</button>` : '');
      // (il «·» fra il nome e quante lo mette configuratore.css: se la quantità va a capo, non comincia la riga)
      return `<li class="carrello__voce${i === corrente ? ' carrello__voce--corrente' : ''}"${i === corrente ? ' aria-current="true"' : ''}>
        <span class="carrello__campione" aria-hidden="true">${foto ? `<img src="${esc(foto)}" alt="" width="320" height="214" decoding="async" draggable="false">` : ''}</span>
        <span class="carrello__testo"><span class="carrello__nome"><span>${esc(nome)}</span> <span class="carrello__quante">${esc(riempi(K.quante, { q: Number.parseInt(x.quantita, 10) || 1 }))}</span></span><span class="carrello__dettagli">${esc(riassunto(x))}</span></span>
        <span class="carrello__prezzo">${troppe ? '' : esc(euro(c.righe[i]?.importo || 0))}</span>
        <span class="carrello__tasti">${azioni}</span>
      </li>`;
    });
    // la camicia appena tolta: al suo posto, «Camicia tolta · Annulla»
    if (tolta) voci.splice(Math.min(tolta.i, voci.length), 0, `<li class="carrello__tolta"${tolta.alta ? ` style="min-height: ${Math.round(tolta.alta)}px"` : ''}>
        <span class="carrello__tolta-testo">${esc(K.tolta_riga)}</span> <span class="carrello__tolta-testo" aria-hidden="true">·</span>
        <button class="carrello__azione" type="button" data-annulla-camicia aria-label="${esc(riempi(K.annulla_etichetta, { n: tolta.i + 1 }))}">${esc(K.annulla)}</button>
      </li>`);
    const html = voci.join('');
    if (listaCarrello.dataset.html === html) return;
    // l'elenco si ridisegna (un prezzo cambiato, la Promo finita…): il fuoco resta sul tasto che l'aveva
    const f = listaCarrello.contains(document.activeElement) ? document.activeElement : null;
    const chiave = f && ['data-apri-camicia', 'data-togli-camicia', 'data-annulla-camicia'].find((a) => f.hasAttribute(a));
    listaCarrello.innerHTML = html;
    listaCarrello.dataset.html = html;
    if (chiave) listaCarrello.querySelector(`[${chiave}="${CSS.escape(f.getAttribute(chiave))}"]`)?.focus({ preventScroll: true });
  }
  /** Passa a un'altra camicia dell'elenco: i suoi campi nel passo Camicia, e la camicia in vista diventa lei. */
  function apriCamicia(i, { porta = true } = {}) {
    const lista = camicieOra();
    if (!lista[i]) return;
    elenco = lista;
    if (i !== corrente) {
      mettiParte(null);
      // (quella che si lascia è la camicia in vista: se è finita, se ne prepara la miniatura)
      if (!Object.keys(controllaCamicia(lista[corrente])).length) preparaMiniatura(dettaglioCamicia(lista[corrente]));
      corrente = i;
      scriviCamicia(elenco[i]);
    }
    aggiorna(); salva();
    scoperti = [];
    annuncia(riempi(K.camicia, { n: i + 1 }));
    if (porta && attivo === 'camicia') { inCima(); sezioni.camicia.querySelector('.passo__titolo')?.focus({ preventScroll: true }); }
  }
  function aggiungiCamicia() {
    const ora = valoriCamicia();
    const e = controllaCamicia(ora);
    const nomi = Object.keys(e);
    if (nomi.length) {
      for (const el of campiDi('camicia')) segna(el.dataset.campo, visibile(el) ? (e[el.dataset.campo] || '') : '');
      const primo = campiDi('camicia').map((el) => el.dataset.campo).find((n) => e[n]);
      if (primo) vaiAlCampo(primo);
      return;
    }
    const lista = camicieOra();
    if (lista.length >= MASSIMO_CAMICIE) return;
    preparaMiniatura(dettaglioCamicia(ora));
    mettiParte(null);
    elenco = lista;
    // la nuova parte da questa (stesso collo, stesse iniziali…): si sceglie il tessuto e si cambia ciò che si vuole
    elenco.push({ ...ora, tessuto: '', quantita: '1' });
    corrente = elenco.length - 1;
    scriviCamicia(elenco[corrente]);
    aggiorna(); salva();
    annuncia(riempi(K.aggiunta, { n: corrente + 1 }));
    const tasto = campoDi('tessuto')?.closest('[data-scegli]')?.querySelector('.scegli__tasto') || campoDi('tessuto');
    tasto?.focus({ preventScroll: true });
    mostraNuova();
  }
  /** Dopo «Aggiungi»: in vista la camicia nuova dell'elenco e, sotto, il Tessuto da scegliere. Prima si portava in vista
   *  la cima del riquadro, e sul telefono (o su uno schermo basso) la camicia nuova e il suo Tessuto restavano sotto la
   *  barra con i tasti (revisione del 2026-11-29). Se non ci stanno tutte e due, il Tessuto, come vaiAlCampo. */
  function mostraNuova() {
    const voce = listaCarrello.querySelector('.carrello__voce--corrente');
    const campo = campoDi('tessuto')?.closest('.voce');
    if (!voce || !campo) { vaiAlCampo('tessuto'); return; }
    const a = voce.getBoundingClientRect(), b = campo.getBoundingClientRect();
    // (la barra con i tasti si misura dov'è a pagina spostata, attaccata al fondo dello schermo: adesso, con «Aggiungi»
    // appena toccato in fondo al passo, sta più in su, e la camicia nuova finiva sotto la testata)
    const su = Math.max(testata(), 0) + 16, giu = innerHeight - (fondo?.getBoundingClientRect().height || 0) - 12;
    if (b.bottom - a.top > giu - su) { vaiAlCampo('tessuto'); return; }
    if (a.top < su) scorri(a.top - su);
    else if (b.bottom > giu) scorri(b.bottom - giu);
  }
  // «Togli» e «Annulla» (proprietario, 2026-11-29: «Sì, con «Annulla»»). Tolta una camicia, per qualche secondo al suo
  // posto c'è «Camicia tolta · Annulla»: «Annulla» la rimette allo stesso posto, con le sue scelte, e la camicia in vista
  // resta quella che si sta creando. La riga se ne va dopo sei secondi, o appena si fa altro nell'elenco («Modifica»,
  // un altro «Togli», «Aggiungi») o si cambia passo. Con la tastiera il fuoco va su «Annulla», e lì la riga aspetta:
  // se ne va quando il fuoco passa altrove (chi usa un lettore di schermo sente la frase e poi il tasto, sei secondi non
  // gli bastano).
  const TEMPO_ANNULLA = 6000;
  // l'ultimo gesto nella pagina (mouse che si muove, dito, tasto, rotella): la riga di «Annulla» aspetta che passi
  const QUIETE = 1500;
  let ultimoGesto = -Infinity;
  for (const tipo of ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'wheel']) addEventListener(tipo, () => { ultimoGesto = performance.now(); }, { capture: true, passive: true });
  const annullaInVista = () => document.activeElement?.matches?.('[data-annulla-camicia]');
  function togliCamicia(i, { tastiera = false } = {}) {
    chiudiTolta({ rifai: false });
    const lista = camicieOra();
    if (lista.length < 2 || !lista[i]) return;
    // (la riga di «Annulla» alta come la camicia che prende il posto: l'elenco sotto non salta)
    const alta = listaCarrello.querySelector(`[data-togli-camicia="${i}"]`)?.closest('li')?.offsetHeight || 0;
    elenco = lista;
    const [via] = elenco.splice(i, 1);
    const inVista = i === corrente;
    mettiParte(null);
    if (inVista) { corrente = Math.min(i, elenco.length - 1); scriviCamicia(elenco[corrente]); } else if (i < corrente) corrente--;
    tolta = { camicia: via, i, alta, inVista, timer: setTimeout(function scade() {
      // (con il fuoco su «Annulla» la riga aspetta che il fuoco se ne vada; e se ne va solo dopo un momento senza
      // gesti, perché andandosene sposta ciò che sta sotto: un clic mirato un attimo prima finiva su un altro campo
      // quando la pagina, già in cima, non poteva salire a compensare; controllo finale del 29)
      if (tolta && (annullaInVista() || performance.now() - ultimoGesto < QUIETE)) tolta.timer = setTimeout(scade, 500); else chiudiTolta();
    }, TEMPO_ANNULLA) };
    aggiorna(); salva();
    scoperti = [];
    annuncia(riempi(K.tolta, { n: i + 1 }));
    // Il fuoco mai su un «Togli»: un secondo Invio toglieva anche la camicia dopo (revisione del 2026-11-29). Con la
    // tastiera va su «Annulla»; col dito o col mouse sul «Modifica» della camicia dopo, o (se la camicia dopo è quella
    // in vista, che «Modifica» non l'ha) sul titolo «Le tue camicie», senza spostare la pagina.
    const annulla = listaCarrello.querySelector('[data-annulla-camicia]');
    const k = Math.min(i, elenco.length - 1);
    const modifica = listaCarrello.querySelector(`[data-apri-camicia="${k}"]`);
    (tastiera ? annulla : k !== corrente && modifica ? modifica : boxCarrello.querySelector('.carrello__titolo'))?.focus({ preventScroll: true });
  }
  /** «Annulla»: la camicia tolta torna al suo posto. */
  function rimettiCamicia() {
    if (!tolta) return;
    const { camicia: via, i, inVista } = tolta;
    chiudiTolta({ rifai: false });
    const lista = camicieOra();
    if (lista.length >= MASSIMO_CAMICIE) { aggiorna(); return; }
    elenco = lista;
    const k = Math.min(i, elenco.length);
    elenco.splice(k, 0, via);
    mettiParte(null);
    // «Annulla» rimette tutto com'era: se la camicia tolta era quella in vista torna in vista lei (quella che le aveva
    // preso il posto resta nell'elenco); se no la camicia in vista resta la stessa, e se sta dopo il suo numero cresce
    if (inVista) { corrente = k; scriviCamicia(via); } else if (k <= corrente) corrente++;
    // (anche dopo «Annulla» il fermo di mezzo secondo: sul telefono sotto il dito torna il «Togli» della camicia
    // rimessa, e un doppio tocco su «Annulla» la toglieva di nuovo; controllo finale del 29)
    toltaIl = performance.now();
    aggiorna(); salva();
    scoperti = [];
    annuncia(riempi(K.rimessa, { n: k + 1 }));
    (inVista ? boxCarrello.querySelector('.carrello__titolo') : listaCarrello.querySelector(`[data-apri-camicia="${k}"]`))?.focus({ preventScroll: true });
  }
  /** Via la riga «Camicia tolta · Annulla» (`rifai`: e l'elenco si ridisegna senza). Se con lei se ne va l'elenco (ne
   *  resta una) e il fuoco era lì, va al titolo del passo. */
  function chiudiTolta({ rifai = true } = {}) {
    if (!tolta) return;
    clearTimeout(tolta.timer);
    tolta = null;
    if (!rifai) return;
    const dentro = boxCarrello.contains(document.activeElement);
    // Quando la riga se ne va da sola (o con lei l'elenco), ciò che sta sotto non deve salire sotto il dito: un tocco
    // pensato per il «+» della quantità cadeva sul Tessuto (controllo finale del 29). La pagina sale di quanto è sceso
    // l'elenco, se quel che sta sotto si vede (o sta sopra lo schermo); se è più giù, nessuno se ne accorge.
    const sotto = boxCarrello.nextElementSibling;
    const prima = sotto?.getBoundingClientRect().top;
    aggiorna();
    if (sotto && prima < innerHeight) {
      const di = sotto.getBoundingClientRect().top - prima;
      if (Math.abs(di) >= 1) document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di, subito: true } }));
    }
    if (dentro && (boxCarrello.hidden || !boxCarrello.contains(document.activeElement))) sezioni.camicia.querySelector('.passo__titolo')?.focus({ preventScroll: true });
  }
  // Un doppio clic, o un doppio tocco, su «Togli» toglieva due camicie: dopo il primo l'elenco si ridisegna e il
  // «Togli» della camicia dopo sale sotto il dito (revisione del 2026-11-29). E con due camicie l'elenco sparisce, e il
  // secondo tocco cadeva sul Tessuto e apriva la finestra dei tessuti (seconda verifica del 29); ora sotto il dito può
  // esserci «Annulla». Per mezzo secondo dopo una camicia tolta (o rimessa) nessun clic nel passo Camicia conta, e nessun tocco ci
  // sposta il fuoco: si fermano qui, prima di arrivare al loro tasto. A tempo, non con e.detail: al doppio tocco di iOS
  // non dice sempre che è il secondo.
  let toltaIl = -Infinity;
  const fermo = (e) => {
    if (performance.now() - toltaIl >= 500 || !e.target.closest?.('[data-passo="camicia"]')) return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  form.addEventListener('mousedown', fermo, true);
  form.addEventListener('click', fermo, true);
  form.addEventListener('click', (e) => {
    const annulla = e.target.closest('[data-annulla-camicia]');
    if (annulla) { rimettiCamicia(); return; }
    const togli = e.target.closest('[data-togli-camicia]');
    if (togli) {
      toltaIl = performance.now();
      // (un clic dalla tastiera, o da un lettore di schermo, non ha punti: e.detail è 0)
      togliCamicia(Number(togli.dataset.togliCamicia), { tastiera: e.detail === 0 });
      return;
    }
    const apri = e.target.closest('[data-apri-camicia]');
    if (apri) { chiudiTolta(); apriCamicia(Number(apri.dataset.apriCamicia)); return; }
    if (e.target.closest('[data-aggiungi]')) { chiudiTolta(); aggiungiCamicia(); }
  });
  // (scoperti si svuota prima: scopri() porta in vista solo ciò che compare con questa scelta, non un riquadro comparso
  // aprendo un'altra camicia; revisione del 2026-11-29: il primo «+» faceva scendere la pagina fino al Bottone)
  form.addEventListener('input', (e) => {
    if (e.target.closest('dialog')) return;
    scoperti = [];
    aggiorna();
    if (e.target.name === 'paese') scoperti = [];
    scopri(); riguarda(); salva();
    if (e.target.name === 'email') { e.target.closest('.misura').querySelector('.campo__forse')?.remove(); forseVisto = false; }
    dopoUnCambio(e.target.name);
  });
  form.addEventListener('change', (e) => {
    if (e.target.closest('dialog')) return;
    // la provincia scritta per esteso diventa la sua sigla («Napoli» → «NA»)
    if (e.target.name === 'provincia') { const s = provincia(e.target.value); if (s && s !== e.target.value) e.target.value = s; }
    if (e.target.name === 'paese') cambiaPaese();
    scoperti = [];
    aggiorna();
    // cambiando Paese compaiono i modi di spedire dell'altra zona: la pagina resta dov'è (revisione del 2026-12-08)
    if (e.target.name === 'paese') scoperti = [];
    scopri(); riguarda(); salva();
    dopoUnCambio(e.target.name);
  });
  /** Dopo ogni cambio nel passo Spedizione: l'avviso morbido sul CAP si aggiorna (e si ferma di nuovo «Continua» se
   *  CAP, città o provincia cambiano); un CAP completo in una zona dove non si spedisce lo dice subito, senza aspettare
   *  di uscire dal campo (proprietario, 2026-12-10: il totale restava con una spedizione che non c'è). */
  function dopoUnCambio(nome) {
    if (nome === 'cap' || nome === 'citta' || nome === 'provincia' || nome === 'paese') capVisto = false;
    notaCap.aggiorna();
    if (attivo === 'spedizione' && (nome === 'cap' || nome === 'paese' || nome === 'spedizione') && visibile(form.elements.cap)) {
      const frase = errori('spedizione').cap || '';
      if (frase === S.errori.cap_escluso) segna('cap', frase);
    }
  }
  // ------------------------------------------------------------------ la parte della camicia in vista
  // Mentre si sceglie interno collo, interno polso, asola, filato bottone o iniziali la camicia fa uno zoom su quella
  // parte (proprietario, 2026-12-03: «anche le iniziali»; per il fintone niente zoom), e lo zoom resta «finché cambio
  // voce». Le voci che lo hanno portano `data-parte` (src/pagine/configuratore.mjs); qui l'avviso `endero:parte`
  // ({ parte, campo }: la parte o null, e la `.voce[data-parte]` o null), che parte solo quando la parte cambia. La parte
  // si accende agendo dentro quella voce (anche nei suoi sotto-campi) o confermando un tessuto o un colore nella finestra
  // aperta da lì; si spegne agendo in un'altra voce, lasciando il passo Camicia, cambiando la camicia in vista e
  // all'invio. Un clic fuori dal modulo, o fuori dalle voci, la lascia com'è; mentre una finestra è aperta pure.
  // Per le prove: `form.dataset.parte`.
  let parteAttiva = null;
  function mettiParte(parte, campo = null) {
    const p = parte || null;
    if (p === parteAttiva) return;
    parteAttiva = p;
    if (p) form.dataset.parte = p; else delete form.dataset.parte;
    document.dispatchEvent(new CustomEvent('endero:parte', { detail: { parte: p, campo: p ? campo : null } }));
  }
  /** Un gesto (o una scelta confermata) su `el`: se sta in una voce del passo Camicia, la parte diventa la sua. */
  function parteDa(el) {
    if (attivo !== 'camicia' || inviando || !el?.closest?.('[data-passo="camicia"]')) return;
    if (document.querySelector('dialog[open]')) return;
    const conParte = el.closest('.voce[data-parte]');
    if (conParte) mettiParte(conParte.dataset.parte, conParte);
    else if (el.closest('.voce')) mettiParte(null);
  }
  // (il dito appoggiato non basta: può essere l'inizio di una strisciata, e scorrere la pagina non è cambiare voce
  // (revisione del 2026-12-03: la vista da vicino se ne andava scorrendo). Con il mouse sì: lo zoom parte al clic)
  for (const tipo of ['focusin', 'pointerdown', 'click', 'input', 'change']) {
    form.addEventListener(tipo, (e) => { if (tipo !== 'pointerdown' || e.pointerType === 'mouse') parteDa(e.target); }, true);
  }

  // Invio in una casella non fa «Continua» (sul telefono lo si preme per chiudere la tastiera, e ci si ritrovava al
  // passo dopo o con tutti gli avvisi accesi): porta alla prossima casella vuota del passo, dall'ultima chiude la tastiera
  const CASELLE = ['text', 'tel', 'email'];
  const caselle = (passo) => [...(sezioni[passo]?.querySelectorAll('input') || [])].filter((x) => CASELLE.includes(x.type));
  for (const p of PASSI) caselle(p).forEach((x, i, tutte) => x.setAttribute('enterkeyhint', p !== 'camicia' && i < tutte.length - 1 ? 'next' : 'done'));
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target.tagName !== 'INPUT' || !CASELLE.includes(e.target.type)) return;
    e.preventDefault();
    const tutte = caselle(attivo).filter((x) => visibile(x) && !x.disabled);
    const dopo = attivo === 'camicia' ? null : tutte.slice(tutte.indexOf(e.target) + 1).find((x) => !x.value.trim());
    if (dopo) dopo.focus(); else e.target.blur();
  });

  // ------------------------------------------------------------------ i passi
  const indice = (id) => PASSI.indexOf(id);
  const testata = () => document.querySelector('[data-testata]')?.getBoundingClientRect().bottom || 0;
  /** Dove comincia lo schermo libero: sotto la testata e, sul telefono, sotto il riquadro dei dettagli da vicino
   *  (dettagli.js), se in quel momento c'è. */
  const cimaLibera = () => {
    const lente = document.querySelector('.dettaglio-lente:not([hidden])');
    return Math.max(testata(), lente ? lente.getBoundingClientRect().bottom : 0, 0) + 16;
  };
  /** Dove finisce lo schermo libero: sopra il fondo con i tasti e, sul telefono, sopra la tastiera (che su iPhone
   *  accorcia solo la parte visibile, `visualViewport`, e copre il fondo: verifica del 2026-12-08). */
  const fondoLibero = () => {
    const vv = window.visualViewport;
    // (sopra la tastiera lo stesso margine di `libero` in guida.js, così i due scorrimenti non si correggono a vicenda)
    return Math.min((fondo?.getBoundingClientRect().top || innerHeight) - 12, (vv ? vv.offsetTop + vv.height : innerHeight) - 8);
  };
  /** Porta in vista e dà il fuoco a un campo (o al suo primo radio), sopra il fondo con i tasti. */
  function vaiAlCampo(nome) {
    const el = campoDi(nome);
    if (!el) return;
    const bersaglio = el.matches('fieldset') ? (el.querySelector('input:checked') || el.querySelector('input')) : el;
    const blocco = el.closest('.voce, .misura, .consenso__riga') || el;
    bersaglio?.focus({ preventScroll: true });
    // sul telefono, con il riquadro della guida alle misure aperto su questo campo, lo porta in vista la guida, con il
    // riquadro sopra (verifica del 2026-12-08: con due scorrimenti e due regole il riquadro finiva sotto la promozione
    // o l'avviso sotto la tastiera, a seconda di chi arrivava per ultimo)
    if (tavolo()?.tieniInVista?.(blocco)) return;
    const r = blocco.getBoundingClientRect();
    const su = cimaLibera();
    const giu = fondoLibero();
    if (r.top < su) scorri(r.top - su);
    else if (r.bottom > giu) scorri(Math.min(r.bottom - giu, r.top - su));
  }
  /** Porta in vista un riquadro, sotto la testata e sopra il fondo con i tasti. */
  function portaInVista(blocco) {
    const r = blocco.getBoundingClientRect();
    const su = cimaLibera();
    const giu = fondoLibero();
    if (r.top < su) scorri(r.top - su);
    else if (r.bottom > giu) scorri(Math.min(r.bottom - giu, r.top - su));
  }
  /** Gli avvisi di un passo; vero se il passo va bene. Con `fuoco` porta al primo campo sbagliato. */
  function controllaPasso(passo, { fuoco = true } = {}) {
    const e = errori(passo);
    // Oltre 100 camicie l'ordine online non parte comunque: «Continua» porta subito al riquadro dell'offerta, senza
    // chiedere prima il tessuto o altro (proprietario, 2026-12-01: «Sì, sempre al riquadro»)
    if (passo === 'camicia' && e._pezzi) {
      for (const el of campiDi(passo)) segna(el.dataset.campo, '');
      mostraRichiesta();
      fermaSuRichiesta(boxPezzi, fuoco);
      return false;
    }
    let primo = '';
    for (const el of campiDi(passo)) {
      const nome = el.dataset.campo;
      segna(nome, visibile(el) ? (e[nome] || '') : '');
      if (!primo && e[nome] && visibile(el)) primo = nome;
    }
    if (primo && fuoco) vaiAlCampo(primo);
    if (!primo && passo === 'camicia') {
      const altro = Object.keys(e).find((k) => k.startsWith('_'));
      if (!altro) return true;
      const lista = camicieOra();
      if (e._altre) {
        // un'altra camicia dell'elenco non va: si apre lei, con i suoi avvisi
        const k = lista.findIndex((x, i) => i !== corrente && Object.keys(controllaCamicia(x)).length);
        if (k >= 0) { apriCamicia(k, { porta: false }); return controllaPasso('camicia', { fuoco }); }
      }
      if (e._bottone) {
        // il bottone personalizzato si fa su richiesta: si apre la camicia che lo ha (prima quella in vista) e il suo
        // riquadro, sotto il Bottone, va in vista
        const su = new Set(lista.map((x, i) => (bottoneSuRichiesta([x]) ? i : -1)).filter((i) => i >= 0));
        const k = su.has(corrente) ? corrente : [...su][0] ?? -1;
        if (k >= 0) {
          // (la frase la dice fermaSuRichiesta, una volta: non anche mostraRichiesta aprendo la camicia)
          richiestaPrima = 'bottone';
          if (k !== corrente) apriCamicia(k, { porta: false });
          condizioni();
          mostraRichiesta();
          fermaSuRichiesta(boxBottone, fuoco);
          return false;
        }
      }
      mostraEsito(e._camicie || S.errori.camicie);
      return false;
    }
    return !primo;
  }

  function mostraTappe() {
    const i = indice(attivo);
    conta.textContent = conta.dataset.testo.replace('{n}', i + 1).replace('{tot}', PASSI.length);
    tappe.forEach((a, k) => {
      if (k === i) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
      a.classList.toggle('tappe__tasto--fatto', k < i || (k <= fino && k !== i));
      if (k > fino) { a.setAttribute('aria-disabled', 'true'); a.tabIndex = -1; } else { a.removeAttribute('aria-disabled'); a.removeAttribute('tabindex'); }
    });
    indietro.hidden = i === 0;
    const ultimo = i === PASSI.length - 1;
    avanti.textContent = ultimo ? avanti.dataset.paga : avanti.dataset.continua;
    form.classList.toggle('configura__scheda--ultimo', ultimo);
  }

  /** Il riquadro dall'inizio: «Passo n di 5» in vista sotto la testata (`subito`: in un colpo). */
  function inCima(subito = false) {
    const r = form.getBoundingClientRect();
    const su = Math.max(testata(), 0) + 12;
    if (r.top < su || r.top > innerHeight * 0.6) scorri(r.top - su - 4, subito);
  }
  /** Apre un passo. `porta`: la pagina scorre fino al riquadro e il fuoco va al titolo del passo. `storia`: il passo
   *  entra nella cronologia del browser, così il tasto Indietro torna al passo di prima e non alla pagina di prima. */
  function vai(id, { porta = true, storia = true } = {}) {
    if (!sezioni[id] || inviando) return;
    // (lasciando il passo Camicia la camicia tolta resta tolta: l'elenco si ridisegna senza «Annulla», qui sotto)
    if (id !== 'camicia') { chiudiTolta({ rifai: false }); mettiParte(null); }
    const prima = attivo;
    attivo = id;
    fino = Math.max(fino, indice(id));
    for (const [k, s] of Object.entries(sezioni)) {
      const si = k === id;
      if (s.hidden === !si) continue;
      s.hidden = !si;
      if (si && prima !== id && !ridotto.matches) {
        s.classList.remove('passo--entra');
        void s.offsetWidth;
        s.classList.add('passo--entra', indice(id) < indice(prima) ? 'passo--da-sinistra' : 'passo--da-destra');
        s.addEventListener('animationend', () => s.classList.remove('passo--entra', 'passo--da-sinistra', 'passo--da-destra'), { once: true });
      }
    }
    if (esito) esito.textContent = '';
    mostraTappe();
    if (id === 'spedizione') destinatario();
    if (id === 'pagamento') { riepilogo(); antispam(); fotoDiTutte(); }
    // lasciando il passo Camicia, la camicia in vista è quella appena finita: se ne prepara la miniatura
    if (prima === 'camicia' && id !== 'camicia' && !Object.keys(controllaCamicia(valoriCamicia())).length) preparaMiniatura(dettaglioCamicia(dati()));
    aggiorna();
    salva();
    scoperti = [];
    // la finestra «Come prendere le misure» si apre la prima volta che si entra nel passo
    const saluta = id === 'misure' && !misureViste;
    // Nel passo Misure la camicia sta stesa su un tavolo, come la misura il cliente: entrandoci lascia la gruccia e ci
    // si posa (un film breve), uscendone torna appesa (guida.js; proprietario, 2026-12-04). Se la guida non c'è ancora
    // (si avvia dopo questo script), quando arriva guarda da sé quale passo è in vista (configuratore.js).
    const G = tavolo();
    let stesa = null;
    if (G) { if (id === 'misure') stesa = G.stendi({ film: porta && prima !== id, mostra: saluta }); else G.appendi(); }
    const ancoraQui = () => attivo === 'misure' && !form.dataset.fatto;
    if (porta) {
      // Con la finestra che sta per aprirsi la pagina si sposta in un colpo: la finestra ferma lo scorrimento morbido
      // appena partito, e chiusa la finestra il riquadro restava fuori dallo schermo (revisione del 2026-11-26).
      // Sul telefono il film si guarda sul palco, in cima alla pagina (ci porta guida.js): il riquadro torna in vista dopo
      if (!stesa?.palco) inCima(saluta);
      sezioni[id].querySelector('.passo__titolo')?.focus({ preventScroll: true });
    }
    if (storia && prima !== id) voce({ passo: id });
    if (saluta) {
      misureViste = true;
      // prima il film, poi la finestra (proprietario: «Animazione, poi finestra»). Chi intanto ha cambiato passo la
      // ritrova la prossima volta. Chi entra in un campo mentre il film va la vede subito, prima di scrivere: aperta a
      // film finito sopra chi stava già scrivendo gli toglieva il campo, e la cifra battuta dopo andava persa
      // (revisione del 2026-12-04)
      salutare = new Promise((fatto) => {
        let deciso = false;
        const apri = () => {
          if (deciso) return;
          deciso = true;
          sezioni.misure.removeEventListener('focusin', presto);
          if (ancoraQui()) fatto(apriPassi()); else { misureViste = false; fatto(); }
        };
        const presto = (e) => { if (e.target.matches?.('input, select, textarea')) apri(); };
        sezioni.misure.addEventListener('focusin', presto);
        Promise.resolve(stesa?.fine).then(apri);
      });
      if (porta) salutare.then(() => { if (ancoraQui()) inCima(); });
    } else if (stesa?.palco && porta) stesa.fine.then(() => { if (ancoraQui()) inCima(); });
  }
  addEventListener('popstate', (e) => {
    if (form.dataset.fatto) return;
    // mentre l'ordine parte si resta al pagamento (il tasto Indietro rimette la voce del passo)
    if (inviando) { voce({ passo: attivo }); return; }
    // dopo che il browser ha rimesso lo scorrimento della voce: se no, con il movimento ridotto, rimetteva la pagina
    // dov'era e il riquadro (o il campo) portato in vista tornava fuori dallo schermo (revisione del 2026-11-29)
    const p = e.state?.passo;
    requestAnimationFrame(() => cambiaPasso(p));
  });
  function cambiaPasso(p) {
    if (form.dataset.fatto || inviando) return;
    if (!PASSI.includes(p) || p === attivo) return;
    // con Avanti del browser, come dai nomi in cima: ci si ferma al primo passo che non va
    const fermo = PASSI.slice(indice(attivo), indice(p)).find((x) => Object.keys(errori(x)).length);
    if (fermo) {
      if (fermo !== attivo) vai(fermo, { storia: false });
      // La cronologia torna di una voce, in silenzio, e quella voce diventa il passo in vista: così il primo Indietro
      // porta al passo di prima e non resta a vuoto (revisione del 2026-11-29). Il passo si controlla lì, dopo che il
      // browser ha rimesso lo scorrimento di quella voce.
      indietroZitto(() => requestAnimationFrame(() => {
        if (history.state?.passo !== attivo) { try { history.replaceState({ ...history.state, passo: attivo }, ''); } catch { /* resta com'è */ } }
        controllaPasso(attivo);
      }));
      return;
    }
    vai(p, { storia: false });
  }

  /** Va a un passo più avanti passando da quelli di mezzo: si ferma al primo che non va. */
  function vaiFinoA(id) {
    for (let k = indice(attivo); k < indice(id); k++) {
      // (si guarda ai dati, non ai campi in vista: di un passo chiuso non se ne vede nessuno)
      if (Object.keys(errori(PASSI[k])).length) {
        if (PASSI[k] !== attivo) vai(PASSI[k]);
        controllaPasso(PASSI[k]);
        return;
      }
    }
    vai(id);
  }

  let aspettaIndirizzo = false;  // «Continua» sta aspettando l'indirizzo suggerito scelto (indirizzo.js)
  async function prossimo() {
    if (aspettaIndirizzo) return;
    // l'indirizzo suggerito scelto sta ancora arrivando (con la rotella accanto al campo): lo si aspetta, invece di segnare
    // in rosso CAP, città e provincia che stanno per riempirsi (revisione del 2026-12-10)
    const inArrivo = attivo === 'spedizione' ? suggerimenti?.inArrivo() : null;
    if (inArrivo) {
      aspettaIndirizzo = true;
      try { await inArrivo; } finally { aspettaIndirizzo = false; }
      if (attivo !== 'spedizione') return;
    }
    if (!controllaPasso(attivo)) return;
    // un'email con un probabile errore di battitura: la prima volta ci si ferma e si mostra «Forse intendevi…»
    if (attivo === 'dati' && !forseVisto && form.elements.email && suggerisciEmail(form.elements.email.value)) {
      forseVisto = true;
      forse(form.elements.email);
      vaiAlCampo('email');
      return;
    }
    // l'indirizzo suggerito scelto non ha il numero civico: la prima volta ci si ferma, con il cursore nel campo e
    // l'invito in vista (revisione del 2026-12-10: tutti i campi pieni da soli, e l'ordine partiva con «Via Roma, »)
    const civico = attivo === 'spedizione' ? suggerimenti?.civicoMancante() : null;
    if (civico) {
      portaInVista(civico.closest('.misura') || civico);
      return;
    }
    // un CAP italiano che non torna con città o provincia: la prima volta ci si ferma e lo si dice (avviso-cap.js)
    if (attivo === 'spedizione' && !capVisto && notaCap.mostra()) {
      capVisto = true;
      form.elements.cap.focus({ preventScroll: true });
      portaInVista(form.querySelector('[data-avviso-cap]'));
      return;
    }
    vai(PASSI[indice(attivo) + 1]);
  }

  for (const a of tappe) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      if (a.getAttribute('aria-disabled') === 'true') return;
      const id = a.dataset.vai;
      if (id === attivo) return;
      if (indice(id) < indice(attivo)) vai(id); else vaiFinoA(id);
    });
  }
  indietro.addEventListener('click', () => { const i = indice(attivo); if (i > 0) vai(PASSI[i - 1]); });
  form.addEventListener('click', (e) => {
    const m = e.target.closest('[data-modifica]');
    if (!m) return;
    // «Modifica» di una camicia del riepilogo: si apre lei
    if (m.dataset.camicia !== undefined) apriCamicia(Number(m.dataset.camicia), { porta: false });
    vai(m.dataset.modifica);
  });

  // Il Paese di consegna (2026-12-08): i modi di spedire sono quelli della sua zona (Italia o Unione Europea: gli altri
  // li nasconde `condizioni`, con data-se sul Paese). Il modo scelto passa al suo pari dell'altra zona (standard o
  // veloce), così l'indirizzo già scritto resta aperto; la tastiera del CAP ha le lettere dove servono (Paesi Bassi,
  // Irlanda, Malta).
  function cambiaPaese() {
    const p = paeseDi({ paese: form.elements.paese?.value });
    if (!p) return;
    const scelto = form.querySelector('input[name="spedizione"]:checked');
    const modo = scelto && SPEDIZIONI.find((s) => s.id === scelto.value);
    if (modo?.zona && modo.zona !== p.zona) {
      const pari = SPEDIZIONI.find((s) => s.zona === p.zona && s.tipo === modo.tipo) || SPEDIZIONI.find((s) => s.zona === p.zona);
      const radio = pari && form.querySelector(`input[name="spedizione"][value="${CSS.escape(pari.id)}"]`);
      if (radio) radio.checked = true;
    }
    tastieraCap(p);
    // il CAP già segnato si ricontrolla con la forma del Paese nuovo
    if (form.elements.cap?.getAttribute('aria-invalid') === 'true') segna('cap', errori('spedizione').cap || '');
  }
  function tastieraCap(p) {
    const cap = form.elements.cap;
    if (!cap || !p) return;
    const lettere = /[A-Z]/.test(p.cap);
    cap.inputMode = lettere ? 'text' : 'numeric';
    cap.setAttribute('autocapitalize', lettere ? 'characters' : 'off');
  }

  // «destinatario» si riempie da solo con il nome, se è vuoto
  function destinatario() {
    const chi = form.elements.destinatario;
    if (chi && !chi.value.trim() && form.elements.nome?.value.trim()) chi.value = form.elements.nome.value.trim();
  }
  form.elements.spedizione?.[0]?.closest('fieldset').addEventListener('change', destinatario);

  // ------------------------------------------------------------------ riepilogo
  const campi = Object.fromEntries(S.camicia.campi.flatMap((c) => [c, ...(c.se_si || [])]).map((c) => [c.nome, c]));
  const nomeOpzione = (nome, v) => campi[nome]?.opzioni?.find((o) => o.id === v)?.nome || v;
  const conTessuto = (v, t) => [v, campioni.get(t)?.nome].filter(Boolean).join(' · ');
  /** Le righe del riepilogo di una camicia. */
  function righeCamicia(d) {
    // (una voce spenta dal backoffice non c'è nella pagina, e nemmeno nel riepilogo)
    const se = (nome, riga) => (campi[nome] ? [riga()] : []);
    return [
      [campi.quantita.etichetta, d.quantita],
      [campi.tessuto.etichetta, campioni.get(d.tessuto)?.nome],
      [campi.collo.etichetta, nomeOpzione('collo', d.collo)],
      ...se('taschino', () => [campi.taschino.etichetta, d.taschino === 'si' ? conTessuto(S.si, d.taschino_tessuto) : S.no]),
      ...se('asola', () => [campi.asola.etichetta, d.asola === 'si' ? [S.si, tinte.get(d.asola_colore)?.nome].filter(Boolean).join(' · ') : S.no]),
      ...se('bottone', () => [campi.bottone.etichetta, nomeOpzione('bottone', d.bottone)]),
      ...se('filato_bottone', () => [campi.filato_bottone.etichetta, tinte.get(d.filato_bottone)?.nome || '']),
      ...se('iniziali', () => [campi.iniziali.etichetta, d.iniziali === 'si' ? [maiuscole(d.iniziali_lettere || ''), nomeOpzione('iniziali_posizione', d.iniziali_posizione), tinte.get(d.iniziali_colore) ? (campi.iniziali_colore.riepilogo || '{colore}').replace('{colore}', tinte.get(d.iniziali_colore).nome.toLowerCase()) : ''].filter(Boolean).join(' · ') : S.no]),
      ...['interno_collo', 'interno_polso', 'polsino', 'fintone'].flatMap((n) => se(n, () => [campi[n].etichetta, d[n] === 'personalizzato' ? conTessuto(S.personalizzato, d[`${n}_tessuto`]) : S.standard])),
    ];
  }
  function riepilogo() {
    const d = dati();
    const P = Object.fromEntries(S.passi.map((p) => [p.id, p]));
    const V = S.pagamento.voci;
    const vuoto = S.pagamento.nessuno;
    // `giallo`: il valore può avere dei [[ ]] (non confermato dal proprietario), che in anteprima restano evidenziati
    const righe = (r) => r.map(([a, b, giallo]) => `<div class="riepilogo__riga"><dt>${esc(a)}</dt><dd>${b ? (giallo ? testo(b) : esc(b)) : esc(vuoto)}</dd></div>`).join('');
    const parte = (passo, titolo, dentro, classe = '', { camicia: n = null, foto = '' } = {}) => `<section class="riepilogo__parte${classe}"><div class="riepilogo__testa"><h3 class="riepilogo__titolo">${esc(titolo)}</h3><button class="riepilogo__modifica" type="button" data-modifica="${passo}"${n === null ? '' : ` data-camicia="${n}"`} aria-label="${esc(`${S.modifica}: ${titolo}`)}">${esc(S.modifica)}</button></div>${foto}<dl class="riepilogo__righe">${dentro}</dl></section>`;
    const lista = d.camicie;
    // ogni camicia con la sua miniatura, quando è pronta (la stessa che va nelle email)
    const camicie = lista.map((x, i) => parte('camicia', lista.length > 1 ? riempi(K.camicia, { n: i + 1 }) : V.camicia, righe(righeCamicia(x)), ' riepilogo__parte--camicia',
      { camicia: i, foto: `<img class="riepilogo__foto" data-foto-camicia="${i}" alt="" width="1200" height="1200" decoding="async" hidden>` })).join('');
    const misure = S.misure.campi.map((m) => [m.etichetta, d[m.nome] ? `${d[m.nome].trim().replace('.', ',')} ${m.unita}` : '']);
    const modo = S.spedizione.opzioni.find((o) => o.id === d.spedizione);
    const sped = modo ? [[modo.nome, modo.dettaglio, true]] : [[P.spedizione.nome, '']];
    if (modo && (modo.prezzo > 0 || modo.giorni)) {
      const paese = paeseDi(d);
      const italia = !paese || paese.id === 'IT';
      const via = [d.indirizzo, [d.cap, d.citta, italia && d.provincia && `(${provincia(d.provincia) || d.provincia.toUpperCase()})`].filter(Boolean).join(' '), !italia && paese.nome].filter((x) => x && x.trim()).join(', ');
      const I = Object.fromEntries(S.spedizione.indirizzo.campi.map((c) => [c.nome, c.etichetta]));
      sped.push([I.destinatario, d.destinatario], [S.spedizione.indirizzo.titolo, via]);
      if (d.note_consegna?.trim()) sped.push([I.note_consegna, d.note_consegna]);
    }
    const D = Object.fromEntries(S.dati.campi.map((c) => [c.nome, c.etichetta]));
    const box = form.querySelector('[data-riepilogo]');
    const html = `<h3 class="nascosto">${esc(S.pagamento.riepilogo)}</h3>`
      + camicie
      + parte('misure', V.misure, righe(misure), ' riepilogo__parte--misure')
      + parte('dati', V.dati, righe([[D.nome, d.nome], [D.telefono, d.telefono], [D.email, d.email]]))
      + parte('spedizione', V.spedizione, righe(sped));
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    mostraFoto();
    // i conti: una riga per camicia a prezzo pieno, lo sconto, la consegna, il totale (all'ora dei conti, come prezzi())
    const c = conti(d, { adesso: adesso() });
    const PG = S.pagamento;
    const voci = c.righe.map((r, i) => [riempi(lista.length > 1 ? PG.riga_camicia : PG.riga_una, { n: i + 1, q: r.quantita, prezzo: euro(r.prezzo * 100) }), euro(r.prezzo * 100 * r.quantita)]);
    if (c.sconto.percento) voci.push([c.sconto.promo ? riempi(PG.promo, { nome: PROMO.nome, percento: c.sconto.percento }) : riempi(PG.sconto, { percento: c.sconto.percento, quante: c.quantita }), `−${euro(c.sconto.importo)}`, 'sconto']);
    // il codice sconto: una riga con quanto toglie dalle camicie; quello della spedizione gratuita dà il nome alla riga
    // della spedizione
    const kc = c.codice && c.codice.applicato !== false ? c.codice : null;
    if (kc && kc.importo) voci.push([riempi(PG.codice.riga, { codice: kc.codice }) + (kc.tipo === 'percento' ? ` · −${kc.valore}%` : ''), `−${euro(kc.importo)}`, 'sconto']);
    const spedita = modo && (modo.prezzo > 0 || modo.giorni);
    voci.push([spedita && kc?.spedizione ? riempi(PG.codice.riga_spedizione, { codice: kc.codice }) : modo && !spedita ? S.prezzi.ritiro : S.prezzi.spedizione, c.spedizione === null ? vuoto : c.spedizione === 0 ? S.spedizione.gratis : euro(c.spedizione)]);
    voci.push([S.prezzi.totale, euro(c.totale), 'totale']);
    const htmlConti = voci.map(([a, b, tipo]) => `<div class="conti__riga${tipo ? ` conti__riga--${tipo}` : ''}"><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('');
    const dl = form.querySelector('[data-conti-righe]');
    if (dl.dataset.html !== htmlConti) { dl.innerHTML = htmlConti; dl.dataset.html = htmlConti; }
    form.querySelector('[data-conti]').hidden = false;
  }

  // ------------------------------------------------------------------ antispam e invio
  let turnstileCaricato = false;
  function antispam() {
    if (turnstileCaricato || !form.querySelector('.cf-turnstile')) return;
    turnstileCaricato = true;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    s.async = true;
    document.head.appendChild(s);
  }
  form.elements.privacy?.addEventListener('change', () => {
    if (form.elements.privacy.hasAttribute('aria-invalid')) segna('privacy', form.elements.privacy.checked ? '' : S.errori.privacy);
    if (form.elements.privacy.checked && esito.textContent === piano(S.errori.riepilogo)) esito.textContent = '';
  });

  /** L'esito sta in fondo al passo, la barra con il tasto è sempre in vista: lo si porta sopra la barra, altrimenti
   *  il tasto sembra non fare nulla (revisione del 2026-11-26). */
  function mostraEsito(frase) {
    esito.innerHTML = testo(frase);
    if (!frase) return;
    requestAnimationFrame(() => {
      const r = esito.getBoundingClientRect();
      const su = Math.max(testata(), 0) + 16, giu = fondoLibero();
      if (r.bottom > giu) scorri(r.bottom - giu); else if (r.top < su) scorri(r.top - su);
    });
  }
  // (inviando e partito stanno in cima: li guardano anche i passi)
  // Le miniature delle camicie per le email (miniatura.js), una per camicia: si fotografa la camicia in vista, quindi
  // ognuna si prepara quando è lei a essere in vista (lasciandola per un'altra, uscendo dal passo Camicia) e, entrando
  // nel passo Pagamento, quelle che mancano si fanno mostrando le camicie una dopo l'altra (fotoDiTutte). Al clic su
  // «Paga» ci sono già (sul telefono lento faceva aspettare secondi: revisione del 2026-11-27). Valgono per la scelta
  // fotografata: se una camicia cambia, la sua si rifà.
  const foto = new Map();        // scelta (JSON) → { promessa, valore }
  function preparaMiniatura(scelta) {
    const chiave = JSON.stringify(scelta);
    if (foto.has(chiave)) return foto.get(chiave).promessa;
    const voce = { promessa: null, valore: null };
    voce.promessa = miniatura(scelta).catch(() => null).then((v) => {
      // (se non è riuscita, la prossima volta si riprova)
      if (v) voce.valore = v; else if (foto.get(chiave) === voce) foto.delete(chiave);
      if (v) mostraFoto();
      return v;
    });
    foto.set(chiave, voce);
    return voce.promessa;
  }
  const fotoPronta = (scelta) => foto.get(JSON.stringify(scelta))?.valore || null;
  /** Le miniature pronte nel riepilogo. */
  function mostraFoto() {
    const lista = camicieOra();
    for (const img of form.querySelectorAll('[data-foto-camicia]')) {
      const v = lista[Number(img.dataset.fotoCamicia)] && fotoPronta(dettaglioCamicia(lista[Number(img.dataset.fotoCamicia)]));
      if (v && img.getAttribute('src') !== v) img.src = v;
      img.hidden = !v;
    }
  }
  /** Le miniature di tutte le camicie: quelle che mancano si fanno mostrando ogni camicia, poi torna quella di prima.
   *  Intanto la camicia in vista non la cambia nessun altro (camicia() aspetta la fine del giro).
   *  Le camicie rimaste senza foto si riprovano una volta, alla fine del giro. Aprendo la pagina sul Pagamento (una
   *  ricarica, il ritorno da Stripe) il giro parte prima che vesti.js sia pronto a fotografare, e la camicia in vista
   *  restava senza miniatura, nel riepilogo e nell'email (revisione del 2026-11-29); il secondo tentativo copre anche
   *  un fotografo che non ce l'ha fatta per altro (la memoria del telefono, un file non arrivato). */
  function fotoDiTutte() {
    if (ciclo) return ciclo;
    ciclo = (async () => {
      const lista = camicieOra();
      let cambiata = false;
      /** Fotografa le camicie `indici` di `lista`, una dopo l'altra; dice quali restano senza foto. `inVista`: la camicia
       *  già sullo schermo, che non si rimanda alla camicia. */
      const giro = async (indici, inVista) => {
        const senza = [];
        for (const i of indici) {
          if (Object.keys(controllaCamicia(lista[i])).length) continue;
          const scelta = dettaglioCamicia(lista[i]);
          if (fotoPronta(scelta)) continue;
          const chiave = JSON.stringify(scelta);
          if (!inVista(i, chiave)) {
            cambiata = true;
            vestita = chiave;
            document.dispatchEvent(new CustomEvent('endero:camicia', { detail: scelta }));
          }
          if (!(await preparaMiniatura(scelta))) senza.push(i);
        }
        return senza;
      };
      // prima la camicia in vista (non c'è niente da cambiare), poi le altre
      const ordine = [corrente, ...lista.keys()].filter((i, k, a) => i < lista.length && a.indexOf(i) === k);
      const senza = await giro(ordine, (i) => i === corrente);
      // (al secondo giro la camicia in vista è l'ultima mandata alla camicia: anche quella in vista all'avvio, con
      // camicia(true))
      if (senza.length) await giro(senza, (i, chiave) => chiave === vestita);
      if (cambiata || rimandata) { rimandata = false; camicia(true); }
    })().finally(() => { ciclo = null; });
    return ciclo;
  }
  /** Dopo l'ordine, la miniatura di ogni camicia a /api/miniatura (una richiesta per camicia), al più per pochi secondi:
   *  se non ce la fa, l'ordine è salvato lo stesso e l'email mette la foto di sempre. */
  async function mandaMiniature({ o, t } = {}, lista = []) {
    if (!/^[0-9a-f]{32}$/.test(String(o)) || !/^[0-9a-f]{32}$/.test(String(t))) return;
    const attesa = (ms) => new Promise((fatto) => setTimeout(fatto, ms));
    const manca = () => lista.some((c) => !Object.keys(controllaCamicia(c)).length && !fotoPronta(dettaglioCamicia(c)));
    const lavoro = (async () => {
      // al più 8 secondi per le foto: il giro già in corso (quello dell'apertura sul Pagamento, che può essere partito
      // con altre camicie) e, se ne manca ancora qualcuna, un giro nuovo, dentro gli stessi 8 secondi
      const basta = attesa(8000);
      await Promise.race([fotoDiTutte(), basta]);
      if (manca()) await Promise.race([fotoDiTutte(), basta]);
      await Promise.allSettled(lista.map(async (c, n) => {
        const immagine = fotoPronta(dettaglioCamicia(c));
        if (!immagine) return;
        await fetch('/api/miniatura', { method: 'POST', body: JSON.stringify({ o, t, n, immagine }), headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
      }));
    })();
    await Promise.race([lavoro, attesa(14000)]);
  }
  // tornando dal pagamento con il tasto Indietro del browser (la pagina riappare com'era), il tasto si riaccende
  addEventListener('pageshow', (e) => {
    if (!e.persisted || !partito) return;
    partito = false; inviando = false;
    avanti.disabled = false;
    avanti.textContent = avanti.dataset.paga;
  });
  // Il totale del Worker diverso da quello in vista (l'orologio del telefono sbagliato, o la Promo finita proprio
  // mentre l'ordine partiva): il pagamento non si apre, i conti si rifanno con l'ora del Worker e il cliente vede il
  // totale giusto. L'ordine il Worker l'ha già salvato, con quel totale: se al clic dopo non è cambiato nulla, si paga
  // quello (`sospeso`), senza salvarne un altro. Mandarlo di nuovo lasciava un ordine in più a ogni giro, e chiedeva
  // di nuovo l'antispam. Se ha cambiato qualcosa, o sono passati più di cinque minuti (il Worker accetta le miniature
  // solo nei primi minuti dopo l'ordine), l'ordine parte di nuovo. Se pagina e Worker non tornano nemmeno con l'ora del
  // Worker, il motivo è un altro (i prezzi della pagina sono di prima): si chiede di ricaricare la pagina.
  let sospeso = null;            // { vai, miniature, firma, visto, quando }
  const RIUSO = 5 * 60 * 1000;
  const firma = (d) => JSON.stringify({ ...d, 'cf-turnstile-response': '' });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (attivo !== 'pagamento') { prossimo(); return; }
    if (inviando) return;
    if (prezziVecchi) { mostraEsito(S.pagamento.ricarica); return; }
    // un codice scritto nella casella e non applicato: si prova adesso, e ci si ferma a mostrare com'è andata (il totale
    // nuovo, o perché non vale). Prima l'ordine partiva a prezzo pieno, con il codice in vista (revisione del 2026-12-08)
    // (una prova già partita con «Applica» si aspetta, e poi si guarda com'è andata)
    if (cod && provaInCorso) {
      const prima = totaleVisto;
      inviando = true;
      const preso = await provaInCorso.finally(() => { inviando = false; });
      if (!preso) { mostraEsito(S.errori.riepilogo); vaiAlCampo('codice'); return; }
      if (totaleVisto !== prima) { mostraEsito(riempi(S.pagamento.cambiato, { totale: euro(totaleVisto), tasto: S.pagamento.paga })); return; }
      if (cod.fatto.classList.contains('codice__fatto--no')) { mostraEsito(cod.frase.textContent); return; }
    }
    if (cod && !cod.dentro.hidden) {
      const v = normaleCodice(cod.casella.value);
      // aperta e vuota (per sbaglio, o svuotata dopo un codice rifiutato): si chiude, e si paga senza codice
      if (!v && !codiceAttivo) togliCodice();
      if (v && v !== codiceAttivo?.codice) {
        const prima = totaleVisto;
        inviando = true;
        const preso = await provaCodice().finally(() => { inviando = false; });
        if (!preso) { mostraEsito(S.errori.riepilogo); vaiAlCampo('codice'); return; }
        if (totaleVisto !== prima) { mostraEsito(riempi(S.pagamento.cambiato, { totale: euro(totaleVisto), tasto: S.pagamento.paga })); return; }
        if (cod.fatto.classList.contains('codice__fatto--no')) { mostraEsito(cod.frase.textContent); return; }
      }
    }
    // tutti i passi: il primo che non va si riapre con gli avvisi
    const sbagliato = PASSI.find((p) => Object.keys(errori(p)).length);
    if (sbagliato && sbagliato !== 'pagamento') { vai(sbagliato); controllaPasso(sbagliato); return; }
    if (!controllaPasso('pagamento')) { mostraEsito(S.errori.riepilogo); return; }
    // I conti rifatti adesso: se il totale non è più quello in vista (la Promo è finita e il controllo del minuto non è
    // ancora passato, o il computer era in sospensione) ci si ferma, con il riepilogo nuovo e il perché
    const visto = totaleVisto, promoPrima = promoVista;
    aggiorna();
    if (totaleVisto !== visto) { mostraEsito(fraseCambiato(promoPrima && !promoVista)); return; }
    const ora = dati();
    const pronto = sospeso && sospeso.firma === firma(ora) && sospeso.visto === totaleVisto && Date.now() - sospeso.quando < RIUSO ? sospeso : null;
    sospeso = null;
    const testoTasto = avanti.textContent;
    mettiParte(null);
    inviando = true;
    avanti.disabled = true;
    avanti.textContent = avanti.dataset.attesa;
    esito.textContent = '';
    try {
      if (pronto) {
        partito = true;
        if (pronto.miniature) await mandaMiniature(pronto.miniature, ora.camicie);
        location.assign(pronto.vai);
        return;
      }
      // l'antispam di Cloudflare dà il suo gettone qualche secondo dopo: lo si aspetta un poco
      if (form.querySelector('.cf-turnstile')) {
        for (let i = 0; i < 40 && !form.elements['cf-turnstile-response']?.value; i++) await new Promise((fatto) => setTimeout(fatto, 200));
        if (!form.elements['cf-turnstile-response']?.value) { mostraEsito(avvisi.antispam); return; }
      }
      // (le miniature delle camicie non viaggiano con l'ordine: dopo, una per richiesta, con il gettone della risposta)
      const corpo = dati();
      const mio = conti(corpo, { adesso: adesso() }).totale;
      const r = await fetch(form.getAttribute('action') || '/api/ordine', { method: 'POST', body: JSON.stringify(corpo), headers: { 'Content-Type': 'application/json', Accept: 'application/json' } });
      const risposta = await r.json().catch(() => ({}));
      // (solo la pagina di pagamento di Stripe, o un indirizzo di questo sito)
      if (r.ok && risposta.ok && typeof risposta.vai === 'string' && /^(https:\/\/checkout\.stripe\.com\/|\/(?!\/))/.test(risposta.vai)) {
        // il Worker rimanda il suo totale (in centesimi) e la sua ora: se il totale non è quello in vista, prima di
        // pagare il cliente vede quello giusto (un Worker che non li rimanda va al pagamento come sempre)
        if (Number.isInteger(risposta.totale) && risposta.totale !== mio) {
          if (Number.isFinite(risposta.adesso) && risposta.adesso > 0) scarto = risposta.adesso - Date.now();
          const eraAttiva = promoVista;
          aggiorna();
          // (il gettone dell'antispam è speso: se l'ordine dovrà ripartire, ne serve un altro)
          globalThis.turnstile?.reset?.(form.querySelector('.cf-turnstile'));
          // Rifatti i conti alla sua ora, il totale non torna ancora: non è l'orologio, sono i prezzi della pagina (una
          // pagina rimasta aperta con quelli di prima). Riepilogo e barra direbbero una cifra e il pagamento ne
          // chiederebbe un'altra (seconda verifica del 2026-11-29): niente ordine sospeso, si chiede di ricaricare, e
          // finché non lo si fa il tasto ripete la frase senza mandare altri ordini
          if (conti(corpo, { adesso: adesso() }).totale !== risposta.totale) {
            prezziVecchi = true;
            mostraEsito(S.pagamento.ricarica);
            return;
          }
          sospeso = { vai: risposta.vai, miniature: risposta.miniature || null, firma: firma(corpo), visto: totaleVisto, quando: Date.now() };
          mostraEsito(fraseCambiato(eraAttiva && !promoVista, risposta.totale));
          return;
        }
        partito = true;
        if (risposta.miniature) await mandaMiniature(risposta.miniature, corpo.camicie);
        location.assign(risposta.vai);
        return;
      }
      if ((r.ok && risposta.ok && risposta.pagamento === 'non_attivo') || r.status === 503) { mostraEsito(S.pagamento.non_attivo); return; }
      if (risposta.errori && typeof risposta.errori === 'object' && Object.keys(risposta.errori).length) {
        // il Worker dice quali campi non vanno: si torna al passo del primo, con l'avviso sotto (l'invio è finito: i
        // passi si riaprono)
        inviando = false;
        // il codice sconto che il Worker non accetta più (scaduto, esaurito, già usato): si toglie dai conti, la casella
        // si riapre con l'avviso, e il cliente vede il totale senza prima di pagare
        if (typeof risposta.errori.codice === 'string') {
          // (il Worker rifiuta il codice dopo l'antispam: il gettone è speso, ne serve uno nuovo per l'ordine dopo)
          globalThis.turnstile?.reset?.(form.querySelector('.cf-turnstile'));
          togliCodice({ frase: risposta.errori.codice });
          if (Object.keys(risposta.errori).length === 1) { mostraEsito(riempi(S.pagamento.cambiato, { totale: euro(totaleVisto), tasto: S.pagamento.paga })); vaiAlCampo('codice'); return; }
        }
        // una camicia dell'elenco che non va: si apre lei, con i suoi avvisi
        const ec = risposta.errori.camicie;
        const k = Array.isArray(ec) ? ec.findIndex((x) => x && typeof x === 'object' && Object.keys(x).length) : -1;
        if (k >= 0) {
          apriCamicia(k, { porta: false });
          vai('camicia');
          const nomi = Object.keys(ec[k]).filter((n) => campoDi(n));
          for (const n of nomi) segna(n, String(ec[k][n]));
          if (nomi[0]) vaiAlCampo(nomi[0]);
          return;
        }
        if (typeof ec === 'string') { mostraEsito(ec); return; }
        const nomi = Object.keys(risposta.errori).filter((n) => campoDi(n));
        const primo = nomi.sort((a, b) => indice(passoDi(campoDi(a))) - indice(passoDi(campoDi(b))))[0];
        if (primo) {
          const passo = passoDi(campoDi(primo));
          if (passo !== attivo) vai(passo);
          for (const n of nomi) segna(n, String(risposta.errori[n]));
          vaiAlCampo(primo);
          if (passo === 'pagamento') mostraEsito(S.errori.riepilogo);
        } else mostraEsito(S.pagamento.errore);
        return;
      }
      // un'altra frase del Worker (l'antispam, il modulo vuoto) si mostra com'è
      mostraEsito(typeof risposta.errore === 'string' && risposta.errore ? risposta.errore : S.pagamento.errore);
      // il gettone dell'antispam vale una volta sola
      if (r.status !== 422) globalThis.turnstile?.reset?.(form.querySelector('.cf-turnstile'));
    } catch {
      mostraEsito(S.pagamento.errore);
      globalThis.turnstile?.reset?.(form.querySelector('.cf-turnstile'));
    } finally {
      // mentre la pagina del pagamento si apre il tasto resta spento: ogni clic in più manderebbe un altro ordine
      if (!partito) {
        inviando = false;
        avanti.disabled = false;
        if (avanti.textContent === avanti.dataset.attesa) avanti.textContent = testoTasto;
      }
    }
  });

  // ------------------------------------------------------------------ finestre dei tessuti e dei colori
  for (const dlg of document.querySelectorAll('dialog [data-raccolta]')) raccolta(dlg.closest('dialog'), (box, v) => {
    // (la finestra è già chiusa: la scelta confermata accende la parte della voce da cui è stata aperta)
    parteDa(box);
    const input = box.querySelector('[data-valore]');
    if (input.value === v) return;
    input.value = v;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (const box of scelte) {
    box.querySelector('.scegli__tasto').addEventListener('click', () => {
      const dlg = document.getElementById(box.dataset.scegli === 'tessuto' ? 'finestra-tessuti' : 'finestra-colori');
      dlg?.apri?.(box);
    });
  }

  // ------------------------------------------------------------------ avvio
  const ricordato = leggi();
  const esitoOrdine = cerca.get('ordine');
  if (esitoOrdine === 'fatto') {
    // tornando da Stripe con il pagamento fatto: un grazie breve, e si dimentica ciò che era ricordato
    scrivi(null);
    form.dataset.fatto = '1';
    form.classList.add('configura__scheda--grazie');
    form.querySelector('[data-passi]').hidden = true;
    form.querySelector('.tappe').hidden = true;
    fondo.hidden = true;
    form.querySelector('[data-grazie]').hidden = false;
    pulisciIndirizzo();
    aggiorna();
    camicia(true);
    return Promise.resolve();
  }
  // (le scelte di partenza dell'HTML: una camicia ricordata prima di una voce nuova, come il fintone del 2026-12-03, la
  // prende così com'è all'inizio, «Standard», invece di restare senza scelta)
  const predefiniti = valoriCamicia();
  if (ricordato?.v) ripristina(ricordato.v);
  if (cod && typeof ricordato?.codice === 'string' && FORMA_CODICE.test(ricordato.codice)) codiceRicordato = ricordato.codice;
  tastieraCap(paeseDi({ paese: form.elements.paese?.value }));
  // le camicie dell'ordine, se ce n'erano più d'una (i campi del passo Camicia sono quelli della camicia `corrente`)
  if (Array.isArray(ricordato?.camicie) && ricordato.camicie.length > 1) {
    // (senza ciò che nel frattempo il backoffice ha spento: le voci che la pagina non ha più, e i tessuti e i colli
    // spenti, che si scelgono di nuovo; altrimenti l'ordine si fermerebbe su una scelta che non si può più cambiare)
    const colli = new Set([...(form.elements.collo?.options || [])].map((o) => o.value));
    const resta = (k, v) => NOMI_CAMICIA.has(k) && typeof v === 'string' && !!form.elements.namedItem(k)
      && !((k === 'tessuto' || k.endsWith('_tessuto')) && v && !campioni.has(v)) && !(k === 'collo' && !colli.has(v));
    elenco = ricordato.camicie.slice(0, MASSIMO_CAMICIE).map((c) => ({ ...predefiniti, ...(c && typeof c === 'object' ? Object.fromEntries(Object.entries(c).filter(([k, v]) => resta(k, v))) : {}) }));
    corrente = Math.min(elenco.length - 1, Math.max(0, Number(ricordato.corrente) || 0));
  }
  fino = Math.min(PASSI.length - 1, Math.max(0, Number(ricordato?.fino) || 0));
  let primo = PASSI.includes(cerca.get('passo')) ? cerca.get('passo') : PASSI.includes(ricordato?.passo) ? ricordato.passo : PASSI[0];
  if (esitoOrdine === 'annullato') {
    // tornando da Stripe senza pagare: di nuovo il riepilogo, con i dati rimasti (se mancano, il primo passo da finire)
    primo = PASSI.find((p) => p !== 'pagamento' && Object.keys(errori(p)).length) || 'pagamento';
  }
  for (const s of Object.values(sezioni)) s.hidden = true;
  form.classList.add('configura__scheda--a-passi');
  aggiorna();
  // (il primo passo nella cronologia, prima di aprirlo: se è Misure, la finestra che si apre aggiunge la sua voce)
  try { history.replaceState({ passo: primo }, ''); } catch { /* si va avanti senza */ }
  vai(primo, { porta: false, storia: false });
  if (esitoOrdine === 'annullato' && primo === 'pagamento') mostraEsito(S.pagamento.annullato);
  // il codice applicato prima (ricaricando, o tornando dal pagamento senza pagare) si riprova da solo: il Worker dice se
  // vale ancora, senza spostare il fuoco (revisione del 2026-12-08: tornando indietro il codice era sparito)
  if (cod && codiceRicordato) {
    apriCodice({ valore: codiceRicordato, fuoco: false });
    provaCodice({ fuoco: false }).then(() => salva());
  }
  pulisciIndirizzo();
  // la camicia com'è stata scelta (anche dopo una ricarica): vesti.js ascolta da subito
  queueMicrotask(() => camicia(true));
  return salutare;

  /** Toglie ?ordine= dall'indirizzo: ricaricando non si rifà il grazie né l'avviso. */
  function pulisciIndirizzo() {
    if (!cerca.has('ordine')) return;
    cerca.delete('ordine');
    const q = cerca.toString();
    history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : '') + location.hash);
  }
}

/**
 * Una finestra di scelta (tessuti o colori): una griglia di campioni (role listbox), un clic sceglie e si vede subito,
 * il tasto in fondo conferma (o il doppio clic, o Invio). Frecce, Inizio e Fine si muovono nella griglia, Esc chiude
 * senza cambiare nulla e il fuoco torna al tasto che l'ha aperta. I tessuti hanno anche i filtri e la ricerca.
 * `dlg.apri(box)` la apre per il campo `box` ([data-scegli]); `scegli(box, id)` scrive la scelta nel campo.
 */
function raccolta(dlg, scegli) {
  if (!dlg || typeof dlg.showModal !== 'function') return;
  const griglia = dlg.querySelector('[data-griglia]');
  const voci = [...griglia.querySelectorAll('[role="option"]')];
  // per la ricerca: il nome e il tipo, minuscoli e senza accenti (i nomi dei tipi stanno nei filtri)
  // (anche le parole dei filtri: chi legge «Tinta unita» o «Azzurri» sulle pillole e lo scrive, li trova)
  const nomi = (campo) => Object.fromEntries([...dlg.querySelectorAll(`input[name="${campo}"]`)].filter((r) => r.value).map((r) => [r.value, r.nextElementSibling.textContent]));
  const tipi = nomi('tipo'), colori = nomi('colore'), disegni = nomi('disegno');
  for (const v of voci) v.dataset.cerca = perCercare(`${v.querySelector('img')?.alt || ''} ${tipi[v.dataset.tipo] || ''} ${colori[v.dataset.colore] || ''} ${disegni[v.dataset.disegno] || ''}`);
  const scorre = dlg.querySelector('.raccolta__scorre');
  const per = dlg.querySelector('[data-per]');
  const scelto = dlg.querySelector('[data-scelto]');
  const conferma = dlg.querySelector('[data-conferma]');
  const ricerca = dlg.querySelector('[data-cerca]');
  const filtri = dlg.querySelector('[data-filtri]');
  const contaEl = dlg.querySelector('[data-conta]');
  const nessuno = dlg.querySelector('[data-nessuno]');
  const azzera = dlg.querySelector('[data-azzera]');
  const mostraFiltri = dlg.querySelector('[data-mostra-filtri]');
  const quantiFiltri = dlg.querySelector('[data-quanti-filtri]');
  let box = null, apertoDa = null, scelta = '';
  let apertaIl = 0, ultimoBox = null, giuSulFondo = false, clic = [null, null];
  // Un doppio clic sul tasto che apre la finestra: il secondo clic cade su un campione (o sul fondo scuro) appena
  // comparso sotto il puntatore, e sceglieva un tessuto a caso (o richiudeva la finestra). Per un attimo non conta
  const appena = () => performance.now() - apertaIl < 350;

  const nome = (el) => el.querySelector('.campione__nome, .tinta__nome')?.textContent || '';
  const inVista = () => voci.filter((v) => !v.hidden);
  function seleziona(el, { fuoco = false } = {}) {
    scelta = el ? el.dataset.id : '';
    for (const v of voci) {
      const si = v === el;
      v.setAttribute('aria-selected', String(si));
    }
    scelto.textContent = el ? nome(el) : scelto.dataset.vuoto;
    scelto.classList.toggle('raccolta__scelto--fatto', !!el);
    conferma.disabled = !el;
    if (el) attiva(el, fuoco);
  }
  /** Il campione che riceve il fuoco con Tab (uno solo: gli altri si raggiungono con le frecce). */
  function attiva(el, fuoco = true) {
    for (const v of voci) v.tabIndex = v === el ? 0 : -1;
    if (fuoco) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); }
  }
  function primoAttivo() {
    const vis = inVista();
    const el = vis.find((v) => v.dataset.id === scelta) || vis[0];
    for (const v of voci) v.tabIndex = v === el ? 0 : -1;
    return el;
  }

  // filtri e ricerca (solo i tessuti)
  const stato = { tipo: '', colore: '', disegno: '', testo: '' };
  function applica() {
    let n = 0;
    const parole = stato.testo.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    for (const v of voci) {
      const si = (!stato.tipo || v.dataset.tipo === stato.tipo) && (!stato.colore || v.dataset.colore === stato.colore)
        && (!stato.disegno || v.dataset.disegno === stato.disegno) && parole.every((p) => v.dataset.cerca.includes(p));
      if (v.hidden === si) v.hidden = !si;
      if (si) n++;
    }
    if (contaEl) contaEl.textContent = n === 1 ? contaEl.dataset.uno : contaEl.dataset.molti.replace('{n}', n.toLocaleString('it-IT'));
    if (nessuno) nessuno.hidden = n > 0;
    const quanti = ['tipo', 'colore', 'disegno'].filter((k) => stato[k]).length;
    if (azzera) azzera.hidden = !quanti && !stato.testo;
    if (quantiFiltri) { quantiFiltri.hidden = !quanti; quantiFiltri.textContent = quanti ? String(quanti) : ''; }
    primoAttivo();
  }
  // (dopo un filtro o una ricerca l'elenco riparte dall'inizio)
  filtri?.addEventListener('change', (e) => { if (e.target.name in stato) { stato[e.target.name] = e.target.value; applica(); if (scorre) scorre.scrollTop = 0; } });
  // Invio su un filtro non chiude la finestra (il primo tasto del modulo è «Chiudi»)
  filtri?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
  ricerca?.addEventListener('input', () => { stato.testo = perCercare(ricerca.value); applica(); if (scorre) scorre.scrollTop = 0; });
  ricerca?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      const el = primoAttivo();
      if (el) attiva(el);
    }
  });
  function azzeraTutto() {
    Object.assign(stato, { tipo: '', colore: '', disegno: '', testo: '' });
    if (ricerca) ricerca.value = '';
    for (const r of filtri?.querySelectorAll('input[value=""]') || []) r.checked = true;
  }
  azzera?.addEventListener('click', () => {
    azzeraTutto();
    applica();
    if (scorre) scorre.scrollTop = 0;
    ricerca?.focus();
  });
  mostraFiltri?.addEventListener('click', () => {
    const aperti = mostraFiltri.getAttribute('aria-expanded') !== 'true';
    mostraFiltri.setAttribute('aria-expanded', String(aperti));
    dlg.classList.toggle('finestra--filtri-aperti', aperti);
  });

  // clic, doppio clic, tastiera
  griglia.addEventListener('click', (e) => { const el = e.target.closest('[role="option"]'); if (!el || appena()) return; clic = [clic[1], el]; seleziona(el, { fuoco: true }); });
  // (il doppio clic conferma solo se tutti e due i clic erano sullo stesso campione)
  griglia.addEventListener('dblclick', (e) => { const el = e.target.closest('[role="option"]'); if (el && !appena() && clic[0] === el && clic[1] === el) { seleziona(el); fatto(); } });
  griglia.addEventListener('keydown', (e) => {
    const el = e.target.closest('[role="option"]');
    if (!el) return;
    const vis = inVista();
    const i = vis.indexOf(el);
    // quante colonne ha la griglia: i campioni sulla stessa riga del primo
    const colonne = Math.max(1, vis.filter((v) => v.offsetTop === vis[0].offsetTop).length);
    let k = -1;
    if (e.key === 'ArrowRight') k = Math.min(vis.length - 1, i + 1);
    else if (e.key === 'ArrowLeft') k = Math.max(0, i - 1);
    else if (e.key === 'ArrowDown') k = Math.min(vis.length - 1, i + colonne);
    else if (e.key === 'ArrowUp') k = i - colonne >= 0 ? i - colonne : (ricerca ? -2 : 0);
    else if (e.key === 'Home') k = 0;
    else if (e.key === 'End') k = vis.length - 1;
    else if (e.key === 'Enter') { e.preventDefault(); seleziona(el); fatto(); return; }
    else if (e.key === ' ') { e.preventDefault(); seleziona(el, { fuoco: true }); return; }
    else return;
    e.preventDefault();
    if (k === -2) { ricerca.focus(); return; }
    attiva(vis[k]);
  });
  conferma.addEventListener('click', fatto);
  function fatto() {
    if (!scelta || !box) return;
    const b = box;
    dlg.close('scelto');
    scegli(b, scelta);
  }
  dlg.addEventListener('close', () => {
    blocca(false);
    // la voce di cronologia aggiunta aprendo si toglie (se la finestra non l'ha già chiusa il tasto Indietro)
    finestraChiusa();
    const da = apertoDa;
    box = null; apertoDa = null;
    // il fuoco torna al tasto che l'ha aperta
    if (da?.isConnected) da.focus({ preventScroll: true });
  });
  // un clic sul fondo scuro, fuori dal vetro, chiude come Esc (non un trascinamento cominciato dentro il vetro, come
  // quando si seleziona il testo della ricerca)
  dlg.addEventListener('pointerdown', (e) => { giuSulFondo = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (e.target === dlg && giuSulFondo && !appena()) dlg.close(); });
  // il tasto Indietro del browser (il gesto, sul telefono) chiude la finestra, non lascia la pagina
  addEventListener('popstate', () => { if (dlg.open && voceFinestraTolta()) dlg.close(); });

  dlg.apri = (b) => {
    box = b;
    apertoDa = b.querySelector('.scegli__tasto');
    per.textContent = b.dataset.per || '';
    // per un altro campo si riparte da tutti i tessuti: i filtri rimasti accesi ne lasciavano vedere tre
    if (ultimoBox && ultimoBox !== b) azzeraTutto();
    ultimoBox = b;
    if (ricerca && ricerca.value) { ricerca.value = ''; stato.testo = ''; }
    if (ricerca) applica();
    const v = b.querySelector('[data-valore]').value;
    seleziona(voci.find((x) => x.dataset.id === v) || null);
    dlg.showModal();
    apertaIl = performance.now(); clic = [null, null]; giuSulFondo = false;
    finestraAperta();
    blocca(true);
    const el = primoAttivo();
    // il campione scelto in vista; il fuoco sulla griglia (non sulla ricerca: sul telefono aprirebbe la tastiera)
    if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); } else (ricerca || conferma).focus();
  };
}
