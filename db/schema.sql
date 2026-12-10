-- Database D1 "endero": le richieste arrivate dal modulo del sito e gli ordini del configuratore.
-- In locale:  npm run db:locale
-- Online:     npx wrangler d1 execute endero --remote --file db/schema.sql   (solo dopo l'ok alla pubblicazione)

CREATE TABLE IF NOT EXISTS richieste (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  creata     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  tipo       TEXT    NOT NULL DEFAULT 'contatto',   -- presa-misure, contatto, rivenditore
  nome       TEXT    NOT NULL,
  telefono   TEXT    NOT NULL,
  email      TEXT    NOT NULL DEFAULT '',
  giorno     TEXT    NOT NULL DEFAULT '',            -- giorno preferito, AAAA-MM-GG
  fascia     TEXT    NOT NULL DEFAULT '',
  messaggio  TEXT    NOT NULL DEFAULT '',
  dettagli   TEXT    NOT NULL DEFAULT '',            -- JSON con i campi propri di un tipo (rivenditore: attività, città, interessi…)
  pagina     TEXT    NOT NULL DEFAULT '',            -- da quale pagina è partita
  paese      TEXT    NOT NULL DEFAULT '',
  gestita    INTEGER NOT NULL DEFAULT 0,             -- 1 quando Endero ha ricontattato la persona
  -- telefono ed email come si confrontano (worker/conservazione.mjs): servono a cancellare le richieste
  -- 24 mesi dopo l'ultima della stessa persona, come promette l'informativa privacy
  chiave_telefono TEXT NOT NULL DEFAULT '',
  chiave_email    TEXT NOT NULL DEFAULT ''
);
-- Un database locale fatto prima del 2026-11-20 non ha le due colonne chiave: si cancella e si rifà con db:locale.

CREATE INDEX IF NOT EXISTS richieste_per_data ON richieste (creata DESC);
CREATE INDEX IF NOT EXISTS richieste_per_telefono ON richieste (chiave_telefono, creata);
CREATE INDEX IF NOT EXISTS richieste_per_email ON richieste (chiave_email, creata);

-- Gli ordini del configuratore (worker/ordine.mjs): la stessa tabella di db/ordini.sql, che si lancia da sola su un
-- database che non ha ancora gli ordini (endero-sito li ha: si aggiorna con db/ordini-miniatura.sql e
-- db/ordini-camicie.sql). Non entrano nella pulizia dei 24 mesi: sono documenti contabili (quanto tenerli lo dice
-- il consulente).
CREATE TABLE IF NOT EXISTS ordini (
  n          INTEGER PRIMARY KEY AUTOINCREMENT,      -- il contatore che dà il numero leggibile
  id         TEXT    NOT NULL UNIQUE,                -- casuale, 32 cifre esadecimali: è il riferimento che va a Stripe
  numero     TEXT    UNIQUE,                         -- E-2026-000123, quello che si dicono cliente ed Endero
  creato     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  aggiornato TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  stato      TEXT    NOT NULL DEFAULT 'da_pagare' CHECK (stato IN ('da_pagare', 'pagato', 'annullato')),
  ordine     TEXT    NOT NULL,                       -- JSON: l'ordine pulito (src/configuratore/ordine.mjs, ordinePulito)
  email      TEXT    NOT NULL DEFAULT '',            -- l'email scritta nel configuratore
  quantita   INTEGER NOT NULL,
  camicia_centesimi    INTEGER NOT NULL,             -- le camicie, sconto compreso, rifatte dal Worker (fino al 2026-11-28: il prezzo di una)
  spedizione_centesimi INTEGER NOT NULL DEFAULT 0,
  totale_centesimi     INTEGER NOT NULL,
  taglia     TEXT    NOT NULL DEFAULT '',            -- JSON: taglia di partenza e variazioni (worker/taglie.mjs); vuoto se non calcolata
  sessione   TEXT    NOT NULL DEFAULT '',            -- la pagina di pagamento di Stripe (cs_…)
  pagamento  TEXT    NOT NULL DEFAULT '',            -- il pagamento di Stripe (pi_…)
  pagato     TEXT,                                   -- quando Stripe ha detto che è pagato
  pagato_centesimi INTEGER,                          -- quanto ha detto Stripe
  email_pagamento  TEXT NOT NULL DEFAULT '',         -- l'email scritta nella pagina di Stripe
  email_inviate    INTEGER NOT NULL DEFAULT 0,       -- 1 quando l'ordine è arrivato a Endero per email (una volta sola);
                                                     -- 2 mentre una richiesta lo manda (presa che scade dopo 5 minuti
                                                     -- da `aggiornato`, worker/ordine.mjs); 0 da mandare
  paese      TEXT    NOT NULL DEFAULT '',
  -- la miniatura della camicia per le email (src/configuratore/miniatura.js): JPEG in base64, allegato alle email
  -- dell'ordine e tolto appena partite. Sul database già esistente si aggiunge con db/ordini-miniatura.sql
  immagine   TEXT    NOT NULL DEFAULT '',
  -- il gettone con cui la pagina manda le miniature delle camicie dopo l'ordine (POST /api/miniatura, una richiesta per
  -- camicia). Sul database già esistente si aggiunge con db/ordini-camicie.sql
  gettone    TEXT    NOT NULL DEFAULT '',
  -- il codice sconto usato e l'email di chi l'ha usato, come si confronta (worker/codici.mjs: usi e «un uso per
  -- cliente»). Sul database già esistente si aggiungono con db/codici.sql
  codice       TEXT  NOT NULL DEFAULT '',
  chiave_email TEXT  NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS ordini_per_data ON ordini (creato DESC);
CREATE INDEX IF NOT EXISTS ordini_per_stato ON ordini (stato, creato);

-- Le miniature delle camicie di un ordine (src/configuratore/miniatura.js), una per camicia: JPEG in base64, allegate
-- alle email dell'ordine e tolte appena partite; quelle di un ordine non pagato vanno via dopo un giorno
-- (worker/conservazione.mjs). Sul database già esistente si aggiunge con db/ordini-camicie.sql
CREATE TABLE IF NOT EXISTS miniature (
  ordine     TEXT    NOT NULL,                       -- l'id dell'ordine
  n          INTEGER NOT NULL,                       -- la camicia: 0 la prima, 1 la seconda…
  immagine   TEXT    NOT NULL,
  creato     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (ordine, n)
);

-- I codici sconto e le prove di codici (worker/codici.mjs). Sul database già esistente si aggiungono con db/codici.sql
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

-- le chiamate a Google dei suggerimenti di indirizzo, per giorno, per tutto il Worker e per rete (worker/indirizzo.mjs).
-- Sul database già esistente si aggiungono con db/indirizzo.sql
CREATE TABLE IF NOT EXISTS indirizzo_conti (
  giorno TEXT    NOT NULL,                 -- AAAA-MM-GG, ora del Pacifico
  metodo TEXT    NOT NULL CHECK (metodo IN ('suggerimenti', 'dettagli')),
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (giorno, metodo)
);
CREATE TABLE IF NOT EXISTS indirizzo_reti (
  giorno TEXT    NOT NULL,                 -- AAAA-MM-GG, ora del Pacifico
  chiave TEXT    NOT NULL,                 -- HMAC di giorno e rete, mai l'indirizzo IP
  metodo TEXT    NOT NULL CHECK (metodo IN ('suggerimenti', 'dettagli')),
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (giorno, chiave, metodo)
);

-- In fondo: su un database di prima di db/codici.sql la colonna `codice` non c'è e questa riga si ferma con un errore
-- (le tabelle sopra sono già fatte). Lì si lancia db/codici.sql, che aggiunge colonne e indice.
CREATE INDEX IF NOT EXISTS ordini_per_codice ON ordini (codice, stato, creato);
