// Backoffice, «Azienda e orari»: la sua schermata. API in worker/gestione/ (vedi worker/gestione/index.mjs).
import { h, testa, vuoto } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'sito',
  nome: 'Azienda e orari',
  icona: ICONE.sito,
  async mostra(dove) {
    dove.append(testa('Azienda e orari'), vuoto('Questa parte arriva presto.'));
  },
};
