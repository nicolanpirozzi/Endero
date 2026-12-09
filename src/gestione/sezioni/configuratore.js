// Backoffice, «Camicia su misura» (proprietario, 2026-12-08, punto 19 della direzione creativa): prezzi, sconti per
// quantità, spedizioni e massimo di camicie; consegne accese o spente; personalizzazioni e colli accesi o spenti, con il
// loro nome sul sito; tessuti accesi o spenti, con il loro nome sul sito (2026-12-09: «Tutto quello che è presente sul
// sito può essere… aggiornato, modificato e cancellato»: le voci non si cancellano, si spengono).
// Quattro schede: #/configuratore/prezzi, #/configuratore/consegne, #/configuratore/scelte, #/configuratore/tessuti.
// API in worker/gestione/configuratore.mjs; vale «Subito, appena premi Salva».
import { h, api, attesa, testa, tasto, elenco, scheda, filtri, cercatore, modulo, finestra, conferma, avviso, errore, interruttore, metti, euroCasella } from '../kit.js';
import { ICONE } from './icone.js';
import { NIENTE } from './comune.js';

const SCHEDE = [
  { id: 'prezzi', nome: 'Prezzi' }, { id: 'consegne', nome: 'Consegne' },
  { id: 'scelte', nome: 'Personalizzazioni e colli' }, { id: 'tessuti', nome: 'Tessuti' },
];
const GRUPPI = { camicia: 'Prezzo della camicia', sconti: 'Sconti per quantità', italia: 'Spedizione in Italia', ue: 'Spedizione nell\'Unione Europea', ordine: 'Ordine' };
const annulla = () => Object.assign(new Error('annullato'), { name: 'AbortError' });

/**
 * Una finestra con i cambi uno per riga e due tasti: risolve vero con «Salva». Per i salvataggi che valgono subito
 * sul sito (il proprietario vede prima e dopo prima di confermare).
 */
export function confermaCambi(titolo, cambi, { si = 'Salva', sotto = 'Valgono subito sul sito.' } = {}) {
  return new Promise((fatto) => {
    let detto = false;
    const chiudi = (x) => { detto = x; f.chiudi(); };
    const f = finestra(titolo, h('div', { class: 'gc-cambi' },
      h('ul', { class: 'gc-cambi__elenco' }, cambi.map((c) => h('li', {}, c))),
      sotto && h('p', { class: 'gc-cambi__sotto' }, sotto),
      h('div', { class: 'g-dialogo__tasti' }, tasto('Annulla', () => chiudi(false), { tipo: 'chiaro' }), tasto(si, () => chiudi(true)))),
    { quandoChiude: () => fatto(detto) });
  });
}

export default {
  id: 'configuratore',
  nome: 'Camicia su misura',
  icona: ICONE.configuratore,
  async mostra(dove, { parti, segnale, vai }) {
    const qui = SCHEDE.some((s) => s.id === parti[0]) ? parti[0] : 'prezzi';
    const corpo = h('div', { class: 'gc' });
    dove.append(testa('Camicia su misura', { sotto: 'Vale subito sul sito, appena premi Salva.' }),
      filtri(SCHEDE, qui, (id) => vai(`configuratore/${id}`)), corpo);
    if (qui === 'prezzi') await prezzi(corpo, segnale);
    else if (qui === 'consegne') await consegne(corpo, segnale);
    else if (qui === 'scelte') await scelte(corpo, segnale);
    else await tessuti(corpo, segnale);
  },
};

// ------------------------------------------------------------------ prezzi

/** La riga d'aiuto sotto una casella dei prezzi. */
function aiutoPrezzo(v, primoEuro) {
  if (v.nome === primoEuro) return 'Euro interi.';
  // (uno sconto in mezzo si spegne con lo 0: non conta più, nemmeno nel confronto con quello sopra)
  if (/^sconto_\d+$/.test(v.nome)) return '0: nessuno sconto.';
  if (v.nome.startsWith('gratis_')) return 'Sulle camicie, dopo gli sconti.';
  if (v.nome === 'tutte') return 'Se le accendi tutte, si paga questo.';
  return '';
}

async function prezzi(corpo, segnale) {
  let r;
  try { r = await attesa(corpo, api('configuratore/prezzi', { segnale })); } catch (e) { errore(e); return; }
  const { voci } = r;
  let attuali = r.valori;
  const campi = [];
  let gruppo = '';
  // i prezzi della camicia sono in euro interi (il Worker non vuole i centesimi): lo dice il primo, sotto la casella
  const primoEuro = voci.find((v) => v.tipo === 'euro')?.nome;
  for (const v of voci) {
    if (v.gruppo !== gruppo) { gruppo = v.gruppo; campi.push({ tipo: 'sezione', etichetta: GRUPPI[gruppo] || gruppo }); }
    campi.push({ nome: v.nome, etichetta: v.etichetta, tipo: v.tipo === 'euro' ? 'euro' : 'numero', obbligatorio: true, max: 8, aiuto: aiutoPrezzo(v, primoEuro) });
  }
  const m = modulo(campi, attuali, {
    scritta: 'Salva',
    salva: async () => {
      // le caselle come sono scritte: i controlli li fa il Worker, con le stesse frasi per tutti
      const valori = Object.fromEntries([...m.caselle].map(([nome, { casella }]) => [nome, casella.value.trim()]));
      // (gli errori di prima vanno via: un controllo nuovo li rimette dove servono)
      for (const nome of m.caselle.keys()) m.segna(nome, '');
      const prova = await api('configuratore/prezzi', { metodo: 'PUT', corpo: { ...valori, prova: true } });
      if (!prova.cambi.length) { m.salvato(); avviso(NIENTE); throw annulla(); }
      if (!(await confermaCambi('Salvare questi prezzi?', prova.cambi))) throw annulla();
      const fatto = await api('configuratore/prezzi', { metodo: 'PUT', corpo: valori });
      attuali = fatto.valori;
      for (const v of voci) m.caselle.get(v.nome).casella.value = v.tipo === 'euro' ? euroCasella(attuali[v.nome]) : String(attuali[v.nome]);
    },
  });
  // (tastiera con le sole cifre: senza la virgola, che qui non serve)
  for (const v of voci) if (v.tipo === 'euro') m.caselle.get(v.nome).casella.setAttribute('inputmode', 'numeric');
  metti(corpo, scheda('', m.el));
}

// ------------------------------------------------------------------ righe con il nome sul sito

/**
 * Una riga che si tocca per cambiare il nome sul sito, con l'interruttore accanto (fuori dal tasto, come gli
 * utenti): { titolo, sotto, spenta, immagine, apri, destra }.
 */
function riga({ titolo, sotto, spenta, immagine, apri, destra }) {
  return h('li', { class: `g-elenco__voce${spenta ? ' g-elenco__voce--spenta' : ''}` },
    h('div', { class: 'gc-riga' },
      h('button', { type: 'button', class: 'g-elenco__tocca', onclick: apri },
        immagine ? h('img', { class: 'g-elenco__foto', src: immagine, alt: '', loading: 'lazy' }) : null,
        // («Cambia nome» sotto il nome, non accanto: sul telefono, accanto, il nome andava a capo)
        h('span', { class: 'g-elenco__testo' }, h('span', { class: 'g-elenco__titolo' }, titolo), sotto && h('span', { class: 'g-elenco__sotto' }, sotto),
          h('span', { class: 'gc-riga__cambia' }, 'Cambia nome'))),
      destra));
}
const righe = (voci, vuotoFrase) => (voci.length ? h('ul', { class: 'g-elenco' }, voci.map(riga)) : elenco([], { vuotoFrase }));

/** La riga sotto il nome: il nome di partenza, se è cambiato, e «Spenta». */
const sottoNome = (nome, partenza, spenta, altro = '') => [nome !== partenza ? `Nome di partenza: ${partenza}` : '', altro, spenta].filter(Boolean).join(' · ');

/**
 * La finestra «Nome sul sito»: una casella, Salva e, se il nome è cambiato, «Torna al nome di partenza».
 * `salva(nome)` è async e risolve con la voce nuova; gli errori del Worker vanno sotto la casella.
 */
function finestraNome({ nome, partenza, salva, fatto }) {
  let f;
  const cambiato = nome !== partenza;
  const m = modulo([{ nome: 'nome', etichetta: 'Nome sul sito', tipo: 'testo', obbligatorio: true, largo: true, aiuto: `Nome di partenza: ${partenza}` }], { nome }, {
    tastiExtra: cambiato ? [tasto('Torna al nome di partenza', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        const n = await salva(partenza);
        m.salvato(); f.chiudi();
        avviso('Tornato al nome di partenza');
        fatto(n);
      } catch (err) { b.disabled = false; errore(err); }
    }, { tipo: 'chiaro' })] : [],
    salva: async (v) => {
      const n = await salva(v.nome);
      f.chiudi();
      fatto(n);
    },
  });
  f = finestra('Nome sul sito', h('div', {}, h('p', { class: 'gc-frase' }, 'Si vede sul sito e nelle email al cliente. A Endero arriva anche quello di partenza.'), m.el));
}

// ------------------------------------------------------------------ consegne

async function consegne(corpo, segnale) {
  let r;
  try { r = await attesa(corpo, api('configuratore/scelte', { segnale })); } catch (e) { errore(e); return; }
  const disegna = (x) => metti(corpo,
    scheda('Consegne', h('p', { class: 'gc-frase' }, 'Spenta, non si vede da nessuna parte sul sito. Almeno una resta accesa.'),
      elenco(x.consegne.map((c) => ({
        titolo: c.nome,
        sotto: [c.dettaglio, c.accesa ? '' : 'Spenta'].filter(Boolean).join(' · '),
        spenta: !c.accesa,
        destra: interruttore(c.accesa, async (si) => {
          const n = await api('configuratore/scelte', { metodo: 'PATCH', corpo: { consegna: c.id, accesa: si } });
          avviso(si ? `${c.nome}: accesa` : `${c.nome}: spenta`);
          disegna(n);
        }, c.nome),
      })))));
  disegna(r);
}

// ------------------------------------------------------------------ personalizzazioni e colli

async function scelte(corpo, segnale) {
  let r;
  try { r = await attesa(corpo, api('configuratore/scelte', { segnale })); } catch (e) { errore(e); return; }
  const disegna = (x) => metti(corpo,
    scheda('Personalizzazioni', h('p', { class: 'gc-frase' }, 'Spenta, non si vede da nessuna parte sul sito. Tocca il nome per cambiarlo.'),
      righe(x.personalizzazioni.map((p) => ({
        titolo: p.etichetta,
        sotto: sottoNome(p.etichetta, p.partenza, p.accesa ? '' : 'Spenta'),
        spenta: !p.accesa,
        apri: () => finestraNome({
          nome: p.etichetta, partenza: p.partenza, fatto: disegna,
          salva: (nome) => api('configuratore/scelte', { metodo: 'PATCH', corpo: { personalizzazione: p.nome, nome } }),
        }),
        destra: interruttore(p.accesa, async (si) => {
          const n = await api('configuratore/scelte', { metodo: 'PATCH', corpo: { personalizzazione: p.nome, accesa: si } });
          avviso(si ? `${p.etichetta}: accesa` : `${p.etichetta}: spenta`);
          disegna(n);
        }, p.etichetta),
      })))),
    scheda('Colli', h('p', { class: 'gc-frase' }, 'Spento, non si vede da nessuna parte sul sito. Almeno uno resta acceso.'),
      righe(x.colli.map((c) => ({
        titolo: c.nome,
        sotto: sottoNome(c.nome, c.partenza, c.acceso ? '' : 'Spento'),
        spenta: !c.acceso,
        apri: () => finestraNome({
          nome: c.nome, partenza: c.partenza, fatto: disegna,
          salva: (nome) => api('configuratore/scelte', { metodo: 'PATCH', corpo: { collo: c.id, nome } }),
        }),
        destra: interruttore(c.acceso, async (si) => {
          const n = await api('configuratore/scelte', { metodo: 'PATCH', corpo: { collo: c.id, acceso: si } });
          avviso(si ? `Collo ${c.nome}: acceso` : `Collo ${c.nome}: spento`);
          disegna(n);
        }, `Collo ${c.nome}`),
      })))));
  disegna(r);
}

// ------------------------------------------------------------------ tessuti

/** Per cercare senza badare a maiuscole e accenti. */
const piano = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

async function tessuti(corpo, segnale) {
  let r;
  try { r = await attesa(corpo, api('configuratore/tessuti', { segnale })); } catch (e) { errore(e); return; }
  const categorie = new Map(r.categorie.map((c) => [c.id, c.nome]));
  const colori = new Map((r.colori || []).map((c) => [c.id, c.nome]));
  const disegni = new Map((r.disegni || []).map((c) => [c.id, c.nome]));
  // il nome della cartella colori («articolo · codice», solo nel backoffice e solo dove l'archivio riservato c'è) si
  // vede accanto al nome del sito e si cerca; il codice del sito (t0503) si cerca ma si vede solo se due nomi sono
  // uguali; il nome di partenza (quello del catalogo) si vede se il nome sul sito è cambiato, e si cerca
  const tutti = r.tessuti.map((t) => ({ ...t }));
  function prepara() {
    const quanti = new Map();
    for (const t of tutti) quanti.set(t.partenza, (quanti.get(t.partenza) || 0) + 1);
    for (const t of tutti) {
      t.sotto = sottoNome(t.nome, t.partenza, '', [categorie.get(t.categoria), t.cartella, quanti.get(t.partenza) > 1 ? t.id : ''].filter(Boolean).join(' · '));
      t.cerca = piano([t.nome, t.partenza, t.id, t.cartella, categorie.get(t.categoria), colori.get(t.colore), disegni.get(t.disegno)].filter(Boolean).join(' '));
    }
  }
  prepara();
  let categoria = '', stato = '', testo = '';

  const barraCategorie = h('div');
  const barraStato = h('div');
  const tasti = h('div', { class: 'g-riga-tasti gc-tasti' });
  const conta = h('p', { class: 'gc-frase', 'aria-live': 'polite' });
  const lista = h('div');
  metti(corpo, h('div', { class: 'gc-tessuti' },
    cercatore(r.tessuti.some((t) => t.cartella) ? 'Cerca per nome o cartella colori' : 'Cerca un tessuto', (t) => { testo = piano(t); disegna(); }),
    barraCategorie, barraStato,
    scheda('', h('p', { class: 'gc-frase' }, 'Spento, non si vede da nessuna parte sul sito. Tocca il nome per cambiarlo.'),
      h('div', { class: 'gc-tessuti__testa' }, conta, tasti), lista)));

  const scelti = () => tutti.filter((t) => (!categoria || t.categoria === categoria) && (!stato || (stato === 'accesi') === t.acceso)
    && (!testo || testo.split(/\s+/).every((p) => t.cerca.includes(p))));

  async function cambia(ids, acceso) {
    await api('configuratore/tessuti', { metodo: 'PATCH', corpo: { ids, acceso } });
    const si = new Set(ids);
    for (const t of tutti) if (si.has(t.id)) t.acceso = acceso;
  }

  function disegnaFiltri() {
    const qui = tutti.filter((t) => !categoria || t.categoria === categoria);
    metti(barraCategorie, filtri([{ id: '', nome: 'Tutti', quanti: tutti.length },
      ...r.categorie.map((c) => ({ id: c.id, nome: c.nome, quanti: tutti.filter((t) => t.categoria === c.id).length })).filter((c) => c.quanti)],
    categoria, (id) => { categoria = id; disegna(); }));
    metti(barraStato, filtri([{ id: '', nome: 'Accesi e spenti' },
      { id: 'accesi', nome: 'Accesi', quanti: qui.filter((t) => t.acceso).length },
      { id: 'spenti', nome: 'Spenti', quanti: qui.filter((t) => !t.acceso).length }],
    stato, (id) => { stato = id; disegna(); }));
  }

  function disegnaTasti(voci) {
    const accesi = voci.filter((t) => t.acceso), spenti = voci.filter((t) => !t.acceso);
    conta.textContent = voci.length === 1 ? '1 tessuto' : `${voci.length} tessuti`;
    const tutto = !categoria && !stato && !testo;
    metti(tasti,
      spenti.length ? tasto(`Accendi ${tutto ? 'tutti' : 'questi'} (${spenti.length})`, () => inBlocco(spenti, true), { tipo: 'chiaro piccolo' }) : null,
      accesi.length && !tutto ? tasto(`Spegni questi (${accesi.length})`, () => inBlocco(accesi, false), { tipo: 'chiaro piccolo' }) : null);
  }

  async function inBlocco(voci, acceso) {
    const n = voci.length;
    const ok = await conferma(acceso ? `Accendere ${n === 1 ? '1 tessuto' : `${n} tessuti`}?` : `Spegnere ${n === 1 ? '1 tessuto' : `${n} tessuti`}?`, {
      si: acceso ? 'Accendi' : 'Spegni', pericolo: !acceso,
      dettaglio: acceso ? 'Si potranno di nuovo scegliere nel configuratore.' : 'Non si potranno più scegliere nel configuratore.',
    });
    if (!ok) return;
    try {
      await cambia(voci.map((t) => t.id), acceso);
      avviso(acceso ? (n === 1 ? 'Acceso' : `${n} tessuti accesi`) : (n === 1 ? 'Spento' : `${n} tessuti spenti`));
      disegna();
    } catch (e) { errore(e); }
  }

  function disegna() {
    disegnaFiltri();
    const voci = scelti();
    disegnaTasti(voci);
    const ul = righe(voci.map((t) => ({
      titolo: t.nome,
      sotto: t.sotto,
      immagine: `/camicia/tessuti/${encodeURIComponent(t.id)}.webp`,
      spenta: !t.acceso,
      apri: () => finestraNome({
        nome: t.nome, partenza: t.partenza,
        salva: (nome) => api('configuratore/tessuti', { metodo: 'PATCH', corpo: { id: t.id, nome } }),
        // (la lista resta dov'era: cambia solo il nome di questo tessuto)
        fatto: (n) => { t.nome = n.nome; prepara(); disegna(); },
      }),
      destra: interruttore(t.acceso, async (si) => {
        await cambia([t.id], si);
        avviso(si ? `${t.nome}: acceso` : `${t.nome}: spento`);
        const li = ul.children?.[voci.indexOf(t)];
        li?.classList.toggle('g-elenco__voce--spenta', !si);
        disegnaFiltri();
        disegnaTasti(voci);
      }, t.nome),
    })), 'Nessun tessuto con questa ricerca.');
    metti(lista, ul);
  }
  disegna();
}
