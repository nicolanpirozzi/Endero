-- I codici sconto (proprietario, 2026-12-08: «Inserire sezione codice sconto»; worker/codici.mjs). Sul database già
-- esistente (endero-sito) si lancia una volta sola, prima di pubblicare il Worker che li usa:
--   npx wrangler d1 execute endero-sito --remote --file db/codici.sql --config wrangler.sito.toml
-- Senza, il Worker va avanti (nessun codice vale) e i codici scritti negli ordini non si contano.

-- i codici: maiuscole, da 3 a 24 tra lettere, cifre e trattini
CREATE TABLE IF NOT EXISTS codici (
  codice          TEXT    PRIMARY KEY,
  tipo            TEXT    NOT NULL CHECK (tipo IN ('percento', 'importo', 'spedizione')),
  valore          INTEGER NOT NULL DEFAULT 0,        -- percento: da 1 a 100; importo: in centesimi; spedizione: 0
  attivo          INTEGER NOT NULL DEFAULT 1,
  scadenza        TEXT,                              -- l'ultimo giorno buono, AAAA-MM-GG (ora di Roma); vuoto: senza
  usi_massimi     INTEGER,                           -- quanti ordini al più; vuoto: senza limite
  spesa_minima    INTEGER NOT NULL DEFAULT 0,        -- in centesimi, sulle camicie scontate prima del codice
  uno_per_cliente INTEGER NOT NULL DEFAULT 0,        -- 1: una volta sola per email
  nota            TEXT    NOT NULL DEFAULT '',       -- a cosa serve (per Endero: il cliente non la vede)
  creato          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  aggiornato      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- le prove di codici dallo stesso indirizzo di rete (una chiave che non lo scrive in chiaro), per dieci minuti
CREATE TABLE IF NOT EXISTS tentativi (
  chiave   TEXT    NOT NULL,
  finestra INTEGER NOT NULL,
  n        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chiave, finestra)
);

-- negli ordini: il codice usato e l'email di chi l'ha usato, come si confronta (per «un uso per cliente»)
ALTER TABLE ordini ADD COLUMN codice TEXT NOT NULL DEFAULT '';
ALTER TABLE ordini ADD COLUMN chiave_email TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS ordini_per_codice ON ordini (codice, stato, creato);
