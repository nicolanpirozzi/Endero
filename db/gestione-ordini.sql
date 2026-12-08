-- Backoffice, parte «ordini» (proprietario, 2026-12-08: quattro stati, «un'email al cliente solo a "Spedito", con il
-- numero di tracciamento che scrive lui (per il ritiro: "pronta da ritirare")»; punto 19 della direzione creativa).
-- Si lancia UNA VOLTA SOLA, dopo db/gestione.sql, sul database del Worker (endero-sito per endero.men, endero-prova per
-- il sito di prova):
--   npx wrangler d1 execute <database> --remote --file db/gestione-ordini.sql --config <configurazione>
-- Rilanciato si ferma con «duplicate column». Il Worker regge anche senza: l'avanzamento si salva lo stesso, e l'email
-- al cliente non parte (non si saprebbe se è già partita).

-- il corriere scritto da Endero accanto al numero di spedizione (BRT, GLS, Poste…)
ALTER TABLE ordini ADD COLUMN corriere TEXT NOT NULL DEFAULT '';
-- quando è partita l'email al cliente («spedito» o «pronta da ritirare»): una volta sola per ordine, anche tornando
-- indietro e avanti con l'avanzamento
ALTER TABLE ordini ADD COLUMN avvisato TEXT;
