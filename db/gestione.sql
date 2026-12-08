-- Il backoffice su /gestione (proprietario, 2026-12-08: «costruire il backoffice del sito a cui si accede con email e
-- otp… in cui posso gestire completamente il sito»; scelte al punto 19 della direzione creativa). Si lancia una volta
-- sola su un database che ha già richieste, ordini e codici (db/schema.sql o le migrazioni fino a db/codici.sql):
--   npx wrangler d1 execute <database> --remote --file db/gestione.sql --config <configurazione>
-- Le email di chi entra NON stanno qui né altrove nel repository (è pubblico): si scrivono a mano nel database, una
-- volta, con tools/gestori.mjs.

-- chi può entrare: l'email (in minuscolo) e un nome per il registro
CREATE TABLE IF NOT EXISTS gestori (
  email          TEXT    PRIMARY KEY,
  nome           TEXT    NOT NULL DEFAULT '',
  attivo         INTEGER NOT NULL DEFAULT 1,
  creato         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ultimo_accesso TEXT
);

-- il codice di 6 cifre mandato per email: se ne tiene solo l'impronta (HMAC), vale 10 minuti e 5 tentativi
CREATE TABLE IF NOT EXISTS accessi (
  email     TEXT    PRIMARY KEY,
  impronta  TEXT    NOT NULL,
  scade     INTEGER NOT NULL,               -- millisecondi
  tentativi INTEGER NOT NULL DEFAULT 0,
  creato    INTEGER NOT NULL
);

-- le sessioni: nel cookie c'è un gettone casuale, qui la sua impronta (SHA-256). Durano 30 giorni
CREATE TABLE IF NOT EXISTS sessioni (
  chiave  TEXT    PRIMARY KEY,
  email   TEXT    NOT NULL,
  creata  INTEGER NOT NULL,
  scade   INTEGER NOT NULL,
  visto   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessioni_per_email ON sessioni (email);

-- il registro delle modifiche: chi, quando, che cosa (una frase), e il prima e dopo in JSON
CREATE TABLE IF NOT EXISTS registro (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  quando      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  email       TEXT    NOT NULL,
  cosa        TEXT    NOT NULL,             -- prezzi, personalizzazioni, tessuti, prodotto, categoria, codice, ordine…
  rif         TEXT    NOT NULL DEFAULT '',  -- l'id della cosa cambiata
  frase       TEXT    NOT NULL DEFAULT '',  -- «Prezzo di partenza: 80 € → 85 €»
  prima       TEXT,
  dopo        TEXT
);
CREATE INDEX IF NOT EXISTS registro_per_data ON registro (quando DESC);

-- le impostazioni cambiate dal backoffice: una voce per argomento (prezzi, personalizzazioni, tessuti, spedizioni,
-- promo, azienda, orari, testi, domande…), in JSON. Quello che non c'è vale come nei testi del sito (contenuti/it)
CREATE TABLE IF NOT EXISTS impostazioni (
  chiave     TEXT PRIMARY KEY,
  valore     TEXT NOT NULL,
  aggiornato TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  da         TEXT NOT NULL DEFAULT ''
);

-- le categorie della collezione
CREATE TABLE IF NOT EXISTS categorie (
  id          TEXT    PRIMARY KEY,          -- anche l'indirizzo: /collezione/<id>/
  nome        TEXT    NOT NULL,
  titolo      TEXT    NOT NULL DEFAULT '',  -- il titolo della pagina
  descrizione TEXT    NOT NULL DEFAULT '',  -- il testo della pagina
  meta        TEXT    NOT NULL DEFAULT '',  -- la descrizione per Google
  visibile    INTEGER NOT NULL DEFAULT 1,
  ordine      INTEGER NOT NULL DEFAULT 0,
  aggiornato  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- i prodotti («ogni foto è un prodotto»): titolo, descrizione, categoria, visibile, prezzo (in centesimi; vuoto: non si
-- mostra), taglie e colori (JSON), le foto (JSON: elenco di nomi; la prima è quella dell'elenco)
CREATE TABLE IF NOT EXISTS prodotti (
  id          TEXT    PRIMARY KEY,          -- anche l'indirizzo: /collezione/<categoria>/<id>/
  titolo      TEXT    NOT NULL,
  descrizione TEXT    NOT NULL DEFAULT '',
  categoria   TEXT    NOT NULL,
  visibile    INTEGER NOT NULL DEFAULT 1,
  ordine      INTEGER NOT NULL DEFAULT 0,
  prezzo      INTEGER,
  taglie      TEXT    NOT NULL DEFAULT '[]',
  colori      TEXT    NOT NULL DEFAULT '[]',
  foto        TEXT    NOT NULL DEFAULT '[]',
  grande      INTEGER NOT NULL DEFAULT 0,   -- nel lookbook occupa due colonne
  creato      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  aggiornato  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS prodotti_per_categoria ON prodotti (categoria, visibile, ordine);

-- le foto caricate dal backoffice: le misure e il testo alternativo; i file (già ritagliati e compressi dalla pagina
-- del backoffice) stanno nell'archivio KV delle foto, alla voce foto/<id>/<larghezza>.<formato>
CREATE TABLE IF NOT EXISTS foto (
  id        TEXT    PRIMARY KEY,
  larghezza INTEGER NOT NULL,
  altezza   INTEGER NOT NULL,
  formati   TEXT    NOT NULL DEFAULT '[]',  -- JSON: [{ larghezza, formato }]
  creato    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  da        TEXT    NOT NULL DEFAULT ''
);

-- le note interne su ordini e richieste (il cliente non le vede)
CREATE TABLE IF NOT EXISTS note (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo   TEXT    NOT NULL CHECK (tipo IN ('ordine', 'richiesta')),
  rif    TEXT    NOT NULL,                  -- l'id dell'ordine o della richiesta
  testo  TEXT    NOT NULL,
  email  TEXT    NOT NULL,
  quando TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS note_per_rif ON note (tipo, rif, quando);

-- negli ordini: a che punto è la lavorazione (Nuovo · In lavorazione · Spedito · Consegnato o Ritirato), il numero di
-- spedizione scritto da Endero e quando è cambiato
ALTER TABLE ordini ADD COLUMN avanzamento TEXT NOT NULL DEFAULT 'nuovo';
ALTER TABLE ordini ADD COLUMN tracciamento TEXT NOT NULL DEFAULT '';
ALTER TABLE ordini ADD COLUMN avanzato TEXT;
