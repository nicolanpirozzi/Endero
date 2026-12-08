// I dati finti di ordini, richieste e note per il banco del backoffice (tools/gestione-banco.mjs): scrive
// tools/banco/ordini.sql, che il banco lancia da solo dopo gli schemi. Si rifà solo se cambia la forma dell'ordine:
//
//   node tools/banco/fai-ordini.mjs
//
// Tutto INVENTATO: nomi, telefoni (333 000 …), indirizzi @esempio.it, la tabella delle taglie. Le date sono scritte
// come «adesso meno tanti giorni» (in SQL), così restano sparse negli ultimi tre mesi qualunque giorno si rifaccia il
// banco. I conti dell'ordine li fa src/configuratore/ordine.mjs, come per un ordine vero.
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const RADICE = fileURLToPath(new URL('../..', import.meta.url));
const lavoro = mkdtempSync(join(tmpdir(), 'banco-ordini-'));
await build({ entryPoints: [join(RADICE, 'src/configuratore/ordine.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(lavoro, 'ordine.mjs'), logLevel: 'silent' });
const { ordinePulito, controllaOrdine } = await import(pathToFileURL(join(lavoro, 'ordine.mjs')).href);
const { leggiConfigurazione, perIlReparto } = await import(pathToFileURL(join(RADICE, 'worker/taglie.mjs')).href);
rmSync(lavoro, { recursive: true, force: true });

// la tabella delle taglie è inventata (quella vera sta solo nell'archivio riservato)
const TAGLIE = [38, 39, 40, 41, 42, 43, 44, 45];
const cresce = (da, passo) => TAGLIE.map((_, i) => Math.round((da + passo * i) * 10) / 10);
const tabella = leggiConfigurazione({ taglie: TAGLIE, regole: { verifica: 4 }, misure: {
  spalla: cresce(44, 1), spallina: cresce(15, 0.5), torace: cresce(100, 4), pancia: cresce(90, 4), bacino: cresce(96, 4),
  lunghezza_manica: cresce(64, 1), braccio: cresce(34, 1.5), avambraccio: cresce(28, 1), lunghezza_davanti: cresce(66, 1), lunghezza_dietro: cresce(76, 1.5) } });

const MISURE = { giro_collo: '41', spalla: '47', spallina: '16,5', torace: '56', pancia: '51', bacino: '54', lunghezza_manica: '61',
  braccio: '19,5', avambraccio: '15,5', polso: '11', lunghezza_davanti: '69', lunghezza_dietro: '80,5' };
const CAMICIA = { quantita: '1', tessuto: 't0501', collo: 'italiano', taschino: 'no', asola: 'no', bottone: 'tinta', filato_bottone: '', iniziali: 'no',
  interno_collo: 'standard', interno_polso: 'standard', polsino: 'standard', fintone: 'standard' };
const RICCA = { ...CAMICIA, tessuto: 't0502', collo: 'button_down', taschino: 'si', taschino_tessuto: 't0502', asola: 'si', asola_colore: 'bordeaux',
  bottone: 'contrasto', filato_bottone: 'blu_notte', iniziali: 'si', iniziali_posizione: 'cuore', iniziali_lettere: 'LE', iniziali_colore: 'panna',
  interno_collo: 'personalizzato', interno_collo_tessuto: 't0201', polsino: 'personalizzato', polsino_tessuto: 't0201' };
const NAPOLI = { destinatario: '', indirizzo: 'Via Inventata 12', cap: '80100', citta: 'Napoli', provincia: 'NA', note_consegna: 'Citofono al secondo piano' };
const BERLINO = { paese: 'DE', destinatario: '', indirizzo: 'Erfundene Straße 7', cap: '10115', citta: 'Berlin' };
const CODICI = {
  BENVENUTO10: { codice: 'BENVENUTO10', tipo: 'percento', valore: 10, minimo: 0 },
  SCONTO20: { codice: 'SCONTO20', tipo: 'importo', valore: 2000, minimo: 10000 },
  SPEDIZIONEGRATIS: { codice: 'SPEDIZIONEGRATIS', tipo: 'spedizione', valore: 0, minimo: 0 },
};

// [giorni fa, ore fa, stato, avanzamento, pagamento (vero, prova), cliente, camicie, spedizione, indirizzo, misure in più, codice, tracciamento]
const ORDINI = [
  [1, 3, 'pagato', 'nuovo', 'vero', ['Marco Esposito', '333 000 0101', 'marco.esposito@esempio.it'], [CAMICIA], 'ritiro'],
  [2, 6, 'pagato', 'nuovo', 'vero', ['Giulia Ferri', '333 000 0102', 'giulia.ferri@esempio.it'], [{ ...RICCA, quantita: '2' }], 'cinque', NAPOLI, {}, 'BENVENUTO10'],
  [3, 1, 'pagato', 'nuovo', 'prova', ['Prova Endero', '333 000 0103', 'prova.endero@esempio.it'], [{ ...CAMICIA, tessuto: 't0301', collo: 'francese' }], 'sette', NAPOLI],
  [4, 9, 'da_pagare', 'nuovo', '', ['Luca Romano', '333 000 0104', 'luca.romano@esempio.it'], [CAMICIA], 'sette', NAPOLI],
  [5, 2, 'pagato', 'lavorazione', 'vero', ['Hans Beispiel', '+49 151 0000 0105', 'hans.beispiel@esempio.it'], [{ ...CAMICIA, tessuto: 't0401', collo: 'mezzo_francese' }, { ...CAMICIA, tessuto: 't0302', collo: 'coreano', iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'HB', iniziali_colore: 'bianco' }], 'ue_quindici', BERLINO],
  [7, 4, 'pagato', 'lavorazione', 'vero', ['Antonio De Luca', '333 000 0106', 'antonio.deluca@esempio.it'], [{ ...CAMICIA, quantita: '5', tessuto: 't0101' }], 'ritiro', null, { giro_collo: '44', torace: '61' }],
  [9, 8, 'annullato', 'nuovo', '', ['Sara Conti', '333 000 0107', 'sara.conti@esempio.it'], [CAMICIA], 'cinque', NAPOLI],
  [11, 5, 'pagato', 'spedito', 'vero', ['Paolo Greco', '333 000 0108', 'paolo.greco@esempio.it'], [{ ...CAMICIA, tessuto: 't0102' }], 'sette', NAPOLI, {}, '', ['BRT', '0123456789012']],
  [14, 2, 'pagato', 'pronta', 'vero', ['Francesca Russo', '333 000 0109', 'francesca.russo@esempio.it'], [{ ...RICCA }], 'ritiro'],
  [17, 7, 'pagato', 'consegnato', 'vero', ['Klaus Muster', '+49 160 0000 0110', 'klaus.muster@esempio.it'], [{ ...CAMICIA, quantita: '3', tessuto: 't0201' }], 'ue_sette', { ...BERLINO, indirizzo: 'Musterweg 3', cap: '80331', citta: 'München' }, {}, 'SPEDIZIONEGRATIS', ['DHL', 'JD0000000000000110']],
  [20, 3, 'pagato', 'ritirato', 'prova', ['Prova Due', '333 000 0111', 'prova.due@esempio.it'], [CAMICIA], 'ritiro'],
  [23, 5, 'pagato', 'consegnato', 'vero', ['Roberta Marino', '333 000 0112', 'roberta.marino@esempio.it'], [{ ...CAMICIA, tessuto: 't0301', collo: 'club' }, { ...CAMICIA, tessuto: 't0501', collo: 'club' }], 'cinque', { ...NAPOLI, citta: 'Pozzuoli', cap: '80078' }, {}, 'SCONTO20', ['GLS', 'GLS0000112']],
  [29, 6, 'da_pagare', 'nuovo', 'prova', ['Prova Tre', '333 000 0113', 'prova.tre@esempio.it'], [CAMICIA], 'ritiro'],
  [34, 2, 'pagato', 'ritirato', 'vero', ['Gennaro Bianco', '333 000 0114', 'gennaro.bianco@esempio.it'], [{ ...CAMICIA, collo: 'diplomatico', tessuto: 't0102' }], 'ritiro'],
  [41, 4, 'pagato', 'consegnato', 'vero', ['Elena Galli', '333 000 0115', 'elena.galli@esempio.it'], [{ ...RICCA, quantita: '1' }], 'sette', { ...NAPOLI, citta: 'Caserta', cap: '81100', provincia: 'CE' }, {}, '', ['Poste', 'PT0000000115']],
  [48, 1, 'annullato', 'nuovo', '', ['Davide Fontana', '333 000 0116', 'davide.fontana@esempio.it'], [CAMICIA], 'ritiro', null, {}, 'BENVENUTO10'],
  [55, 3, 'pagato', 'consegnato', 'vero', ['Michele Ricci', '333 000 0117', 'michele.ricci@esempio.it'], [{ ...CAMICIA, quantita: '2', tessuto: 't0401' }], 'sette', NAPOLI, {}, '', ['BRT', '0123456789117']],
  [63, 8, 'pagato', 'ritirato', 'vero', ['Chiara Lombardi', '333 000 0118', 'chiara.lombardi@esempio.it'], [{ ...CAMICIA, tessuto: 't0302', collo: 'small' }], 'ritiro'],
  [72, 2, 'pagato', 'consegnato', 'vero', ['Stefano Moretti', '333 000 0119', 'stefano.moretti@esempio.it'], [{ ...CAMICIA, tessuto: 't0101' }, { ...CAMICIA, tessuto: 't0102' }, { ...CAMICIA, tessuto: 't0501' }], 'cinque', NAPOLI, { giro_collo: '39', torace: '52' }, '', ['SDA', 'SDA0000119']],
  [86, 5, 'pagato', 'consegnato', 'vero', ['Jürgen Probe', '+49 170 0000 0120', 'juergen.probe@esempio.it'], [{ ...CAMICIA, tessuto: 't0201', collo: 'francese' }], 'ue_quindici', { ...BERLINO, indirizzo: 'Probestraße 20', cap: '20095', citta: 'Hamburg' }, {}, '', ['DHL', 'JD0000000000000120']],
];

// gli id degli ordini: 32 cifre esadecimali, come quelli veri
const idFinto = (n) => `ba0c${String(n).padStart(28, '0')}`;
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const quando = (giorni, ore, piu = 0) => `strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${giorni} days', '-${ore} hours'${piu ? `, '+${piu} minutes'` : ''})`;
const ora = Date.now();
const righe = [
  '-- I dati finti di ordini, richieste e note del banco del backoffice: tutto inventato (indirizzi @esempio.it).',
  '-- Fatto da tools/banco/fai-ordini.mjs: non si scrive a mano.',
];

// (gli ordini sono scritti dal più nuovo: il numero cresce con la data, come sul sito vero, dove n è il contatore)
const idDi = new Map();
ORDINI.forEach(([giorni, ore, stato, avanzamento, pagamento, [nome, telefono, email], camicie, spedizione, indirizzo, piuMisure = {}, codice = '', spedito = null], i) => {
  const n = ORDINI.length - i;
  idDi.set(nome, idFinto(n));
  const id = idFinto(n);
  const numero = `E-2026-${String(n).padStart(6, '0')}`;
  const d = {
    camicie, ...MISURE, ...piuMisure, nome, telefono, email, spedizione, privacy: 'si',
    ...(indirizzo ? { ...indirizzo, destinatario: indirizzo.destinatario || nome } : {}),
  };
  const adesso = ora - (giorni * 24 + ore) * 3600e3;
  const sbagli = controllaOrdine(d);
  if (Object.keys(sbagli).length) throw new Error(`ordine finto ${n} non valido: ${JSON.stringify(sbagli)}`);
  const o = ordinePulito(d, { adesso, codice: codice ? CODICI[codice] : null });
  const t = perIlReparto(o.misure, tabella);
  const c = o.conti;
  const pagato = stato === 'pagato';
  const prova = pagamento === 'prova';
  const usato = c.codice && c.codice.applicato !== false ? c.codice.codice : '';
  const avanzato = avanzamento !== 'nuovo' ? quando(giorni - 1 > 0 ? giorni - 1 : 0, ore) : 'NULL';
  righe.push(`INSERT INTO ordini (n, id, numero, creato, aggiornato, stato, ordine, email, quantita, camicia_centesimi, spedizione_centesimi, totale_centesimi, taglia, sessione, pagamento, pagato, pagato_centesimi, email_pagamento, email_inviate, paese, codice, chiave_email, avanzamento, tracciamento, avanzato) VALUES (${[
    n, q(id), q(numero), quando(giorni, ore), quando(giorni, ore, 5), q(stato), q(JSON.stringify(o)), q(email), c.quantita, c.capi, c.spedizione || 0, c.totale,
    q(JSON.stringify({ taglia: t.taglia, riga: t.riga, variazioni: t.variazioni, daVerificare: t.daVerificare, motivi: t.motivi })),
    q(prova ? `prova:banco${n}` : `cs_finto_banco${n}`), q(pagato ? (prova ? 'prova' : `pi_finto_banco${n}`) : ''), pagato ? quando(giorni, ore, 4) : 'NULL', pagato ? c.totale : 'NULL',
    q(pagato && !prova ? email : ''), pagato ? 1 : 0, q(indirizzo?.paese || 'IT'), q(usato), q(email.toLowerCase()), q(pagato ? avanzamento : 'nuovo'),
    q(spedito ? spedito[1] : ''), pagato ? avanzato : 'NULL',
  ].join(', ')});`);
  // il corriere, nella colonna aggiunta da db/gestione-ordini.sql; e l'email al cliente già partita per gli ordini spediti o pronti
  if (spedito) righe.push(`UPDATE ordini SET corriere = ${q(spedito[0])} WHERE id = ${q(id)};`);
  if (pagato && ['spedito', 'consegnato', 'pronta', 'ritirato'].includes(avanzamento)) righe.push(`UPDATE ordini SET avvisato = ${avanzato} WHERE id = ${q(id)};`);
});

// le richieste: [giorni fa, ore fa, tipo, nome, telefono, email, gestita, giorno e fascia, messaggio, dettagli]
const RICHIESTE = [
  [0, 2, 'presa-misure', 'Vincenzo Caruso', '333 000 0201', 'vincenzo.caruso@esempio.it', 0, ['+5', 'Mattina'], 'Vorrei due camicie per una cerimonia.'],
  [1, 5, 'contatto', 'Martina Gallo', '333 000 0202', 'martina.gallo@esempio.it', 0, null, 'Buongiorno, la giacca blu della collezione c\'è in taglia 50?'],
  [2, 1, 'rivenditore', 'Laura Testa', '333 000 0203', 'laura.testa@esempio.it', 0, null, 'Abbiamo un negozio in centro.', { attivita: 'Bottega Esempio', citta: 'Salerno', nazione: 'Italia', interesse: ['Rivenditore Endero', 'Su misura per i miei clienti'], tipo_attivita: 'Negozio', partita_iva: '00000000000', profilo: '@bottegaesempio' }],
  [4, 3, 'presa-misure', 'Ciro Mancini', '333 000 0204', '', 0, ['+9', 'Pomeriggio'], ''],
  [6, 7, 'contatto', 'Fabio Serra', '333 000 0205', 'fabio.serra@esempio.it', 1, null, 'Fate anche camicie da donna?'],
  [9, 2, 'rivenditore', 'Peter Beispiel', '+49 151 0000 0206', 'peter.beispiel@esempio.it', 1, null, '', { attivita: 'Beispiel Moden', citta: 'Köln', nazione: 'Germania', interesse: ['Produzione conto terzi'], tipo_attivita: 'Brand' }],
  [12, 4, 'presa-misure', 'Andrea Villa', '333 000 0207', 'andrea.villa@esempio.it', 1, ['-10', 'Mattina'], 'Sono libero solo il venerdì.'],
  [18, 6, 'contatto', 'Nadia Costa', '333 000 0208', 'nadia.costa@esempio.it', 0, null, 'Vorrei regalare una camicia su misura: fate buoni regalo?'],
  [25, 1, 'rivenditore', 'Rocco Leone', '333 000 0209', 'rocco.leone@esempio.it', 0, null, 'Siamo agenti di zona.', { attivita: '', citta: 'Bari', nazione: 'Italia', interesse: ['Rivenditore Endero'], tipo_attivita: 'Agente' }],
  [31, 8, 'presa-misure', 'Alessio Riva', '333 000 0210', 'alessio.riva@esempio.it', 1, ['-25', 'Pomeriggio'], ''],
  [40, 3, 'contatto', 'Ilaria Fabbri', '333 000 0211', 'ilaria.fabbri@esempio.it', 1, null, 'Quanto tempo serve per una camicia su misura?'],
  [52, 5, 'rivenditore', 'Tommaso Neri', '333 000 0212', 'tommaso.neri@esempio.it', 1, null, '', { attivita: 'Neri Online', citta: 'Roma', nazione: 'Italia', interesse: ['Rivenditore Endero', 'Produzione conto terzi'], tipo_attivita: 'Negozio online', profilo: 'https://negozio.esempio.it' }],
  [61, 2, 'presa-misure', 'Raffaele Sorrentino', '333 000 0213', 'raffaele.sorrentino@esempio.it', 1, ['-55', 'Mattina'], ''],
  [77, 4, 'contatto', 'Giorgia Pellegrini', '333 000 0214', 'giorgia.pellegrini@esempio.it', 1, null, 'Avete un negozio a Napoli città?'],
  [88, 6, 'presa-misure', 'Emanuele Longo', '333 000 0215', 'emanuele.longo@esempio.it', 1, ['-80', 'Pomeriggio'], 'Mi servono quattro camicie.'],
];
const idRichiesta = new Map();
RICHIESTE.forEach(([giorni, ore, tipo, nome, telefono, email, gestita, quandoMisure, messaggio, dettagli = null], i) => {
  idRichiesta.set(nome, RICHIESTE.length - i);
  const giorno = quandoMisure ? `date('now', '${quandoMisure[0]} days')` : "''";
  const pagina = { 'presa-misure': '/camicie-su-misura/', contatto: '/dove-siamo/', rivenditore: '/diventa-rivenditore/' }[tipo];
  righe.push(`INSERT INTO richieste (id, creata, tipo, nome, telefono, email, giorno, fascia, messaggio, dettagli, pagina, paese, gestita) VALUES (${[
    RICHIESTE.length - i, quando(giorni, ore), q(tipo), q(nome), q(telefono), q(email), giorno, q(quandoMisure ? quandoMisure[1] : ''), q(messaggio), q(dettagli ? JSON.stringify(dettagli) : ''), q(pagina),
    q(/^\+49/.test(telefono) ? 'DE' : 'IT'), gestita,
  ].join(', ')});`);
});

// qualche nota interna
righe.push(`INSERT INTO note (tipo, rif, testo, email, quando) VALUES ('ordine', '${idDi.get('Hans Beispiel')}', 'Tessuto ordinato al fornitore, arriva giovedì.', 'prova@esempio.it', ${quando(4, 1)});`);
righe.push(`INSERT INTO note (tipo, rif, testo, email, quando) VALUES ('ordine', '${idDi.get('Antonio De Luca')}', 'Il cliente passa a ritirarle insieme.', 'secondo@esempio.it', ${quando(6, 2)});`);
righe.push(`INSERT INTO note (tipo, rif, testo, email, quando) VALUES ('richiesta', '${idRichiesta.get('Laura Testa')}', 'Richiamata: manda le foto del negozio.', 'prova@esempio.it', ${quando(1, 4)});`);

writeFileSync(join(RADICE, 'tools/banco/ordini.sql'), righe.join('\n') + '\n');
console.log(`tools/banco/ordini.sql: ${ORDINI.length} ordini, ${RICHIESTE.length} richieste, 3 note`);
