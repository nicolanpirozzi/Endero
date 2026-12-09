// Controlla le email dei moduli (worker/email.mjs) senza spedire niente: Resend è finto.
//
//   node tools/prova-email.mjs
//
// Il file del Worker importa i testi JSON come fa Cloudflare: qui lo si impacchetta con esbuild prima di provarlo.
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const RADICE = fileURLToPath(new URL('..', import.meta.url));

const cartella = mkdtempSync(join(tmpdir(), 'prova-email-'));
const uscita = join(cartella, 'email.mjs');
await build({ entryPoints: [fileURLToPath(new URL('../worker/email.mjs', import.meta.url))], bundle: true, format: 'esm', platform: 'neutral', outfile: uscita, logLevel: 'silent' });
const { perEndero, perCliente, avvisa, righe } = await import(pathToFileURL(uscita).href);

let passati = 0;
const falliti = [];
function controlla(nome, vero, dettaglio = '') {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
}

const contatto = { tipo: 'contatto', nome: 'Mario Rossi', telefono: '333 1234567', email: 'mario@esempio.it', giorno: '', fascia: '', messaggio: 'Vorrei sapere\ndegli orari.', dettagli: '', pagina: '/dove-siamo/', paese: 'IT' };
const rivenditore = { tipo: 'rivenditore', nome: 'Anna <b>Bianchi</b>', telefono: '+39 081 000000', email: 'anna@negozio.it', giorno: '', fascia: '', messaggio: '', pagina: '/diventa-rivenditore/', paese: 'IT',
  dettagli: JSON.stringify({ citta: 'Napoli', nazione: 'Italia', interesse: ['Rivenditore Endero', 'Conto terzi'], attivita: 'Bottega & Co' }) };

console.log('Email a Endero');
let e = perEndero(contatto);
controlla('l\'oggetto dice tipo e nome', e.oggetto === 'Nuova richiesta dal sito · Messaggio · Mario Rossi', e.oggetto);
controlla('il testo ha nome, telefono, email e messaggio', /Nome: Mario Rossi/.test(e.testo) && /Telefono: 333 1234567/.test(e.testo) && /mario@esempio\.it/.test(e.testo) && /Vorrei sapere\ndegli orari/.test(e.testo));
controlla('dice come rispondere al cliente', /Rispondendo a questa email scrivi direttamente a mario@esempio\.it/.test(e.testo));
controlla('le voci vuote non ci sono', !/Giorno preferito/.test(e.testo) && !/Fascia oraria/.test(e.testo));
e = perEndero(rivenditore);
controlla('rivenditore: ci sono città, Paese, interesse e negozio con le etichette della pagina (senza «facoltativo»)', /Città: Napoli/.test(e.testo) && /Paese: Italia/.test(e.testo) && /Rivenditore Endero, Conto terzi/.test(e.testo) && /Negozio o brand: Bottega & Co/.test(e.testo) && !/facoltativ/.test(e.testo), e.testo.slice(0, 300));
controlla('rivenditore: nell\'HTML i dati del cliente non diventano codice', !/<b>Bianchi<\/b>/.test(e.html) && /&lt;b&gt;Bianchi&lt;\/b&gt;/.test(e.html) && /Bottega &amp; Co/.test(e.html));
controlla('l\'oggetto non ha a capo', !/[\r\n]/.test(perEndero({ ...contatto, nome: 'Mario\r\nBcc: x@y.z' }).oggetto));
controlla('senza email: si dice di richiamare al telefono', /al telefono/.test(perEndero({ ...contatto, email: '' }).testo));
controlla('le righe seguono l\'ordine del modulo', righe(contatto).map((x) => x[0]).join() === 'Nome,Telefono,Email,Messaggio,Pagina del sito,Collegato da', righe(contatto).map((x) => x[0]).join());

console.log('Conferma al cliente');
let c = perCliente(contatto);
controlla('saluta con il nome e dice cosa succede', /^Ciao Mario,/.test(c.testo) && /ti rispondiamo/.test(c.testo), c.testo);
controlla('dà i contatti confermati: WhatsApp come link, email della sede', /wa\.me\/393338548712/.test(c.testo) && /info@endero\.men/.test(c.testo));
controlla('rivenditore: parla di listino e condizioni', /listino e condizioni/.test(perCliente(rivenditore).testo));
controlla('presa misure: parla dell\'appuntamento', /appuntamento/.test(perCliente({ ...contatto, tipo: 'presa-misure' }).testo));
controlla('poche parole prima del riepilogo (meno di 30)', c.testo.split('\n\n')[0].split(/\s+/).length < 30, c.testo.split('\n\n')[0]);

console.log('Aspetto (2026-11-25: foto in cima, tasti, riepilogo, sede e Instagram in fondo)');
const tipi = { contatto, 'presa-misure': { ...contatto, tipo: 'presa-misure', giorno: '2026-12-01', fascia: 'Pomeriggio' }, rivenditore };
for (const [tipo, r] of Object.entries(tipi)) {
  const a = perEndero(r), b = perCliente(r);
  controlla(`${tipo}: la foto del suo tipo in cima, dal sito vero, con il testo alternativo`, [a.html, b.html].every((h) => new RegExp(`https://endero\\.men/email/testata-${tipo}-\\d+\\.jpg" width="600" alt="Endero"`).test(h)));
  controlla(`${tipo}: in fondo sede con la mappa, WhatsApp, Instagram e la società`, [a.html, b.html].every((h) => /Viale del Toro 22/.test(h) && /google\.com\/maps/.test(h) && /wa\.me\/393338548712/.test(h) && /instagram\.com\/endero_official/.test(h) && /08887031212/.test(h)));
}
let h = perEndero(contatto).html;
controlla('a Endero: tasti WhatsApp (col numero del cliente e un messaggio pronto), Chiama ed Email', /href="https:\/\/wa\.me\/393331234567\?text=Ciao%20Mario%2C/.test(h) && /href="tel:\+393331234567"/.test(h) && /href="mailto:mario@esempio\.it\?subject=/.test(h));
h = perEndero({ ...contatto, email: '' }).html;
controlla('a Endero, senza email del cliente: niente tasto email', !/mailto:/.test(h) && /tel:/.test(h));
h = perEndero({ ...contatto, telefono: '+44 20 7946 0958' }).html;
controlla('a Endero, numero straniero: WhatsApp e Chiama col suo prefisso', /wa\.me\/442079460958/.test(h) && /tel:\+442079460958/.test(h));
h = perEndero({ ...contatto, telefono: 'non so' }).html;
controlla('a Endero, numero illeggibile: niente tasti WhatsApp e Chiama (il numero resta nella richiesta)', !/wa\.me\/(?!393338548712)/.test(h) && !/tel:/.test(h) && /non so/.test(h));
h = perEndero(contatto).html;
controlla('a Endero: arrivo con giorno e ora, e il Paese per nome', /Arrivata dal sito .+ alle \d{2}:\d{2}\./.test(h) && />Italia</.test(h));
h = perCliente(tipi['presa-misure']).html;
controlla('al cliente: il riepilogo senza le voci tecniche, il giorno scritto per esteso', /Cosa ci hai mandato/.test(h) && /martedì 1 dicembre 2026/.test(h) && !/Pagina del sito/.test(h) && !/Collegato da/.test(h));
controlla('al cliente: tasto WhatsApp verso Endero con un messaggio pronto, e il rimando al su misura', /href="https:\/\/wa\.me\/393338548712\?text=Ciao%20Endero/.test(h) && /href="https:\/\/endero\.men\/camicie-su-misura\/"/.test(h));
controlla('al cliente: il rimando giusto per ogni tipo', /endero\.men\/collezione\//.test(perCliente(contatto).html) && /endero\.men\/collezione\//.test(perCliente(rivenditore).html));
h = perCliente(rivenditore).html;
controlla('al cliente: i dati scritti dal cliente restano testo anche nel riepilogo', !/<b>Bianchi<\/b>/.test(h) && /&lt;b&gt;Bianchi/.test(h));
controlla('a Endero: un messaggio su più righe resta su più righe', /Vorrei sapere<br>degli orari/.test(perEndero(contatto).html));
controlla('al cliente: nel riepilogo niente testo libero (messaggio, negozio, sito), che partirebbe verso un indirizzo non verificato', !/Vorrei sapere/.test(perCliente(contatto).html) && !/Bottega/.test(perCliente(rivenditore).html) && /Napoli/.test(perCliente(rivenditore).html) && /Conto terzi/.test(perCliente(rivenditore).html));
h = perEndero({ ...contatto, telefono: '081 123 4567' }).html;
controlla('a Endero, numero fisso: niente WhatsApp, «Chiama» diventa il tasto pieno', !/wa\.me\/39081/.test(h) && /tel:\+390811234567/.test(h) && /background:#0f285e;mso-padding-alt:15px 26px;"><a href="tel:/.test(h));
h = perEndero({ ...contatto, email: "o'brien+x@esempio.it" }).html;
controlla('a Endero: l\'email nel link mailto è codificata (nessun carattere aggiunge destinatari)', /mailto:o&#39;brien%2Bx@esempio\.it\?subject=/.test(h));
h = perCliente(contatto).html;
controlla('al cliente: l\'anteprima in casella comincia con il saluto ed è seguita da spazio vuoto', /mso-hide:all;">Ciao Mario, grazie/.test(h) && (h.match(/&#8199;&#847;/g) || []).length >= 80);
controlla('Outlook per Windows: tabella fantasma a 600, carattere del sito solo dove ci sono le media query, Arial per Outlook', /<!--\[if mso\]><table role="presentation" width="600"/.test(h) && /@media screen \{ @font-face/.test(h) && /\[if mso\]><style>td, p/.test(h));
controlla('iPhone: numeri e indirizzi riconosciuti restano del colore del testo', /a\[x-apple-data-detectors\]/.test(h));
controlla('i tasti sono tabelle con il link dentro (Outlook dà spazio alle celle, non ai link)', (h.match(/class="tasto"/g) || []).length === 2 && /<td bgcolor="#0f285e" style="border:1px solid #0f285e;border-radius:999px/.test(h));
controlla('le immagini hanno la versione nel nome, non in «?v=» (il sito la ignorerebbe)', !/\?v=/.test(h) && /logo-bianco-\d+\.png/.test(h));
controlla('HTML da email: niente script, niente fogli di stile esterni', [perCliente(contatto).html, perEndero(rivenditore).html].every((x) => !/<script/i.test(x) && !/<link/i.test(x)));

console.log('Spedizione (Resend finto)');
const spedite = [];
globalThis.fetch = async (url, opzioni) => { spedite.push({ url, corpo: JSON.parse(opzioni.body), chiave: opzioni.headers.Authorization }); return new Response('{"id":"x"}', { status: 200 }); };
let esito = await avvisa({}, contatto);
controlla('senza chiave né destinatario non parte niente', spedite.length === 0 && !esito.endero && !esito.cliente);
const env = { RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'uno@esempio.it, due@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>', EMAIL_RISPOSTE: 'info@endero.men' };
esito = await avvisa(env, contatto);
controlla('con chiave e destinatario: due email (a Endero e al cliente)', spedite.length === 2 && esito.endero && esito.cliente, JSON.stringify(esito));
controlla('a Endero: tutti i destinatari, risposta al cliente', JSON.stringify(spedite[0].corpo.to) === '["uno@esempio.it","due@esempio.it"]' && spedite[0].corpo.reply_to === 'mario@esempio.it' && spedite[0].url === 'https://api.resend.com/emails');
controlla('al cliente: dal mittente del sito, le risposte a info@endero.men', JSON.stringify(spedite[1].corpo.to) === '["mario@esempio.it"]' && spedite[1].corpo.from === 'Endero <noreply@endero.men>' && spedite[1].corpo.reply_to === 'info@endero.men');
spedite.length = 0;
await avvisa(env, { ...contatto, email: '' });
controlla('senza email del cliente: solo l\'avviso a Endero, senza risposta automatica', spedite.length === 1 && !('reply_to' in spedite[0].corpo));
spedite.length = 0;
globalThis.fetch = async () => new Response('errore', { status: 500 });
esito = await avvisa(env, contatto);
controlla('se Resend sbaglia non si rompe nulla: risulta solo non partita', !esito.endero && !esito.cliente);
globalThis.fetch = async () => { throw new Error('rete'); };
esito = await avvisa(env, contatto);
controlla('se la rete cade non si rompe nulla', !esito.endero && !esito.cliente);

console.log('Ordine del configuratore (dati inventati)');
{
  const { ordinePerEndero, ordinePerCliente, avvisaOrdine } = await import(pathToFileURL(uscita).href);
  const o = {
    quantita: 2, tessuto: 't0501', collo: 'francese', taschino: { tessuto: 't0502' }, asola: { colore: 'rosso' }, bottone: 'contrasto', filato_bottone: 'blu',
    iniziali: { posizione: 'cuore', lettere: 'MP', colore: 'bianco' }, interno_collo: null, interno_polso: { tessuto: 't0201' }, polsino: null,
    misure: { giro_collo: 41, spalla: 47, spallina: 16.5, torace: 56, pancia: 51, bacino: 54, lunghezza_manica: 61, braccio: 19.25, avambraccio: 15.5, polso: 11, lunghezza_davanti: 69, lunghezza_dietro: 80.5 },
    cliente: { nome: 'Mario <b>Rossi</b>', telefono: '333 1234567', email: 'mario@esempio.it' },
    spedizione: { modo: 'cinque', indirizzo: { destinatario: 'Mario Rossi', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA', note: 'Citofono <i>Prova</i>' } },
    conti: { personalizzazioni: ['taschino', 'asola', 'bottone', 'filato_bottone', 'iniziali', 'interno_polso'], camicia: 120, quantita: 2, capi: 240, spedizione: 0, gratis: true, totale: 240 },
  };
  const dati = { numero: 'E-2026-000007', ordine: o, taglia: { riga: 'Taglia 41 · manica −6 cm', daVerificare: true, motivi: ['variazione grande: manica −6 cm'] },
    pagato: new Date('2026-11-25T19:49:00Z'), pagatoCentesimi: 24000, totaleCentesimi: 24000, emailCliente: 'mario@esempio.it',
    tessutiVeri: { t0501: { articolo: 'Articolo Finto', codice: 'F-1', cartella: 'Cartella Finta', posizione: '2' } } };
  const a = ordinePerEndero(dati), b = ordinePerCliente(dati);
  controlla('a Endero: oggetto con numero, nome e taglia', a.oggetto === 'Nuovo ordine E-2026-000007 · Mario <b>Rossi</b> · Taglia 41 · manica −6 cm', a.oggetto);
  controlla('a Endero: taglia in grande e «da verificare» in vista', /Taglia 41</.test(a.html) && />manica −6 cm</.test(a.html) && /Da verificare con il cliente: variazione grande/.test(a.html));
  controlla('a Endero: nome vero del tessuto, cartella e posizione', /Articolo Finto · F-1/.test(a.html) && /Cartella: Cartella Finta/.test(a.html) && /Posizione: 2/.test(a.html));
  controlla('a Endero: dove manca il nome vero, nome del sito, id e avviso', (a.html.match(/Nome della cartella colori non disponibile/g) || []).length === 2 && /Sul sito: [^<]+ · t0201/.test(a.html));
  controlla('a Endero: foto del campione dal sito vero', /src="https:\/\/endero\.men\/camicia\/tessuti\/t0501\.webp"/.test(a.html));
  controlla('a Endero: misure con il giro, iniziali, consegna con note, totale', /56 \(giro 112\)/.test(a.html) && /MP · Lato cuore · filo bianco/.test(a.html) && /Citofono &lt;i&gt;Prova/.test(a.html) && /240\s€/.test(a.html));
  controlla('a Endero: tasti WhatsApp, Chiama, Email', /wa\.me\/393331234567\?text=/.test(a.html) && /tel:\+393331234567/.test(a.html) && /mailto:mario@esempio\.it\?subject=/.test(a.html));
  controlla('a Endero: il testo scritto dal cliente non diventa codice', !/<b>Rossi<\/b>/.test(a.html) && !/<i>Prova<\/i>/.test(a.html));
  controlla('a Endero: la testata dell\'ordine', /testata-ordine-\d+\.jpg/.test(a.html));
  {
    // il fintone (voce nuova, 2026-12-03; dal giorno stesso si chiama solo «Fintone»): la riga in tutte e due le email; a Endero il nome vero del tessuto
    const f = { ...dati, ordine: { ...o, fintone: { tessuto: 't0501' } } };
    const fe = ordinePerEndero(f), fc = ordinePerCliente(f);
    controlla('fintone personalizzato: la riga «Fintone» con il tessuto in tutte e due le email', /Fintone: Personalizzato · Popeline bianco/.test(fe.testo) && /Fintone: Personalizzato · Popeline bianco/.test(fc.testo) && />Fintone</.test(fe.html) && />Fintone</.test(fc.html), fc.testo.match(/.*Fintone.*/)?.[0]);
    controlla('fintone personalizzato: a Endero il nome vero della cartella colori, al cliente no', /Fintone: Articolo Finto · F-1/.test(fe.testo) && !/Articolo Finto/.test(fc.testo + fc.html), fe.testo.match(/.*Fintone.*/g)?.join(' | '));
    controlla('fintone standard (o ordine di prima): «Fintone: Standard» in tutte e due', /Fintone: Standard/.test(a.testo) && /Fintone: Standard/.test(b.testo));
  }
  {
    // l'ordine di prova del 2026-11-27: tante variazioni, l'oggetto finiva tagliato con un «·» in fondo
    const riga = 'Taglia 39 · collo −9 cm · spalla +13,5 cm · spallina +13,5 cm · torace −46 cm · pancia −18 cm · bacino −1 cm · manica +4 cm · braccio +2 cm · avambraccio +1,5 cm · polsino +1 cm · davanti −3 cm · dietro −2 cm';
    const lungo = ordinePerEndero({ ...dati, prova: true, taglia: { riga, daVerificare: true, motivi: [] } });
    controlla('a Endero, tante variazioni: oggetto entro 160 caratteri, chiuso a una voce intera con «…»',
      lungo.oggetto.length <= 160 && /cm…$/.test(lungo.oggetto) && lungo.oggetto.startsWith('[PROVA] Nuovo ordine E-2026-000007'), lungo.oggetto);
    controlla('a Endero, tante variazioni: la riga intera resta nel testo', lungo.testo.includes('dietro −2 cm'));
  }
  {
    // un ordine con il pagamento di prova: il pagamento detto per quello che è (revisione del 2026-11-29: diceva «Pagato
    // con Stripe»); un ordine vero lo dice come prima
    const pr = ordinePerEndero({ ...dati, prova: true });
    controlla('a Endero, ordine di prova: «Pagamento di prova, nessun addebito», mai «Pagato con Stripe»', /Pagamento di prova, nessun addebito \(.+ alle \d{2}:\d{2}\)\./.test(pr.html) && /Pagamento di prova, nessun addebito \(/.test(pr.testo)
      && /\nPagamento: Di prova, nessun addebito/.test(pr.testo) && !/Pagato con Stripe/.test(pr.html + pr.testo), pr.testo.match(/.*Pagamento.*/g)?.join(' | '));
    controlla('a Endero, ordine vero: «Pagato con Stripe»', /Pagato con Stripe .+ alle \d{2}:\d{2}\./.test(a.html) && /\nPagamento: Pagato con Stripe/.test(a.testo) && !/nessun addebito/.test(a.html + a.testo));
  }
  controlla('a Endero, taglia non calcolata: lo dice', /Taglia non calcolata/.test(ordinePerEndero({ ...dati, taglia: null }).html) && !/Taglia 41/.test(ordinePerEndero({ ...dati, taglia: null }).oggetto));
  controlla('al cliente: nomi del sito, mai quelli veri, niente note né taglia', !/Articolo Finto|F-1|Cartella Finta|Citofono|Taglia 41/.test(b.html + b.testo) && /Popeline bianco/.test(b.html));
  controlla('al cliente: numero d\'ordine, totale e WhatsApp', b.oggetto === 'Il tuo ordine Endero E-2026-000007' && /240\s€/.test(b.html) && /wa\.me\/393338548712\?text=Ciao%20Endero/.test(b.html));
  controlla('niente script nelle email dell\'ordine', ![a.html, b.html].some((x) => /<script/i.test(x)));
  {
    // la miniatura della camicia (2026-11-27): allegata in linea, in cima all'email del cliente al posto della foto, e
    // nell'email a Endero; nessun indirizzo sul sito
    const M = readFileSync(join(RADICE, 'tools/dati-prova/miniatura-1200.jpg')).toString('base64');
    const conM = { ...dati, miniatura: M };
    const ac = ordinePerCliente(conM), ae = ordinePerEndero(conM);
    const cid = ac.allegati?.[0]?.content_id;
    controlla('al cliente con la miniatura: allegata in linea (JPEG), in cima al posto della foto di sempre', cid && ac.allegati[0].content === M && ac.allegati[0].content_type === 'image/jpeg' && ac.html.includes(`src="cid:${cid}"`) && !/testata-ordine/.test(ac.html) && ac.html.indexOf(`cid:${cid}`) < ac.html.indexOf('<h1'));
    controlla('al cliente: testo alternativo corto, senza sottolineature', /alt="La tua camicia Endero"/.test(ac.html) && /text-decoration:none;"><img src="cid:/.test(ac.html));
    controlla('a Endero con la miniatura: allegata, larga quanto il riquadro e al centro, dopo la taglia', ae.allegati?.[0]?.content === M && ae.html.includes(`src="cid:${ae.allegati[0].content_id}"`) && /<td align="center"[^>]*>\s*<img src="cid:/.test(ae.html) && ae.html.indexOf('cid:') > ae.html.indexOf('Taglia 41') && /Come l(&#39;|')ha creata il cliente/.test(ae.html));
    controlla('nessun indirizzo della miniatura sul sito, in nessuna delle due', ![ac.html, ac.testo, ae.html, ae.testo].some((x) => /camicia-ordine/.test(x)));
    controlla('una miniatura che non è base64 non entra', !ordinePerCliente({ ...dati, miniatura: 'x"><script>' }).allegati.length && !/cid:/.test(ordinePerCliente({ ...dati, miniatura: 'x"><script>' }).html));
    controlla('senza miniatura: la foto di sempre, nessun allegato', /testata-ordine-\d+\.jpg/.test(b.html) && !/cid:/.test(b.html + a.html) && !b.allegati.length && !a.allegati.length);
    controlla('al cliente: «Le tue misure» con le misure scritte, in centimetri, senza giro né taglia', /Le tue misure/.test(b.html) && /56 cm/.test(b.html) && /80,5 cm/.test(b.html) && !/giro 112/.test(b.html) && /Le tue misure\n(.+\n){1,}/.test(b.testo));
  }

  {
    // l'ordine di prima del 2026-11-28 (una camicia nei campi in cima, conti in euro): gli importi ci sono lo stesso
    controlla('ordine di prima: la riga delle camicie e il totale', /2 × 120\s€/.test(a.html) && /2 × 120\s€/.test(b.html) && /240\s€/.test(b.html));
    // più camicie (2026-11-28): ognuna con le sue scelte, i suoi tessuti e la sua miniatura; lo sconto in una riga
    const M = readFileSync(join(RADICE, 'tools/dati-prova/miniatura-1200.jpg')).toString('base64');
    const camicia1 = { quantita: 2, tessuto: 't0501', collo: 'francese', taschino: null, asola: null, bottone: 'tinta', filato_bottone: null, iniziali: null, interno_collo: null, interno_polso: null, polsino: null };
    const camicia2 = { ...camicia1, quantita: 1, tessuto: 't0201', collo: 'italiano', taschino: { tessuto: 't0502' } };
    // (consegna a domicilio con le note per il corriere, e un nome vero per ogni tessuto: al cliente non devono arrivare)
    const o2 = { camicie: [camicia1, camicia2], misure: o.misure, cliente: o.cliente, spedizione: { modo: 'cinque', indirizzo: { ...o.spedizione.indirizzo, note: 'Citofono Prova' } },
      conti: { righe: [{ personalizzazioni: [], prezzo: 80, unitario: 7200, quantita: 2, importo: 14400 }, { personalizzazioni: ['taschino'], prezzo: 100, unitario: 9000, quantita: 1, importo: 9000 }],
        quantita: 3, sconto: { percento: 10, promo: false }, pieno: 26000, capi: 23400, risparmio: 2600, spedizione: 0, gratis: true, totale: 23400 } };
    const d2 = { ...dati, ordine: o2, pagatoCentesimi: 23400, totaleCentesimi: 23400, miniature: [M, M],
      tessutiVeri: { ...dati.tessutiVeri, t0201: { articolo: 'Secondo Finto', codice: 'F-2' }, t0502: { articolo: 'Terzo Finto', codice: 'F-3', cartella: 'Cartella Finta' } } };
    const e2 = ordinePerEndero(d2), c2 = ordinePerCliente(d2);
    // ordine di prova con più camicie: la frase in cima al plurale (controllo finale del 29); con una camicia com'era
    const c2p = ordinePerCliente({ ...d2, prova: true }), c1p = ordinePerCliente({ ...d2, ordine: { ...o2, camicie: [camicia2] }, prova: true });
    controlla('pagamento di prova con più camicie: «le camicie non vengono cucite», con una «la camicia non viene cucita»', c2p.testo.includes('le camicie non vengono cucite') && c2p.html.includes('le camicie non vengono cucite') && !c2p.testo.includes('la camicia non viene cucita') && c1p.testo.includes('la camicia non viene cucita'));
    controlla('più camicie, a Endero: il nome vero di ogni tessuto e le note per il corriere', /Articolo Finto · F-1/.test(e2.html) && /Secondo Finto · F-2/.test(e2.html) && /Terzo Finto · F-3/.test(e2.html) && /Citofono Prova/.test(e2.html) && /Taglia 41/.test(e2.html));
    controlla('più camicie, al cliente: nomi del sito, mai quelli veri, niente note né taglia', !/Articolo Finto|Secondo Finto|Terzo Finto|F-1|F-2|F-3|Cartella Finta|Citofono|Taglia 41/.test(c2.html + c2.testo) && /Popeline bianco/.test(c2.html));
    controlla('più camicie, a Endero: «Camicia 1 di 2» e «Camicia 2 di 2», ognuna con la sua foto e i suoi tessuti', /Camicia 1 di 2/.test(e2.html) && /Camicia 2 di 2/.test(e2.html) && e2.html.includes('src="cid:camicia-endero"') && e2.html.includes('src="cid:camicia-endero-2"') && /t0201\.webp/.test(e2.html) && /t0502\.webp/.test(e2.html));
    controlla('più camicie: due allegati in linea, uno per camicia', e2.allegati.length === 2 && e2.allegati.map((x) => `${x.filename}:${x.content_id}`).join() === 'camicia-1.jpg:camicia-endero,camicia-2.jpg:camicia-endero-2' && c2.allegati.length === 2);
    controlla('più camicie, al cliente: in cima la foto di sempre, ogni camicia con la sua sopra le sue scelte', /testata-ordine-\d+\.jpg/.test(c2.html) && c2.html.includes('src="cid:camicia-endero"') && c2.html.includes('src="cid:camicia-endero-2"') && /Camicia 2 di 2/.test(c2.html) && c2.html.indexOf('cid:camicia-endero-2') < c2.html.lastIndexOf('Camicia 2 di 2'));
    controlla('più camicie: importi per camicia, lo sconto, il totale', /Camicia 1/.test(c2.html) && /2 × 80\s€/.test(c2.html) && /1 × 100\s€/.test(c2.html) && /Sconto 10% per 3 camicie/.test(c2.html) && /−26\s€/.test(c2.html) && /234\s€/.test(c2.html));
    controlla('più camicie: anche nel testo semplice', /Camicia 2 di 2/.test(c2.testo) && /Sconto 10% per 3 camicie/.test(c2.testo) && /CAMICIA 2 DI 2/.test(e2.testo));
    controlla('più camicie: in anteprima a Endero «3 camicie»', /3 camicie/.test(e2.html.slice(0, 4000)));
    const promo2 = ordinePerCliente({ ...d2, ordine: { ...o2, conti: { ...o2.conti, sconto: { percento: 30, promo: true } } } });
    // (nel testo semplice voce e valore sono uniti da «: »: la voce non ne ha un altro, revisione del 2026-11-29)
    controlla('la Promo Natale ha il suo nome nella riga dello sconto, con un «:» solo nel testo semplice', /Sconto Promo Natale 30%/.test(promo2.html) && /\nSconto Promo Natale 30%: −\d/.test(promo2.testo) && !/Natale: sconto/.test(promo2.html + promo2.testo), promo2.testo.match(/.*Promo Natale.*/)?.[0]);
    controlla('più camicie, al cliente: il testo alternativo di ogni miniatura dice tessuto e collo', c2.html.includes('alt="La tua camicia 1: Popeline bianco, collo francese"') && /alt="La tua camicia 2: [^"]+, collo italiano"/.test(c2.html), c2.html.match(/alt="La tua camicia[^"]*"/g)?.join(' | '));
    {
      // in fondo, perché riceve l'email: con una camicia la frase approvata dal proprietario, con più camicie (anche due
      // della stessa) la stessa al plurale (verifica del 2026-11-29: il piede di oggi aveva cambiato anche l'email di
      // una camicia)
      const una = ordinePerCliente({ ...dati, ordine: { ...o, quantita: 1, conti: { ...o.conti, quantita: 1, capi: 120, totale: 120 } }, pagatoCentesimi: 12000, totaleCentesimi: 12000 });
      const piede = (x) => x.html.match(/Ricevi questa email[^<]*/)?.[0];
      controlla('al cliente, in fondo: con una camicia «hai ordinato una camicia su misura»', piede(una) === 'Ricevi questa email perché hai ordinato una camicia su misura sul sito di Endero.', piede(una));
      controlla('… con più camicie, diverse o due della stessa, «hai ordinato delle camicie su misura»', [b, c2].every((x) => piede(x) === 'Ricevi questa email perché hai ordinato delle camicie su misura sul sito di Endero.'), [b, c2].map(piede).join(' | '));
    }
    controlla('una miniatura che manca: la camicia resta, senza foto', (() => { const x = ordinePerEndero({ ...d2, miniature: [undefined, M] }); return x.allegati.length === 1 && x.allegati[0].content_id === 'camicia-endero-2' && /Camicia 1 di 2/.test(x.html) && !x.html.includes('src="cid:camicia-endero"'); })());
    {
      // Gmail taglia un'email oltre i 102 KB circa (revisione del 2026-11-29): con più camicie misure, cliente, consegna
      // e importi vengono prima delle camicie, così il taglio cade solo fra le camicie. Con una camicia sola l'ordine di
      // prima, approvato: la camicia, poi il resto
      const dieci = Array.from({ length: 10 }, (_, k) => ({ ...camicia1, quantita: 1, collo: k % 2 ? 'italiano' : 'francese' }));
      const o10 = { ...o2, camicie: dieci, conti: { ...o2.conti, righe: dieci.map(() => ({ personalizzazioni: [], prezzo: 80, unitario: 6400, quantita: 1, importo: 6400 })), quantita: 10, sconto: { percento: 20, promo: false }, capi: 64000, totale: 64000 } };
      const e10 = ordinePerEndero({ ...d2, ordine: o10, miniature: dieci.map(() => M), pagatoCentesimi: 64000, totaleCentesimi: 64000 });
      const dove = (x, cosa) => x.indexOf(cosa);
      const prima = (x, ...cose) => cose.every((c, k) => dove(x, c) >= 0 && (k === 0 || dove(x, cose[k - 1]) < dove(x, c)));
      // (i titoli dei riquadri: nell'HTML fra due tag, nel testo su una riga loro)
      const html = (...t) => t.map((x) => (/ di \d+$/.test(x) ? x : `>${x}<`)), testo = (...t) => t.map((x) => `\n${x.toUpperCase()}${/^Misure/.test(x) ? ' ·' : '\n'}`);
      const sezioni = ['Misure della camicia del cliente', 'Il cliente', 'Ritiro o spedizione', 'Importi'];
      controlla('10 camicie, a Endero: misure, cliente, consegna e importi prima di «Camicia 1 di 10» (nell\'HTML e nel testo)', prima(e10.html, ...html(...sezioni, 'Camicia 1 di 10', 'Camicia 10 di 10'))
        && prima(e10.testo, ...testo(...sezioni, 'Camicia 1 di 10', 'Camicia 10 di 10')), `${dove(e10.html, '>Importi<')} ${dove(e10.html, 'Camicia 1 di 10')}`);
      const finoAlleCamicie = Buffer.byteLength(e10.html.slice(0, dove(e10.html, 'Camicia 1 di 10')));
      controlla('… quindi gli importi stanno nei primi 102 KB anche se l\'email è più lunga', finoAlleCamicie < 102 * 1024 && dove(e10.html, '>Importi<') < dove(e10.html, 'Camicia 1 di 10') && Buffer.byteLength(e10.html) > 102 * 1024, `${finoAlleCamicie} su ${Buffer.byteLength(e10.html)} byte`);
      controlla('una camicia sola, a Endero: prima la camicia, poi misure, cliente, consegna e importi (come prima)', prima(a.html, ...html('La camicia', ...sezioni)) && prima(a.testo, ...testo('La camicia', ...sezioni)));
    }
  }

  {
    // con UNA camicia le email dell'ordine sono quelle approvate dal proprietario: uguali, parola per parola, a quelle del
    // commit di riferimento, prima delle correzioni del 2026-11-29 (che avevano cambiato il piede al cliente anche per
    // una camicia sola). Il Worker di allora si prende da git e si impacchetta come quello di oggi. Quando il proprietario
    // approva un cambio all'email di una camicia, qui va il commit nuovo
    const RIFERIMENTO = '4e82d25';
    const vecchia = mkdtempSync(join(tmpdir(), 'prova-email-riferimento-'));
    let V = null, perche = '';
    try {
      const archivio = execFileSync('git', ['-C', RADICE, 'archive', '--format=tar', RIFERIMENTO, 'worker', 'src', 'contenuti'], { maxBuffer: 512 * 1024 * 1024 });
      execFileSync('tar', ['-x', '-C', vecchia], { input: archivio });
      await build({ entryPoints: [join(vecchia, 'worker/email.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(vecchia, 'email-riferimento.mjs'), logLevel: 'silent' });
      V = await import(pathToFileURL(join(vecchia, 'email-riferimento.mjs')).href);
    } catch (errore) {
      perche = `il commit ${RIFERIMENTO} non si legge: ${String(errore.message).split('\n')[0]}`;
    }
    const M = readFileSync(join(RADICE, 'tools/dati-prova/miniatura-1200.jpg')).toString('base64');
    // una camicia nel formato di oggi (ordinePulito, conti in centesimi) e in quello di prima del 2026-11-28
    const camicia = { quantita: 1, tessuto: 't0501', collo: 'francese', taschino: { tessuto: 't0502' }, asola: null, bottone: 'tinta', filato_bottone: null, iniziali: { posizione: 'polso', lettere: 'MR', colore: 'bianco' }, interno_collo: null, interno_polso: null, polsino: null };
    const oggi = { camicie: [camicia], misure: o.misure, cliente: o.cliente, spedizione: { modo: 'ritiro' },
      conti: { righe: [{ personalizzazioni: ['taschino', 'iniziali'], prezzo: 100, unitario: 10000, quantita: 1, importo: 10000 }], quantita: 1, sconto: { percento: 0, promo: false }, pieno: 10000, capi: 10000, risparmio: 0, spedizione: 0, gratis: false, totale: 10000 } };
    const prima = { ...o, quantita: 1, conti: { ...o.conti, quantita: 1, capi: 120, totale: 120 } };
    const casi = [
      ['formato di oggi, ritiro, senza miniatura', { ...dati, ordine: oggi, pagatoCentesimi: 10000, totaleCentesimi: 10000 }],
      ['formato di oggi, con la miniatura', { ...dati, ordine: oggi, pagatoCentesimi: 10000, totaleCentesimi: 10000, miniature: [M] }],
      ['formato di prima, con la spedizione e la miniatura', { ...dati, ordine: prima, pagatoCentesimi: 12000, totaleCentesimi: 12000, miniatura: M }],
      // (a Endero un ordine di prova dice da oggi «Pagamento di prova» al posto di «Pagato con Stripe»: lì si guarda solo
      // l'email al cliente)
      ['pagamento di prova', { ...dati, ordine: oggi, pagatoCentesimi: 10000, totaleCentesimi: 10000, prova: true }, { soloCliente: true }],
    ];
    // (le sole differenze ammesse: la riga «Fintone · Standard», voce nuova del 2026-12-03 approvata dal proprietario,
    // che il commit di riferimento non ha; e, a Endero, il giro accanto al polso, che dal 2026-12-04 è una larghezza
    // come torace e braccio: «il polso chiuso, linea dritta da bordo a bordo», parole sue; e «Spedizione in Italia», dal
    // 2026-12-08 accanto a «Spedizione nell'Unione Europea»)
    const POLSO = String(o.misure.polso).replace('.', ','), GIRO_POLSO = ` (giro ${String(o.misure.polso * 2).replace('.', ',')})`;
    const senzaFintone = (x) => ({ ...x,
      html: x.html.replace(/Spedizione in Italia(?= · )/g, 'Spedizione').replace(/\n<tr>\n\s*<td[^>]*>Fintone<\/td>\n\s*<td[^>]*>Standard<\/td>\n\s*<\/tr>/g, '').replace(new RegExp(`(>Polso</td>\\s*<td[^>]*>${POLSO})${GIRO_POLSO.replace(/[()]/g, '\\$&')}(?=</td>)`), '$1'),
      testo: x.testo.replace(/Spedizione in Italia(?= · )/g, 'Spedizione').replace(/\nFintone: Standard(?=\n)/g, '').replace(`\nPolso: ${POLSO}${GIRO_POLSO}\n`, `\nPolso: ${POLSO}\n`) });
    const uguali = (a, y) => { const x = senzaFintone(a); return x.oggetto === y.oggetto && x.testo === y.testo && x.html === y.html && JSON.stringify(x.allegati) === JSON.stringify(y.allegati); };
    // (dove cominciano a differire, per capire che cosa è cambiato)
    const dove = (a, y) => { const x = senzaFintone(a); let k = 0; while (k < x.html.length && x.html[k] === y.html[k]) k++; const pezzo = (h) => h.slice(k, k + 70).replace(/\s+/g, ' '); return `oggi «${pezzo(x.html)}» · ${RIFERIMENTO} «${pezzo(y.html)}»`; };
    for (const [nome, d, { soloCliente = false } = {}] of casi) {
      controlla(`una camicia, ${nome}: l'email al cliente è quella del commit ${RIFERIMENTO}`, V && uguali(ordinePerCliente(d), V.ordinePerCliente(d)), V ? dove(ordinePerCliente(d), V.ordinePerCliente(d)) : perche);
      if (!soloCliente) controlla(`una camicia, ${nome}: quella a Endero anche`, V && uguali(ordinePerEndero(d), V.ordinePerEndero(d)), V ? dove(ordinePerEndero(d), V.ordinePerEndero(d)) : perche);
    }
    rmSync(vecchia, { recursive: true, force: true });
  }

  const spedite2 = [];
  globalThis.fetch = async (url, opzioni) => { spedite2.push(JSON.parse(opzioni.body)); return new Response('{}', { status: 200 }); };
  let es = await avvisaOrdine({ RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'tutti@esempio.it' }, dati);
  controlla('senza EMAIL_ORDINI vale EMAIL_DESTINATARIO', es.endero && es.cliente && JSON.stringify(spedite2[0].to) === '["tutti@esempio.it"]');
  spedite2.length = 0;
  es = await avvisaOrdine({ RESEND_API_KEY: 'finta', EMAIL_ORDINI: 'a@esempio.it,b@esempio.it', EMAIL_DESTINATARIO: 'x@esempio.it' }, { ...dati, emailCliente: 'a@b.it, c@d.it' });
  controlla('EMAIL_ORDINI con più indirizzi; un\'email del pagamento con la virgola si scarta per quella del modulo', JSON.stringify(spedite2[0].to) === '["a@esempio.it","b@esempio.it"]' && JSON.stringify(spedite2[1].to) === '["mario@esempio.it"]');
  spedite2.length = 0;
  es = await avvisaOrdine({ EMAIL_ORDINI: 'a@esempio.it' }, dati);
  controlla('senza la chiave di Resend non parte nulla', !es.endero && spedite2.length === 0);
}

console.log('Spedizione nell\'Unione Europea e codice sconto (2026-12-08)');
{
  const { ordinePerEndero, ordinePerCliente } = await import(pathToFileURL(uscita).href);
  const camicia = { quantita: 5, tessuto: 't0501', collo: 'francese', taschino: null, asola: null, bottone: 'tinta', filato_bottone: null, iniziali: null, interno_collo: null, interno_polso: null, polsino: null, fintone: null };
  const misure = { giro_collo: 41, spalla: 47, spallina: 16.5, torace: 56, pancia: 51, bacino: 54, lunghezza_manica: 61, braccio: 19.25, avambraccio: 15.5, polso: 11, lunghezza_davanti: 69, lunghezza_dietro: 80.5 };
  const base = { camicie: [camicia], misure, cliente: { nome: 'Max Prova', telefono: '+49 30 0000000', email: 'max@esempio.de' },
    spedizione: { modo: 'ue_sette', indirizzo: { destinatario: 'Max Prova', indirizzo: 'Erfundene Straße 1', cap: '10115', citta: 'Berlin', provincia: '', paese: 'DE', note: '' } },
    conti: { righe: [{ personalizzazioni: [], prezzo: 80, quantita: 5, unitario: 4800, importo: 24000 }], quantita: 5, sconto: { percento: 30, promo: true, importo: 12000 }, percento: 40,
      codice: { codice: 'NATALE10', tipo: 'percento', valore: 10, importo: 4000, spedizione: false }, pieno: 40000, capi: 24000, risparmio: 16000, spedizione: 5000, gratis: false, totale: 29000 } };
  const dati = { numero: 'E-2026-000099', ordine: base, pagato: new Date('2026-12-08T10:00:00Z'), pagatoCentesimi: 29000, totaleCentesimi: 29000, emailCliente: 'max@esempio.de', tessutiVeri: {} };
  const a = ordinePerEndero(dati), b = ordinePerCliente(dati);
  for (const [chi, e] of [['a Endero', a], ['al cliente', b]]) {
    controlla(`${chi}: l'indirizzo in Germania, senza provincia tra parentesi`, /10115 Berlin/.test(e.testo) && /Germania/.test(e.testo) && !/Berlin \(/.test(e.testo) && /Germania/.test(e.html), e.testo.split('\n').filter((x) => /Berlin|Germania/.test(x)).join(' | '));
    controlla(`${chi}: la spedizione in 7 giorni lavorativi nell'Unione, 50 €`, /7 giorni lavorativi/.test(e.testo) && /50\s€/.test(e.testo));
    controlla(`${chi}: lo sconto della Promo (120 €) e la riga del codice (40 €), poi il totale`, /Sconto Promo Natale 30%[^\n]*−120\s€/.test(e.testo) && /Codice NATALE10 · 10%[^\n]*−40\s€/.test(e.testo) && /290\s€/.test(e.testo), e.testo.split('\n').filter((x) => /Sconto|Codice|Totale/.test(x)).join(' | '));
  }
  const g = ordinePerCliente({ ...dati, ordine: { ...base, spedizione: { modo: 'sette', indirizzo: { ...base.spedizione.indirizzo, paese: 'IT', cap: '80100', citta: 'Napoli', provincia: 'NA' } },
    conti: { ...base.conti, codice: { codice: 'SPEDISCI', tipo: 'spedizione', valore: 0, importo: 0, spedizione: true }, percento: 30, capi: 28000, spedizione: 0, gratis: true, totale: 28000 } } });
  controlla('codice di spedizione gratuita: la voce lo dice, «Gratis», nessuna riga di sconto del codice', /Spedizione \(codice SPEDISCI\)[^\n]*Gratis/.test(g.testo) && !/Codice SPEDISCI/.test(g.testo) && /80100 Napoli \(NA\)/.test(g.testo) && !/Italia/.test(g.testo.split('\n').filter((x) => /Napoli/.test(x)).join('')), g.testo.split('\n').filter((x) => /Spedizione|Codice|Napoli/.test(x)).join(' | '));
  const n = ordinePerEndero({ ...dati, ordine: { ...base, conti: { ...base.conti, codice: { codice: 'MINIMO', tipo: 'percento', valore: 10, importo: 0, spedizione: false, applicato: false, minimo: 50000 } } } });
  controlla('un codice che non valeva non compare negli importi', !/Codice MINIMO/.test(n.testo));
}

console.log('Avanzamento dell\'ordine dal backoffice (dati inventati)');
{
  const { avanzamentoPerCliente, avvisaAvanzamento, emailDelCliente } = await import(pathToFileURL(uscita).href);
  const camicia = { quantita: 1, tessuto: 't0501', collo: 'francese', taschino: null, asola: null, bottone: 'tinta', filato_bottone: null, iniziali: null, interno_collo: null, interno_polso: null, polsino: null, fintone: null };
  const misure = { giro_collo: 41, spalla: 47, spallina: 16.5, torace: 56, pancia: 51, bacino: 54, lunghezza_manica: 61, braccio: 19.25, avambraccio: 15.5, polso: 11, lunghezza_davanti: 69, lunghezza_dietro: 80.5 };
  const conti = { righe: [{ personalizzazioni: [], prezzo: 80, quantita: 1, unitario: 8000, importo: 8000 }], quantita: 1, percento: 0, pieno: 8000, capi: 8000, risparmio: 0, spedizione: 1500, gratis: false, totale: 9500 };
  const spedita = { camicie: [camicia], misure, cliente: { nome: 'Mario <b>Rossi</b>', telefono: '333 1234567', email: 'mario@esempio.it' },
    spedizione: { modo: 'sette', indirizzo: { destinatario: 'Mario Rossi', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA', note: 'Citofono segreto' } }, conti };
  const ritiro = { ...spedita, camicie: [{ ...camicia, quantita: 3 }, { ...camicia, tessuto: 't0502' }], spedizione: { modo: 'ritiro' } };
  const dati = { numero: 'E-2026-000042', ordine: spedita, tracciamento: 'AB<i>123</i>', corriere: 'BRT', prova: false };
  const s = avanzamentoPerCliente(dati, 'spedito');
  controlla('spedito: oggetto con il numero d\'ordine, al singolare', s.oggetto === 'La tua camicia Endero è partita · E-2026-000042', s.oggetto);
  controlla('spedito: corriere, numero di spedizione, chi riceve e indirizzo', /Corriere: BRT/.test(s.testo) && /Numero di spedizione: AB<i>123<\/i>/.test(s.testo) && /Chi riceve: Mario Rossi/.test(s.testo) && /80100 Napoli \(NA\)/.test(s.testo), s.testo);
  controlla('spedito: nell\'HTML il numero scritto a mano resta testo', !/<i>123/.test(s.html) && /AB&lt;i&gt;123/.test(s.html) && !/<b>Rossi/.test(s.html));
  controlla('spedito: niente taglia, misure, note per il corriere né importi (sono di Endero o già mandati)', !/Taglia|Torace|Citofono|95\s€/.test(s.testo + s.html));
  controlla('spedito: saluto con il nome, tasto WhatsApp con il numero d\'ordine, rimando alla collezione', /Ciao Mario,/.test(s.testo) && /wa\.me\/393338548712\?text=Ciao%20Endero%2C%20vi%20scrivo%20per%20il%20mio%20ordine%20E-2026-000042/.test(s.html) && /endero\.men\/collezione\//.test(s.html));
  controlla('spedito: HTML da email (stessa pagina delle altre: niente script, foto in cima)', !/<script/i.test(s.html) && /testata-ordine-\d+\.jpg/.test(s.html));
  const p = avanzamentoPerCliente({ ...dati, ordine: ritiro, tracciamento: '', corriere: '' }, 'pronta');
  controlla('pronta: oggetto al plurale con 4 camicie', p.oggetto === 'Le tue camicie Endero sono pronte da ritirare · E-2026-000042', p.oggetto);
  controlla('pronta: indirizzo e orari della sede, tasto «Come arrivare»', /Viale del Toro 22/.test(p.testo) && /9:00/.test(p.testo) && /Come arrivare/.test(p.html) && /google\.com\/maps/.test(p.html), p.testo);
  controlla('pronta: niente numero di spedizione', !/Numero di spedizione/.test(p.testo));
  const x = avanzamentoPerCliente({ ...dati, prova: true }, 'spedito');
  controlla('ordine di prova: [PROVA] nell\'oggetto e la frase di prova in cima', /^\[PROVA\] /.test(x.oggetto) && x.testo.startsWith('Questo è un ordine di prova') && /ordine di prova/.test(x.html), `${x.oggetto} | ${x.testo.split('\n')[0]}`);
  controlla('un ordine vero non ha [PROVA]', !/PROVA|di prova/.test(s.oggetto + s.testo));
  controlla('l\'indirizzo: prima quello della pagina di Stripe, poi quello del configuratore; uno sbagliato non vale', emailDelCliente({ emailCliente: 'pagato@esempio.it', ordine: spedita }) === 'pagato@esempio.it'
    && emailDelCliente({ emailCliente: '', ordine: spedita }) === 'mario@esempio.it' && emailDelCliente({ emailCliente: 'non-una-email', ordine: { ...spedita, cliente: { ...spedita.cliente, email: '' } } }) === '');
  const spedite = [];
  globalThis.fetch = async (url, opzioni) => { spedite.push({ url, corpo: JSON.parse(opzioni.body) }); return new Response('{"id":"x"}', { status: 200 }); };
  let e = await avvisaAvanzamento({}, dati, 'spedito');
  controlla('senza la chiave delle email: non parte niente, «spenta»', spedite.length === 0 && !e.partita && e.motivo === 'spenta' && e.a === 'mario@esempio.it', JSON.stringify(e));
  const env = { RESEND_API_KEY: 'finta', EMAIL_MITTENTE: 'Endero <noreply@endero.men>', EMAIL_RISPOSTE: 'info@endero.men', EMAIL_DESTINATARIO: 'endero@esempio.it' };
  e = await avvisaAvanzamento(env, { ...dati, emailCliente: 'pagato@esempio.it' }, 'spedito');
  controlla('con la chiave: una email sola, al cliente (non a Endero), risposte a info@endero.men', e.partita && spedite.length === 1 && JSON.stringify(spedite[0].corpo.to) === '["pagato@esempio.it"]' && spedite[0].corpo.reply_to === 'info@endero.men', JSON.stringify(spedite[0]?.corpo?.to));
  spedite.length = 0;
  e = await avvisaAvanzamento(env, { ...dati, ordine: { ...spedita, cliente: { ...spedita.cliente, email: '' } } }, 'spedito');
  controlla('senza email del cliente: non parte, «senza_email»', !e.partita && e.motivo === 'senza_email' && spedite.length === 0);
  globalThis.fetch = async () => new Response('errore', { status: 500 });
  e = await avvisaAvanzamento(env, dati, 'pronta');
  controlla('se Resend sbaglia: non partita, «errore» (si potrà riprovare)', !e.partita && e.motivo === 'errore', JSON.stringify(e));
  globalThis.fetch = async () => { throw new Error('rete'); };
  e = await avvisaAvanzamento(env, dati, 'pronta');
  controlla('se la rete cade: non partita, «errore»', !e.partita && e.motivo === 'errore');
}

console.log('Testi nuovi da far vedere al proprietario');
{
  // le frasi nostre del 2026-11-29 hanno accanto la loro nota (una voce che comincia per «_», con il nome della frase o
  // che la cita fra «»): finché il proprietario non le ha viste. Quando le approva, via la nota e via da qui
  const T = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/email.json'), 'utf8'));
  const nuove = [['ordine.a_endero.voci', 'promo'], ['ordine.a_endero.voci', 'codice'], ['ordine.a_endero.voci', 'spedizione_codice'], ['ordine.prova', 'pagato'], ['ordine.prova', 'pagamento'], ['ordine.al_cliente', 'alt_camicia_n'], ['ordine.al_cliente', 'piede_camicie']];
  for (const [dove, chiave] of nuove) {
    const oggetto = dove.split('.').reduce((x, k) => x?.[k], T) || {};
    const note = Object.entries(oggetto).filter(([k, v]) => k.startsWith('_') && typeof v === 'string' && (k === `_${chiave}` || v.includes(`«${chiave}»`)));
    controlla(`email.json, ${dove}.${chiave}: c'è la frase, con la nota «da far vedere al proprietario»`, typeof oggetto[chiave] === 'string' && note.some(([, v]) => /da far vedere al proprietario/i.test(v)), note.map(([k]) => k).join() || 'nessuna nota');
  }
}

console.log('Dati dell\'azienda e orari dal backoffice (dati inventati)');
{
  const { datiDelBackoffice, avanzamentoPerCliente, ordinePerCliente } = await import(pathToFileURL(uscita).href);
  // un database finto con le impostazioni «azienda» e «orari» del backoffice
  const azienda = { ragione_sociale: 'Esempio S.r.l.', partita_iva: '01234567897', via: 'Via Inventata 9', cap: '80100', citta: 'Napoli', provincia: 'NA', whatsapp: '333 0000000', email: 'info@endero.men', instagram: '' };
  const settimana = { lun: [{ apre: '10:00', chiude: '13:00' }], mar: [], mer: [], gio: [], ven: [], sab: [], dom: [] };
  const valori = { azienda: { ...azienda }, orari: { settimana } };
  const db = { prepare: (q) => ({ first: async () => { const k = (q.match(/chiave = '([^']+)'/) || [])[1]; return valori[k] ? { valore: JSON.stringify(valori[k]) } : null; } }) };
  const ritiro = { camicie: [{ quantita: 1, tessuto: 't0501', collo: 'francese' }], cliente: { nome: 'Mario Rossi', telefono: '333 1234567', email: 'mario@esempio.it' }, spedizione: { modo: 'ritiro' },
    conti: { righe: [{ personalizzazioni: [], prezzo: 80, quantita: 1, unitario: 8000, importo: 8000 }], quantita: 1, percento: 0, pieno: 8000, capi: 8000, risparmio: 0, spedizione: 0, gratis: false, totale: 8000 } };
  await datiDelBackoffice({ DB: db });
  const p = avanzamentoPerCliente({ numero: 'E-2026-000043', ordine: ritiro }, 'pronta');
  controlla('con i dati salvati: indirizzo e orari nuovi nell\'email «pronta da ritirare»', /Via Inventata 9/.test(p.testo) && /Lunedì, 10:00–13:00/.test(p.testo) && !/Viale del Toro/.test(p.testo), p.testo);
  controlla('con i dati salvati: WhatsApp nuovo e ragione sociale nuova in fondo', /wa\.me\/393330000000/.test(p.html) && /Esempio S\.r\.l\./.test(p.html) && !/393338548712/.test(p.html));
  // una promo nuova dal backoffice: il nome nell'email è quello dell'ordine salvato, non quello del file
  const promo = ordinePerCliente({ numero: 'E-2026-000044', ordine: { ...ritiro, conti: { ...ritiro.conti, sconto: { percento: 25, promo: true, nome: 'Promo Primavera' } } } });
  controlla('il nome della promo viene dall\'ordine (promo cambiata dal backoffice)', /Promo Primavera 25%/.test(promo.html) && !/Promo Natale/.test(promo.html), promo.testo.match(/.*Promo.*/)?.[0]);
  // «Rispondi a» delle email ai clienti: l'email dell'azienda cambiata dal backoffice (revisione del 2026-12-09: restava
  // EMAIL_RISPOSTE, cioè l'indirizzo di prima); quelle a Endero come sempre (il cliente per i moduli, mai per gli ordini)
  {
    const { avvisaOrdine, avvisaAvanzamento } = await import(pathToFileURL(uscita).href);
    const spedite = [];
    const fetchPrima = globalThis.fetch;
    globalThis.fetch = async (url, opzioni) => { spedite.push(JSON.parse(opzioni.body)); return new Response('{"id":"x"}', { status: 200 }); };
    const envR = { DB: db, RESEND_API_KEY: 'finta', EMAIL_DESTINATARIO: 'endero@esempio.it', EMAIL_MITTENTE: 'Endero <noreply@endero.men>', EMAIL_RISPOSTE: 'risposte@esempio.it' };
    const risposte = () => spedite.map((x) => `${x.to.join()}→${x.reply_to || ''}`).join(' | ');
    valori.azienda = { ...azienda, email: 'ciao@esempio.it' };
    await avvisa(envR, contatto);
    await avvisaOrdine(envR, { numero: 'E-2026-000045', ordine: ritiro });
    await avvisaAvanzamento(envR, { numero: 'E-2026-000045', ordine: ritiro }, 'pronta');
    controlla('email dell\'azienda cambiata: i clienti rispondono a quella nuova; Endero al cliente (moduli) e mai al cliente (ordini)',
      risposte() === 'endero@esempio.it→mario@esempio.it | mario@esempio.it→ciao@esempio.it | endero@esempio.it→risposte@esempio.it | mario@esempio.it→ciao@esempio.it | mario@esempio.it→ciao@esempio.it', risposte());
    spedite.length = 0;
    valori.azienda = { ...azienda };
    await avvisa(envR, contatto);
    await avvisaAvanzamento(envR, { numero: 'E-2026-000045', ordine: ritiro }, 'pronta');
    controlla('… con l\'email di sempre: EMAIL_RISPOSTE, come prima', risposte() === 'endero@esempio.it→mario@esempio.it | mario@esempio.it→risposte@esempio.it | mario@esempio.it→risposte@esempio.it', risposte());
    globalThis.fetch = fetchPrima;
  }
  // senza database (o senza tabelle): tornano quelli dei file
  await datiDelBackoffice({});
  const q = avanzamentoPerCliente({ numero: 'E-2026-000043', ordine: ritiro }, 'pronta');
  controlla('senza database: indirizzo e orari dei file', /Viale del Toro 22/.test(q.testo) && /9:00/.test(q.testo) && /393338548712/.test(q.html), q.testo);
  await datiDelBackoffice({ DB: { prepare: () => ({ first: async () => { throw new Error('no such table: impostazioni'); } }) } });
  const r = avanzamentoPerCliente({ numero: 'E-2026-000043', ordine: ritiro }, 'pronta');
  controlla('senza le tabelle del backoffice: indirizzo dei file, nessun errore', /Viale del Toro 22/.test(r.testo));
}

console.log('Nomi sul sito dal backoffice (nomi inventati)');
{
  // un nome sul sito cambiato nel backoffice (2026-12-09): al cliente solo quello nuovo; a Endero quello nuovo con il
  // nome di partenza fra parentesi, così il laboratorio riconosce la voce; il nome vero della cartella resta com'è
  const { datiDelBackoffice, ordinePerEndero, ordinePerCliente } = await import(pathToFileURL(uscita).href);
  const catalogo = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/tessuti.json'), 'utf8'));
  const conf = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8'));
  const partenza = catalogo.tessuti.find((t) => t.id === 't0501').nome;
  const taschino = conf.scheda.camicia.campi.find((c) => c.nome === 'taschino').etichetta;
  const francese = conf.scheda.camicia.campi.find((c) => c.nome === 'collo').opzioni.find((o) => o.id === 'francese').nome;
  const valori = {
    'configuratore.scelte': { personalizzazioni_spente: [], colli_spenti: [], consegne_spente: [], nomi: { personalizzazioni: { taschino: 'Tasca sul petto' }, colli: { francese: 'Francese classico' } } },
    'configuratore.tessuti': { spenti: [], nomi: { t0501: 'Popeline di prova' } },
  };
  const db = {
    prepare: () => ({
      first: async () => null,
      bind: () => ({ all: async () => ({ results: Object.entries(valori).map(([chiave, v]) => ({ chiave, valore: JSON.stringify(v) })) }) }),
    }),
  };
  const o = {
    quantita: 1, tessuto: 't0501', collo: 'francese', taschino: { tessuto: 't0501' }, asola: null, bottone: 'tinta', filato_bottone: '', iniziali: null,
    interno_collo: null, interno_polso: null, polsino: null,
    misure: { giro_collo: 41, spalla: 47, spallina: 16.5, torace: 56, pancia: 51, bacino: 54, lunghezza_manica: 61, braccio: 19.25, avambraccio: 15.5, polso: 11, lunghezza_davanti: 69, lunghezza_dietro: 80.5 },
    cliente: { nome: 'Mario Rossi', telefono: '333 1234567', email: 'mario@esempio.it' }, spedizione: { modo: 'ritiro' },
    conti: { personalizzazioni: ['taschino'], camicia: 100, quantita: 1, capi: 100, spedizione: 0, gratis: false, totale: 100 },
  };
  const dati = { numero: 'E-2026-000050', ordine: o, taglia: { riga: 'Taglia 41', daVerificare: false, motivi: [] }, pagato: new Date('2026-12-09T10:00:00Z'), pagatoCentesimi: 10000, totaleCentesimi: 10000,
    emailCliente: 'mario@esempio.it', tessutiVeri: { t0501: { articolo: 'Articolo Finto', codice: 'F-1', cartella: 'Cartella Finta', posizione: '2' } } };
  await datiDelBackoffice({ DB: db });
  const a = ordinePerEndero(dati), c = ordinePerCliente(dati);
  controlla('al cliente: il tessuto con il nome nuovo, senza quello di partenza', c.html.includes('Popeline di prova') && !c.html.includes(partenza) && c.testo.includes('Popeline di prova'), c.testo.match(/.*Popeline.*|.*Tessuto.*/g)?.join(' / '));
  controlla('al cliente: collo e personalizzazione con il nome nuovo', c.testo.includes('Francese classico') && c.testo.includes('Tasca sul petto') && !new RegExp(`\\b${taschino}\\b`).test(c.testo.replace('Tasca sul petto', '')), c.testo.slice(0, 600));
  controlla(`a Endero: il tessuto «Popeline di prova (${partenza})» e il nome vero della cartella`, a.html.includes(`Popeline di prova (${partenza})`) && /Articolo Finto · F-1/.test(a.html), a.testo.match(/.*Popeline.*/g)?.join(' / '));
  controlla(`a Endero: «Francese classico (${francese})» e «Tasca sul petto (${taschino})»`, a.testo.includes(`Francese classico (${francese})`) && a.testo.includes(`Tasca sul petto (${taschino})`), a.testo.slice(0, 800));
  // tornati ai nomi di partenza: le email di prima, senza parentesi
  valori['configuratore.scelte'] = { personalizzazioni_spente: [], colli_spenti: [], consegne_spente: [], nomi: { personalizzazioni: {}, colli: {} } };
  valori['configuratore.tessuti'] = { spenti: [], nomi: {} };
  await datiDelBackoffice({ DB: db });
  const a2 = ordinePerEndero(dati), c2 = ordinePerCliente(dati);
  controlla('tornati ai nomi di partenza: niente nomi nuovi né parentesi', !/Popeline di prova|Francese classico|Tasca sul petto/.test(a2.html + c2.html) && c2.html.includes(partenza) && !a2.testo.includes(`${francese} (`), a2.testo.slice(0, 300));
  await datiDelBackoffice({});
}

rmSync(cartella, { recursive: true, force: true });
console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
