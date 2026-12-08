// Le sezioni del backoffice, nell'ordine del menu. Ognuna è un modulo con { id, nome, corto?, principale?, icona,
// mostra(dove, { parti, segnale, io, vai }) }: `parti` sono i pezzi dell'indirizzo dopo la sezione (#/ordini/12 →
// ['12']), `segnale` si interrompe quando si cambia schermata (da passare alle api()), `vai('ordini/12')` cambia
// schermata. Le principali stanno anche nella barra in basso del telefono.
import numeri from './numeri.js';
import ordini from './ordini.js';
import richieste from './richieste.js';
import prodotti from './prodotti.js';
import codici from './codici.js';
import configuratore from './configuratore.js';
import promo from './promo.js';
import sito from './sito.js';
import testi from './testi.js';
import utenti from './utenti.js';
import registro from './registro.js';

export const SEZIONI = [numeri, ordini, richieste, prodotti, codici, configuratore, promo, sito, testi, utenti, registro];
