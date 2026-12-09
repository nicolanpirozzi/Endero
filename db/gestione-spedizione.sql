-- Backoffice, parte «ordini»: il numero di spedizione che il cliente ha ricevuto con l'email «Spedito» (revisione del
-- 2026-12-09: se Endero corregge il numero dopo l'email, la scheda lo dice e offre «Manda il numero corretto», una volta
-- per numero). Si lancia UNA VOLTA SOLA, dopo db/gestione-ordini.sql, sul database del Worker (endero-sito per
-- endero.men, endero-prova per il sito di prova):
--   npx wrangler d1 execute <database> --remote --file db/gestione-spedizione.sql --config <configurazione>
-- Rilanciato si ferma con «duplicate column». Il Worker regge anche senza: l'email «Spedito» parte lo stesso, ma un
-- numero corretto dopo non si riconosce.

-- il numero di spedizione scritto nell'ultima email al cliente (vuoto per il ritiro; NULL: email mai partita, o partita
-- prima di questa colonna)
ALTER TABLE ordini ADD COLUMN avvisato_numero TEXT;
-- le email già partite: il numero di adesso è quello che hanno ricevuto (prima del backoffice non si cambiava)
UPDATE ordini SET avvisato_numero = tracciamento WHERE avvisato IS NOT NULL AND COALESCE(tracciamento, '') <> '';
