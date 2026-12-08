// Backoffice, «Registro»: chi ha cambiato che cosa e quando (proprietario, 2026-12-08: «registro delle modifiche»).
import { h, api, attesa, testa, tasto, elenco, scheda, filtri, finestra, dati, errore, data, metti } from '../kit.js';
import { ICONE } from './icone.js';

const COSE = [
  { id: '', nome: 'Tutto' }, { id: 'ordine', nome: 'Ordini' }, { id: 'prodotto', nome: 'Prodotti' }, { id: 'categoria', nome: 'Categorie' },
  { id: 'codice', nome: 'Codici' }, { id: 'configuratore', nome: 'Camicia' }, { id: 'sito', nome: 'Sito' }, { id: 'utenti', nome: 'Utenti' }, { id: 'accesso', nome: 'Accessi' },
];

/** Un valore del prima o del dopo, in parole (gli oggetti come righe «chiave: valore»). */
const scrivi = (v) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v));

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
        finestra(voce.frase || voce.cosa, h('div', {},
          dati([['Quando', data(voce.quando)], ['Chi', voce.email], ['Che cosa', voce.cosa], ['Riferimento', voce.rif]]),
          voce.prima !== null || voce.dopo !== null ? h('div', { class: 'g-confronto' },
            h('div', {}, h('h3', {}, 'Prima'), h('pre', {}, scrivi(voce.prima))),
            h('div', {}, h('h3', {}, 'Dopo'), h('pre', {}, scrivi(voce.dopo)))) : null), { larga: true });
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
          titolo: v.frase || v.cosa,
          sotto: `${data(v.quando)} · ${v.nome || v.email}`,
          onclick: () => apri(v.id),
        })), { vuotoFrase: 'Nessuna modifica.' })));
        metti(altro, r.altre ? tasto('Mostra altre', carica, { tipo: 'chiaro' }) : null);
      } catch (e) { errore(e); }
    }
    await carica();
  },
};
