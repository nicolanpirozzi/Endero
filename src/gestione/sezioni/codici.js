// Backoffice, «Codici sconto» (proprietario, 2026-12-08: percentuale, importo fisso, spedizione gratuita; si sommano agli
// altri sconti; limiti: scadenza, numero di usi, spesa minima, un uso per cliente). API: worker/gestione/codici.mjs,
// sulla tabella e le regole del sito (db/codici.sql, worker/codici.mjs).
import { h, api, attesa, testa, tasto, scheda, elenco, filtri, modulo, finestra, conferma, avviso, errore, metti, pillola, dati, euro, data, ErroreApi, lasciare } from '../kit.js';
import { ICONE } from './icone.js';

const FORMA = /^[A-Z0-9][A-Z0-9-]{2,23}$/;      // come FORMA_CODICE in src/configuratore/ordine.mjs
const LETTERE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // senza 0/O e 1/I: si legge e si detta senza sbagli
const STATI = { attivo: ['Attivo', 'verde'], spento: ['Spento', 'grigio'], scaduto: ['Scaduto', 'giallo'], esaurito: ['Esaurito', 'giallo'] };
const TIPI = [{ valore: 'percento', nome: 'Percentuale (%)' }, { valore: 'importo', nome: 'Importo fisso (€)' }, { valore: 'spedizione', nome: 'Spedizione gratuita' }];

/** Un codice a caso, facile da dettare: 8 tra lettere e cifre. */
export function codiceACaso(n = 8) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => LETTERE[x % LETTERE.length]).join('');
}
const pulisci = (s) => String(s || '').normalize('NFKC').toUpperCase().replace(/\s+/g, '');

/** Lo sconto in parole: «−10%», «−15 €», «Spedizione gratuita». */
const sconto = (k) => (k.tipo === 'percento' ? `−${k.valore}%` : k.tipo === 'importo' ? `−${euro(k.valore)}` : 'Spedizione gratuita');
const usato = (k) => k.usi.pagati + k.usi.prova + k.usi.prenotati > 0;
function quanti(k) {
  const n = k.usi.contano;
  return k.usi_massimi ? `${n} su ${k.usi_massimi}` : `${n} ${n === 1 ? 'uso' : 'usi'}`;
}
function limiti(k) {
  return [
    k.scadenza ? `fino al ${data(k.scadenza, { ora: false })}` : '',
    k.spesa_minima ? `da ${euro(k.spesa_minima)} di spesa` : '',
    k.uno_per_cliente ? 'uno per cliente' : '',
  ].filter(Boolean);
}

export default {
  id: 'codici',
  nome: 'Codici sconto',
  icona: ICONE.codici,
  async mostra(dove, { segnale }) {
    let filtro = 'attivi';
    let tutti = [], prova = false;
    const barra = h('div'), corpo = h('div');
    dove.append(testa('Codici sconto', { sotto: 'Si sommano agli altri sconti.', tasti: [tasto('Nuovo codice', () => scheda_(null))] }), barra, corpo);

    const disegna = () => {
      const attivi = tutti.filter((k) => k.stato === 'attivo');
      const altri = tutti.filter((k) => k.stato !== 'attivo');
      metti(barra, filtri([{ id: 'attivi', nome: 'Attivi', quanti: attivi.length }, { id: 'altri', nome: 'Non attivi', quanti: altri.length }, { id: 'tutti', nome: 'Tutti', quanti: tutti.length }],
        filtro, (id) => { filtro = id; disegna(); }));
      const scelti = filtro === 'attivi' ? attivi : filtro === 'altri' ? altri : tutti;
      metti(corpo, scheda('', elenco(scelti.map((k) => ({
        titolo: h('span', { class: 'g-sconti-nome' }, k.codice),
        sotto: [sconto(k), ...limiti(k), k.nota].filter(Boolean).join(' · '),
        destra: quanti(k),
        pillola: pillola(...STATI[k.stato]),
        spenta: k.stato !== 'attivo',
        onclick: () => scheda_(k),
      })), { vuotoFrase: filtro === 'attivi' ? 'Nessun codice attivo.' : 'Nessun codice.' })),
      prova ? h('p', { class: 'g-campo__aiuto' }, 'Il sito è in prova: contano anche gli ordini di prova.') : null);
    };
    async function carica() {
      try {
        const r = await attesa(corpo, api('codici', { segnale }));
        tutti = r.codici; prova = r.prova;
        disegna();
      } catch (e) { errore(e); }
    }

    // la finestra di un codice: nuovo (k = null) o da cambiare
    function scheda_(k) {
      const nuovo = !k;
      const campi = [
        nuovo && { nome: 'codice', etichetta: 'Codice', tipo: 'testo', obbligatorio: true, max: 24, segnaposto: 'NATALE26', aiuto: 'Da 3 a 24: lettere, cifre e trattini.', largo: true },
        { nome: 'tipo', etichetta: 'Sconto', tipo: 'scelta', opzioni: TIPI },
        { nome: 'valore', etichetta: 'Quanto', tipo: 'testo', max: 9 },
        { nome: 'scadenza', etichetta: 'Vale fino al', tipo: 'data', aiuto: 'Compreso. Vuoto: non scade.' },
        { nome: 'usi_massimi', etichetta: 'Usi in tutto', tipo: 'numero', max: 6, aiuto: 'Vuoto: senza limite.' },
        { nome: 'spesa_minima', etichetta: 'Spesa minima', tipo: 'euro', max: 9, aiuto: 'Vuoto: nessuna.' },
        { nome: 'uno_per_cliente', etichetta: 'Uno per cliente', tipo: 'interruttore', aiuto: 'Con la stessa email si usa una volta sola.', largo: true },
        { nome: 'nota', etichetta: 'Nota (la vedete solo voi)', tipo: 'testo', max: 200, largo: true },
      ].filter(Boolean);
      const iniziali = nuovo ? { tipo: 'percento' } : {
        ...k, valore: k.tipo === 'importo' ? (k.valore / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') : k.tipo === 'percento' ? String(k.valore) : '',
        usi_massimi: k.usi_massimi ?? '', spesa_minima: k.spesa_minima || '',
      };
      const m = modulo(campi, iniziali, {
        scritta: nuovo ? 'Crea il codice' : 'Salva', dopo: nuovo ? 'Codice creato' : 'Salvato',
        async salva(v) {
          const corpo = { ...v, usi_massimi: m.caselle.get('usi_massimi').casella.value.trim(), spesa_minima: m.caselle.get('spesa_minima').casella.value.trim() };
          if (nuovo) {
            corpo.codice = pulisci(corpo.codice);
            if (!FORMA.test(corpo.codice)) throw new ErroreApi('Da 3 a 24 tra lettere, cifre e trattini.', 422, 'codice');
          }
          if (corpo.tipo === 'spedizione') delete corpo.valore;
          else if (!corpo.valore) throw new ErroreApi(corpo.tipo === 'percento' ? 'Scrivi la percentuale, da 1 a 100.' : 'Scrivi l\'importo dello sconto.', 422, 'valore');
          if (nuovo) {
            await api('codici', { corpo });
          } else {
            const r = await api(`codici/${encodeURIComponent(k.codice)}`, { metodo: 'PATCH', corpo });
            if (!r.cambiati) { avviso('Niente da salvare: è tutto com\'era.'); f.chiudi(); throw Object.assign(new Error(''), { name: 'AbortError' }); }
          }
          f.chiudi(); carica();
        },
        tastiExtra: nuovo ? [] : [
          tasto(k.attivo ? 'Spegni' : 'Riaccendi', () => accendi(k, !k.attivo, f.dialogo), { tipo: 'chiaro' }),
          tasto('Togli', () => togli(k, f.dialogo), { tipo: 'chiaro' }),
        ],
      });
      // «Quanto» cambia con il tipo: % o €, e sparisce per la spedizione gratuita
      const tipo = m.caselle.get('tipo').casella, valore = m.caselle.get('valore').casella;
      const rigaValore = valore.closest('.g-campo'), etichetta = rigaValore.querySelector('.g-campo__etichetta');
      const perTipo = () => {
        rigaValore.hidden = tipo.value === 'spedizione';
        etichetta.textContent = tipo.value === 'importo' ? 'Quanto (€)' : 'Quanto (%)';
        valore.inputMode = tipo.value === 'importo' ? 'decimal' : 'numeric';
      };
      tipo.addEventListener('change', () => { perTipo(); if (!nuovo && tipo.value !== k.tipo) valore.value = ''; m.segna('valore', ''); });
      perTipo();
      if (nuovo) {
        const c = m.caselle.get('codice').casella;
        c.setAttribute('autocapitalize', 'characters');
        // maiuscole e niente spazi mentre si scrive: si vede subito il codice che si salva (il cursore resta al suo posto)
        c.addEventListener('input', () => {
          const p = c.selectionStart ?? c.value.length;
          const prima = c.value.slice(0, p).replace(/\s+/g, '').length;
          const pulito = c.value.toUpperCase().replace(/\s+/g, '');
          if (pulito === c.value) return;
          c.value = pulito;
          c.setSelectionRange(prima, prima);
        });
        // (il codice generato conta come scritto a mano: chiudendo la finestra senza crearlo, si chiede)
        c.closest('.g-campo').querySelector('.g-campo__aiuto').before(tasto('Genera un codice', () => { c.value = codiceACaso(); c.dispatchEvent(new Event('input', { bubbles: true })); c.focus(); }, { tipo: 'chiaro piccolo' }));
      }
      const testaScheda = nuovo ? null : h('div', { class: 'g-sconti-testa' },
        dati([
          ['Stato', pillola(...STATI[k.stato])],
          ['Usato', `${k.usi.pagati} ${k.usi.pagati === 1 ? 'ordine pagato' : 'ordini pagati'}${k.usi.prenotati ? ` · ${k.usi.prenotati} in pagamento ora` : ''}${k.usi.prova ? ` · ${k.usi.prova} di prova` : ''}`],
          ['Creato', data(k.creato, { ora: false })],
        ]),
        h('p', { class: 'g-campo__aiuto' }, 'Per cambiare il nome: crea un codice nuovo e togli questo.'));
      const f = finestra(nuovo ? 'Nuovo codice' : k.codice, h('div', {}, testaScheda, m.el), { larga: true });
      if (nuovo) m.caselle.get('codice').casella.focus();
    }

    // Spegni o Riaccendi dalla finestra del codice `dialogo`, che poi si chiude: con qualcosa di scritto e non salvato,
    // prima la stessa domanda della X («Resta»: non si spegne e la finestra resta com'è)
    async function accendi(k, si, dialogo) {
      if (!(await lasciare(dialogo))) return;
      try {
        await api(`codici/${encodeURIComponent(k.codice)}`, { metodo: 'PATCH', corpo: { attivo: si } });
        if (dialogo?.open) dialogo.close();
        avviso(si ? 'Riacceso' : 'Spento');
        carica();
      } catch (e) { errore(e); }
    }
    // Togli dalla finestra del codice `dialogo`: anche già usato (gli ordini restano com'erano). Con qualcosa di scritto
    // e non salvato, prima la stessa domanda della X
    async function togli(k, dialogo) {
      if (!(await lasciare(dialogo))) return;
      const n = usato(k) ? k.usi.pagati + k.usi.prova + k.usi.prenotati : 0;
      const dettaglio = n ? `È già stato usato in ${n === 1 ? '1 ordine' : `${n} ordini`}: quegli ordini restano com'erano. Non si potrà più usare.` : 'Non si potrà più usare.';
      if (!(await conferma(`Togliere ${k.codice}?`, { si: 'Togli', dettaglio }))) return;
      try {
        await api(`codici/${encodeURIComponent(k.codice)}`, { metodo: 'DELETE' });
        if (dialogo?.open) dialogo.close();
        avviso('Tolto');
        carica();
      } catch (e) { errore(e); }
    }
    await carica();
  },
};
