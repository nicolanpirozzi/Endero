// Backoffice, «Registro»: chi ha cambiato che cosa e quando (proprietario, 2026-12-08: «registro delle modifiche»).
// Aprendo una voce si legge solo ciò che è cambiato, una riga per campo con le parole dei moduli
// («Prezzo di partenza: 80 € → 85 €»): le righe le scrive il Worker (worker/gestione/registro.mjs).
import { h, api, attesa, testa, tasto, elenco, scheda, filtri, finestra, dati, errore, data, metti } from '../kit.js';
import { ICONE } from './icone.js';

const COSE = [
  { id: '', nome: 'Tutto' }, { id: 'ordine', nome: 'Ordini' }, { id: 'richiesta', nome: 'Richieste' }, { id: 'prodotto', nome: 'Prodotti' },
  { id: 'categoria', nome: 'Categorie' }, { id: 'codice', nome: 'Codici' }, { id: 'configuratore', nome: 'Camicia' }, { id: 'sito', nome: 'Sito' },
  { id: 'utenti', nome: 'Utenti' }, { id: 'accesso', nome: 'Accessi' },
];

/** Una riga del cambio: «Etichetta: prima → dopo»; solo il dopo per ciò che è nuovo, solo il prima per ciò che è tolto. */
function riga(c) {
  const vuoto = (v) => v || '—';
  const valore = c.prima === null ? vuoto(c.dopo) : c.dopo === null ? vuoto(c.prima)
    : [h('span', { class: 'go-cambio__prima' }, vuoto(c.prima)), ' → ', h('span', { class: 'go-cambio__dopo' }, vuoto(c.dopo))];
  return h('li', { class: 'go-cambio' }, h('span', { class: 'go-cambio__etichetta' }, `${c.etichetta}: `), valore);
}

export default {
  id: 'registro',
  nome: 'Registro',
  icona: ICONE.registro,
  async mostra(dove, { segnale }) {
    let cosa = '';
    const voci = [];
    const corpo = h('div');
    const altro = h('div', { class: 'g-ancora' });
    const barra = h('div');
    dove.append(testa('Registro', { sotto: 'Ogni modifica, dalla più recente.' }), barra, corpo, altro);
    const disegnaFiltri = () => metti(barra, filtri(COSE, cosa, (id) => { cosa = id; voci.length = 0; disegnaFiltri(); carica(); }));
    disegnaFiltri();
    async function apri(id) {
      try {
        const { voce } = await api(`registro/${id}`, { segnale });
        const cambi = voce.righe || [];
        finestra(voce.frase || 'Modifica', h('div', {},
          dati([['Quando', data(voce.quando)], ['Chi', voce.nome || voce.email], ['Che cosa', COSE.find((c) => c.id === voce.cosa)?.nome || ''], ['Riferimento', voce.riferimento]]),
          cambi.length ? h('ul', { class: 'go-cambi', 'aria-label': 'Che cosa è cambiato' }, cambi.map(riga),
            voce.altre ? h('li', { class: 'go-cambio go-cambio--altre' }, `E altre ${voce.altre}.`) : null) : null), { larga: true });
      } catch (e) { errore(e); }
    }
    async function carica() {
      try {
        const q = new URLSearchParams();
        if (voci.length) q.set('prima', voci.at(-1).id);
        if (cosa) q.set('cosa', cosa);
        const r = await attesa(corpo, api(`registro?${q}`, { segnale }));
        voci.push(...r.voci);
        metti(corpo, scheda('', elenco(voci.map((v) => ({
          titolo: v.frase || COSE.find((c) => c.id === v.cosa)?.nome || 'Modifica',
          sotto: `${data(v.quando)} · ${v.nome || v.email}`,
          onclick: () => apri(v.id),
        })), { vuotoFrase: 'Nessuna modifica.' })));
        metti(altro, r.altre ? tasto('Mostra altre', carica, { tipo: 'chiaro' }) : null);
      } catch (e) { errore(e); }
    }
    await carica();
  },
};
