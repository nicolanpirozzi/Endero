// Genera il sito in dist/: pagine HTML complete, script e stili compilati con esbuild, file per Google.
//
//   node build/costruisci.mjs              anteprima: pagine non indicizzabili (noindex, robots chiuso)
//   node build/costruisci.mjs --pubblico   messa online aperta a Google (endero.men): solo dopo l'ok del proprietario
//
// Variabili facoltative: TURNSTILE_SITE_KEY (chiave pubblica dell'antispam del modulo),
// URL_ANTEPRIMA (indirizzo provvisorio dell'anteprima, per esempio https://endero-anteprima.xxx.workers.dev).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { pagineDelSito, promoInCima } from './pagine.mjs';
import { controllaCondizioni } from '../src/pagine/condizioni.mjs';
import paginaGestione from '../src/pagine/gestione.mjs';
import { modulo as moduloTracciati } from '../tools/tracciati-logo.mjs';
import { INTESTAZIONI, IMPRONTA_SCRIPT_IN_LINEA } from '../worker/intestazioni.mjs';
import { fileRedirects } from '../worker/reindirizzamenti.mjs';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(RADICE, 'dist');
const pubblico = process.argv.includes('--pubblico');
const anteprima = !pubblico;
const lingua = 'it';

const leggi = (f) => JSON.parse(readFileSync(join(RADICE, 'contenuti', lingua, f), 'utf8'));
const sito = leggi('sito.json');
const testiHome = leggi('home.json');
const servizio = leggi('servizio.json');
const testi = {
  suMisura: leggi('su-misura.json'),
  cultura: leggi('chi-siamo.json'),
  rivenditori: leggi('diventa-rivenditore.json'),
  collezione: leggi('collezione.json'),
  doveSiamo: leggi('dove-siamo.json'),
  legale: leggi('legale.json'),
};
const prodotti = leggi('prodotti.json').prodotti;
// la barra della promozione in cima a ogni pagina (src/parti/telaio.mjs): solo se la promo è «attiva» e la sua «fine»
// (il primo istante in cui non vale più) non è ancora passata. Costruendo dopo la fine, la barra non c'è proprio.
const promo = existsSync(join(RADICE, 'contenuti', lingua, 'promo.json')) ? leggi('promo.json') : null;
if (promo?.attiva && Number.isNaN(Date.parse(promo.fine))) throw new Error(`promo.json: «fine» non è una data valida: "${promo.fine}"`);

function scrivi(percorso, contenuto) {
  const file = join(DIST, percorso);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contenuto);
}

// I suggerimenti di indirizzo di Google (più sotto, `suggerimenti`) su endero.men vogliono un secondo sì scritto apposta:
// lo stesso comando del sito di prova, copiato per sbaglio con URL_ANTEPRIMA=https://endero.men, accenderebbe Google sul
// sito vero e metterebbe le frasi su Google nell'informativa prima dell'ok del proprietario e del consulente (revisione
// del 2026-12-10). Il controllo sta qui, prima di svuotare dist/: un build rifiutato non lascia il sito a metà.
{
  let host = '';
  try { host = new URL(process.env.URL_ANTEPRIMA || '').hostname; } catch { /* nessun indirizzo */ }
  // (--pubblico è per definizione il build di endero.men aperto a Google, anche senza URL_ANTEPRIMA)
  if (process.env.SUGGERIMENTI_INDIRIZZO === '1' && (pubblico || /(^|\.)endero\.men$/.test(host)) && process.env.SUGGERIMENTI_SITO_OK !== '1') {
    throw new Error('SUGGERIMENTI_INDIRIZZO=1 con --pubblico o URL_ANTEPRIMA su endero.men: i suggerimenti di Google su endero.men vogliono l\'ok del proprietario e del consulente, e allora anche SUGGERIMENTI_SITO_OK=1');
  }
}
const inizio = performance.now();
// il logo delle pagine viene da brand/logo/tracciati.mjs: deve corrispondere ai disegni
if (readFileSync(join(RADICE, 'brand/logo/tracciati.mjs'), 'utf8') !== moduloTracciati()) throw new Error('brand/logo/tracciati.mjs non corrisponde ai disegni del logo: node tools/tracciati-logo.mjs');
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1 · file pronti: film dell'apertura e carattere
cpSync(join(RADICE, 'public'), DIST, { recursive: true });

// 2 · script e stili, con l'impronta nel nome così si possono tenere in cache per sempre
// lo script e il foglio del configuratore si caricano solo nella sua pagina
const ENTRATE = {
  sito: 'src/sito.js', apertura: 'src/apertura/apertura.js', stile: 'src/stili/sito.css',
  configuratore: 'src/configuratore/configuratore.js', 'stile-configuratore': 'src/configuratore/configuratore.css',
  // il backoffice (/gestione/): solo la sua pagina li carica
  gestione: 'src/gestione/gestione.js', 'stile-gestione': 'src/gestione/gestione.css',
};
// I testi (contenuti/**/*.json) entrano negli script senza le voci che cominciano per «_»: sono note di lavoro
// (parole del proprietario, interpretazioni nostre) e chi apre lo script del sito non deve leggerle (revisione del 2026-11-26)
const senzaNote = (v) => (Array.isArray(v) ? v.map(senzaNote)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')).map(([k, x]) => [k, senzaNote(x)])) : v);
const testiSenzaNote = {
  name: 'testi-senza-note',
  setup(b) {
    b.onLoad({ filter: /[\\/]contenuti[\\/].*\.json$/ }, (a) => ({ contents: JSON.stringify(senzaNote(JSON.parse(readFileSync(a.path, 'utf8')))), loader: 'json' }));
  },
};
const esito = await build({
  absWorkingDir: RADICE,
  plugins: [testiSenzaNote],
  entryPoints: ENTRATE,
  outdir: join(DIST, 'risorse'),
  entryNames: '[name]-[hash]',
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2020', 'safari15'],
  external: ['/font/*', '/film/*'],
  metafile: true,
  logLevel: 'warning',
});
const risorsa = {};
for (const [file, info] of Object.entries(esito.metafile.outputs)) {
  if (!info.entryPoint) continue;
  const nome = Object.keys(ENTRATE).find((n) => ENTRATE[n] === info.entryPoint);
  risorsa[nome] = '/' + relative(DIST, join(RADICE, file)).split('\\').join('/');
}

const turnstile = process.env.TURNSTILE_SITE_KEY || '';
// il pagamento di prova (worker/ordine.mjs): la pagina lo dice al passo Pagamento e nel grazie. Va con PAGAMENTO_PROVA = "1"
// nelle variabili del Worker (wrangler.sito.toml); quando arriva Stripe si toglie da tutti e due
const pagamentoProva = process.env.PAGAMENTO_PROVA === '1';
// URL_ANTEPRIMA: l'indirizzo provvisorio su cui va l'anteprima (per l'immagine nella scheda del link)
const origineAnteprima = (process.env.URL_ANTEPRIMA || '').replace(/\/$/, '');
/** Larghezza e altezza di un JPEG di public/, lette dal file: servono ai social per mostrare grande l'anteprima del link. */
const misureLette = new Map();
function misure(indirizzo) {
  if (misureLette.has(indirizzo)) return misureLette.get(indirizzo);
  let esito = null;
  const file = join(RADICE, 'public', indirizzo.split('?')[0]);
  if (/\.jpe?g$/i.test(file) && existsSync(file)) {
    const b = readFileSync(file);
    // si scorrono i segmenti del JPEG fino a quello che porta le misure (SOF0…SOF15, esclusi quelli che non lo sono)
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const tipo = b[i + 1], lungo = b.readUInt16BE(i + 2);
      if (tipo >= 0xc0 && tipo <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(tipo)) { esito = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; break; }
      i += 2 + lungo;
    }
  }
  misureLette.set(indirizzo, esito);
  return esito;
}
// Un file di public/ con la sua versione nell'indirizzo (l'impronta del contenuto): rifatto, va riscaricato.
const versionato = (percorso) => {
  const file = join(RADICE, 'public', percorso);
  return existsSync(file) ? `/${percorso}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}` : '';
};
// L'indirizzo di consegna (2026-12-10). I dati del CAP italiano per l'avviso morbido (tools/dati-cap.py; la pagina li
// scarica solo quando servono: src/configuratore/avviso-cap.js) valgono ovunque. I suggerimenti di Google mentre si
// scrive la via (src/configuratore/indirizzo.js, worker/indirizzo.mjs) solo con SUGGERIMENTI_INDIRIZZO=1, la stessa
// variabile del Worker: sul sito di prova sì (wrangler.prova.toml), su endero.men no finché il proprietario non li prova
// e il consulente non dà l'ok. Con l'interruttore acceso la pagina ha il logo «Google Maps» (public/marchi/, il file
// bianco del pacchetto ufficiale di Google, senza modifiche: si usa solo lì, alto tra 16 e 19 px) e l'informativa e le
// condizioni di vendita dicono di Google ({{google|…}} in contenuti/it/legale.json).
const capDati = versionato('dati/cap-it.json');
const suggerimenti = process.env.SUGGERIMENTI_INDIRIZZO === '1';
const logoGoogle = versionato('marchi/google-maps-bianco.svg');
if (suggerimenti && !logoGoogle) throw new Error('manca public/marchi/google-maps-bianco.svg: senza il logo di Google i suggerimenti non si mostrano');
const base = { css: [risorsa.stile], js: [risorsa.sito], turnstile, origineAnteprima, misure, pagamentoProva, capDati, suggerimenti, logoGoogle };

// le foto vere di Endero (tools/comprimi-foto.py): per ogni cartella, le grandezze di ogni foto e, per ogni foto,
// un'impronta di tutte le sue grandezze, che va in fondo al suo indirizzo: se una foto si rifà chi torna non vede
// quella vecchia rimasta nel browser. L'impronta è della foto e non della cartella: aggiungendone una, gli indirizzi
// delle altre non cambiano, e Google non deve rileggerle tutte.
sito.foto = {};
for (const cartella of existsSync(join(RADICE, 'public/foto')) ? readdirSync(join(RADICE, 'public/foto')) : []) {
  const dove = join(RADICE, 'public/foto', cartella);
  if (!existsSync(join(dove, 'foto.json'))) continue;
  const indice = JSON.parse(readFileSync(join(dove, 'foto.json'), 'utf8'));
  const impronte = {};
  for (const nome of readdirSync(dove).sort()) {
    const foto = (nome.match(/^(.+)-[ov]-\d+\.(?:avif|webp)$/) || [])[1];
    if (foto && indice[foto]) (impronte[foto] ||= createHash('sha256')).update(nome).update(readFileSync(join(dove, nome)));
  }
  sito.foto[cartella] = { cartella: `/foto/${cartella}/`, indice, versioni: Object.fromEntries(Object.entries(impronte).map(([foto, i]) => [foto, i.digest('hex').slice(0, 10)])) };
}
// i video dell'apertura (tools/prepara-video.py): la stessa impronta, per lo stesso motivo
sito.video = {};
if (existsSync(join(RADICE, 'public/video'))) {
  const dove = join(RADICE, 'public/video');
  const impronta = createHash('sha256');
  for (const nome of readdirSync(dove).sort()) impronta.update(nome).update(readFileSync(join(dove, nome)));
  sito.video = { cartella: '/video/', file: readdirSync(dove), versione: impronta.digest('hex').slice(0, 10) };
}

// la camicia del configuratore (serve anche alla pagina iniziale, che ne mostra l'immagine ferma). L'immagine ferma c'è sempre; i pezzi che si muovono,
// se i loro file mancano, la pagina ne fa a meno. Ogni file porta la sua versione nell'indirizzo: il browser li tiene
// in memoria una settimana, e rifatti vanno riscaricati.
const conVersione = (nome) => {
  const file = join(RADICE, 'public/camicia', nome);
  return existsSync(file) ? `/camicia/${nome}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}` : '';
};
const camicia = { stile: risorsa['stile-configuratore'], script: risorsa.configuratore,
  ferma: { computer: conVersione('ferma.webp'), computer2x: conVersione('ferma-2x.webp'), telefono: conVersione('ferma-telefono.webp'), telefono2x: conVersione('ferma-telefono-2x.webp') } };
// i tre pezzi della camicia che si muove (src/configuratore/leggera.js), fatti da camicia/leggera/
if (existsSync(join(RADICE, 'public/camicia/leggera/leggera.json'))) {
  camicia.leggera = '/camicia/leggera/';
  // l'impronta di tutta la cartella: se i pezzi si rifanno, chi torna non si ritrova i vecchi rimasti nel browser
  const impronta = createHash('sha256');
  for (const nome of readdirSync(join(RADICE, 'public/camicia/leggera')).sort()) impronta.update(nome).update(readFileSync(join(RADICE, 'public/camicia/leggera', nome)));
  camicia.leggeraV = impronta.digest('hex').slice(0, 10);
}
// La guida alle misure (src/configuratore/guida.js). Dal 2026-12-04 lavora sulla camicia stesa su un tavolo
// (camicia/tavolo/: `produci.py monta` scrive tavolo.json con i nomi dei file, `linee.py` le linee tratteggiate):
// immagini ferme davanti e dietro in su, il film che la porta dalla gruccia al tavolo, il giro sul tavolo, le viste
// nitide per lo zoom, il tavolo vuoto che fa da velo. Se manca, entrando in un campo di misura non succede niente.
if (existsSync(join(RADICE, 'public/camicia/tavolo/tavolo.json')) && existsSync(join(RADICE, 'public/camicia/tavolo/guide.json'))) {
  const T = JSON.parse(readFileSync(join(RADICE, 'public/camicia/tavolo/tavolo.json'), 'utf8'));
  const v = (nome) => (nome ? conVersione('tavolo/' + nome) : '');
  const F = T.file || {}, N = T.nitide || {};
  const tavolo = {
    guide: conVersione('tavolo/guide.json'),
    davanti: v(F.davanti), davanti2x: v(F['davanti-2x']), telefono: v(F['davanti-telefono']), telefono2x: v(F['davanti-telefono-2x']),
    dietro: v(F.dietro), dietro2x: v(F['dietro-2x']),
    stendi: v(F.stendi), stendiTelefono: v(F['stendi-telefono']), giro: v(F.giro), ritorno: v(F.ritorno),
    nitida: v(N.davanti), nitidaDietro: v(N.dietro), riquadro: T.riquadro,
    vuoto: v(T.vuoto?.file), vuotoRiquadro: T.vuoto?.riquadro, ombra: T.ombra,
  };
  // (solo ciò che c'è: una voce vuota la pagina la prenderebbe per un indirizzo)
  camicia.tavolo = Object.fromEntries(Object.entries(tavolo).filter(([, x]) => x));
  if (!camicia.tavolo.davanti || !camicia.tavolo.guide) delete camicia.tavolo;
}
if (!camicia.tavolo) console.warn('  attenzione: manca public/camicia/tavolo/ (camicia/tavolo/produci.py e linee.py): il passo Misure resta senza guida');
// la camicia appesa a grandezza quadrupla, solo nel suo riquadro (camicia/guide/nitide.py): per i dettagli da vicino
// del passo Camicia (vesti.js)
if (existsSync(join(RADICE, 'public/camicia/nitide/nitide.json'))) {
  const n = JSON.parse(readFileSync(join(RADICE, 'public/camicia/nitide/nitide.json'), 'utf8'));
  camicia.nitide = { davanti: conVersione('nitide/davanti.webp'), riquadro: n.riquadro, fotogramma: n.fotogramma };
}
// ciò che cambia sulla camicia mentre si configura (src/configuratore/vesti.js): colli, taschino, iniziali e le parti
// da evidenziare con lo zoom, calcolati da camicia/opzioni/
camicia.opzioni = conVersione('opzioni/opzioni.json');
// la trama per tingere la camicia del tessuto scelto e i campioni dei tessuti (camicia/opzioni/trame.py)
camicia.trame = conVersione('opzioni/trame.json');
if (!camicia.ferma.computer || !camicia.ferma.telefono) throw new Error('mancano public/camicia/ferma.webp e ferma-telefono.webp: si rifanno con camicia/film/monta.py');
if (!camicia.leggera) console.warn('  attenzione: manca public/camicia/leggera/, il configuratore mostra solo la camicia ferma');
const testiConfiguratore = leggi('configuratore.json');
// le condizioni di vendita dicono i prezzi, gli sconti, la promo e le spedizioni dei file: se uno di questi cambia e le
// condizioni no, il build si ferma (src/pagine/condizioni.mjs)
controllaCondizioni(testi.legale.condizioni, testiConfiguratore, promo);
// i tessuti tra cui si sceglie (tools/tessuti.py): nomi inventati, i nomi veri delle cartelle colori non stanno qui
const tessuti = existsSync(join(RADICE, 'contenuti/it/tessuti.json')) ? leggi('tessuti.json') : { tessuti: [] };
// i campioni piccoli della scheda del su misura in pagina iniziale (tools/campioni-scheda.py)
// (con il nome che il tessuto ha sul sito, per la descrizione dell'immagine)
// Un campione che non c'è si dice subito: altrimenti sparirebbe dalla scheda in silenzio (revisione del 2026-11-27)
camicia.campioni = (testiHome.porta_su_misura?.scelte?.campioni || []).map((id) => {
  const tessuto = tessuti.tessuti.find((t) => t.id === id);
  if (!tessuto) throw new Error(`home.json, porta_su_misura.scelte.campioni: il tessuto ${id} non è in tessuti.json`);
  const src = conVersione(`tessuti/mini/${id}.webp`);
  if (!src) throw new Error(`manca public/camicia/tessuti/mini/${id}.webp: si rifà con python3 tools/campioni-scheda.py`);
  return { src, nome: tessuto.nome };
});

// 3 · pagine
/**
 * Quando è cambiato l'ultima volta il contenuto di una pagina: la data dell'ultimo commit dei suoi testi (i nomi
 * semplici stanno in contenuti/<lingua>/) e degli elenchi delle sue foto (i percorsi che cominciano con public/).
 * Un cambio di grafica non la sposta: a Google interessa quando è cambiato ciò che si legge. Serve la cronologia
 * intera di git: con una copia parziale del repository tutte le pagine prenderebbero la stessa data.
 */
function ultimaModifica(file) {
  try {
    return execFileSync('git', ['log', '-1', '--format=%cs', '--', ...file.map((f) => (f.startsWith('public/') ? f : join('contenuti', lingua, f)))], { cwd: RADICE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return ''; }
}
/**
 * Le immagini di una pagina, per la mappa del sito: le foto di Endero (public/foto/) e la camicia del configuratore
 * (public/camicia/), ognuna una volta e con lo stesso indirizzo che ha nella pagina, impronta compresa.
 */
// (i campioni dei tessuti della finestra del configuratore no: sono centinaia di ritagli, non foto da trovare su Google)
const fotoDi = (html) => [...new Set([...html.matchAll(/<img\b[^>]*\bsrc="(\/(?:foto|camicia(?!\/tessuti\/))\/[^"]+)"/g)].map((m) => m[1]))];
// la mappa del sito: per ogni pagina l'indirizzo, la data dell'ultima modifica dei suoi testi e le sue foto
const pagine = [];
// le misure delle immagini lette dalle pagine (per le anteprime dei link): il Worker le ritrova nel contesto
const misureViste = {};
const contesto = { sito, promo, testiHome, servizio, testi, prodotti, testiConfiguratore, tessuti, camicia, risorsa, anteprima,
  base: { ...base, misure: (indirizzo) => (misureViste[indirizzo] = misure(indirizzo)) } };
for (const p of pagineDelSito(contesto, Date.now())) {
  scrivi(p.file, p.html);
  if (p.mappa) pagine.push({ percorso: p.percorso, modificata: p.fonti.length ? ultimaModifica(p.fonti) : '', foto: fotoDi(p.html) });
}
// Tutto ciò con cui le pagine si sono fatte, per il Worker (worker/pagine.mjs), che le rifà quando dal backoffice cambia
// qualcosa: lo stesso build, quindi gli stessi script, stili e foto. Non va nel repository (.gitignore): si rifà a ogni
// build, e wrangler lo mette nel Worker a ogni pubblicazione.
// la pagina del backoffice: un guscio senza dati, fuori dalla mappa del sito (i dati li danno le API a chi è entrato)
scrivi('gestione/index.html', paginaGestione({ css: risorsa['stile-gestione'], js: risorsa.gestione }));
mkdirSync(join(RADICE, 'worker/generato'), { recursive: true });
writeFileSync(join(RADICE, 'worker/generato/contesto.json'), JSON.stringify({ ...contesto, base: { ...base, misure: misureViste } }));

// 4 · il logo vettoriale, dal disegno approvato. Le icone quadrate e il logo in PNG per Google stanno già in public/:
// li fa tools/icone.js dallo stesso disegno, e si rifanno solo se il logo cambia.
const svg = (nome, colore) => readFileSync(join(RADICE, 'brand/logo', `endero-${nome}.svg`), 'utf8').replace(/currentColor/g, colore);
scrivi('logo.svg', svg('completo', '#0f285e'));

// 5 · file per i motori di ricerca. In anteprima il sito resta chiuso.
scrivi('robots.txt', anteprima
  ? 'User-agent: *\nDisallow: /\n'
  : `User-agent: *\nAllow: /\n\nSitemap: ${sito.dominio}/sitemap.xml\n`);
// La mappa dice a Google quali pagine ci sono, quando sono cambiate i loro testi e quali foto contengono
// (le foto contano: chi cerca un capo spesso cerca per immagini).
const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
scrivi('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${pagine.map((p) => `  <url>
    <loc>${xml(sito.dominio + p.percorso)}</loc>${p.modificata ? `\n    <lastmod>${p.modificata}</lastmod>` : ''}${p.foto.map((f) => `\n    <image:image><image:loc>${xml(sito.dominio + f)}</image:loc></image:image>`).join('')}
  </url>`).join('\n')}
</urlset>
`);

// 6 · reindirizzamenti: vecchi indirizzi PrestaShop e /storia/ (elenco in worker/reindirizzamenti.mjs)
scrivi('_redirects', fileRedirects());

// 7 · intestazioni per Cloudflare: cache lunga per i file con l'impronta, sicurezza per tutti
// l'unico script in linea delle pagine deve corrispondere all'impronta ammessa dalla Content-Security-Policy
const inLinea = readFileSync(join(DIST, 'index.html'), 'utf8').match(/<script>([^<]*)<\/script>/)?.[1] ?? '';
const impronta = 'sha256-' + createHash('sha256').update(inLinea).digest('base64');
if (impronta !== IMPRONTA_SCRIPT_IN_LINEA) throw new Error(`Lo script in linea è cambiato: aggiornare IMPRONTA_SCRIPT_IN_LINEA in worker/intestazioni.mjs a '${impronta}'`);

scrivi('_headers', `/*
${Object.entries(INTESTAZIONI).map(([nome, valore]) => `  ${nome}: ${valore}`).join('\n')}
${anteprima ? '  X-Robots-Tag: noindex, nofollow\n' : ''}
/risorse/*
  Cache-Control: public, max-age=31536000, immutable

/font/*
  Cache-Control: public, max-age=31536000, immutable

/film/*
  Cache-Control: public, max-age=604800

/camicia/*
  Cache-Control: public, max-age=604800

/video/*
  Cache-Control: public, max-age=604800

/foto/*
  Cache-Control: public, max-age=604800

/dati/*
  Cache-Control: public, max-age=604800

/marchi/*
  Cache-Control: public, max-age=604800
`);

console.log(`${pagine.length} pagine generate in dist/ (${anteprima ? 'anteprima, non indicizzabile' : 'pubblico'}) in ${Math.round(performance.now() - inizio)} ms`);
if (promo) console.log(`  barra «${promo.nome}»: ${promoInCima(promo, Date.now()) ? `in cima a ogni pagina fino a ${promo.fine}` : promo.attiva ? 'finita, non c\'è' : 'spenta («attiva»: false)'}`);
for (const [nome, file] of Object.entries(risorsa)) console.log(`  ${nome.padEnd(9)} ${file}`);
