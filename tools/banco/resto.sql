-- I dati finti del banco per «togliere tutto» (2026-12-09): due codici sconto già usati da un ordine pagato dei dati
-- finti degli ordini (tools/banco/ordini.sql: SCONTO20 in E-2026-000009, SPEDIZIONEGRATIS in E-2026-000011), creati
-- prima di quegli ordini. Li toglie tools/prova-gestione-sito.js (uno sul computer, uno sul telefono): gli ordini
-- restano com'erano, e il codice ricreato con lo stesso nome riparte da zero.
INSERT OR IGNORE INTO codici (codice, tipo, valore, attivo, scadenza, usi_massimi, spesa_minima, uno_per_cliente, nota, creato) VALUES
  ('SCONTO20', 'percento', 20, 1, NULL, 1, 0, 1, 'Codice finto del banco', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-60 days')),
  ('SPEDIZIONEGRATIS', 'spedizione', 0, 1, NULL, 1, 0, 1, 'Codice finto del banco', strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-60 days'));
