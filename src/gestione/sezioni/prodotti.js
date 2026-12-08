// Backoffice, «Prodotti»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'prodotti',
  nome: 'Prodotti',
  principale: true,
  icona: ICONE.prodotti,
  async mostra(dove) {
    dove.append(testa('Prodotti'), vuoto('Questa parte arriva presto.'));
  },
};
