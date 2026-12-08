// Backoffice, «Ordini»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'ordini',
  nome: 'Ordini',
  principale: true,
  icona: ICONE.ordini,
  async mostra(dove) {
    dove.append(testa('Ordini'), vuoto('Questa parte arriva presto.'));
  },
};
