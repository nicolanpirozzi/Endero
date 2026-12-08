// Backoffice, «Promo e barra»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'promo',
  nome: 'Promo e barra',
  icona: ICONE.promo,
  async mostra(dove) {
    dove.append(testa('Promo e barra'), vuoto('Questa parte arriva presto.'));
  },
};
