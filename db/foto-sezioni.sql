-- Backoffice, «Pagine del sito»: le foto caricate per i riquadri delle sezioni (proprietario, 2026-12-09: «tutto quello
-- che è presente sul sito può essere aggiornato, modificato e cancellato»). Una riga per foto caricata; i file stanno
-- nell'archivio KV FOTO, alla voce sezioni/<id>/<verso>-<larghezza>.<formato>, e il sito li serve da
-- /foto/sezioni/<id>-<verso>-<larghezza>.<formato> (worker/gestione/sezioni.mjs). Quale foto va in quale riquadro lo
-- dice l'impostazione «sezioni.foto». Separata da `foto` dei prodotti: la pulizia delle foto dei prodotti non la tocca.
--
-- Si lancia UNA VOLTA SOLA sul database del Worker (endero-sito per endero.men, endero-prova per il sito di prova):
--   npx wrangler d1 execute <database> --remote --file db/foto-sezioni.sql --config <configurazione>
-- Rilanciata non cambia niente. Il Worker regge anche senza: le pagine restano quelle di partenza e caricare una foto
-- di una sezione dice che non si può ancora.

CREATE TABLE IF NOT EXISTS foto_sezioni (
  id        TEXT    PRIMARY KEY,                  -- sez- e dieci lettere o cifre
  riquadro  TEXT    NOT NULL,                     -- il riquadro per cui è stata caricata (src/sezioni-sito.mjs)
  formati   TEXT    NOT NULL DEFAULT '[]',        -- JSON: [{ verso, larghezza, altezza, formato }]
  creato    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  da        TEXT    NOT NULL DEFAULT ''
);
