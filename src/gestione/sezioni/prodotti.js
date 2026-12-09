// Backoffice, «Prodotti» (proprietario, 2026-12-08: «Ogni foto è un prodotto»; punto 19 della direzione creativa):
// i prodotti della collezione, le loro foto e le categorie. API in worker/gestione/catalogo.mjs.
//
//   #/prodotti               l'elenco: filtro per categoria, ricerca, sul sito sì/no, su e giù
//   #/prodotti/<id>          un prodotto: foto (caricare, ritagliare, ordinare, togliere) e dati
//   #/prodotti/categorie     le categorie: nuove, nome e testi, sul sito sì/no, ordine, togliere
//   #/prodotti/vetrina       la pagina iniziale: quali prodotti in «La collezione» e in che ordine (da 1 a 12)
//
// Le foto si ritagliano e si comprimono qui, nel browser (canvas): in verticale come le altre della collezione (2:3),
// in tre larghezze come le foto di oggi, in AVIF dove il browser lo sa fare e sempre in WebP (o JPEG, dove il WebP non
// c'è). Al Worker arrivano solo i file pronti.
import { h, api, attesa, testa, tasto, pillola, vuoto, filtri, cercatore, modulo, finestra, conferma, avviso, errore, interruttore, euro, metti, icona, salvato, lasciare } from '../kit.js';
import { ICONE } from './icone.js';
import { NIENTE, lascia, rigaLunga } from './comune.js';

const LARGHEZZE = [400, 800, 1400];
const FORMA = 2 / 3;                              // larghezza su altezza, come le foto della collezione
const PESO_ORIGINALE = 30 * 1024 * 1024;          // byte: la foto scelta dal telefono o dal computer, prima di tutto
const ZOOM_MASSIMO = 3;

const enc = encodeURIComponent;
const perOrdine = (a, b) => a.ordine - b.ordine;
const semplice = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const FRECCIA = {
  su: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14l6-6 6 6"/></svg>',
  giu: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10l6 6 6-6"/></svg>',
  sinistra: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l-6 6 6 6"/></svg>',
  destra: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6l6 6-6 6"/></svg>',
};

// la scelta dell'elenco resta tornando da un prodotto
const stato = { categoria: '', cerca: '' };

export default {
  id: 'prodotti',
  nome: 'Prodotti',
  principale: true,
  icona: ICONE.prodotti,
  async mostra(dove, ambiente) {
    const [primo] = ambiente.parti;
    if (primo === 'categorie') return schermataCategorie(dove, ambiente);
    if (primo === 'vetrina') return schermataVetrina(dove, ambiente);
    if (primo) return schermataProdotto(dove, primo, ambiente);
    return schermataElenco(dove, ambiente);
  },
};

// ------------------------------------------------------------------ pezzi

/** Un tasto con una freccia (su, giù, sinistra, destra). */
function freccia(verso, etichetta, onclick, { spento = false, dataset = {} } = {}) {
  return h('button', { type: 'button', class: 'c-freccia', 'aria-label': etichetta, title: etichetta, disabled: spento, onclick, dataset }, icona(FRECCIA[verso]));
}

/**
 * Una riga d'elenco che si apre toccandola, con i suoi comandi a destra (fuori dal link: un interruttore dentro un link
 * non si può toccare da solo).
 */
function riga({ immagine, titolo, sotto, pillole = [], href, onclick, comandi = [], spenta = false }) {
  const dentro = [
    immagine === undefined ? null : immagine ? h('img', { class: 'g-elenco__foto', src: immagine, alt: '', loading: 'lazy' }) : h('span', { class: 'g-elenco__foto c-senza-foto', 'aria-hidden': 'true' }),
    h('span', { class: 'g-elenco__testo' },
      h('span', { class: 'g-elenco__titolo' }, titolo),
      sotto && h('span', { class: 'g-elenco__sotto' }, sotto),
      pillole.filter(Boolean).length ? h('span', { class: 'c-pillole' }, pillole) : null),
  ];
  return h('li', { class: `g-elenco__voce${spenta ? ' g-elenco__voce--spenta' : ''}` },
    h('div', { class: 'c-riga' },
      href ? h('a', { class: 'c-riga__apri', href }, dentro) : h('button', { type: 'button', class: 'c-riga__apri', onclick }, dentro),
      comandi.filter(Boolean).length ? h('span', { class: 'c-riga__comandi' }, comandi) : null));
}

/** L'interruttore di una riga con la sua scritta «Sul sito» accanto (toccare la scritta lo cambia). */
const conScritta = (i) => h('label', { class: 'c-sulsito' }, h('span', { 'aria-hidden': 'true' }, 'Sul sito'), i);

/** Nascondere qualcosa che oggi è sul sito si conferma: `quanti`, i prodotti che escono con una categoria. */
const nascondere = (nome, quanti = -1) => conferma(`Nascondere «${nome}»?`, {
  si: 'Nascondi',
  dettaglio: quanti < 0 ? 'Esce dal sito e dal lookbook finché non lo riaccendi.'
    : `Esce dal sito con ${quanti === 1 ? 'il suo prodotto' : `i suoi ${quanti} prodotti`}, finché non la riaccendi.`,
});

/** Un gruppo dell'elenco, con il nome della categoria sopra. */
const gruppo = (titolo, voci) => h('section', { class: 'g-scheda c-gruppo' }, titolo ? h('h2', { class: 'c-gruppo__titolo' }, titolo) : null, h('ul', { class: 'g-elenco' }, voci));

// ------------------------------------------------------------------ l'elenco dei prodotti

async function schermataElenco(dove, { segnale, vai }) {
  const barra = h('div'), corpo = h('div');
  let dati = null, occupato = false;
  dove.append(testa('Prodotti', {
    sotto: 'Ogni foto della collezione è un prodotto.',
    tasti: [
      tasto('Pagina iniziale', () => vai('prodotti/vetrina'), { tipo: 'chiaro' }),
      tasto('Categorie', () => vai('prodotti/categorie'), { tipo: 'chiaro' }),
      tasto('Nuovo prodotto', () => nuovoProdotto(dati, vai)),
    ],
  }), barra, corpo);
  const cerca = cercatore('Cerca un prodotto', (t) => { stato.cerca = t; disegna(); }, stato.cerca);

  async function carica(fuoco = null) {
    try {
      dati = await attesa(corpo, api('catalogo', { segnale }));
      disegnaBarra();
      disegna();
      // (dopo su o giù il fuoco resta sulla freccia del prodotto spostato, o sull'altra se quella si è spenta)
      if (fuoco) (corpo.querySelector(`${fuoco}:not(:disabled)`) || corpo.querySelector(`${fuoco.replace(/data-(su|giu)/, (m, v) => `data-${v === 'su' ? 'giu' : 'su'}`)}:not(:disabled)`))?.focus();
    } catch (e) { errore(e); }
  }
  function disegnaBarra() {
    if (stato.categoria && !dati.categorie.some((c) => c.id === stato.categoria)) stato.categoria = '';
    metti(barra, filtri([{ id: '', nome: 'Tutti', quanti: dati.prodotti.length }, ...dati.categorie.map((c) => ({ id: c.id, nome: c.nome, quanti: c.prodotti }))],
      stato.categoria, (id) => { stato.categoria = id; disegnaBarra(); disegna(); }), cerca);
  }
  function disegna() {
    if (!dati) return;
    const q = semplice(stato.cerca);
    const note = new Set(dati.categorie.map((c) => c.id));
    const gruppi = [
      ...dati.categorie.map((c) => ({ c, voci: dati.prodotti.filter((p) => p.categoria === c.id).sort(perOrdine) })),
      // (un prodotto rimasto senza categoria: si vede, per poterlo spostare)
      { c: { id: '', nome: 'Senza categoria' }, voci: dati.prodotti.filter((p) => !note.has(p.categoria)) },
    ].filter((g) => g.voci.length && (!stato.categoria || g.c.id === stato.categoria));
    const mostrati = gruppi.map((g) => ({ ...g, scelte: q ? g.voci.filter((p) => semplice(p.titolo).includes(q)) : g.voci })).filter((g) => g.scelte.length);
    if (!mostrati.length) {
      metti(corpo, vuoto(q ? 'Nessun prodotto con queste parole.' : dati.categorie.length ? 'Qui non ci sono prodotti.' : 'Prima crea una categoria.',
        dati.categorie.length ? tasto('Nuovo prodotto', () => nuovoProdotto(dati, vai), { tipo: 'chiaro' }) : tasto('Categorie', () => vai('prodotti/categorie'), { tipo: 'chiaro' })));
      return;
    }
    metti(corpo, mostrati.map((g) => gruppo(stato.categoria ? '' : g.c.nome, g.scelte.map((p) => rigaProdotto(p, g.voci, !q && g.c.id)))));
  }
  function rigaProdotto(p, fratelli, ordinabile) {
    const i = fratelli.indexOf(p);
    return riga({
      immagine: p.miniatura,
      titolo: p.titolo,
      sotto: [p.prezzo ? euro(p.prezzo) : 'Senza prezzo', p.foto === 1 ? '1 foto' : `${p.foto} foto`, p.grande ? 'Foto grande' : ''].filter(Boolean).join(' · '),
      pillole: [p.sulSito ? null : pillola(p.perche, p.perche === 'Nascosto' ? 'grigio' : 'giallo')],
      href: `#/prodotti/${enc(p.id)}`,
      spenta: !p.sulSito,
      comandi: [
        conScritta(interruttore(p.visibile, async (si) => {
          // (spegnere ciò che è sul sito si conferma; accendere vale subito)
          if (!si && p.sulSito && !(await nascondere(p.titolo))) throw lascia();
          await api(`catalogo/prodotti/${enc(p.id)}`, { metodo: 'PATCH', corpo: { visibile: si } });
          avviso(si ? 'Sul sito' : 'Nascosto');
          await carica();
        }, `Sul sito: ${p.titolo}`)),
        ordinabile && freccia('su', `Sposta su: ${p.titolo}`, () => sposta(fratelli, i, -1), { spento: i === 0, dataset: { su: p.id } }),
        ordinabile && freccia('giu', `Sposta giù: ${p.titolo}`, () => sposta(fratelli, i, 1), { spento: i === fratelli.length - 1, dataset: { giu: p.id } }),
      ],
    });
  }
  async function sposta(fratelli, i, verso) {
    if (occupato) return;
    occupato = true;
    const ids = fratelli.map((x) => x.id);
    [ids[i], ids[i + verso]] = [ids[i + verso], ids[i]];
    try {
      await api('catalogo/prodotti/ordine', { corpo: { ids } });
      await carica(`[data-${verso < 0 ? 'su' : 'giu'}="${CSS.escape(fratelli[i].id)}"]`);
    } catch (e) { errore(e); await carica(); } finally { occupato = false; }
  }
  await carica();
}

function nuovoProdotto(dati, vai) {
  if (!dati) return;
  if (!dati.categorie.length) { avviso('Prima crea una categoria.', 'errore'); vai('prodotti/categorie'); return; }
  const m = modulo([
    { nome: 'titolo', etichetta: 'Titolo', tipo: 'area', righe: 1, obbligatorio: true, max: 120, largo: true },
    { nome: 'categoria', etichetta: 'Categoria', tipo: 'scelta', opzioni: dati.categorie.map((c) => ({ valore: c.id, nome: c.nome })), largo: true },
  ], { categoria: stato.categoria || dati.categorie[0].id }, {
    scritta: 'Crea', dopo: 'Creato',
    salva: async (v) => { const r = await api('catalogo/prodotti', { corpo: v }); f.chiudi(); vai(`prodotti/${r.id}`); },
  });
  // (nasce spento: va sul sito quando lo si accende, dopo le foto)
  const f = finestra('Nuovo prodotto', h('div', {}, h('p', { class: 'c-frase' }, 'Poi aggiungi le foto e accendi «Sul sito».'), m.el));
  rigaLunga(m.caselle.get('titolo').casella).focus();
}

// ------------------------------------------------------------------ un prodotto

async function schermataProdotto(dove, id, { segnale, vai }) {
  const corpo = h('div');
  dove.append(corpo);
  let d = null, occupato = false, testata = null, sezioneFoto = null, sezioneDati = null, dati = null;

  async function carica() {
    try {
      d = await attesa(corpo, api(`catalogo/prodotti/${enc(id)}`, { segnale }));
      disegna();
    } catch (e) {
      if (e?.stato === 404) metti(corpo, testa('Prodotto', { indietro: 'prodotti' }), vuoto('Questo prodotto non c\'è più.', tasto('Tutti i prodotti', () => vai('prodotti'), { tipo: 'chiaro' })));
      else errore(e);
    }
  }
  function disegna() {
    testata = intestazione();
    sezioneFoto = schedaFoto();
    sezioneDati = schedaDati();
    metti(corpo,
      testata,
      sezioneFoto,
      sezioneDati,
      h('div', { class: 'c-fondo' }, tasto('Togli il prodotto', togli, { tipo: 'chiaro' })));
  }
  // Dopo «Accendi» e dopo un'operazione sulle foto non si rifà tutta la schermata: si rilegge il prodotto e si rifanno
  // solo la testa e la scheda Foto. Il modulo Dati resta con ciò che c'è scritto, e con la sua domanda prima di uscire
  // (prima una foto aggiunta cancellava in silenzio il titolo scritto; revisione del 2026-12-09).
  async function rileggi() {
    d = await attesa(sezioneFoto, api(`catalogo/prodotti/${enc(id)}`, { segnale }));
    const t = intestazione(), f = schedaFoto();
    testata.replaceWith(t);
    sezioneFoto.replaceWith(f);
    testata = t;
    sezioneFoto = f;
  }
  async function aggiorna() {
    try { await rileggi(); } catch (e) { if (e?.stato === 404) await carica(); else errore(e); }
  }
  // la testa: sul sito («Vedi la pagina»), spento con la foto («Pronto?» e il tasto per accenderlo), o perché non c'è
  function intestazione() {
    let sotto;
    if (d.sulSito) sotto = h('a', { class: 'c-vedi', href: d.indirizzo, target: '_blank', rel: 'noopener' }, pillola('Sul sito', 'verde'), h('span', {}, 'Vedi la pagina ↗'));
    else if (d.perche === 'Nascosto') sotto = h('span', { class: 'c-pronto' }, h('span', {}, 'Pronto?'), tasto('Accendi «Sul sito»', accendi, { tipo: 'piccolo' }));
    else sotto = pillola(d.perche === 'Senza foto' ? 'Non è sul sito: manca la foto' : `Non è sul sito: ${d.perche.toLowerCase()}`, 'giallo');
    return testa(d.prodotto.titolo, { indietro: 'prodotti', sotto });
  }
  // (accendere dalla testa non rifà la schermata: i dati che si stanno scrivendo restano)
  async function accendi(e) {
    const b = e.currentTarget;
    if (b.disabled) return;
    b.disabled = true;
    try {
      await api(`catalogo/prodotti/${enc(id)}`, { metodo: 'PATCH', corpo: { visibile: true } });
      avviso('Sul sito');
      await rileggi();
      rifaiDati();
    } catch (err) { b.disabled = false; errore(err); }
  }
  // L'interruttore «Sul sito» dei Dati segue «Accendi». Cambiato da qui, «Uscire senza salvare?» lo confronterebbe con
  // com'era prima e chiederebbe anche con tutto salvato: il modulo si rifà con i valori salvati e dentro si rimette ciò
  // che si stava scrivendo (che così resta «da salvare»).
  function rifaiDati() {
    const prima = dati, n = schedaDati();
    let scritto = false;
    for (const [nome, { casella }] of prima.caselle) {
      const x = dati.caselle.get(nome)?.casella;
      const k = casella.type === 'checkbox' ? 'checked' : 'value';
      if (!x || nome === 'visibile' || x[k] === casella[k]) continue;
      x[k] = casella[k];
      scritto = true;
    }
    sezioneDati.replaceWith(n);
    sezioneDati = n;
    if (scritto) dati.el.dispatchEvent(new Event('input'));
  }

  // ---- foto
  function schedaFoto() {
    const foto = d.foto;
    const voci = foto.map((f, i) => h('li', { class: 'c-foto__voce' },
      f.url ? h('img', { class: 'c-foto__img', src: f.url, alt: `Foto ${i + 1}`, loading: 'lazy' }) : h('span', { class: 'c-foto__img c-senza-foto' }, 'Foto mancante'),
      i === 0 ? h('span', { class: 'c-foto__prima' }, 'Lookbook') : null,
      h('div', { class: 'c-foto__tasti' },
        freccia('sinistra', `Foto ${i + 1}: sposta prima`, () => spostaFoto(i, -1), { spento: i === 0 }),
        freccia('destra', `Foto ${i + 1}: sposta dopo`, () => spostaFoto(i, 1), { spento: i === foto.length - 1 }),
        h('button', { type: 'button', class: 'c-freccia c-foto__togli', 'aria-label': `Togli la foto ${i + 1}`, title: 'Togli', onclick: () => togliFoto(f, i) }, '×'))));
    let aggiungi = null;
    // (sotto il riquadro, l'altra strada: una delle foto di partenza del sito che nessun prodotto usa)
    const dalSito = () => tasto('Dalle foto del sito', fotoDelSito, { tipo: 'piccolo' });
    if (foto.length >= d.massimoFoto) aggiungi = null;
    else if (!d.fotoAttive) aggiungi = h('li', { class: 'c-foto__aggiungi' }, h('span', { class: 'c-foto__aggiungi--spento' }, 'Qui il caricamento delle foto non c\'è.'), dalSito());
    else {
      const input = h('input', { type: 'file', accept: 'image/*', class: 'c-nascosto', 'aria-label': 'Aggiungi una foto' });
      input.addEventListener('change', () => { const file = input.files?.[0]; input.value = ''; if (file) preparaFoto(file); });
      aggiungi = h('li', { class: 'c-foto__aggiungi' }, h('label', { class: 'c-foto__scegli' }, input, h('span', { class: 'c-foto__piu', 'aria-hidden': 'true' }, '+'), h('span', {}, 'Aggiungi foto')), dalSito());
    }
    return h('section', { class: 'g-scheda' },
      h('h2', { class: 'g-scheda__titolo' }, 'Foto'),
      h('p', { class: 'c-frase' }, foto.length ? 'La prima è quella del lookbook. Dal telefono puoi anche scattarla.' : 'Senza foto il prodotto non va sul sito.'),
      h('ul', { class: 'c-foto' }, voci, aggiungi));
  }
  async function spostaFoto(i, verso) {
    if (occupato) return;
    occupato = true;
    const nomi = d.foto.map((f) => f.nome);
    [nomi[i], nomi[i + verso]] = [nomi[i + verso], nomi[i]];
    try { await api(`catalogo/prodotti/${enc(id)}/foto/ordine`, { corpo: { foto: nomi } }); avviso(nomi[0] !== d.foto[0]?.nome ? 'Nuova foto del lookbook' : 'Spostata'); } catch (e) { errore(e); }
    await aggiorna();
    occupato = false;
  }
  async function togliFoto(f, i) {
    if (occupato) return;
    const ultima = d.foto.length === 1;
    if (!(await conferma(`Togliere la foto ${i + 1}?`, { si: 'Togli', dettaglio: ultima ? 'È l\'unica: il prodotto esce dal sito finché non ne aggiungi un\'altra.' : '' }))) return;
    occupato = true;
    try { await api(`catalogo/prodotti/${enc(id)}/foto/${enc(f.nome)}`, { metodo: 'DELETE' }); avviso('Foto tolta'); } catch (e) { errore(e); }
    await aggiorna();
    occupato = false;
  }
  // le foto di partenza che nessun prodotto usa: se ne tocca una e va in fondo alle foto del prodotto
  async function fotoDelSito() {
    if (occupato) return;
    const dentro = h('div');
    const f = finestra('Dalle foto del sito', dentro, { larga: true });
    try {
      const r = await attesa(dentro, api('catalogo/foto', { segnale }));
      if (!r.foto.length) { metti(dentro, vuoto('Tutte le foto del sito sono già in un prodotto.')); return; }
      metti(dentro,
        h('p', { class: 'c-frase c-frase--su' }, 'Le foto della collezione che nessun prodotto usa. Toccane una per aggiungerla.'),
        h('ul', { class: 'c-foto' }, r.foto.map((x) => h('li', { class: 'c-foto__voce' },
          h('button', { type: 'button', class: 'c-foto__pesca', 'aria-label': `Aggiungi: ${x.descrizione || x.nome}`, onclick: (e) => prendi(x, e.currentTarget) },
            h('img', { class: 'c-foto__img', src: x.url, alt: '', loading: 'lazy' }))))));
    } catch (e) { f.chiudi(); errore(e); }
    async function prendi(x, b) {
      if (occupato) return;
      occupato = true;
      b.disabled = true;
      try {
        await api(`catalogo/prodotti/${enc(id)}/foto/sito`, { corpo: { nome: x.nome } });
        f.chiudi();
        avviso('Foto aggiunta');
      } catch (e) { b.disabled = false; errore(e); }
      occupato = false;
      await aggiorna();
    }
  }
  async function preparaFoto(file) {
    if ((file.type && !/^image\//.test(file.type)) || /svg/.test(file.type)) { avviso('Questa non è una foto.', 'errore'); return; }
    if (file.size > PESO_ORIGINALE) { avviso('La foto è troppo pesante: al massimo 30 MB.', 'errore'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); avviso('Questa foto non si apre. Prova con un\'altra.', 'errore'); return; }
    if (img.naturalWidth < LARGHEZZE[0] || img.naturalHeight < Math.round(LARGHEZZE[0] / FORMA)) {
      URL.revokeObjectURL(url);
      avviso(`La foto è troppo piccola: serve almeno ${LARGHEZZE[0]} × ${Math.round(LARGHEZZE[0] / FORMA)} punti.`, 'errore');
      return;
    }
    ritaglia(img, url, async (taglio) => {
      const pronta = await comprimi(img, taglio);
      const r = await api(`catalogo/prodotti/${enc(id)}/foto`, { corpo: pronta });
      return r;
    }, () => { avviso('Foto aggiunta'); aggiorna(); });
  }

  // ---- dati
  function schedaDati() {
    const p = d.prodotto;
    const m = modulo([
      { nome: 'titolo', etichetta: 'Titolo', tipo: 'area', righe: 1, obbligatorio: true, max: 120, largo: true },
      { nome: 'categoria', etichetta: 'Categoria', tipo: 'scelta', opzioni: d.categorie.map((c) => ({ valore: c.id, nome: c.visibile ? c.nome : `${c.nome} (nascosta)` })) },
      { nome: 'prezzo', etichetta: 'Prezzo', tipo: 'euro', max: 12, aiuto: 'Vuoto: il prezzo non si mostra.' },
      { nome: 'descrizione', etichetta: 'Descrizione', tipo: 'area', max: 2000, righe: 4 },
      { nome: 'taglie', etichetta: 'Taglie', tipo: 'testo', max: 300, segnaposto: 'S, M, L, XL', aiuto: 'Separate da virgole.' },
      { nome: 'colori', etichetta: 'Colori', tipo: 'testo', max: 300, segnaposto: 'Blu notte, Grigio', aiuto: 'Separati da virgole.' },
      { nome: 'visibile', etichetta: 'Sul sito', tipo: 'interruttore' },
      { nome: 'grande', etichetta: 'Foto grande nel lookbook', tipo: 'interruttore', aiuto: 'Occupa due colonne.' },
    ], { ...p, taglie: p.taglie.join(', '), colori: p.colori.join(', ') }, {
      salva: async (v) => {
        // (spegnere «Sul sito» si conferma; con «Annulla» non si salva niente e l'interruttore torna acceso)
        if (d.sulSito && d.prodotto.visibile && !v.visibile && !(await nascondere(d.prodotto.titolo))) {
          m.caselle.get('visibile').casella.checked = true;
          throw lascia();
        }
        const r = await api(`catalogo/prodotti/${enc(id)}`, { metodo: 'PATCH', corpo: v });
        // (niente da salvare anche con uno spazio in più: il modulo com'è ora vale come salvato, uscendo non si chiede)
        if (r?.cambiato === false) { m.salvato(); avviso(NIENTE); throw lascia(); }
        await carica();
      },
    });
    rigaLunga(m.caselle.get('titolo').casella);
    dati = m;
    return h('section', { class: 'g-scheda' }, h('h2', { class: 'g-scheda__titolo' }, 'Dati'), m.el);
  }
  async function togli() {
    if (!(await conferma(`Togliere «${d.prodotto.titolo}»?`, { si: 'Togli', dettaglio: 'Esce dal sito e dal lookbook, con le foto caricate per lui. Non si può annullare.' }))) return;
    try {
      await api(`catalogo/prodotti/${enc(id)}`, { metodo: 'DELETE' });
      avviso('Prodotto tolto');
      salvato(corpo);
      vai('prodotti');
    } catch (e) { errore(e); }
  }
  await carica();
}

// ------------------------------------------------------------------ ritaglio e compressione

/**
 * La finestra del ritaglio: la foto dentro una cornice verticale (2:3), che si sposta trascinandola (dito o mouse, o
 * con le frecce della tastiera) e si ingrandisce. `invia(taglio)` fa il lavoro (con la rotella); `fatto()` dopo.
 */
function ritaglia(img, url, invia, fatto) {
  const W = img.naturalWidth, H = img.naturalHeight;
  img.className = 'c-ritaglio__foto';
  img.alt = '';
  img.draggable = false;
  const quadro = h('div', { class: 'c-ritaglio', tabindex: '0', role: 'group', 'aria-label': 'La parte della foto che resta: trascinala per spostarla' }, img, h('span', { class: 'c-ritaglio__righe', 'aria-hidden': 'true' }));
  let fw = 0, fh = 0, base = 1, zoom = 1, x = 0, y = 0;
  // non si ingrandisce oltre il punto in cui la foto avrebbe meno della larghezza più piccola
  const zoomMax = () => Math.max(1, Math.min(ZOOM_MASSIMO, fw / base / LARGHEZZE[0]));
  const scala = () => base * zoom;
  function blocca() {
    const s = scala();
    x = Math.min(0, Math.max(fw - W * s, x));
    y = Math.min(0, Math.max(fh - H * s, y));
    img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
  }
  function misura(primaVolta) {
    const cx = fw ? (fw / 2 - x) / scala() : W / 2, cy = fh ? (fh / 2 - y) / scala() : H / 2;
    fw = quadro.clientWidth; fh = quadro.clientHeight;
    if (!fw || !fh) return;
    base = Math.max(fw / W, fh / H);
    lente.max = String(zoomMax());
    zoom = Math.min(zoom, Number(lente.max));
    x = fw / 2 - cx * scala(); y = fh / 2 - cy * scala();
    if (primaVolta) { x = (fw - W * scala()) / 2; y = (fh - H * scala()) / 2; }
    blocca();
  }
  const lente = h('input', { type: 'range', min: '1', max: '1', step: '0.01', value: '1', class: 'c-ritaglio__lente', 'aria-label': 'Ingrandisci' });
  lente.addEventListener('input', () => {
    const cx = (fw / 2 - x) / scala(), cy = (fh / 2 - y) / scala();
    zoom = Number(lente.value);
    x = fw / 2 - cx * scala(); y = fh / 2 - cy * scala();
    blocca();
  });
  // trascinare: il puntatore resta alla cornice anche se esce (così il clic finale non chiude la finestra)
  let presa = null, trascinato = false;
  quadro.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    presa = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y };
    trascinato = false;
    quadro.setPointerCapture(e.pointerId);
    quadro.classList.add('c-ritaglio--presa');
  });
  quadro.addEventListener('pointermove', (e) => {
    if (!presa || e.pointerId !== presa.id) return;
    const dx = e.clientX - presa.px, dy = e.clientY - presa.py;
    if (Math.abs(dx) + Math.abs(dy) > 3) trascinato = true;
    x = presa.x + dx; y = presa.y + dy;
    blocca();
  });
  const lascia = (e) => { if (presa && e.pointerId === presa.id) { presa = null; quadro.classList.remove('c-ritaglio--presa'); } };
  quadro.addEventListener('pointerup', lascia);
  quadro.addEventListener('pointercancel', lascia);
  quadro.addEventListener('keydown', (e) => {
    const passo = e.shiftKey ? 40 : 10;
    const mosse = { ArrowLeft: [passo, 0], ArrowRight: [-passo, 0], ArrowUp: [0, passo], ArrowDown: [0, -passo] }[e.key];
    if (!mosse) return;
    e.preventDefault();
    x += mosse[0]; y += mosse[1];
    blocca();
  });
  const usa = tasto('Usa questa foto', async () => {
    if (usa.disabled) return;
    usa.disabled = true; annulla.disabled = true; lente.disabled = true;
    occupata = true;
    const s = scala();
    const taglio = { sx: Math.max(0, -x / s), sy: Math.max(0, -y / s), sw: Math.min(W, fw / s), sh: Math.min(H, fh / s) };
    try {
      await attesa(f.dentro, invia(taglio), 'Preparo e carico la foto…');
      occupata = false;
      f.chiudi();
      fatto();
    } catch (e) {
      occupata = false;
      usa.disabled = false; annulla.disabled = false; lente.disabled = false;
      errore(e);
    }
  });
  const annulla = tasto('Annulla', () => f.chiudi(), { tipo: 'chiaro' });
  let occupata = false;
  const f = finestra('Ritaglia la foto', h('div', { class: 'c-ritaglio__dentro' },
    h('p', { class: 'c-frase' }, 'Trascina la foto per scegliere la parte da tenere.'),
    quadro,
    h('label', { class: 'c-ritaglio__zoom' }, h('span', {}, 'Ingrandisci'), lente),
    h('div', { class: 'g-modulo__tasti' }, annulla, usa)), { quandoChiude: () => { osserva.disconnect(); URL.revokeObjectURL(url); } });
  // mentre la foto parte non si chiude (Esc, la X o un tocco fuori)
  f.dialogo.addEventListener('cancel', (e) => { if (occupata) e.preventDefault(); });
  f.dialogo.addEventListener('click', (e) => {
    if (trascinato || occupata) { if (e.target === f.dialogo || e.target.closest?.('.g-x')) e.stopImmediatePropagation(); trascinato = false; }
  }, true);
  const osserva = new ResizeObserver(() => misura(false));
  misura(true);
  osserva.observe(quadro);
  quadro.focus({ preventScroll: true });
}

/** Una tela con il ritaglio, larga `w` (alta in proporzione), disegnata da `fonte`. */
function tela(fonte, sx, sy, sw, sh, w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round(w / FORMA);
  const g = c.getContext('2d', { alpha: false });
  // (sotto, il fondo chiaro del sito: senza, le parti trasparenti di un PNG diventano nere; è lo stesso --carta che si
  // vede sotto la foto nella finestra del ritaglio, .c-ritaglio in catalogo.css)
  g.fillStyle = '#faf9f7';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(fonte, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
const comeBlob = (c, tipo, qualita) => new Promise((fatto) => c.toBlob((b) => fatto(b), tipo, qualita));

/**
 * Il ritaglio nelle tre larghezze (quelle che la foto regge), in AVIF dove il browser lo sa fare e in WebP o JPEG:
 * il modulo da mandare al Worker.
 */
async function comprimi(img, { sx, sy, sw, sh }) {
  const larghe = LARGHEZZE.filter((w) => w <= Math.floor(sw + 0.5));
  if (!larghe.length) larghe.push(LARGHEZZE[0]);
  const massima = larghe[larghe.length - 1];
  const modulo = new FormData();
  modulo.append('larghezza', String(massima));
  modulo.append('altezza', String(Math.round(massima / FORMA)));
  // dalla più grande alla più piccola: ogni tela nasce dalla precedente, così si rimpicciolisce bene
  let fonte = null, avif = null, comune = null;
  for (const w of [...larghe].reverse()) {
    const c = fonte ? tela(fonte, 0, 0, fonte.width, fonte.height, w) : tela(img, sx, sy, sw, sh, w);
    fonte = c;
    if (avif !== false) {
      const b = await comeBlob(c, 'image/avif', 0.6);
      avif = b?.type === 'image/avif';
      if (avif) modulo.append('file', b, `${w}.avif`);
    }
    if (comune !== 'jpg') {
      const b = await comeBlob(c, 'image/webp', 0.82);
      if (b?.type === 'image/webp') { comune = 'webp'; modulo.append('file', b, `${w}.webp`); continue; }
      comune = 'jpg';
    }
    const j = await comeBlob(c, 'image/jpeg', 0.86);
    if (!j) throw new Error('canvas');
    modulo.append('file', j, `${w}.jpg`);
  }
  return modulo;
}

// ------------------------------------------------------------------ le categorie

async function schermataCategorie(dove, { segnale }) {
  const corpo = h('div');
  let dati = null, occupato = false;
  dove.append(testa('Categorie', {
    indietro: 'prodotti',
    sotto: 'Nell\'ordine del sito. Una categoria senza prodotti sul sito non si vede.',
    tasti: [tasto('Nuova categoria', nuova)],
  }), corpo);

  async function carica(fuoco = null) {
    try {
      dati = await attesa(corpo, api('catalogo', { segnale }));
      disegna();
      if (fuoco) corpo.querySelector(fuoco)?.focus();
    } catch (e) { errore(e); }
  }
  function disegna() {
    const cat = [...dati.categorie].sort(perOrdine);
    if (!cat.length) { metti(corpo, vuoto('Nessuna categoria.', tasto('Nuova categoria', nuova, { tipo: 'chiaro' }))); return; }
    metti(corpo, gruppo('', cat.map((c, i) => riga({
      titolo: c.nome,
      sotto: c.prodotti === 1 ? '1 prodotto' : `${c.prodotti} prodotti`,
      pillole: [!c.visibile ? pillola('Nascosta', 'grigio') : !c.sulSito ? pillola('Non si vede: nessun prodotto sul sito', 'giallo') : null],
      onclick: () => modifica(c),
      spenta: !c.visibile || !c.sulSito,
      comandi: [
        conScritta(interruttore(c.visibile, async (si) => {
          if (!si && c.sulSito && !(await nascondere(c.nome, sulSitoIn(c)))) throw lascia();
          await api(`catalogo/categorie/${enc(c.id)}`, { metodo: 'PATCH', corpo: { visibile: si } });
          avviso(si ? 'Sul sito' : 'Nascosta');
          await carica();
        }, `Sul sito: ${c.nome}`)),
        freccia('su', `Sposta su: ${c.nome}`, () => sposta(cat, i, -1), { spento: i === 0, dataset: { su: c.id } }),
        freccia('giu', `Sposta giù: ${c.nome}`, () => sposta(cat, i, 1), { spento: i === cat.length - 1, dataset: { giu: c.id } }),
      ],
    }))));
  }
  // quanti suoi prodotti sono oggi sul sito (escono con lei, se la si nasconde)
  const sulSitoIn = (c) => dati.prodotti.filter((p) => p.categoria === c.id && p.sulSito).length;
  async function sposta(cat, i, verso) {
    if (occupato) return;
    occupato = true;
    const ids = cat.map((x) => x.id);
    [ids[i], ids[i + verso]] = [ids[i + verso], ids[i]];
    try {
      await api('catalogo/categorie/ordine', { corpo: { ids } });
      avviso('Spostata');
      await carica(`[data-${verso < 0 ? 'su' : 'giu'}="${CSS.escape(cat[i].id)}"]:not(:disabled)`);
    } catch (e) { errore(e); await carica(); } finally { occupato = false; }
  }
  function nuova() {
    const m = modulo([{ nome: 'nome', etichetta: 'Nome', tipo: 'testo', obbligatorio: true, max: 40, largo: true, aiuto: 'Come compare nel filtro della collezione.' }], {}, {
      scritta: 'Crea', dopo: 'Creata',
      salva: async (v) => { await api('catalogo/categorie', { corpo: v }); f.chiudi(); await carica(); },
    });
    const f = finestra('Nuova categoria', m.el);
    m.caselle.get('nome').casella.focus();
  }
  function modifica(c) {
    const m = modulo([
      { nome: 'nome', etichetta: 'Nome', tipo: 'testo', obbligatorio: true, max: 40, aiuto: 'Nel filtro della collezione.' },
      { nome: 'titolo', etichetta: 'Titolo della pagina', tipo: 'area', righe: 1, max: 80 },
      { nome: 'descrizione', etichetta: 'Testo della pagina', tipo: 'area', max: 1500, righe: 4 },
      { nome: 'meta', etichetta: 'Descrizione per Google', tipo: 'area', max: 160, righe: 3, aiuto: 'Tra 70 e 160 caratteri. Vuota: la scriviamo noi dal titolo.' },
      { nome: 'visibile', etichetta: 'Sul sito', tipo: 'interruttore' },
    ], c, {
      // (con qualcosa di scritto, prima la stessa domanda della X)
      tastiExtra: [tasto('Togli', async () => { if (!(await lasciare(f.dialogo))) return; f.chiudi(); togli(c); }, { tipo: 'chiaro' })],
      salva: async (v) => {
        if (c.visibile && !v.visibile && c.sulSito && !(await nascondere(c.nome, sulSitoIn(c)))) {
          m.caselle.get('visibile').casella.checked = true;
          throw lascia();
        }
        const r = await api(`catalogo/categorie/${enc(c.id)}`, { metodo: 'PATCH', corpo: v });
        if (r?.cambiato === false) { m.salvato(); avviso(NIENTE); throw lascia(); }
        f.chiudi();
        await carica();
      },
    });
    const f = finestra(c.nome, h('div', {},
      c.sulSito ? h('a', { class: 'c-vedi', href: c.indirizzo, target: '_blank', rel: 'noopener' }, h('span', {}, 'Vedi la pagina ↗')) : null, m.el), { larga: true });
    rigaLunga(m.caselle.get('titolo').casella);
  }
  async function togli(c) {
    if (!c.prodotti) {
      if (!(await conferma(`Togliere la categoria «${c.nome}»?`, { si: 'Togli', dettaglio: 'È vuota: nessuno la vede sul sito.' }))) return;
      try { await api(`catalogo/categorie/${enc(c.id)}`, { metodo: 'DELETE' }); avviso('Categoria tolta'); await carica(); } catch (e) { errore(e); }
      return;
    }
    // Due strade: spostare i prodotti in un'altra categoria, o toglierli con lei (con le foto caricate per loro)
    const altre = dati.categorie.filter((x) => x.id !== c.id);
    const loro = c.prodotti === 1 ? 'il suo prodotto' : `i suoi ${c.prodotti} prodotti`;
    const m = altre.length ? modulo([{ nome: 'sposta', etichetta: c.prodotti === 1 ? 'Sposta il prodotto in' : 'Sposta i prodotti in', tipo: 'scelta', opzioni: altre.map((x) => ({ valore: x.id, nome: x.nome })), largo: true }], { sposta: altre[0].id }, {
      scritta: 'Sposta e togli', dopo: 'Categoria tolta',
      salva: async (v) => { await api(`catalogo/categorie/${enc(c.id)}`, { metodo: 'DELETE', corpo: v }); f.chiudi(); await carica(); },
    }) : null;
    const tutto = async () => {
      if (!(await conferma(`Togliere «${c.nome}» e ${loro}?`, {
        si: 'Togli tutto',
        dettaglio: `${c.prodotti === 1 ? 'Il prodotto esce' : 'I prodotti escono'} dal sito e dal lookbook, con le foto caricate per ${c.prodotti === 1 ? 'lui' : 'loro'}. Non si può annullare.`,
      }))) return;
      try {
        await api(`catalogo/categorie/${enc(c.id)}`, { metodo: 'DELETE', corpo: { conProdotti: true } });
        if (m) salvato(m.el);
        f.chiudi();
        avviso('Categoria tolta');
        await carica();
      } catch (e) { errore(e); }
    };
    const f = finestra(`Togli «${c.nome}»`, h('div', { class: 'c-due' },
      h('p', { class: 'c-frase c-frase--su' }, c.prodotti === 1 ? 'Dentro c\'è un prodotto.' : `Dentro ci sono ${c.prodotti} prodotti.`),
      m ? m.el : null,
      m ? h('p', { class: 'c-due__oppure' }, 'oppure') : null,
      tasto(`Togli anche ${loro}`, tutto, { tipo: 'pericolo' })));
  }
  await carica();
}

// ------------------------------------------------------------------ la pagina iniziale

/**
 * «La collezione» in pagina iniziale: i prodotti scelti, in ordine (da 1 a 12). Ogni tocco salva subito, come l'ordine
 * dei prodotti. Un prodotto nascosto resta nell'elenco ma sul sito non si vede; uno tolto esce da solo.
 */
async function schermataVetrina(dove, { segnale }) {
  const corpo = h('div');
  let dati = null, occupato = false;
  dove.append(testa('Pagina iniziale', {
    indietro: 'prodotti',
    sotto: 'I prodotti di «La collezione» in pagina iniziale, in quest\'ordine.',
    tasti: [tasto('Aggiungi', aggiungi)],
  }), corpo);

  async function carica(fuoco = null) {
    try {
      dati = await attesa(corpo, api('catalogo/vetrina', { segnale }));
      disegna();
      if (fuoco) corpo.querySelector(`${fuoco}:not(:disabled)`)?.focus();
    } catch (e) { errore(e); }
  }
  function disegna() {
    const s = dati.scelti;
    metti(corpo,
      s.length ? gruppo('', s.map((p, i) => riga({
        immagine: p.miniatura,
        titolo: p.titolo,
        sotto: p.categoria,
        pillole: [p.sulSito ? null : pillola(`${p.perche}: ora non si vede`, 'grigio')],
        href: `#/prodotti/${enc(p.id)}`,
        spenta: !p.sulSito,
        comandi: [
          freccia('su', `Sposta prima: ${p.titolo}`, () => salva(scambia(s, i, -1), `[data-su="${CSS.escape(p.id)}"]`), { spento: i === 0, dataset: { su: p.id } }),
          freccia('giu', `Sposta dopo: ${p.titolo}`, () => salva(scambia(s, i, 1), `[data-giu="${CSS.escape(p.id)}"]`), { spento: i === s.length - 1, dataset: { giu: p.id } }),
          h('button', { type: 'button', class: 'c-freccia c-foto__togli', 'aria-label': `Togli dalla pagina iniziale: ${p.titolo}`, title: 'Togli', onclick: () => togli(p) }, '×'),
        ],
      }))) : vuoto('Nessun prodotto.', tasto('Aggiungi', aggiungi, { tipo: 'chiaro' })),
      h('p', { class: 'c-frase c-frase--sotto' }, `${s.length === 1 ? '1 prodotto' : `${s.length} prodotti`} su ${dati.massimo}. Per togliere tutta la sezione: Pagine del sito.`));
  }
  const scambia = (s, i, verso) => { const ids = s.map((x) => x.id); [ids[i], ids[i + verso]] = [ids[i + verso], ids[i]]; return ids; };
  async function salva(ids, fuoco = null, frase = 'Fatto') {
    if (occupato) return false;
    occupato = true;
    try {
      await api('catalogo/vetrina', { metodo: 'PUT', corpo: { prodotti: ids } });
      avviso(frase);
      await carica(fuoco);
      return true;
    } catch (e) { errore(e); await carica(); return false; } finally { occupato = false; }
  }
  function togli(p) {
    if (dati.scelti.length <= 1) { avviso('Lascia almeno un prodotto. Per togliere tutta la sezione: Pagine del sito.', 'errore'); return; }
    salva(dati.scelti.filter((x) => x.id !== p.id).map((x) => x.id), null, 'Tolto dalla pagina iniziale');
  }
  function aggiungi() {
    if (!dati) return;
    if (dati.scelti.length >= dati.massimo) { avviso(`Al più ${dati.massimo} prodotti: prima togline uno.`, 'errore'); return; }
    if (!dati.altri.length) { avviso('Tutti i prodotti sul sito sono già in pagina iniziale.', 'errore'); return; }
    // (raggruppati per categoria, come l'elenco dei prodotti; si aggiungono in fondo)
    const gruppi = [];
    for (const p of dati.altri) {
      const g = gruppi.find((x) => x.nome === p.categoria);
      if (g) g.voci.push(p); else gruppi.push({ nome: p.categoria, voci: [p] });
    }
    const f = finestra('Aggiungi alla pagina iniziale', h('div', {},
      h('p', { class: 'c-frase c-frase--su' }, 'Va in fondo: poi lo sposti con le frecce.'),
      gruppi.map((g) => gruppo(g.nome, g.voci.map((p) => riga({
        immagine: p.miniatura,
        titolo: p.titolo,
        onclick: async () => { if (await salva([...dati.scelti.map((x) => x.id), p.id], null, 'Aggiunto')) f.chiudi(); },
      }))))), { larga: true });
  }
  await carica();
}
