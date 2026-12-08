-- Banco del backoffice, parte «Camicia su misura» (tools/gestione-banco.mjs lo lancia con --nuovo, dopo db/gestione*.sql).
-- Solo dati finti. Le impostazioni del configuratore partono vuote: il sito è identico a oggi finché non si salva.
-- Un codice sconto inventato con una spesa minima di 90 €, per provare che /api/codice risponde anche dopo un cambio
-- dei prezzi (tools/prova-gestione-configuratore.js).
INSERT OR IGNORE INTO codici (codice, tipo, valore, spesa_minima, nota) VALUES ('CAMICIA90', 'percento', 10, 9000, 'Codice finto del banco');
