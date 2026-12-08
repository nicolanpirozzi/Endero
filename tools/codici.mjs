// I codici sconto finché non c'è il backoffice (proprietario, 2026-12-08: «Inserire sezione codice sconto»; i codici li
// creiamo noi finché il backoffice non c'è). Scrive nella tabella `codici` di D1 (db/codici.sql) con wrangler.
//
//   node tools/codici.mjs elenco                                  i codici, con quante volte sono stati usati
//   node tools/codici.mjs crea NATALE10 --percento 10             −10% sulle camicie
//   node tools/codici.mjs crea BENVENUTO --euro 15                −15 € sulle camicie
//   node tools/codici.mjs crea SPEDIZIONE --spedizione            spedizione gratuita
//        [--scadenza 2027-01-06] [--usi 100] [--minimo 150] [--uno] [--nota "a cosa serve"]
//        --scadenza: l'ultimo giorno buono (ora di Roma); --usi: quanti ordini al più; --minimo: euro di spesa sulle
//        camicie scontate, prima del codice; --uno: una volta sola per email
//   node tools/codici.mjs spegni NATALE10 | accendi NATALE10
//
// Di serie lavora su endero-sito (online): servono CLOUDFLARE_API_TOKEN=proxy-injected e CLOUDFLARE_ACCOUNT_ID. Con
// --locale lavora sul database del Worker in locale (npm run worker). Con --prova scrive solo la richiesta, senza mandarla.
import { spawnSync } from 'node:child_process';

const FORMA = /^[A-Z0-9][A-Z0-9-]{2,23}$/;   // la stessa di src/configuratore/ordine.mjs (FORMA_CODICE)
const [comando, ...resto] = process.argv.slice(2);
const opzioni = {};
const parole = [];
for (let i = 0; i < resto.length; i++) {
  const x = resto[i];
  if (!x.startsWith('--')) { parole.push(x); continue; }
  const nome = x.slice(2);
  if (['spedizione', 'uno', 'locale', 'prova'].includes(nome)) opzioni[nome] = true;
  else opzioni[nome] = resto[++i];
}
const fermati = (frase) => { console.error(frase); process.exit(1); };
const testo = (v) => `'${String(v).replace(/'/g, "''")}'`;

function esegui(sql) {
  const dove = opzioni.locale ? '--local' : '--remote';
  const argomenti = ['wrangler', 'd1', 'execute', 'endero-sito', dove, '--config', 'wrangler.sito.toml', '--json', '--command', sql];
  if (opzioni.prova) { console.log(sql); return []; }
  const r = spawnSync('npx', argomenti, { encoding: 'utf8', env: process.env });
  if (r.status !== 0) fermati(`wrangler non è riuscito:\n${r.stderr || r.stdout}`);
  try { return JSON.parse(r.stdout)[0]?.results || []; } catch { return []; }
}

function codiceDa(v) {
  const c = String(v || '').toUpperCase().replace(/\s+/g, '');
  if (!FORMA.test(c)) fermati(`«${v || ''}» non va bene: da 3 a 24 tra lettere, cifre e trattini, senza accenti.`);
  return c;
}

const euro = (c) => `${(c / 100).toLocaleString('it-IT', { minimumFractionDigits: c % 100 ? 2 : 0 })} €`;

if (comando === 'elenco') {
  const righe = esegui(`SELECT c.codice, c.tipo, c.valore, c.attivo, c.scadenza, c.usi_massimi, c.spesa_minima, c.uno_per_cliente, c.nota,
    (SELECT COUNT(*) FROM ordini o WHERE o.codice = c.codice AND o.stato = 'pagato') AS pagati
    FROM codici c ORDER BY c.creato DESC`);
  if (!righe.length && !opzioni.prova) console.log('Nessun codice.');
  for (const r of righe) {
    const quanto = r.tipo === 'percento' ? `−${r.valore}%` : r.tipo === 'importo' ? `−${euro(r.valore)}` : 'spedizione gratuita';
    const limiti = [r.scadenza && `fino al ${r.scadenza}`, r.usi_massimi && `${r.usi_massimi} usi`, r.spesa_minima && `da ${euro(r.spesa_minima)}`, r.uno_per_cliente && 'uno per cliente'].filter(Boolean).join(', ');
    console.log(`${r.attivo ? '  ' : '✕ '}${r.codice.padEnd(24)} ${quanto.padEnd(20)} ${String(r.pagati).padStart(4)} pagati  ${limiti}${r.nota ? `  · ${r.nota}` : ''}`);
  }
} else if (comando === 'crea') {
  const codice = codiceDa(parole[0]);
  let tipo, valore;
  if (opzioni.percento !== undefined) {
    tipo = 'percento';
    valore = Number(opzioni.percento);
    if (!Number.isInteger(valore) || valore < 1 || valore > 100) fermati('--percento: un numero intero da 1 a 100.');
  } else if (opzioni.euro !== undefined) {
    tipo = 'importo';
    valore = Math.round(Number(String(opzioni.euro).replace(',', '.')) * 100);
    if (!Number.isFinite(valore) || valore < 1) fermati('--euro: un importo più grande di zero, per esempio 15 o 12,50.');
  } else if (opzioni.spedizione) {
    tipo = 'spedizione';
    valore = 0;
  } else fermati('Scegli --percento N, --euro N oppure --spedizione.');
  const scadenza = opzioni.scadenza ?? null;
  if (scadenza !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(scadenza) || Number.isNaN(Date.parse(scadenza)))) fermati('--scadenza: AAAA-MM-GG, per esempio 2027-01-06.');
  const usi = opzioni.usi === undefined ? null : Number(opzioni.usi);
  if (usi !== null && (!Number.isInteger(usi) || usi < 1)) fermati('--usi: un numero intero da 1 in su.');
  const minimo = opzioni.minimo === undefined ? 0 : Math.round(Number(String(opzioni.minimo).replace(',', '.')) * 100);
  if (!Number.isFinite(minimo) || minimo < 0) fermati('--minimo: gli euro di spesa, per esempio 150.');
  const nota = String(opzioni.nota || '').slice(0, 200);
  esegui(`INSERT INTO codici (codice, tipo, valore, scadenza, usi_massimi, spesa_minima, uno_per_cliente, nota) VALUES (${testo(codice)}, ${testo(tipo)}, ${valore}, ${scadenza === null ? 'NULL' : testo(scadenza)}, ${usi === null ? 'NULL' : usi}, ${minimo}, ${opzioni.uno ? 1 : 0}, ${testo(nota)})`);
  console.log(opzioni.prova ? '(prova: niente mandato)' : `Creato ${codice}.`);
} else if (comando === 'spegni' || comando === 'accendi') {
  const codice = codiceDa(parole[0]);
  esegui(`UPDATE codici SET attivo = ${comando === 'accendi' ? 1 : 0}, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE codice = ${testo(codice)}`);
  console.log(opzioni.prova ? '(prova: niente mandato)' : `${codice} ${comando === 'accendi' ? 'acceso' : 'spento'}.`);
} else {
  fermati('Comandi: elenco · crea CODICE (--percento N | --euro N | --spedizione) [--scadenza AAAA-MM-GG] [--usi N] [--minimo N] [--uno] [--nota "…"] · spegni CODICE · accendi CODICE');
}
