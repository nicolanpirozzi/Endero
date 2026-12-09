// Backoffice, «Azienda e orari» (proprietario, 2026-12-08): i dati della società e i contatti (piè di pagina, Dove
// siamo, pagine legali, dati per Google), gli orari della sede e le chiusure (Dove siamo e Google). API:
// worker/gestione/sito.mjs; come arrivano alle pagine: worker/gestione/applica-sito.mjs.
import { h, api, attesa, testa, tasto, scheda, modulo, finestra, conferma, avviso, errore, metti, ErroreApi, seguiModifiche, salvato } from '../kit.js';
import { GIORNI, NOMI_GIORNI, scriviOrari, scriviChiusura } from '../../parti/orari.mjs';
import { ICONE } from './icone.js';
import { NIENTE } from './comune.js';

const FRASI_CHIUSURA = { giorno: 'Chiusi il {giorno}', periodo: 'Chiusi dal {dal} al {al}', fino: 'Chiusi fino al {al}', oggi: 'Oggi siamo chiusi' };
const lasciaStare = () => Object.assign(new Error(''), { name: 'AbortError' });   // (annullato: modulo() non dice niente)
const grande = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Una finestra con il prima e il dopo: risolve vero con «Salva». */
function confermaCambi(titolo, cambi) {
  return new Promise((fatto) => {
    let si = false;
    const f = finestra(titolo, h('div', { class: 'g-sito-cambi' },
      h('ul', { class: 'g-sito-cambi__elenco' }, cambi.map((c) => h('li', { class: 'g-sito-cambi__voce' },
        h('span', { class: 'g-sito-cambi__nome' }, c.nome),
        h('span', { class: 'g-sito-cambi__prima' }, c.prima || '—'),
        h('span', { class: 'g-sito-cambi__freccia', 'aria-label': 'diventa' }, '→'),
        h('span', { class: 'g-sito-cambi__dopo' }, c.dopo || '—')))),
      h('p', { class: 'g-campo__aiuto' }, 'Cambia subito su tutte le pagine del sito.'),
      h('div', { class: 'g-dialogo__tasti' },
        tasto('Annulla', () => f.chiudi(), { tipo: 'chiaro' }),
        tasto('Salva', () => { si = true; f.chiudi(); }))), { quandoChiude: () => fatto(si) });
  });
}

export default {
  id: 'sito',
  nome: 'Azienda e orari',
  icona: ICONE.sito,
  async mostra(dove, { segnale }) {
    const corpo = h('div');
    dove.append(testa('Azienda e orari', {
      sotto: 'Piè di pagina, Dove siamo, pagine legali e Google.',
      tasti: [h('a', { class: 'g-tasto g-tasto--chiaro', href: '/dove-siamo/', target: '_blank', rel: 'noopener' }, 'Apri Dove siamo ↗')],
    }), corpo);
    let d;
    try { d = await attesa(corpo, api('sito', { segnale })); } catch (e) { errore(e); return; }
    const zonaAzienda = h('div'), zonaOrari = h('div'), zonaChiusure = h('div');
    metti(corpo, scheda('Azienda e contatti', zonaAzienda), scheda('Orari della sede', zonaOrari), scheda('Chiusure', zonaChiusure));
    azienda(zonaAzienda, d.azienda);
    orari(zonaOrari, d.orari.settimana);
    chiusure(zonaChiusure, d.chiusure, d.oggi);
  },
};

// ------------------------------------------------------------------ azienda

function azienda(dove, valori) {
  const m = modulo([
    { nome: 'ragione_sociale', etichetta: 'Ragione sociale', tipo: 'testo', obbligatorio: true, max: 120, largo: true },
    { nome: 'partita_iva', etichetta: 'Partita IVA', tipo: 'numero', obbligatorio: true, max: 13 },
    { nome: 'email', etichetta: 'Email pubblica', tipo: 'email', obbligatorio: true, max: 120 },
    { nome: 'via', etichetta: 'Indirizzo della sede', tipo: 'testo', obbligatorio: true, max: 80, segnaposto: 'Via e numero', largo: true },
    { nome: 'cap', etichetta: 'CAP', tipo: 'numero', obbligatorio: true, max: 5 },
    { nome: 'citta', etichetta: 'Città', tipo: 'testo', obbligatorio: true, max: 60 },
    { nome: 'provincia', etichetta: 'Provincia', tipo: 'testo', obbligatorio: true, max: 2, segnaposto: 'NA' },
    { nome: 'whatsapp', etichetta: 'WhatsApp', tipo: 'testo', obbligatorio: true, max: 20, segnaposto: '333 854 8712' },
    { nome: 'instagram', etichetta: 'Instagram', tipo: 'testo', max: 60, segnaposto: 'nome del profilo', aiuto: 'Vuoto: Instagram non compare.' },
  ], valori, {
    dopo: 'Salvato. Le pagine sono già aggiornate.',
    async salva() {
      // (i numeri come testo: la partita IVA comincia anche con 0)
      const v = Object.fromEntries([...m.caselle].map(([k, { casella }]) => [k, casella.value.trim()]));
      const { cambi } = await api('sito/azienda', { metodo: 'PUT', corpo: { ...v, prova: true } });
      if (!cambi.length) { m.salvato(); avviso(NIENTE); throw lasciaStare(); }
      if (!(await confermaCambi('Controlla prima di salvare', cambi))) throw lasciaStare();
      const r = await api('sito/azienda', { metodo: 'PUT', corpo: v });
      // i valori come li ha scritti il sito (P.IVA senza spazi, provincia in maiuscolo…)
      for (const [k, { casella }] of m.caselle) if (r.azienda && k in r.azienda) casella.value = r.azienda[k];
    },
  });
  m.caselle.get('provincia').casella.setAttribute('autocapitalize', 'characters');
  m.caselle.get('whatsapp').casella.setAttribute('inputmode', 'tel');
  metti(dove, m.el);
}

// ------------------------------------------------------------------ orari

function orari(dove, iniziale) {
  const settimana = structuredClone(iniziale);
  const righe = new Map();
  const anteprima = h('p', { class: 'g-orari-anteprima' });
  const sbaglio = (g, frase) => {
    const r = righe.get(g);
    r.errore.textContent = frase; r.errore.hidden = !frase;
    r.el.classList.toggle('g-orari-giorno--sbagliato', !!frase);
  };
  const leggi = () => Object.fromEntries(GIORNI.map((g) => [g, righe.get(g).leggi()]));
  const aggiorna = () => {
    const s = leggi();
    const fatte = GIORNI.every((g) => s[g].every((f) => f.apre && f.chiude));
    anteprima.textContent = fatte && GIORNI.some((g) => s[g].length) ? `Sul sito: ${scriviOrari(s)}` : 'Sul sito: —';
  };
  // l'ultimo giorno aperto prima di `g` (per riempire un giorno appena aperto)
  const comePrima = (g) => {
    for (let i = GIORNI.indexOf(g) - 1; i >= 0; i--) { const f = righe.get(GIORNI[i]).leggi(); if (f.length) return f; }
    return [{ apre: '09:00', chiude: '18:00' }];
  };
  for (const g of GIORNI) {
    const fasce = settimana[g] || [];
    const ora = (v, etichetta) => h('input', { type: 'time', value: v || '', step: 300, class: 'g-orari-ora', 'aria-label': etichetta });
    const a1 = ora(fasce[0]?.apre, `${NOMI_GIORNI[g]}: apre`), c1 = ora(fasce[0]?.chiude, `${NOMI_GIORNI[g]}: chiude`);
    const a2 = ora(fasce[1]?.apre, `${NOMI_GIORNI[g]}: riapre dopo la pausa`), c2 = ora(fasce[1]?.chiude, `${NOMI_GIORNI[g]}: chiude la sera`);
    const aperto = h('input', { type: 'checkbox', role: 'switch', class: 'g-interruttore', checked: fasce.length > 0, 'aria-label': `${grande(NOMI_GIORNI[g])}: aperto` });
    const stato = h('span', { class: 'g-orari-stato' });
    const pausaSi = h('button', { type: 'button', class: 'g-link g-orari-pausa' }, '+ Pausa');
    const pausaNo = h('button', { type: 'button', class: 'g-link g-orari-pausa' }, 'Togli la pausa');
    const prima = h('div', { class: 'g-orari-fascia' }, a1, h('span', { 'aria-hidden': 'true' }, '–'), c1, pausaSi);
    const seconda = h('div', { class: 'g-orari-fascia' }, a2, h('span', { 'aria-hidden': 'true' }, '–'), c2, pausaNo);
    const ore = h('div', { class: 'g-orari-ore' }, prima, seconda);
    const err = h('p', { class: 'g-campo__errore', hidden: true, role: 'alert' });
    const el = h('div', { class: 'g-orari-giorno', dataset: { giorno: g } },
      h('div', { class: 'g-orari-testa' }, h('span', { class: 'g-orari-nome' }, grande(NOMI_GIORNI[g])), aperto), ore, stato, err);
    let pausa = fasce.length > 1;
    const mostra = () => {
      ore.hidden = !aperto.checked;
      stato.textContent = 'Chiuso';
      stato.hidden = aperto.checked;
      seconda.hidden = !pausa;
      pausaSi.hidden = pausa;
    };
    aperto.addEventListener('change', () => {
      if (aperto.checked && !a1.value) {
        const f = comePrima(g);
        a1.value = f[0].apre; c1.value = f[0].chiude;
        pausa = f.length > 1;
        if (pausa) { a2.value = f[1].apre; c2.value = f[1].chiude; }
      }
      sbaglio(g, ''); mostra(); aggiorna();
    });
    pausaSi.addEventListener('click', () => {
      pausa = true;
      // 9:00–18:00 diventa 9:00–13:00 e 15:00–18:00 (si cambia a mano)
      if (!a2.value) {
        const sera = c1.value && c1.value > '15:00' ? c1.value : '19:00';
        if (!c1.value || c1.value > '13:00') c1.value = '13:00';
        a2.value = '15:00'; c2.value = sera;
      }
      // (cambiato da qui conta come scritto a mano: lasciando la schermata senza salvare, si chiede)
      mostra(); a2.dispatchEvent(new Event('input', { bubbles: true })); a2.focus();
    });
    // senza pausa si chiude all'ora della sera
    pausaNo.addEventListener('click', () => { pausa = false; if (c2.value) c1.value = c2.value; a2.value = c2.value = ''; mostra(); c1.dispatchEvent(new Event('input', { bubbles: true })); pausaSi.focus(); });
    for (const i of [a1, c1, a2, c2]) i.addEventListener('input', () => { sbaglio(g, ''); aggiorna(); });
    const leggiGiorno = () => (!aperto.checked ? [] : [{ apre: a1.value, chiude: c1.value }, ...(pausa ? [{ apre: a2.value, chiude: c2.value }] : [])]);
    righe.set(g, { el, errore: err, leggi: leggiGiorno, primo: () => (aperto.checked ? a1 : aperto) });
    mostra();
  }
  const salva = h('button', { type: 'submit', class: 'g-tasto' }, 'Salva gli orari');
  const form = h('form', { class: 'g-modulo', novalidate: true },
    h('div', { class: 'g-orari' }, [...righe.values()].map((r) => r.el)),
    anteprima,
    h('div', { class: 'g-modulo__tasti' }, salva));
  seguiModifiche(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (salva.disabled) return;
    const s = leggi();
    for (const g of GIORNI) {
      if (s[g].some((f) => !f.apre || !f.chiude)) { sbaglio(g, 'Scrivi l\'ora di apertura e di chiusura.'); righe.get(g).primo().focus(); return; }
    }
    salva.disabled = true; salva.textContent = 'Salvo…';
    try {
      const r = await api('sito/orari', { metodo: 'PUT', corpo: { settimana: s } });
      salvato(form);
      avviso(r.cambiati ? 'Salvato. Le pagine sono già aggiornate.' : NIENTE);
    } catch (err) {
      if (err instanceof ErroreApi && righe.has(err.campo)) { sbaglio(err.campo, err.frase); righe.get(err.campo).primo().focus(); } else errore(err);
    } finally { salva.disabled = false; salva.textContent = 'Salva gli orari'; }
  });
  aggiorna();
  metti(dove, form);
}

// ------------------------------------------------------------------ chiusure

function chiusure(dove, iniziali, oggi) {
  let elenco = iniziali;
  const disegna = () => {
    metti(dove,
      elenco.length ? h('ul', { class: 'g-chiusure' }, elenco.map((c) => h('li', { class: 'g-chiusure__voce' },
        h('span', { class: 'g-chiusure__testo' },
          h('strong', {}, scriviChiusura(c, oggi, FRASI_CHIUSURA)),
          c.frase ? h('span', { class: 'g-chiusure__frase' }, c.frase) : null),
        h('span', { class: 'g-riga-tasti' },
          tasto('Cambia', () => apri(c), { tipo: 'chiaro piccolo' }),
          tasto('Togli', () => togli(c), { tipo: 'chiaro piccolo' })))))
        : h('p', { class: 'g-chiusure__nessuna' }, 'Nessuna chiusura in programma.'),
      h('div', { class: 'g-chiusure__aggiungi' }, tasto('Aggiungi una chiusura', () => apri(null), { tipo: elenco.length ? 'chiaro' : '' })),
      h('p', { class: 'g-campo__aiuto' }, 'Compare in Dove siamo e su Google. Passato l\'ultimo giorno, sparisce da sola.'));
  };
  const apri = (c) => {
    const m = modulo([
      { nome: 'dal', etichetta: 'Primo giorno', tipo: 'data', obbligatorio: true },
      { nome: 'al', etichetta: 'Ultimo giorno', tipo: 'data', aiuto: 'Vuoto: un giorno solo.' },
      { nome: 'frase', etichetta: 'Perché (facoltativo)', tipo: 'testo', max: 80, segnaposto: 'Ferie estive', largo: true },
    ], c ? { dal: c.dal, al: c.al === c.dal ? '' : c.al, frase: c.frase } : {}, {
      scritta: c ? 'Salva' : 'Aggiungi', dopo: 'Salvato. Le pagine sono già aggiornate.',
      async salva(v) {
        const r = await api(c ? `sito/chiusure/${c.id}` : 'sito/chiusure', { metodo: c ? 'PUT' : 'POST', corpo: v });
        elenco = r.chiusure; f.chiudi(); disegna();
      },
    });
    for (const k of ['dal', 'al']) m.caselle.get(k).casella.min = oggi;
    const f = finestra(c ? 'Cambia la chiusura' : 'Nuova chiusura', m.el);
  };
  const togli = async (c) => {
    if (!(await conferma('Togliere questa chiusura?', { si: 'Togli', dettaglio: scriviChiusura(c, oggi, FRASI_CHIUSURA) }))) return;
    try {
      const r = await api(`sito/chiusure/${c.id}`, { metodo: 'DELETE' });
      elenco = r.chiusure; disegna(); avviso('Tolta');
    } catch (e) { errore(e); }
  };
  disegna();
}
