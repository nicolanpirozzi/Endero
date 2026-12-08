// Chi può entrare nel backoffice (/gestione): scrive le email nel database del Worker, una volta. Le email si passano
// qui da riga di comando e finiscono SOLO nel database: mai nel repository, che è pubblico (proprietario, 2026-12-08).
// Dopo, le persone si aggiungono e si tolgono dal backoffice stesso (sezione «Utenti»).
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node tools/gestori.mjs <configurazione> <database> email[=Nome] [email[=Nome] …]
//   per esempio: node tools/gestori.mjs wrangler.prova.toml endero-prova uno@esempio.it=Nicola due@esempio.it
//
// Mostra l'elenco che c'è già prima di scrivere; un'email che c'è già resta com'è (si riaccende, se era spenta).
import { execFileSync } from 'node:child_process';

const [config, database, ...voci] = process.argv.slice(2);
const EMAIL = /^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/;
if (!config || !database || !voci.length) {
  console.error('Uso: node tools/gestori.mjs <configurazione> <database> email[=Nome] …');
  process.exit(1);
}
const gestori = voci.map((v) => {
  const [email, nome = ''] = v.split('=');
  return { email: email.trim().toLowerCase(), nome: nome.trim().replace(/'/g, '’').slice(0, 60) };
});
const sbagliate = gestori.filter((g) => !EMAIL.test(g.email));
if (sbagliate.length) { console.error('Email non valide:', sbagliate.map((g) => g.email).join(', ')); process.exit(1); }

const d1 = (comando) => execFileSync('npx', ['wrangler', 'd1', 'execute', database, '--remote', '--config', config, '--json', '--command', comando], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const prima = JSON.parse(d1('SELECT email, nome, attivo FROM gestori ORDER BY creato'))[0].results;
console.log(`Prima: ${prima.length} ${prima.length === 1 ? 'persona' : 'persone'}${prima.length ? ' (' + prima.map((g) => g.email + (g.attivo ? '' : ', spenta')).join('; ') + ')' : ''}`);
const sql = gestori.map((g) => `INSERT INTO gestori (email, nome, attivo) VALUES ('${g.email}', '${g.nome}', 1) ON CONFLICT (email) DO UPDATE SET attivo = 1`).join('; ');
d1(sql);
const dopo = JSON.parse(d1('SELECT email, nome, attivo FROM gestori ORDER BY creato'))[0].results;
console.log(`Dopo: ${dopo.length} (${dopo.map((g) => g.email + (g.attivo ? '' : ', spenta')).join('; ')})`);
