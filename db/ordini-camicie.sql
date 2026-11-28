-- Più camicie in un ordine, ognuna con la sua miniatura nelle email (2026-11-28, src/configuratore/miniatura.js e
-- worker/ordine.mjs, POST /api/miniatura). Si lancia una volta sola, prima di pubblicare il Worker che le usa (il
-- Worker regge anche senza: l'ordine parte e le email mettono la foto di sempre):
--   npx wrangler d1 execute endero-sito --remote --config wrangler.sito.toml --file db/ordini-camicie.sql
ALTER TABLE ordini ADD COLUMN gettone TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS miniature (
  ordine     TEXT    NOT NULL,
  n          INTEGER NOT NULL,
  immagine   TEXT    NOT NULL,
  creato     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ordine, n)
);
