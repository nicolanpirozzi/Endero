// Backoffice, «Codici sconto»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'codici',
  nome: 'Codici sconto',
  icona: ICONE.codici,
  async mostra(dove) {
    dove.append(testa('Codici sconto'), vuoto('Questa parte arriva presto.'));
  },
};
