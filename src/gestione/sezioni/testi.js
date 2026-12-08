// Backoffice, «Testi e domande»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'testi',
  nome: 'Testi e domande',
  icona: ICONE.testi,
  async mostra(dove) {
    dove.append(testa('Testi e domande'), vuoto('Questa parte arriva presto.'));
  },
};
