// Backoffice, «Vendite»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'numeri',
  nome: 'Vendite',
  principale: true,
  icona: ICONE.numeri,
  async mostra(dove) {
    dove.append(testa('Vendite'), vuoto('Questa parte arriva presto.'));
  },
};
