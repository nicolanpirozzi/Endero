// Backoffice, «Testi e domande» (proprietario, 2026-12-08: «tanto altro», tra cui i testi delle pagine e le domande
// frequenti). Un elenco scelto di testi (titolo e descrizione per Google di ogni pagina, titoli e sottotitoli delle
// sezioni principali), solo testo, con i limiti di lunghezza; e le domande frequenti di ogni pagina che le ha.
// API: worker/gestione/sito.mjs (testi, domande); l'elenco dei testi: worker/gestione/sito-testi.mjs.
//
//   #/testi                     le pagine e le domande frequenti
//   #/testi/<pagina>            i testi di una pagina
//   #/testi/domande/<pagina>    le domande frequenti di una pagina
import { h, api, attesa, testa, tasto, scheda, elenco, modulo, finestra, conferma, avviso, errore, metti, vuoto, pillola, ErroreApi, seguiModifiche, salvato } from '../kit.js';
import { ICONE } from './icone.js';
import { NIENTE, rigaLunga, adatta } from './comune.js';

const apriPagina = (indirizzo, scritta = 'Apri la pagina ↗') => h('a', { class: 'g-tasto g-tasto--chiaro', href: indirizzo, target: '_blank', rel: 'noopener' }, scritta);
const SALVATO = 'Salvato. La pagina è già aggiornata.';

export default {
  id: 'testi',
  nome: 'Testi e domande',
  icona: ICONE.testi,
  async mostra(dove, { parti, segnale }) {
    if (parti[0] === 'domande' && parti[1]) return domande(dove, parti[1], segnale);
    if (parti[0]) return testi(dove, parti[0], segnale);
    return indice(dove, segnale);
  },
};

// ------------------------------------------------------------------ l'indice

async function indice(dove, segnale) {
  const corpo = h('div');
  dove.append(testa('Testi e domande', { sotto: 'Titoli, descrizioni per Google e domande frequenti.' }), corpo);
  try {
    const [t, d] = await attesa(corpo, Promise.all([api('sito/testi', { segnale }), api('sito/domande', { segnale })]));
    metti(corpo,
      scheda('Testi delle pagine', elenco(t.pagine.map((p) => {
        const cambiati = p.testi.filter((x) => x.valore !== x.partenza).length;
        return {
          titolo: p.nome, href: `#/testi/${p.id}`,
          sotto: `${p.testi.length} testi${cambiati ? ` · ${cambiati} cambiat${cambiati === 1 ? 'o' : 'i'}` : ''}`,
          pillola: cambiati ? pillola('Cambiati', 'blu') : null,
        };
      }))),
      scheda('Domande frequenti', elenco(d.pagine.map((p) => ({
        titolo: p.nome, href: `#/testi/domande/${p.id}`,
        sotto: `${p.voci.length} ${p.voci.length === 1 ? 'domanda' : 'domande'}`,
        pillola: p.cambiate ? pillola('Cambiate', 'blu') : null,
      })))));
  } catch (e) { errore(e); }
}

// ------------------------------------------------------------------ i testi di una pagina

async function testi(dove, id, segnale) {
  const corpo = h('div');
  dove.append(corpo);
  let pagina;
  try {
    const t = await attesa(corpo, api('sito/testi', { segnale }));
    pagina = t.pagine.find((p) => p.id === id);
  } catch (e) { errore(e); return; }
  if (!pagina) { metti(corpo, testa('Testi', { indietro: 'testi' }), vuoto('Questa pagina non c\'è.')); return; }
  const campi = new Map();
  const righe = pagina.testi.map((t) => {
    const cid = `t-${t.id.replace(/[^a-z0-9]+/gi, '-')}`;
    // (i titoli in una casella che va a capo e cresce: sul telefono si rileggono interi)
    const casella = t.area
      ? h('textarea', { id: cid, rows: 3, maxlength: t.max + 40, spellcheck: 'true' }, t.valore)
      : rigaLunga(h('textarea', { id: cid, maxlength: t.max + 40, autocomplete: 'off', spellcheck: 'true' }, t.valore));
    const conta = h('span', { class: 'g-testi-conta', 'aria-live': 'polite' });
    const err = h('p', { class: 'g-campo__errore', id: `${cid}-errore`, hidden: true });
    const torna = h('button', { type: 'button', class: 'g-link g-testi-torna' }, 'Torna al testo di partenza');
    casella.setAttribute('aria-describedby', `${cid}-errore ${cid}-dove`);
    const misura = () => {
      const n = casella.value.trim().length;
      conta.textContent = `${n}/${t.max}`;
      conta.classList.toggle('g-testi-conta--fuori', n > t.max || (n > 0 && n < t.min));
      torna.hidden = casella.value.trim() === t.partenza;
    };
    const segna = (frase) => {
      err.textContent = frase; err.hidden = !frase;
      if (frase) casella.setAttribute('aria-invalid', 'true'); else casella.removeAttribute('aria-invalid');
    };
    casella.addEventListener('input', () => { segna(''); misura(); });
    // (cambiato da qui conta come scritto a mano: lasciando la schermata senza salvare, si chiede)
    torna.addEventListener('click', () => { casella.value = t.partenza; casella.dispatchEvent(new Event('input', { bubbles: true })); adatta(casella); casella.focus(); });
    campi.set(t.id, { t, casella, segna, misura, salvato: t.valore });
    misura();
    return h('div', { class: 'g-campo g-campo--largo g-testi-campo' },
      h('div', { class: 'g-testi-riga' }, h('label', { for: cid, class: 'g-campo__etichetta' }, t.etichetta), conta),
      casella,
      h('p', { class: 'g-campo__aiuto', id: `${cid}-dove` }, t.dove),
      err, torna);
  });
  const salva = h('button', { type: 'submit', class: 'g-tasto' }, 'Salva');
  const form = seguiModifiche(h('form', { class: 'g-modulo', novalidate: true }, h('div', { class: 'g-modulo__campi' }, righe), h('div', { class: 'g-modulo__tasti' }, salva)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (salva.disabled) return;
    const valori = {};
    let primo = null;
    for (const [tid, x] of campi) {
      const v = x.casella.value.trim();
      if (v === x.salvato) continue;
      // i controlli di lunghezza qui, prima di chiamare il Worker (che li rifà)
      const frase = !v ? 'Da riempire.' : v.length < x.t.min ? `Almeno ${x.t.min} caratteri.` : v.length > x.t.max ? `Al più ${x.t.max} caratteri.` : /[<>]/.test(v) ? 'Solo testo: senza < e >.' : '';
      if (frase) { x.segna(frase); primo ||= x.casella; continue; }
      valori[tid] = v;
    }
    if (primo) { primo.focus(); return; }
    if (!Object.keys(valori).length) { salvato(form); avviso(NIENTE); return; }
    salva.disabled = true; salva.textContent = 'Salvo…';
    try {
      await api('sito/testi', { metodo: 'PUT', corpo: { valori } });
      for (const [tid, v] of Object.entries(valori)) { const x = campi.get(tid); x.salvato = v; x.casella.value = v; x.misura(); adatta(x.casella); }
      salvato(form);
      avviso(SALVATO);
    } catch (err) {
      const x = err instanceof ErroreApi && campi.get(err.campo);
      if (x) { x.segna(err.frase); x.casella.focus(); } else errore(err);
    } finally { salva.disabled = false; salva.textContent = 'Salva'; }
  });
  metti(corpo, testa(pagina.nome, { indietro: 'testi', sotto: 'Solo testo. Cambia sulla pagina appena salvi.', tasti: [apriPagina(pagina.indirizzo)] }), scheda('', form));
}

// ------------------------------------------------------------------ le domande frequenti di una pagina

async function domande(dove, id, segnale) {
  const corpo = h('div');
  dove.append(corpo);
  let pagina;
  // il prezzo di partenza con cui il Worker ha scritto le risposte: torna con ogni salvataggio, così una cifra rimasta
  // vecchia (prezzo cambiato mentre questa pagina era aperta) si riconosce ancora come prezzo
  let prezzo;
  try {
    const d = await attesa(corpo, api('sito/domande', { segnale }));
    pagina = d.pagine.find((p) => p.id === id);
    prezzo = d.prezzo;
  } catch (e) { errore(e); return; }
  if (!pagina) { metti(corpo, testa('Domande frequenti', { indietro: 'testi' }), vuoto('Questa pagina non ha domande frequenti.')); return; }
  // vero se la risposta (come la mostra il Worker) ha il prezzo che segue quello della camicia: «A partire da <prezzo> €»,
  // la stessa regola di conSegnaposto (worker/gestione/applica-configuratore.mjs)
  const segue = (t) => {
    if (!Number.isInteger(prezzo) || prezzo <= 0) return false;
    const cifre = [String(prezzo), prezzo.toLocaleString('it-IT', { useGrouping: 'always' })].map((x) => x.replace('.', '\\.'));
    return new RegExp(`a partire da\\s+(${cifre.join('|')})(?=\\s*(€|euro\\b))`, 'i').test(String(t || ''));
  };
  let voci = pagina.voci;
  let cambiate = pagina.cambiate;
  let occupato = false;
  const lista = h('div');

  // salva tutto l'elenco (ogni azione salva subito); `prova` è l'elenco nuovo
  async function manda(nuove, frase) {
    if (occupato) return false;
    occupato = true;
    lista.setAttribute('aria-busy', 'true');
    try {
      const r = await api(`sito/domande/${id}`, { metodo: 'PUT', corpo: { voci: nuove, prezzo } });
      voci = r.voci; cambiate = r.cambiate ?? cambiate; prezzo = r.prezzo ?? prezzo;
      disegna();
      avviso(r.cambiati ? frase : NIENTE);
      return true;
    } finally { occupato = false; lista.removeAttribute('aria-busy'); }
  }
  const sposta = async (i, verso) => {
    const j = i + verso;
    if (j < 0 || j >= voci.length) return;
    const nuove = voci.slice();
    [nuove[i], nuove[j]] = [nuove[j], nuove[i]];
    try { await manda(nuove, 'Spostata. La pagina è già aggiornata.'); } catch (e) { errore(e); }
    lista.querySelectorAll('.g-domande__voce')[j]?.querySelector(verso < 0 ? '[data-su]' : '[data-giu]')?.focus();
  };
  const togli = async (i) => {
    if (voci.length === 1) { avviso('Lascia almeno una domanda.', 'errore'); return; }
    if (!(await conferma('Togliere questa domanda?', { si: 'Togli', dettaglio: voci[i].domanda }))) return;
    try { await manda(voci.filter((_, k) => k !== i), 'Tolta. La pagina è già aggiornata.'); } catch (e) { errore(e); }
  };
  const apri = (i) => {
    const v = i === null ? {} : voci[i];
    const m = modulo([
      { nome: 'domanda', etichetta: 'Domanda', tipo: 'area', righe: 1, obbligatorio: true, max: 200, largo: true },
      { nome: 'risposta', etichetta: 'Risposta', tipo: 'area', obbligatorio: true, max: 1000, righe: 6,
        aiuto: prezzo && id !== 'rivenditori' ? `Scrivi «A partire da ${prezzo} €» e il prezzo seguirà quello della camicia.` : null },
    ], v, {
      scritta: i === null ? 'Aggiungi' : 'Salva', dopo: SALVATO,
      async salva(x) {
        const voce = { domanda: x.domanda, risposta: x.risposta, ...(v.link ? { link: v.link } : {}) };
        const nuove = i === null ? [...voci, voce] : voci.map((w, k) => (k === i ? voce : w));
        const posto = i === null ? nuove.length - 1 : i;
        // riscritta senza «A partire da <prezzo> €», la cifra non seguirebbe più il prezzo della camicia (revisione del
        // codice, 2026-12-09): si chiede, senza bloccare (una risposta può nominare altre cifre)
        if (i !== null && segue(v.risposta) && !segue(x.risposta)
          && !(await conferma('Il prezzo non seguirà più quello della camicia.', { si: 'Salva lo stesso', no: 'Torna a scrivere', pericolo: false, dettaglio: `Per farlo seguire scrivi «A partire da ${prezzo} €».` }))) {
          throw new ErroreApi(`Per far seguire il prezzo scrivi «A partire da ${prezzo} €».`, 0, 'risposta');
        }
        try {
          if (occupato) throw new ErroreApi('Un attimo: sto ancora salvando.', 0);
          occupato = true;
          const r = await api(`sito/domande/${id}`, { metodo: 'PUT', corpo: { voci: nuove, prezzo } });
          voci = r.voci; cambiate = r.cambiate ?? cambiate; prezzo = r.prezzo ?? prezzo;
        } catch (err) {
          // l'errore della voce `posto` va sotto la sua casella
          const m2 = err instanceof ErroreApi && /^(domanda|risposta)-(\d+)$/.exec(err.campo);
          if (m2 && Number(m2[2]) === posto) throw new ErroreApi(err.frase, err.stato, m2[1]);
          throw err;
        } finally { occupato = false; }
        f.chiudi(); disegna();
      },
    });
    rigaLunga(m.caselle.get('domanda').casella);
    const f = finestra(i === null ? 'Nuova domanda' : 'Cambia la domanda', h('div', {},
      m.el, v.link ? h('p', { class: 'g-campo__aiuto' }, `Sotto la risposta resta il link «${v.link.testo}».`) : null), { larga: true });
    m.caselle.get('domanda').casella.focus();
  };
  const partenza = async () => {
    if (!(await conferma('Tornare alle domande di partenza?', { si: 'Torna', dettaglio: 'Quelle cambiate qui si perdono.' }))) return;
    try {
      const r = await api(`sito/domande/${id}`, { metodo: 'DELETE' });
      voci = r.voci; cambiate = false; prezzo = r.prezzo ?? prezzo; disegna(); avviso(SALVATO);
    } catch (e) { errore(e); }
  };
  function disegna() {
    metti(lista, h('ol', { class: 'g-domande' }, voci.map((v, i) => h('li', { class: 'g-domande__voce' },
      h('div', { class: 'g-domande__testo' },
        h('p', { class: 'g-domande__domanda' }, v.domanda),
        h('p', { class: 'g-domande__risposta' }, v.risposta)),
      h('div', { class: 'g-domande__tasti' },
        h('button', { type: 'button', class: 'g-domande__freccia', 'aria-label': `Sposta su: ${v.domanda}`, dataset: { su: '' }, disabled: i === 0, onclick: () => sposta(i, -1) }, '↑'),
        h('button', { type: 'button', class: 'g-domande__freccia', 'aria-label': `Sposta giù: ${v.domanda}`, dataset: { giu: '' }, disabled: i === voci.length - 1, onclick: () => sposta(i, 1) }, '↓'),
        tasto('Cambia', () => apri(i), { tipo: 'chiaro piccolo' }),
        tasto('Togli', () => togli(i), { tipo: 'chiaro piccolo' }))))),
    cambiate ? h('p', { class: 'g-domande__partenza' }, h('button', { type: 'button', class: 'g-link', onclick: partenza }, 'Torna alle domande di partenza')) : null);
  }
  disegna();
  metti(corpo,
    testa(`Domande · ${pagina.nome}`, { indietro: 'testi', sotto: 'Ogni modifica va subito sulla pagina.', tasti: [tasto('Aggiungi', () => apri(null)), apriPagina(pagina.indirizzo)] }),
    scheda('', lista));
}
