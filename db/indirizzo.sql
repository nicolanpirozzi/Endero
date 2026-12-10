-- I suggerimenti di indirizzo di Google nel configuratore (2026-12-10; worker/indirizzo.mjs): quante chiamate a Google
-- in un giorno di Google (ora del Pacifico), per metodo ('suggerimenti', 'dettagli'). Il Worker si ferma a 322 al giorno
-- per metodo, sotto la soglia gratuita (10.000 al mese). Nessun dato del cliente: solo il giorno e il numero.
-- Sul database già esistente si lancia una volta sola, prima di accendere i suggerimenti:
--   npx wrangler d1 execute endero-prova --remote --file db/indirizzo.sql --config wrangler.prova.toml
--   (e, quando arriva l'ok per endero.men, lo stesso con endero-sito e wrangler.sito.toml)
-- Senza la tabella il Worker non chiama Google: i suggerimenti restano vuoti e il modulo funziona come prima.
CREATE TABLE IF NOT EXISTS indirizzo_conti (
  giorno TEXT    NOT NULL,                 -- AAAA-MM-GG, ora del Pacifico
  metodo TEXT    NOT NULL CHECK (metodo IN ('suggerimenti', 'dettagli')),
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (giorno, metodo)
);
