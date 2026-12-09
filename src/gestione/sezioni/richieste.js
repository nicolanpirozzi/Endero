// Backoffice, «Richieste» (proprietario, 2026-12-08: «vedere le richieste fatte da fornitore e come cliente per la presa
// delle misure»): quello che arriva dai moduli del sito. API in worker/gestione/richieste.mjs.
//   #/richieste        l'elenco: le più nuove in cima, per tipo, «da gestire» per prime
//   #/richieste/<id>   la scheda: tutti i dati, i tasti per rispondere, «Segna come gestita», le note
import { h, api, attesa, testa, tasto, scheda, vuoto, dati, elenco, filtri, cercatore, avviso, errore, data, metti, pillola, ErroreApi } from '../kit.js';
import { ICONE } from './icone.js';
import { tastiContatto, tastoEsporta, noteInterne, ricordo } from './pezzi-ordini.js';

const COLORE_TIPO = { 'presa-misure': 'blu', rivenditore: 'verde', contatto: 'grigio' };

export default {
  id: 'richieste',
  nome: 'Richieste',
  principale: true,
  icona: ICONE.richieste,
  async mostra(dove, { parti, segnale }) {
    if (parti[0]) return mostraRichiesta(dove, parti[0], { segnale });
    return mostraElenco(dove, { segnale });
  },
};

async function mostraElenco(dove, { segnale }) {
  const stato = ricordo.richieste;
  const barra = h('div');
  const corpo = h('div');
  const altro = h('div', { class: 'g-ancora' });
  const voci = [];
  let ultima = 0, giro = 0;
  const domanda = (extra = {}) => new URLSearchParams({ filtro: stato.filtro, ...(stato.cerca ? { cerca: stato.cerca } : {}), ...extra }).toString();
  const oggi = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  dove.append(
    testa('Richieste', { tasti: [tastoEsporta(() => `richieste/esporta?${domanda()}`, () => `richieste-endero-${oggi()}.csv`)] }),
    barra,
    cercatore('Cerca nome, email o telefono', (t) => { stato.cerca = t; da_capo(); }, stato.cerca),
    corpo, altro);
  function da_capo() { giro++; voci.length = 0; ultima = 0; carica(); }
  async function carica(ev) {
    const mio = giro;
    const t = ev?.currentTarget;
    if (t) { if (t.disabled) return; t.disabled = true; }
    try {
      const r = await attesa(corpo, api(`richieste?${domanda(ultima ? { prima: ultima } : {})}`, { segnale }));
      if (mio !== giro) return;
      const f = filtri(r.filtri, stato.filtro, (id) => { stato.filtro = id; da_capo(); });
      f.setAttribute('aria-label', 'Filtra le richieste');
      metti(barra, f);
      voci.push(...r.richieste);
      ultima = r.ultima;
      const frase = stato.cerca ? 'Nessuna richiesta trovata.' : stato.filtro === 'da_gestire' ? 'Nessuna richiesta da gestire.' : 'Nessuna richiesta qui.';
      metti(corpo, scheda('', elenco(voci.map((x) => ({
        titolo: x.nome || x.email || 'Senza nome',
        sotto: [data(x.creata), x.cosa].filter(Boolean).join(' · '),
        pillola: h('span', { class: 'go-pillole' }, pillola(x.tipoNome, COLORE_TIPO[x.tipo] || 'grigio'), x.gestita ? pillola('Gestita', 'grigio') : pillola('Da gestire', 'giallo')),
        href: `#/richieste/${x.id}`,
        spenta: x.gestita,
      })), { vuotoFrase: frase })));
      metti(altro, r.altre ? tasto('Mostra altre', carica, { tipo: 'chiaro' }) : null);
    } catch (e) { errore(e); } finally { if (t) t.disabled = false; }
  }
  await carica();
}

async function mostraRichiesta(dove, id, { segnale }) {
  let r;
  try {
    r = await attesa(dove, api(`richieste/${encodeURIComponent(id)}`, { segnale }));
  } catch (e) {
    if (e?.name === 'AbortError') return;
    if (e?.mostrato) { dove.prepend(testa('Richiesta', { indietro: 'richieste' })); return; }
    const manca = e instanceof ErroreApi && e.stato === 404;
    dove.append(testa('Richiesta', { indietro: 'richieste' }), vuoto(manca ? 'Questa richiesta non c\'è.' : 'La richiesta non si è aperta. Riprova.'));
    if (!manca) errore(e);
    return;
  }
  let x = r.richiesta;
  const zonaTesta = h('div');
  const zonaStato = h('div', { class: 'go-gestita' });
  // (un doppio tocco cambia una volta sola: mentre salva e per un attimo dopo, il tasto nuovo non risponde; altrimenti
  // il secondo tocco cadrebbe su «Rimetti da gestire» appena disegnato e la rimetterebbe com'era)
  let occupato = false, fermoFino = 0;
  const disegna = () => {
    metti(zonaTesta, testa(x.nome || 'Richiesta', { sotto: `${x.tipoNome} · ${data(x.creata)}`, indietro: 'richieste' }));
    const cambia = async (ev) => {
      if (occupato || Date.now() < fermoFino) return;
      occupato = true;
      ev.currentTarget.disabled = true;
      try {
        const y = await api(`richieste/${x.id}`, { metodo: 'PATCH', corpo: { gestita: !x.gestita } });
        x = y.richiesta;
        avviso(x.gestita ? 'Segnata come gestita' : 'Di nuovo da gestire');
      } catch (e) { errore(e); }
      occupato = false;
      fermoFino = Date.now() + 700;
      disegna();
    };
    metti(zonaStato,
      x.gestita ? pillola('Gestita', 'grigio') : pillola('Da gestire', 'giallo'),
      x.gestita ? tasto('Rimetti da gestire', cambia, { tipo: 'chiaro piccolo' }) : tasto('Segna come gestita', cambia, { tipo: 'piccolo' }));
  };
  disegna();
  dove.append(zonaTesta, h('div', { class: 'go-richiesta' },
    h('div', { class: 'go-ordine__colonna' },
      scheda('Rispondi', zonaStato, tastiContatto(x) || h('p', { class: 'go-email' }, 'Nessun contatto da usare.')),
      scheda('Dati', h('div', { class: 'go-a-capo' }, dati(x.righe)))),
    h('div', { class: 'go-ordine__colonna' },
      scheda('Note interne', noteInterne(`richieste/${x.id}/note`, r.note, { segnaposto: 'Scrivi una nota per chi segue la richiesta…' })))));
}
