-- Il banco del backoffice, dopo tools/banco/ordini.sql: gli ordini finti già avvisati hanno ricevuto il loro numero di
-- spedizione (colonna di db/gestione-spedizione.sql), così correggendolo la scheda dice «Il cliente ha il numero vecchio».
UPDATE ordini SET avvisato_numero = tracciamento WHERE avvisato IS NOT NULL;
