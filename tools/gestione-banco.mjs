// Il banco di prova del backoffice, sul computer: il Worker vero (wrangler dev, con workerd) con un database e un
// archivio delle foto locali, riempiti di dati finti. Il codice per entrare non parte per email: si legge nei registri,
// e il banco lo scrive in <cartella>/codice.txt (lo legge tools/prova-gestione.mjs).
//
//   node build/costruisci.mjs && node tools/gestione-banco.mjs [porta] [--nuovo]
//
// Si entra con prova@esempio.it (e secondo@esempio.it). --nuovo rifà il database da zero. Ctrl+C per fermarlo.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const argomenti = process.argv.slice(2);
const porta = Number(argomenti.find((a) => /^\d+$/.test(a)) || 8790);
const nuovo = argomenti.includes('--nuovo');
export const CARTELLA = process.env.BANCO || join(tmpdir(), 'endero-banco');
export const GESTORI = ['prova@esempio.it', 'secondo@esempio.it'];

if (!existsSync(join(RADICE, 'dist/gestione/index.html')) || !existsSync(join(RADICE, 'worker/generato/contesto.json'))) {
  console.error('Prima: node build/costruisci.mjs');
  process.exit(1);
}
if (nuovo) rmSync(CARTELLA, { recursive: true, force: true });
mkdirSync(CARTELLA, { recursive: true });

// la configurazione: quella del sito di prova, con un database e un archivio locali
const config = join(RADICE, '.wrangler-banco.toml');
writeFileSync(config, readFileSync(join(RADICE, 'wrangler.prova.toml'), 'utf8')
  .replace(/database_id = "[^"]*"/, 'database_id = "banco-locale"')
  .replace(/^id = "[^"]*"/m, 'id = "banco-foto"')
  // (e un archivio riservato locale, vuoto: le prove ci mettono solo nomi inventati, come i nomi delle cartelle colori)
  .replace(/^id = "banco-foto".*$/m, '$&\n\n[[kv_namespaces]]\nbinding = "RISERVATO"\nid = "banco-riservato"')
  .replace('[observability]\nenabled = true', '')
  // (niente servizio di posta di endero-sito: sul computer il codice si legge nei registri)
  .replace(/^# il servizio di posta[^\n]*\n\[\[services\]\][\s\S]*?\n(?=\n|\[)/m, ''));
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, '--config', config, '--persist-to', CARTELLA], { cwd: RADICE, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
const sql = (file) => wrangler('d1', 'execute', 'DB', '--local', '--file', file);

if (!existsSync(join(CARTELLA, 'pronto'))) {
  console.log('Database nuovo…');
  sql(join(RADICE, 'db/schema.sql'));
  sql(join(RADICE, 'db/gestione.sql'));
  // le aggiunte di ogni parte del backoffice (db/gestione-*.sql, e le foto delle sezioni), in ordine di nome
  for (const f of execFileSync('ls', [join(RADICE, 'db')], { encoding: 'utf8' }).split('\n').filter((x) => /^(gestione-.+|foto-sezioni)\.sql$/.test(x)).sort()) sql(join(RADICE, 'db', f));
  // i dati finti: chi entra, e quello che le parti del backoffice aggiungono (tools/banco/*.sql)
  const finti = join(CARTELLA, 'finti.sql');
  writeFileSync(finti, GESTORI.map((e, i) => `INSERT OR IGNORE INTO gestori (email, nome) VALUES ('${e}', '${i ? 'Seconda persona' : 'Prova'}');`).join('\n') + '\n');
  sql(finti);
  for (const extra of existsSync(join(RADICE, 'tools/banco')) ? execFileSync('ls', [join(RADICE, 'tools/banco')], { encoding: 'utf8' }).split('\n').filter((x) => x.endsWith('.sql')) : []) sql(join(RADICE, 'tools/banco', extra));
  writeFileSync(join(CARTELLA, 'pronto'), new Date().toISOString());
}

const segreto = existsSync(join(CARTELLA, 'segreto')) ? readFileSync(join(CARTELLA, 'segreto'), 'utf8') : randomBytes(24).toString('hex');
writeFileSync(join(CARTELLA, 'segreto'), segreto);
const figlio = spawn('npx', ['wrangler', 'dev', '--config', config, '--persist-to', CARTELLA, '--local', '--port', String(porta), '--ip', '127.0.0.1',
  '--var', 'GESTIONE_LOCALE:1', '--var', `GESTIONE_SEGRETO:${segreto}`, '--show-interactive-dev-session=false'], { cwd: RADICE, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const leggi = (dati) => {
  const t = String(dati);
  process.stdout.write(t);
  for (const m of t.matchAll(/codice per (\S+): (\d{6})/g)) writeFileSync(join(CARTELLA, 'codice.txt'), `${m[1]} ${m[2]}\n`);
  if (/Ready on/.test(t)) console.log(`\nBackoffice: http://127.0.0.1:${porta}/gestione/  (entra con ${GESTORI[0]}; il codice è in ${join(CARTELLA, 'codice.txt')})`);
};
figlio.stdout.on('data', leggi);
figlio.stderr.on('data', leggi);
// npx, wrangler e workerd stanno in un gruppo loro: fermando il banco si ferma tutto il gruppo, così nessun workerd resta
// acceso sulla porta (revisione del 2026-12-09). Prima con calma, dopo 5 secondi per forza.
const alGruppo = (segnale) => { try { process.kill(-figlio.pid, segnale); } catch { /* già fermo */ } };
let fermando = false;
const ferma = () => {
  if (fermando) return;
  fermando = true;
  alGruppo('SIGINT');
  setTimeout(() => { alGruppo('SIGKILL'); rmSync(config, { force: true }); process.exit(0); }, 5000);
};
process.on('SIGINT', ferma);
process.on('SIGTERM', ferma);
figlio.on('exit', (c) => { alGruppo('SIGKILL'); rmSync(config, { force: true }); process.exit(c ?? 0); });
