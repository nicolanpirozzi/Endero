// Backoffice, «Richieste» (proprietario, 2026-12-08: «vedere le richieste fatte da fornitore e come cliente per la presa
// delle misure»): quello che arriva dai moduli del sito. API in worker/gestione/richieste.mjs.
//   #/richieste        l'elenco: le più nuove in cima, per tipo, «da gestire» per prime
//   #/richieste/<id>   la scheda: tutti i dati, i tasti per rispondere, «Segna come gestita», le note
//                      («Modifica» sui dati e «Cancella la richiesta» in fondo: proprietario, 2026-12-09)
import { h, api, attesa, testa, tasto, scheda, vuoto, dati, elenco, filtri, cercatore, avviso, errore, data, metti, pillola, ErroreApi, conferma, salvato, vai } from '../kit.js';
import { ICONE } from './icone.js';
import { tastiContatto, tastoEsporta, noteInterne, ricordo, titoloConModifica, finestraModifica, tastoCancella } from './pezzi-ordini.js';

/**
 * Le caselle del Worker con, fra le scelte, anche i valori già salvati che non ci sono più (un rivenditore di prima del
 * 28 novembre con «Marchio», diventato «Brand»): restano scelti, e salvando non spariscono da sé (il Worker li tiene
 * buoni finché non si cambiano).
 */
function conValoriDiPrima(campi, valori) {
  return campi.map((c) => {
    if (c.tipo === 'scelta') {
      const adesso = String(valori[c.nome] ?? '');
      return adesso && !c.opzioni.includes(adesso) ? { ...c, opzioni: [...c.opzioni, adesso] } : c;
    }
    if (c.tipo === 'scelte') {
      const vecchi = (Array.isArray(valori[c.nome]) ? valori[c.nome] : []).filter((v) => typeof v === 'string' && !c.opzioni.includes(v));
      return vecchi.length ? { ...c, opzioni: [...c.opzioni, ...vecchi] } : c;
    }
    return c;
  });
}

/**
 * Le caselle del Worker (testo, telefono, email, data, area, scelta, scelte) per modulo(): «scelte» (cosa interessa al
 * rivenditore) diventa un titolo e un interruttore per opzione, `<nome>__<i>`; i valori tornano una lista.
 */
function caselleDi(campi) {
  const caselle = [];
  for (const c of campi) {
    const base = { nome: c.nome, etichetta: c.etichetta, max: c.max, obbligatorio: !!c.obbligatorio };
    if (c.tipo === 'scelte') {
      caselle.push({ tipo: 'sezione', etichetta: c.etichetta });
      c.opzioni.forEach((o, i) => caselle.push({ nome: `${c.nome}__${i}`, etichetta: o, tipo: 'interruttore', largo: true }));
    } else if (c.tipo === 'scelta') {
      caselle.push({ ...base, tipo: 'scelta', largo: true, opzioni: c.opzioni.map((o) => ({ valore: o, nome: o || '—' })) });
    }
    else if (c.tipo === 'telefono') caselle.push({ ...base, tipo: 'testo', inputmode: 'tel' });
    else if (c.tipo === 'area') caselle.push({ ...base, tipo: 'area', largo: true });
    else caselle.push({ ...base, tipo: c.tipo === 'email' || c.tipo === 'data' ? c.tipo : 'testo' });
  }
  return caselle;
}
const valoriPerCaselle = (campi, valori) => {
  const v = { ...valori };
  for (const c of campi) if (c.tipo === 'scelte') c.opzioni.forEach((o, i) => { v[`${c.nome}__${i}`] = (valori[c.nome] || []).includes(o); });
  return v;
};
const valoriDalModulo = (campi, v) => {
  const fuori = {};
  for (const c of campi) fuori[c.nome] = c.tipo === 'scelte' ? c.opzioni.filter((o, i) => v[`${c.nome}__${i}`]) : v[c.nome] ?? '';
  return fuori;
};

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
  // i tasti per rispondere e i dati: si ridisegnano dopo «Modifica»
  const zonaContatti = h('div');
  const zonaDati = h('section', { class: 'g-scheda' });
  const disegnaDati = () => {
    metti(zonaContatti, tastiContatto(x) || h('p', { class: 'go-email' }, 'Nessun contatto da usare.'));
    metti(zonaDati, titoloConModifica('Dati', x.modifica ? modifica : null), h('div', { class: 'go-a-capo' }, dati(x.righe)));
  };
  /**
   * La richiesta di nuovo dal Worker, al suo posto: un'altra scheda l'ha appena cambiata (verifica del 2026-12-09). Ciò
   * che si sta scrivendo nelle note resta.
   */
  async function ricarica() {
    try {
      const y = await api(`richieste/${encodeURIComponent(x.id)}`);
      x = y.richiesta;
      disegna();
      disegnaDati();
      elencoNote.aggiorna(y.note || []);
    } catch (e) {
      if (!(e instanceof ErroreApi && e.stato === 404)) { errore(e); return; }
      avviso('La richiesta era già stata cancellata.');
      salvato(dove);
      vai('richieste');
    }
  }
  function modifica() {
    const { valori } = x.modifica;
    const campi = conValoriDiPrima(x.modifica.campi, valori);
    const scelte = campi.filter((c) => c.tipo === 'scelte').map((c) => c.nome);
    // con i dati corretti va com'erano quando si è aperta la finestra: se un'altra scheda li ha cambiati nel frattempo,
    // il Worker non salva (409) e la scheda si ricarica
    finestraModifica('Dati della richiesta', caselleDi(campi), valoriPerCaselle(campi, valori), async (v) => {
      const y = await api(`richieste/${encodeURIComponent(x.id)}/dati`, { metodo: 'PATCH', corpo: { ...valoriDalModulo(campi, v), prima: valori } });
      if (y.cambiato === false) return '';
      x = y.richiesta;
      disegna();
      disegnaDati();
      return 'Salvato';
    }, { nomeDi: (k) => (scelte.includes(k) ? `${k}__0` : k), dopoConflitto: ricarica });
  }
  async function cancella() {
    if (!(await conferma(x.nome ? `Cancellare la richiesta di ${x.nome}?` : 'Cancellare questa richiesta?',
      { si: 'Cancella', dettaglio: 'Sparisce dalle Richieste, con le sue note. Non si può annullare.' }))) return;
    try {
      await api(`richieste/${encodeURIComponent(x.id)}`, { metodo: 'DELETE' });
      avviso('Richiesta cancellata');
    } catch (e) {
      if (!(e instanceof ErroreApi && e.stato === 404)) { errore(e); return; }
      avviso('La richiesta era già stata cancellata.');
    }
    // una nota scritta a metà non serve più: niente «Uscire senza salvare?»
    salvato(dove);
    vai('richieste');
  }
  const elencoNote = noteInterne(`richieste/${x.id}/note`, r.note, { segnaposto: 'Scrivi una nota per chi segue la richiesta…' });
  disegna();
  disegnaDati();
  dove.append(zonaTesta, h('div', { class: 'go-richiesta' },
    h('div', { class: 'go-ordine__colonna' },
      scheda('Rispondi', zonaStato, zonaContatti),
      zonaDati),
    h('div', { class: 'go-ordine__colonna' },
      scheda('Note interne', elencoNote))),
  tastoCancella('Cancella la richiesta', cancella));
}
