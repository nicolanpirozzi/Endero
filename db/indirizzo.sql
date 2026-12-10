-- I suggerimenti di indirizzo di Google nel configuratore (2026-12-10; worker/indirizzo.mjs): quante chiamate a Google
-- in un giorno di Google (ora del Pacifico), per metodo ('suggerimenti', 'dettagli'), per tutto il Worker e per rete. Il
-- Worker si ferma al suo tetto del giorno (le variabili INDIRIZZO_AL_GIORNO_*, al più 300 suggerimenti e 100 dettagli,
-- sotto la soglia gratuita di 10.000 al mese) e, per ogni rete, a 60 suggerimenti e 15 dettagli. Nessun dato del
-- cliente: il giorno, il numero e, per la rete, un'impronta che cambia ogni giorno (mai l'indirizzo IP).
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

-- per rete: la chiave è un HMAC di giorno e rete; le righe di ieri le cancella il Worker
CREATE TABLE IF NOT EXISTS indirizzo_reti (
  giorno TEXT    NOT NULL,                 -- AAAA-MM-GG, ora del Pacifico
  chiave TEXT    NOT NULL,
  metodo TEXT    NOT NULL CHECK (metodo IN ('suggerimenti', 'dettagli')),
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (giorno, chiave, metodo)
);
