// Backoffice, «Camicia su misura»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'configuratore',
  nome: 'Camicia su misura',
  icona: ICONE.configuratore,
  async mostra(dove) {
    dove.append(testa('Camicia su misura'), vuoto('Questa parte arriva presto.'));
  },
};
