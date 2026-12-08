// Backoffice, «Richieste»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'richieste',
  nome: 'Richieste',
  principale: true,
  icona: ICONE.richieste,
  async mostra(dove) {
    dove.append(testa('Richieste'), vuoto('Questa parte arriva presto.'));
  },
};
