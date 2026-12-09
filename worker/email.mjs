// Le email dei moduli (proprietario, 2026-11-24). A Endero arriva ogni richiesta salvata dal sito; chi l'ha mandata
// riceve una conferma breve, se ha lasciato l'email. Si mandano con Resend (https://resend.com) dal dominio
// endero.men; i testi stanno in contenuti/it/email.json.
//
// Aspetto (proprietario, 2026-11-25: «Con una foto», «invece di mettere il numero WA inserisci un tasto»): in cima la
// foto del tipo di richiesta con il logo (public/email/, fatte da tools/immagini-email.js), poi il testo, il
// riepilogo e i tasti; in fondo la fascia blu con sede, WhatsApp e Instagram. È HTML da email: tabelle e stili
// scritti su ogni elemento, perché molti programmi di posta ignorano il resto. Senza immagini resta tutto leggibile.
//
// Segreti del Worker, mai nel repository: RESEND_API_KEY (la chiave di Resend) ed EMAIL_DESTINATARIO (la casella di
// Endero che riceve le richieste; più indirizzi separati da virgole). Variabili (wrangler.toml): EMAIL_MITTENTE
// ("Endero <noreply@endero.men>") ed EMAIL_RISPOSTE (dove rispondono i clienti alla conferma: info@endero.men; se dal
// backoffice l'email dell'azienda è cambiata, quella).
// Senza chiave o senza destinatario non parte nulla: la richiesta resta comunque salvata nel database.
//
// Questo file non è il punto d'ingresso del Worker: può esportare anche costanti (vedi CLAUDE.md, 2026-11-20).

import testi from '../contenuti/it/email.json';
import rivenditori from '../contenuti/it/diventa-rivenditore.json';
import sitoDiPartenza from '../contenuti/it/sito.json';
import configuratore from '../contenuti/it/configuratore.json';
import catalogo from '../contenuti/it/tessuti.json';
import promo from '../contenuti/it/promo.json';
import doveSiamo from '../contenuti/it/dove-siamo.json';
import { numeroInternazionale, controlla } from '../src/controlli.mjs';
import { ordineDiOggi, nomePaese } from '../src/configuratore/ordine.mjs';
import { CHIAVI, scelteLette, tessutiLetti } from '../src/configuratore/impostazioni.mjs';
import { sitoConAzienda } from './gestione/azienda.mjs';
import { scriviOrari } from '../src/parti/orari.mjs';

// I dati dell'azienda (contatti, società, Instagram) e gli orari della sede: quelli di contenuti/it/sito.json e
// dove-siamo.json finché il backoffice non li cambia (worker/gestione/sito.mjs). Ogni invio li rilegge dal database
// (impostazioni «azienda» e «orari») prima di scrivere le email: senza database, o senza le tabelle, restano quelli dei file.
let sito = sitoDiPartenza;
let orariSede = '';
// I nomi sul sito di tessuti, colli e personalizzazioni cambiati dal backoffice (nomiDelSito, sotto).
const SENZA_NOMI = { tessuti: new Map(), personalizzazioni: {}, colli: {} };
let nomiSito = SENZA_NOMI;
/** Dove rispondono i clienti alle email che ricevono: l'email dell'azienda, se il backoffice l'ha cambiata (revisione
 *  del 2026-12-09: restava quella di prima); se no EMAIL_RISPOSTE. Le email a Endero non la usano. */
const rispostaCliente = (env) => (sito.contatti?.email && sito.contatti.email !== sitoDiPartenza.contatti.email ? sito.contatti.email : env.EMAIL_RISPOSTE || 'info@endero.men');
export async function datiDelBackoffice(env) {
  sito = await sitoConAzienda(env, sitoDiPartenza);
  orariSede = '';
  try {
    const r = env?.DB && await env.DB.prepare("SELECT valore FROM impostazioni WHERE chiave = 'orari'").first();
    const s = r ? JSON.parse(r.valore)?.settimana : null;
    if (s) orariSede = scriviOrari(s);
  } catch { /* senza tabella: gli orari dei file */ }
  nomiSito = await nomiDelSito(env);
}

/**
 * I nomi sul sito cambiati dal backoffice (proprietario, 2026-12-09; src/configuratore/impostazioni.mjs):
 * { tessuti: Map id → nome, personalizzazioni: { nome: etichetta }, colli: { id: nome } }. Al cliente si scrive il nome
 * nuovo; a Endero (email e scheda dell'ordine del backoffice) il nuovo con quello di partenza fra parentesi. Senza
 * database, o senza la tabella del backoffice, nessuno.
 */
export async function nomiDelSito(env) {
  if (!env?.DB) return SENZA_NOMI;
  try {
    const { results } = await env.DB.prepare('SELECT chiave, valore FROM impostazioni WHERE chiave IN (?1, ?2)').bind(CHIAVI.scelte, CHIAVI.tessuti).all();
    const v = {};
    for (const r of results || []) { try { v[r.chiave] = JSON.parse(r.valore); } catch { /* una voce rotta non conta */ } }
    const s = scelteLette(v[CHIAVI.scelte], configuratore);
    const t = tessutiLetti(v[CHIAVI.tessuti]);
    return { tessuti: new Map(Object.entries(t.nomi).filter(([id, n]) => NOMI_TESSUTI.has(id) && n !== NOMI_TESSUTI.get(id))), personalizzazioni: s.nomi.personalizzazioni, colli: s.nomi.colli };
  } catch {
    return SENZA_NOMI;
  }
}

const BLU = '#0f285e', CARTA = '#faf9f7', PANNELLO = '#eceae5', FILO = '#fbf9f4', TENUE = '#5b6b8c';
const CARATTERE = `'Archivo', 'Helvetica Neue', Helvetica, Arial, sans-serif`;
// le immagini hanno la versione nel nome (testata-contatto-1.jpg): se si rifanno, si cambia numero e si tengono i file
// vecchi in public/email/, che le email già mandate continuano a mostrare (il sito non distingue «?v=»)
const VERSIONE_IMMAGINI = 1;
const TIPI = ['contatto', 'presa-misure', 'rivenditore'];

const pulisci = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const riempi = (modello, valori) => modello.replace(/\{(\w+)\}/g, (_, k) => valori[k] ?? '');
// nelle intestazioni (oggetto, nomi) niente a capo né caratteri di controllo, e al più 160 caratteri. Se è più lunga
// (l'oggetto dell'ordine con tante variazioni di taglia) si taglia a una voce intera e si chiude con «…», non a metà
// di una misura con un «·» rimasto in fondo (l'ordine di prova del 2026-11-27); la riga intera è nel testo
const inRiga = (v) => {
  const s = String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if (s.length <= 160) return s;
  const taglio = s.slice(0, 159);
  const voce = taglio.lastIndexOf(' · ');
  const fine = voce > 60 ? voce : taglio.lastIndexOf(' ') > 60 ? taglio.lastIndexOf(' ') : 159;
  return `${taglio.slice(0, fine).replace(/[\s·]+$/, '')}…`;
};
const tipoDi = (r) => (TIPI.includes(r.tipo) ? r.tipo : 'contatto');
const dominio = () => String(sito.dominio || 'https://endero.men').replace(/\/$/, '');
const immagine = (nome) => `${dominio()}/email/${nome.replace(/(\.\w+)$/, `-${VERSIONE_IMMAGINI}$1`)}`;
// nel riepilogo al cliente solo ciò che il sito ha controllato: il testo libero (messaggio, negozio, sito) no, perché
// la conferma parte verso un indirizzo che nessuno ha verificato e non deve poter portare parole o link di altri
const LIBERI = ['messaggio', 'attivita', 'profilo'];

/** Il giorno scelto per la presa misure, all'italiana: «martedì 1 dicembre 2026». */
function giornoScritto(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return String(s || '');
  try {
    return new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(s + 'T12:00:00Z'));
  } catch {
    return s;
  }
}

/** Il Paese da cui ci si è collegati, per nome: «IT» → «Italia». */
function paeseScritto(codice) {
  const c = String(codice || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return c;
  try {
    return new Intl.DisplayNames(['it'], { type: 'region' }).of(c) || c;
  } catch {
    return c;
  }
}

/** Giorno e ora di arrivo, all'ora italiana: «mercoledì 25 novembre alle 20:49». */
export function quando(data = new Date()) {
  try {
    const giorno = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Rome' }).format(data);
    const ora = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(data);
    return `${giorno} alle ${ora}`;
  } catch {
    return data.toISOString();
  }
}

/**
 * Le righe della richiesta, nell'ordine in cui le legge Endero: [etichetta, valore], solo quelle compilate.
 * `tecniche`: anche pagina del sito e Paese di collegamento (servono a Endero, non al cliente).
 */
export function righe(r, { tecniche = true, liberi = true } = {}) {
  const v = testi.a_endero.voci;
  const out = [];
  const metti = (etichetta, valore) => {
    const testo = Array.isArray(valore) ? valore.join(', ') : String(valore ?? '').trim();
    if (testo) out.push([etichetta, testo]);
  };
  metti(v.nome, r.nome);
  metti(v.telefono, r.telefono);
  metti(v.email, r.email);
  metti(v.giorno, giornoScritto(r.giorno));
  metti(v.fascia, r.fascia);
  // i campi propri dei rivenditori, con le etichette della loro pagina
  if (r.tipo === 'rivenditore' && r.dettagli) {
    let d = {};
    try { d = JSON.parse(r.dettagli); } catch { d = {}; }
    for (const c of rivenditori.modulo.campi) {
      if (c.nome in d && (liberi || !LIBERI.includes(c.nome))) metti(c.etichetta.replace(/\s*\(facoltativ[oa]\)\s*$/i, ''), d[c.nome]);
    }
  }
  if (liberi) metti(v.messaggio, r.messaggio);
  if (tecniche) {
    metti(v.pagina, r.pagina);
    metti(v.paese, paeseScritto(r.paese));
  }
  return out;
}

// ---------------------------------------------------------------- i pezzi dell'HTML

/**
 * Un tasto: pieno (blu) o di contorno. Una piccola tabella con il link dentro: Outlook per Windows non dà spazio
 * interno ai link, alle celle sì. Sul telefono i tasti prendono tutta la larghezza, uno sotto l'altro.
 */
function tasto(testo, href, { pieno = true } = {}) {
  const colore = pieno ? FILO : BLU;
  const fondo = pieno ? BLU : '#ffffff';
  return `<table role="presentation" class="tasto" align="left" cellpadding="0" cellspacing="0" border="0" style="margin:0 8px 10px 0;border-collapse:separate;">
      <tr><td bgcolor="${fondo}" style="border:1px solid ${BLU};border-radius:999px;background:${fondo};mso-padding-alt:15px 26px;"><a href="${pulisci(href)}" target="_blank" style="display:inline-block;padding:15px 26px;border-radius:999px;color:${colore};font-family:${CARATTERE};font-size:13px;font-weight:600;letter-spacing:0.08em;line-height:16px;text-transform:uppercase;text-decoration:none;">${pulisci(testo)}</a></td></tr>
    </table>`;
}

/** Il riquadro con le righe: etichetta piccola sopra, valore sotto (si legge bene anche sul telefono). */
function riquadro(titolo, elenco) {
  if (!elenco.length) return '';
  const voci = elenco.map(([e, v], i) => `<tr><td style="padding:${i ? '14px' : '0'} 0 0;font-family:${CARATTERE};">
      <div style="font-size:11px;line-height:16px;letter-spacing:0.08em;text-transform:uppercase;color:${TENUE};">${pulisci(e)}</div>
      <div style="padding-top:3px;font-size:15px;line-height:22px;color:${BLU};word-break:break-word;">${pulisci(v).replace(/\r?\n/g, '<br>')}</div>
    </td></tr>`).join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARTA}" style="border-collapse:separate;background:${CARTA};border-radius:14px;">
  <tr><td style="padding:22px 24px 24px;">
    <div style="padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid ${PANNELLO};font-family:${CARATTERE};font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BLU};">${pulisci(titolo)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${voci}</table>
  </td></tr></table>`;
}

/** La fascia blu in fondo: logo, sede (con il link alla mappa), WhatsApp, Instagram, il sito. */
function piede(nota) {
  const c = sito.contatti;
  const insta = (sito.social || []).find((s) => /instagram/i.test(s.nome));
  const link = (testo, href) => `<a href="${pulisci(href)}" target="_blank" style="color:${FILO};text-decoration:underline;text-underline-offset:2px;">${pulisci(testo)}</a>`;
  const contatti = [
    link(`${testi.comune.whatsapp} ${c.whatsapp}`, c.whatsapp_link),
    insta ? link(testi.comune.instagram, insta.link) : '',
    link(dominio().replace(/^https?:\/\//, ''), dominio() + '/'),
  ].filter(Boolean).join(' &nbsp;·&nbsp; ');
  return `<tr><td class="dentro" bgcolor="${BLU}" style="padding:34px 44px 30px;background:${BLU};font-family:${CARATTERE};color:${FILO};">
    <a href="${pulisci(dominio())}/" target="_blank"><img src="${immagine('logo-bianco.png')}" width="120" alt="Endero" style="display:block;width:120px;height:auto;border:0;color:${FILO};font-size:18px;font-weight:600;letter-spacing:0.08em;"></a>
    <p style="margin:20px 0 0;font-size:14px;line-height:21px;">${pulisci(c.via)}, ${pulisci(c.citta)} (${pulisci(c.provincia)})<br>${link(testi.comune.come_arrivare, c.mappa)}</p>
    <p style="margin:14px 0 0;font-size:14px;line-height:21px;">${contatti}</p>
    <p style="margin:22px 0 0;font-size:11px;line-height:17px;color:#b9c1d3;">${pulisci(sito.societa?.ragione_sociale || '')}${sito.societa?.partita_iva ? ` · P. IVA ${pulisci(sito.societa.partita_iva)}` : ''}<br>${pulisci(nota)}</p>
  </td></tr>`;
}

/** La pagina intera: testata con la foto, il contenuto, il piè di pagina. `testata` ({ src, alt }) sostituisce la
 *  foto di sempre: la camicia dell'ordine, nell'email al cliente. */
function pagina({ titolo, anteprima, tipo, corpo, nota, avviso = '', testata = null }) {
  return `<!doctype html>
<html lang="it" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${pulisci(titolo)}</title>
<style>
  body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; }
  .titolo { font-stretch: 118%; }
  /* Mail dell'iPhone trasforma da sé in link numeri e indirizzi: restano del colore del testo intorno */
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
  @media (max-width: 620px) {
    .fuori { padding: 0 !important; }
    .scatola { border-radius: 0 !important; }
    .dentro { padding-left: 24px !important; padding-right: 24px !important; }
    .titolo { font-size: 26px !important; line-height: 32px !important; }
    .tasto { width: 100% !important; float: none !important; margin: 0 0 10px !important; }
    .tasto a { display: block !important; text-align: center !important; }
  }
</style>
<!-- il carattere del sito, dove si può: Outlook per Windows non legge le media query, e senza questa barriera
     scriverebbe tutto in Times New Roman -->
<style>
  @media screen { @font-face { font-family: 'Archivo'; src: url('${dominio()}/font/archivo-var.woff2') format('woff2'); font-weight: 100 900; font-stretch: 62% 125%; } }
</style>
<!--[if mso]><style>td, p, div, a, h1, strong { font-family: Arial, Helvetica, sans-serif !important; }</style><![endif]-->
</head>
<body style="margin:0;padding:0;background:${PANNELLO};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${pulisci(anteprima)}${'&#8199;&#847; '.repeat(90)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PANNELLO};">
<tr><td class="fuori" align="center" style="padding:32px 12px;">
  <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
  <table role="presentation" class="scatola" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;">
    <tr><td bgcolor="${BLU}" style="background:${BLU};line-height:0;">
      <a href="${pulisci(dominio())}/" target="_blank" style="text-decoration:none;"><img src="${pulisci(testata?.src || immagine(`testata-${tipo}.jpg`))}" width="600" alt="${pulisci(testata?.alt || testi.comune.alt_testata)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;background:${BLU};color:${FILO};font-family:${CARATTERE};font-size:${testata ? 18 : 22}px;font-weight:600;letter-spacing:0.1em;line-height:${testata ? 30 : 60}px;text-align:center;text-decoration:none;"></a>
    </td></tr>
    ${avviso ? `<tr><td class="dentro" bgcolor="#fff3c4" style="padding:16px 44px;background:#fff3c4;font-family:${CARATTERE};font-size:15px;line-height:22px;font-weight:600;color:${BLU};">${pulisci(avviso)}</td></tr>` : ''}
    ${corpo}
    ${piede(nota)}
  </table>
  <!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

/** Il blocco di apertura: etichetta piccola, titolo grande, testo. */
function apertura(etichetta, titolo, testo) {
  return `<tr><td class="dentro" style="padding:40px 44px 26px;font-family:${CARATTERE};color:${BLU};">
    <div style="font-size:12px;font-weight:600;letter-spacing:0.12em;line-height:16px;text-transform:uppercase;color:${TENUE};">${pulisci(etichetta)}</div>
    <h1 class="titolo" style="margin:12px 0 0;font-size:30px;line-height:36px;font-weight:600;letter-spacing:-0.01em;color:${BLU};word-break:break-word;">${pulisci(titolo)}</h1>
    ${testo ? `<p style="margin:14px 0 0;font-size:16px;line-height:25px;color:${BLU};">${pulisci(testo)}</p>` : ''}
  </td></tr>`;
}

// ---------------------------------------------------------------- le due email

/** L'email per Endero: chi ha scritto, i tasti per rispondergli, tutta la richiesta. Chi risponde, risponde al cliente. */
export function perEndero(r, { arrivo = new Date() } = {}) {
  const t = testi.a_endero;
  const tipo = t.tipi[r.tipo] || t.tipi.contatto;
  const elenco = righe(r);
  const nome = inRiga(r.nome);
  let dettagli = {};
  try { dettagli = JSON.parse(r.dettagli || '{}'); } catch { dettagli = {}; }
  const numero = numeroInternazionale(r.telefono, r.tipo === 'rivenditore' ? dettagli.nazione : '');
  // WhatsApp solo per i cellulari: un fisso italiano (39 e poi 0) su WhatsApp di solito non c'è
  const wa = numero && !/^390/.test(numero) ? numero : '';
  // l'indirizzo nel link mailto, codificato: nessun carattere può aggiungere destinatari
  const mailto = r.email ? r.email.split('@').map(encodeURIComponent).join('@') : '';
  const nota = r.email ? riempi(t.rispondi, { email: r.email }) : t.senza_email;
  const arrivata = riempi(t.arrivata, { quando: quando(arrivo) });
  const tasti = [
    wa ? tasto(t.tasti.whatsapp, `https://wa.me/${wa}?text=${encodeURIComponent(riempi(t.whatsapp_testo, { nome: nome.split(' ')[0] }))}`) : '',
    numero ? tasto(t.tasti.chiama, `tel:+${numero}`, { pieno: !wa }) : '',
    mailto ? tasto(t.tasti.email, `mailto:${mailto}?subject=${encodeURIComponent(`Endero · ${tipo}`)}`, { pieno: !numero }) : '',
  ].join('\n');
  const corpo = `${apertura(riempi(t.etichetta, { tipo }), nome, arrivata)}
    ${tasti ? `<tr><td class="dentro" style="padding:0 44px 18px;">${tasti}</td></tr>` : ''}
    <tr><td class="dentro" style="padding:6px 44px 0;">${riquadro(t.dati, elenco)}</td></tr>
    <tr><td class="dentro" style="padding:18px 44px 38px;font-family:${CARATTERE};font-size:13px;line-height:20px;color:${TENUE};">${pulisci(nota)}</td></tr>`;
  const testo = [riempi(t.etichetta, { tipo }), nome, arrivata, '', ...elenco.map(([e, v]) => `${e}: ${v}`), '',
    wa ? `${t.tasti.whatsapp}: https://wa.me/${wa}` : '', nota].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
  const oggetto = inRiga(riempi(t.oggetto, { tipo, nome }));
  const anteprima = [nome, r.telefono, dettagli.citta].filter(Boolean).join(' · ');
  return { oggetto, testo, html: pagina({ titolo: oggetto, anteprima, tipo: tipoDi(r), corpo, nota: t.piede }) };
}

/** La conferma per chi ha mandato la richiesta: due righe, il riepilogo, WhatsApp e un rimando al sito. */
export function perCliente(r) {
  const t = testi.al_cliente;
  const tipo = tipoDi(r);
  const saluto = riempi(t.saluto, { nome: inRiga(r.nome).split(' ')[0] || '' });
  const corpoTesto = t.testo[tipo];
  const elenco = righe(r, { tecniche: false, liberi: false });
  const rimando = t.rimandi[tipo];
  const whatsapp = `${sito.contatti.whatsapp_link}?text=${encodeURIComponent(t.whatsapp_testo)}`;
  const corpo = `${apertura(t.etichetta, saluto, corpoTesto)}
    <tr><td class="dentro" style="padding:0 44px 8px;">${riquadro(t.riepilogo, elenco)}</td></tr>
    <tr><td class="dentro" style="padding:22px 44px 12px;">${tasto(t.whatsapp, whatsapp)}\n${rimando ? tasto(rimando.testo, dominio() + rimando.href, { pieno: false }) : ''}</td></tr>
    <tr><td class="dentro" style="padding:6px 44px 38px;font-family:${CARATTERE};font-size:15px;line-height:22px;color:${BLU};">${pulisci(t.firma)}<br><strong style="letter-spacing:0.12em;text-transform:uppercase;">Endero</strong></td></tr>`;
  const testo = [saluto, corpoTesto, '', t.riepilogo + ':', ...elenco.map(([e, v]) => `${e}: ${v}`), '',
    `${t.whatsapp}: ${whatsapp}`, rimando ? `${rimando.testo}: ${dominio()}${rimando.href}` : '', '', t.firma, 'Endero', '',
    `${sito.contatti.via}, ${sito.contatti.citta} · ${sito.contatti.email}`].join('\n').replace(/\n{3,}/g, '\n\n');
  return { oggetto: inRiga(t.oggetto), testo, html: pagina({ titolo: t.oggetto, anteprima: `${saluto} ${corpoTesto}`, tipo, corpo, nota: t.piede }) };
}

/** Manda un'email con Resend. Restituisce vero se Resend l'ha presa in carico. */
async function manda(env, { a, oggetto, testo, html, rispondiA, allegati = [] }) {
  const risposta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_MITTENTE || 'Endero <noreply@endero.men>',
      to: a,
      subject: oggetto,
      text: testo,
      html,
      ...(rispondiA ? { reply_to: rispondiA } : {}),
      // le immagini allegate in linea (la camicia dell'ordine): nell'HTML si chiamano «cid:…»
      ...(allegati.length ? { attachments: allegati } : {}),
    }),
  });
  if (!risposta.ok) console.error('email non partita', risposta.status, (await risposta.text()).slice(0, 300));
  return risposta.ok;
}

/** Dopo il salvataggio: l'avviso a Endero e la conferma al cliente. Non blocca la risposta al modulo. */
export async function avvisa(env, r) {
  await datiDelBackoffice(env);
  if (!env.RESEND_API_KEY || !env.EMAIL_DESTINATARIO) return { endero: false, cliente: false };
  const destinatari = String(env.EMAIL_DESTINATARIO).split(',').map((x) => x.trim()).filter(Boolean);
  const esito = { endero: false, cliente: false };
  try {
    esito.endero = await manda(env, { a: destinatari, ...perEndero(r), rispondiA: r.email || undefined });
  } catch (errore) {
    console.error('avviso a Endero non partito', errore);
  }
  if (r.email) {
    try {
      esito.cliente = await manda(env, { a: [r.email], ...perCliente(r), rispondiA: rispostaCliente(env) });
    } catch (errore) {
      console.error('conferma al cliente non partita', errore);
    }
  }
  return esito;
}

// ================================================================ le email dell'ordine del configuratore
//
// Partono a pagamento fatto (worker/ordine.mjs, webhook di Stripe), una volta sola. A Endero e a Ennio tutto l'ordine
// come lo legge il reparto: in cima la taglia di partenza con le variazioni, poi la camicia, i tessuti con il nome
// vero della cartella colori (configurazione riservata, mai nel repository), le misure, il cliente con i tasti per
// rispondergli, la consegna e gli importi. Al cliente la conferma con il riepilogo, i nomi dei tessuti del sito e il
// totale pagato. Destinatari: segreto EMAIL_ORDINI (uno o più indirizzi separati da virgola; se manca,
// EMAIL_DESTINATARIO).

const C = configuratore.scheda;
const NOMI_TESSUTI = new Map(catalogo.tessuti.map((t) => [t.id, t.nome]));
const ROSSO = '#9c2a1a', ROSATO = '#fbeae6';
const campoConf = (nome) => C.camicia.campi.find((c) => c.nome === nome);
const opzione = (elenco, id) => (elenco || []).find((x) => x.id === id)?.nome || id || '';
const colore = (id) => opzione(C.colori_filo, id);
// le parti della camicia che hanno un tessuto, nell'ordine della pagina
const PARTI_TESSUTO = [
  ['tessuto', (o) => o.tessuto],
  ['taschino', (o) => o.taschino?.tessuto],
  ['interno_collo', (o) => o.interno_collo?.tessuto],
  ['interno_polso', (o) => o.interno_polso?.tessuto],
  ['polsino', (o) => o.polsino?.tessuto],
  ['fintone', (o) => o.fintone?.tessuto],
];

/** Euro all'italiana: «120 €», «12,50 €». */
export function euro(n) {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
  } catch {
    return `${v} €`;
  }
}
const cm = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');

/** Un nome sul sito: il nuovo se il backoffice l'ha cambiato (con quello di partenza fra parentesi, per Endero). */
const nomeCon = (partenza, nuovo, conPartenza) => (!nuovo || nuovo === partenza ? partenza : conPartenza ? `${nuovo} (${partenza})` : nuovo);
/**
 * Il nome del sito di un tessuto («Popeline bianco»), o l'id se non è nel catalogo. `nomi`: i nomi cambiati dal
 * backoffice (di serie, quelli letti con l'ultimo invio); `conPartenza`: anche quello di partenza, fra parentesi.
 */
export const tessutoSito = (id, { nomi = nomiSito, conPartenza = false } = {}) => nomeCon(NOMI_TESSUTI.get(id) || id || '', NOMI_TESSUTI.has(id) ? nomi.tessuti?.get(id) : '', conPartenza);
/** L'etichetta di una voce della camicia («Taschino»), con il nome cambiato dal backoffice. */
const etichettaSito = (nome, { nomi = nomiSito, conPartenza = false } = {}) => nomeCon(campoConf(nome)?.etichetta || nome, nomi.personalizzazioni?.[nome], conPartenza);
/** Il nome di un collo, con quello cambiato dal backoffice. */
const colloSito = (id, { nomi = nomiSito, conPartenza = false } = {}) => nomeCon(opzione(campoConf('collo')?.opzioni, id), nomi.colli?.[id], conPartenza);

/**
 * Le scelte della camicia, [voce, valore], con i nomi del sito. Per il cliente e per Endero (`opzioni`: { nomi,
 * conPartenza }, come tessutoSito).
 */
export function scelteCamicia(o, opzioni = {}) {
  const v = testi.ordine.a_endero.voci;
  const et = (nome) => etichettaSito(nome, opzioni);
  const tessutoSito_ = (id) => tessutoSito(id, opzioni);
  const personalizzato = C.personalizzato || 'Personalizzato';
  const out = [[v.quantita, String(o.quantita || 1)], [et('tessuto'), tessutoSito_(o.tessuto)]];
  out.push([et('collo'), colloSito(o.collo, opzioni)]);
  out.push([et('taschino'), o.taschino ? `${v.si} · ${tessutoSito_(o.taschino.tessuto)}` : v.no]);
  out.push([et('asola'), o.asola ? `${v.si} · ${colore(o.asola.colore)}` : v.no]);
  out.push([et('bottone'), opzione(campoConf('bottone')?.opzioni, o.bottone)]);
  out.push([et('filato_bottone'), o.filato_bottone ? colore(o.filato_bottone) : v.nessuna]);
  const posizioni = campoConf('iniziali')?.se_si?.[0]?.opzioni;
  // (un ordine salvato prima del 27 novembre non ha il colore del filo: lì il ricamo era blu Endero)
  out.push([et('iniziali'), o.iniziali ? riempi(v.iniziali, { lettere: o.iniziali.lettere, posizione: opzione(posizioni, o.iniziali.posizione), colore: o.iniziali.colore ? colore(o.iniziali.colore).toLowerCase() : v.filo_predefinito }) : v.no]);
  // (un ordine salvato prima del 3 dicembre non ha il fintone: era standard)
  for (const nome of ['interno_collo', 'interno_polso', 'polsino', 'fintone']) {
    out.push([et(nome), o[nome] ? `${personalizzato} · ${tessutoSito_(o[nome].tessuto)}` : (C.standard || v.standard)]);
  }
  return out;
}

/** Ritiro o spedizione, [voce, valore]. `note`: anche le note per il corriere (solo a Endero: sono testo libero). */
export function consegna(o, { note = true } = {}) {
  const v = testi.ordine.a_endero.voci;
  const modo = C.spedizione.opzioni.find((s) => s.id === o.spedizione?.modo);
  const out = [[v.modo, modo ? [modo.nome, modo.giorni ? modo.dettaglio : ''].filter(Boolean).join(' · ') : '']];
  const a = o.spedizione?.indirizzo;
  if (a) {
    out.push([v.destinatario, a.destinatario]);
    // (la provincia solo in Italia, il Paese solo fuori: 2026-12-08, spedizioni nell'Unione Europea)
    const paese = a.paese && a.paese !== 'IT' ? `\n${nomePaese(a.paese) || a.paese}` : '';
    out.push([v.indirizzo, `${a.indirizzo}\n${a.cap} ${a.citta}${a.provincia ? ` (${a.provincia})` : ''}${paese}`]);
    if (note && a.note) out.push([v.note, a.note]);
  }
  return out.filter(([, x]) => x);
}

/** Le camicie dell'ordine (un ordine salvato prima del 2026-11-28 ne ha una sola, nei campi in cima). */
const camicieDi = (o) => (Array.isArray(o?.camicie) && o.camicie.length ? o.camicie : [o || {}]);

/**
 * Gli importi, [voce, valore]: una riga per camicia («2 × 100 €», con le personalizzazioni se `dettagli`), lo sconto,
 * la spedizione, il totale. I conti sono in centesimi (src/configuratore/ordine.mjs); quelli di prima, in euro, li porta
 * in centesimi ordineDiOggi.
 */
export function importi(o, { dettagli = true, totaleCentesimi = null } = {}) {
  const v = testi.ordine.a_endero.voci;
  const c = o.conti || {};
  const righe = Array.isArray(c.righe) ? c.righe : [];
  const out = [];
  righe.forEach((r, i) => {
    const voce = righe.length > 1 ? riempi(v.camicia_riga, { n: i + 1 }) : v.camicie;
    const pers = dettagli ? ` · ${v.personalizzazioni.toLowerCase()} ${(r.personalizzazioni || []).length}` : '';
    out.push([voce, `${riempi(v.listino, { q: r.quantita, prezzo: euro(r.prezzo) })}${pers}`]);
  });
  if (c.sconto?.percento) {
    const voce = c.sconto.promo ? riempi(v.promo, { nome: c.sconto.nome || promo.nome, percento: c.sconto.percento }) : riempi(v.sconto, { percento: c.sconto.percento, quante: c.quantita });
    // (dal 2026-12-08 lo sconto ha il suo importo, a parte quello del codice; gli ordini di prima hanno solo il risparmio)
    out.push([voce, `−${euro((Number.isInteger(c.sconto.importo) ? c.sconto.importo : c.risparmio || 0) / 100)}`]);
  }
  // il codice sconto, se è stato applicato
  const kc = c.codice && c.codice.applicato !== false ? c.codice : null;
  if (kc && kc.importo > 0) {
    out.push([`${riempi(v.codice, { codice: kc.codice })}${kc.tipo === 'percento' ? ` · ${kc.valore}%` : ''}`, `−${euro(kc.importo / 100)}`]);
  }
  if (o.spedizione?.modo !== 'ritiro') {
    out.push([kc?.spedizione ? riempi(v.spedizione_codice, { codice: kc.codice }) : v.spedizione, c.spedizione ? euro(c.spedizione / 100) : v.gratis]);
  }
  out.push([v.totale, euro((Number.isInteger(totaleCentesimi) ? totaleCentesimi : c.totale || 0) / 100)]);
  return out;
}

/** Il riquadro a due colonne: voce a sinistra, valore a destra. Per elenchi di cose brevi (camicia, misure, importi). */
function colonne(titolo, elenco, { nota = '', ultimaForte = false } = {}) {
  const voci = elenco.map(([e, v], i) => {
    const forte = ultimaForte && i === elenco.length - 1;
    const bordo = i ? `border-top:1px solid ${PANNELLO};` : '';
    return `<tr>
      <td valign="top" style="${bordo}padding:10px 12px 10px 0;font-family:${CARATTERE};font-size:${forte ? 15 : 14}px;line-height:20px;color:${forte ? BLU : TENUE};${forte ? 'font-weight:600;' : ''}">${pulisci(e)}</td>
      <td valign="top" align="right" style="${bordo}padding:10px 0;font-family:${CARATTERE};font-size:${forte ? 18 : 15}px;line-height:20px;color:${BLU};font-weight:600;text-align:right;word-break:break-word;">${pulisci(v).replace(/\r?\n/g, '<br>')}</td>
    </tr>`;
  }).join('\n');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARTA}" style="border-collapse:separate;background:${CARTA};border-radius:14px;">
  <tr><td style="padding:22px 24px 14px;">
    <div style="padding-bottom:12px;margin-bottom:2px;border-bottom:1px solid ${PANNELLO};font-family:${CARATTERE};font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BLU};">${pulisci(titolo)}</div>
    ${nota ? `<div style="padding:10px 0 4px;font-family:${CARATTERE};font-size:13px;line-height:19px;color:${TENUE};">${pulisci(nota)}</div>` : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${voci}</table>
  </td></tr></table>`;
}

/** Un avviso in rosso, ben visibile. */
const avvisoRosso = (testo) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${ROSATO}" style="padding:12px 14px;background:${ROSATO};border-radius:10px;font-family:${CARATTERE};font-size:14px;line-height:20px;font-weight:600;color:${ROSSO};">${pulisci(testo)}</td></tr></table>`;

/** La taglia per il reparto, in grande sul blu; sotto, in rosso, il motivo per cui va verificata. */
function riquadroTaglia(t) {
  const a = testi.ordine.a_endero;
  const avviso = !t ? a.taglia_assente : t.daVerificare ? `${a.verifica}: ${(t.motivi || []).join('; ')}` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BLU}" style="border-collapse:separate;background:${BLU};border-radius:14px;">
  <tr><td style="padding:22px 24px 24px;font-family:${CARATTERE};color:${FILO};">
    <div style="font-size:12px;font-weight:600;letter-spacing:0.1em;line-height:16px;text-transform:uppercase;color:#b9c1d3;">${pulisci(a.taglia)}</div>
    ${(() => {
      // la taglia in grande, sotto una variazione per riga: «collo +2 cm» non si spezza a metà sul telefono
      const [prima, ...variazioni] = String(t?.riga || '—').split(' · ');
      return `<div class="titolo" style="padding-top:10px;font-size:28px;line-height:34px;font-weight:600;color:${FILO};">${pulisci(prima)}</div>
    ${variazioni.map((x) => `<div style="padding-top:4px;font-size:18px;line-height:25px;font-weight:600;color:${FILO};white-space:nowrap;">${pulisci(x)}</div>`).join('')}`;
    })()}
    ${avviso ? `<div style="height:16px;line-height:16px;font-size:16px;">&nbsp;</div>${avvisoRosso(avviso)}` : ''}
  </td></tr></table>`;
}

/** Il nome vero di un tessuto, se la configurazione riservata ce l'ha: «Articolo · codice». */
const haNomeVero = (vero) => !!(vero && typeof vero === 'object' && (vero.articolo || vero.codice));

/** Se il codice letto sulla cartella colori non era sicuro: la frase da mostrare, con le altre letture possibili. */
function dubbioTessuto(vero) {
  if (!haNomeVero(vero) || !vero.incerto) return '';
  const altre = (Array.isArray(vero.alternative) ? vero.alternative : []).map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 4);
  return testi.ordine.a_endero.tessuto_incerto + (altre.length ? ` ${altre.join(' / ')}` : '');
}

/** Un tessuto per il reparto: la foto del campione, il nome vero della cartella colori e, sotto, il nome del sito. */
function rigaTessuto(parte, id, vero, primo) {
  const a = testi.ordine.a_endero;
  const f = a.campo_tessuto;
  const buono = haNomeVero(vero);
  const titolo = buono ? [vero.articolo, vero.codice].filter(Boolean).join(' · ') : tessutoSito(id, { conPartenza: true });
  // il gruppo: nelle cartelle con più articoli lo stesso codice torna in gruppi diversi, e senza il gruppo non si sa quale sia
  const dettagli = buono ? [['gruppo', vero.gruppo], ['cartella', vero.cartella], ['posizione', vero.posizione], ['composizione', vero.composizione]]
    .filter(([, x]) => x).map(([k, x]) => `${f[k]}: ${x}`) : [];
  const sito = riempi(a.tessuto_sito, { nome: tessutoSito(id, { conPartenza: true }), id });
  const dubbio = dubbioTessuto(vero);
  const campione = `${dominio()}/camicia/tessuti/${encodeURIComponent(id)}.webp`;
  return `<tr><td style="${primo ? '' : `border-top:1px solid ${PANNELLO};`}padding:14px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td width="84" valign="top" style="width:84px;padding-right:14px;"><img src="${pulisci(campione)}" width="84" height="56" alt="${pulisci(tessutoSito(id))}" style="display:block;width:84px;height:56px;border:0;border-radius:8px;background:${PANNELLO};color:${TENUE};font-family:${CARATTERE};font-size:10px;"></td>
      <td valign="top" style="font-family:${CARATTERE};color:${BLU};">
        <div style="font-size:11px;line-height:16px;letter-spacing:0.08em;text-transform:uppercase;color:${TENUE};">${pulisci(parte)}</div>
        <div style="padding-top:2px;font-size:16px;line-height:22px;font-weight:600;color:${BLU};word-break:break-word;">${pulisci(titolo)}</div>
        ${dettagli.map((x) => `<div style="font-size:13px;line-height:19px;color:${BLU};word-break:break-word;">${pulisci(x)}</div>`).join('')}
        ${buono ? '' : `<div style="padding-top:6px;font-size:13px;line-height:18px;font-weight:600;color:${ROSSO};">${pulisci(a.tessuto_mancante)}</div>`}
        ${dubbio ? `<div style="padding-top:6px;font-size:13px;line-height:18px;font-weight:600;color:${ROSSO};word-break:break-word;">${pulisci(dubbio)}</div>` : ''}
        <div style="padding-top:4px;font-size:12px;line-height:17px;color:${TENUE};">${pulisci(sito)}</div>
      </td>
    </tr></table>
  </td></tr>`;
}

/** I tessuti dell'ordine: [parte, id, nome vero o null], nell'ordine della pagina (`opzioni`: come scelteCamicia). */
export function tessutiOrdine(o, veri = {}, opzioni = {}) {
  return PARTI_TESSUTO.map(([nome, prendi]) => [etichettaSito(nome, opzioni), prendi(o)]).filter(([, id]) => id)
    .map(([parte, id]) => [parte, id, veri && Object.hasOwn(veri, id) ? veri[id] : null]);
}

// La miniatura di ogni camicia (src/configuratore/miniatura.js) va allegata all'email e mostrata in linea («cid:»):
// niente indirizzo sul sito da difendere, niente traccia di chi apre l'email, e si vede anche dove le immagini esterne
// sono bloccate (revisione del 2026-11-27). `dati.miniature` è l'elenco dei JPEG in base64, uno per camicia (con dei
// buchi dove manca); la prima si chiama come quando c'era una camicia sola.
const CID = 'camicia-endero';
const cid = (i) => (i ? `${CID}-${i + 1}` : CID);
const miniaturaBuona = (m) => typeof m === 'string' && m.length > 100 && /^[A-Za-z0-9+/]+={0,2}$/.test(m);
/** Le miniature buone di un ordine: [indice della camicia, JPEG in base64]. */
const miniatureBuone = (dati) => (Array.isArray(dati.miniature) ? dati.miniature : [dati.miniatura]).map((m, i) => [i, m]).filter(([, m]) => miniaturaBuona(m));
/** Gli allegati delle miniature per Resend (nessuno se non ce ne sono). */
export const allegatiMiniature = (dati) => miniatureBuone(dati).map(([i, m]) => ({ filename: `camicia-${i + 1}.jpg`, content: m, content_id: cid(i), content_type: 'image/jpeg' }));
/** La descrizione della miniatura: il tessuto (nome del sito) e il collo. */
const descriviCamicia = (modello, o, valori = {}) => riempi(modello, { ...valori, tessuto: tessutoSito(o.tessuto), collo: colloSito(o.collo).toLowerCase() });

/** Le misure scritte dal cliente, come le ha scritte, in centimetri (la taglia e le variazioni restano a Endero). */
export function misureCliente(o) {
  return C.misure.campi.filter((m) => Number.isFinite(o.misure?.[m.nome])).map((m) => [m.etichetta, `${cm(o.misure[m.nome])} cm`]);
}

/** Le misure della camicia stesa, come le legge il reparto: «52» e, per le larghezze, «52 (giro 104)». */
export function misureOrdine(o) {
  const a = testi.ordine.a_endero;
  return C.misure.campi.filter((m) => Number.isFinite(o.misure?.[m.nome]))
    .map((m) => [m.etichetta, `${cm(o.misure[m.nome])}${m.giro ? ` (${riempi(a.giro, { cm: cm(o.misure[m.nome] * 2) })})` : ''}`]);
}

/**
 * L'email dell'ordine per Endero e per Ennio. `dati` è quello di comeEmail in worker/ordine.mjs:
 * { numero, ordine, taglia, pagato, pagatoCentesimi, totaleCentesimi, emailCliente, tessutiVeri }.
 */
// a Endero i nomi cambiati dal backoffice hanno accanto quello di partenza
const A_ENDERO = { conPartenza: true };
export function ordinePerEndero(dati) {
  const a = testi.ordine.a_endero, v = a.voci;
  // (un ordine salvato prima del 2026-11-28, con una camicia sola nei campi in cima, nella forma di oggi)
  const o = ordineDiOggi(dati.ordine || {});
  const cl = o.cliente || {};
  const nome = inRiga(cl.nome);
  const numeroTel = numeroInternazionale(cl.telefono);
  // WhatsApp solo per i cellulari, come nell'avviso dei moduli
  const wa = numeroTel && !/^390/.test(numeroTel) ? numeroTel : '';
  const mailto = cl.email ? cl.email.split('@').map(encodeURIComponent).join('@') : '';
  const tasti = [
    wa ? tasto(testi.a_endero.tasti.whatsapp, `https://wa.me/${wa}?text=${encodeURIComponent(riempi(a.whatsapp_testo, { nome: nome.split(' ')[0], numero: dati.numero }))}`) : '',
    numeroTel ? tasto(testi.a_endero.tasti.chiama, `tel:+${numeroTel}`, { pieno: !wa }) : '',
    mailto ? tasto(testi.a_endero.tasti.email, `mailto:${mailto}?subject=${encodeURIComponent(`Endero · ordine ${dati.numero}`)}`, { pieno: !numeroTel }) : '',
  ].join('\n');
  const t = dati.taglia;
  const camicie = camicieDi(o);
  const tot = camicie.length;
  const clienti = [[v.nome, cl.nome], [v.telefono, cl.telefono], [v.email, cl.email]];
  if (dati.emailCliente && dati.emailCliente.toLowerCase() !== String(cl.email || '').toLowerCase()) clienti.push([v.email_pagamento, dati.emailCliente]);
  const totale = Number.isInteger(dati.totaleCentesimi) ? dati.totaleCentesimi : Math.round(o.conti?.totale || 0);
  const diverso = Number.isInteger(dati.pagatoCentesimi) && dati.pagatoCentesimi !== totale
    ? riempi(a.attenzione_importo, { pagato: euro(dati.pagatoCentesimi / 100), totale: euro(totale / 100) }) : '';
  // un ordine pagato con il pagamento di prova (o con le chiavi di prova di Stripe): PROVA in oggetto e in cima, e il
  // pagamento detto per quello che è, non «Pagato con Stripe» (revisione del 2026-11-29)
  const P = dati.prova ? testi.ordine.prova : null;
  const pagato = riempi(P ? P.pagato : a.pagato, { quando: quando(dati.pagato || new Date()) });
  const nota = '';
  const conti = importi(o, { totaleCentesimi: totale }).concat([[v.pagamento, P ? P.pagamento : v.pagato_stripe]]);
  const blocco = (html, sotto = 14) => `<tr><td class="dentro" style="padding:0 44px ${sotto}px;">${html}</td></tr>`;
  const allegati = allegatiMiniature(dati);
  const conFoto = new Set(allegati.map((x) => x.content_id));
  // ogni camicia: il titolo («Camicia 2 di 3» se sono più d'una), la camicia come l'ha creata il cliente (larga quanto il
  // riquadro, al centro anche in Outlook: align, non margin), le scelte e i tessuti con il nome vero
  const titoloCamicia = (i) => (tot > 1 ? riempi(a.camicia_n, { n: i + 1, tot }) : a.camicia);
  const fotoCamicia = (c, i) => (conFoto.has(cid(i)) ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARTA}" style="border-collapse:separate;background:${CARTA};border-radius:14px;">
      <tr><td style="padding:22px 24px 0;">
        <div style="padding-bottom:12px;margin-bottom:18px;border-bottom:1px solid ${PANNELLO};font-family:${CARATTERE};font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BLU};">${pulisci(tot > 1 ? `${titoloCamicia(i)} · ${a.miniatura}` : a.miniatura)}</div>
      </td></tr>
      <tr><td align="center" style="padding:0 24px 24px;">
        <img src="cid:${cid(i)}" width="464" alt="${pulisci(descriviCamicia(a.alt_camicia, c, { numero: dati.numero }))}" style="display:block;width:100%;max-width:464px;height:auto;border:0;border-radius:14px;background:${BLU};color:${FILO};font-family:${CARATTERE};font-size:14px;line-height:22px;">
      </td></tr></table>` : '');
  const tessutiCamicia = (c) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CARTA}" style="border-collapse:separate;background:${CARTA};border-radius:14px;">
      <tr><td style="padding:22px 24px 8px;">
        <div style="padding-bottom:12px;border-bottom:1px solid ${PANNELLO};font-family:${CARATTERE};font-size:12px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BLU};">${pulisci(a.tessuti)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${tessutiOrdine(c, dati.tessutiVeri, A_ENDERO).map(([p, id, vero], k) => rigaTessuto(p, id, vero, k === 0)).join('\n')}</table>
      </td></tr></table>`;
  // le camicie (`sotto`: lo spazio dopo l'ultima), e il resto dell'ordine: misure, cliente con i tasti, consegna, importi
  const blocchiCamicie = (sotto) => camicie.map((c, i) => [fotoCamicia(c, i) && blocco(fotoCamicia(c, i)), blocco(colonne(titoloCamicia(i), scelteCamicia(c, A_ENDERO))), blocco(tessutiCamicia(c), i === tot - 1 ? sotto : 14)].filter(Boolean).join('\n    ')).join('\n    ');
  const restoOrdine = (sotto) => [
    blocco(colonne(a.misure, misureOrdine(o), { nota: a.misure_nota })),
    blocco(riquadro(a.cliente, clienti.filter(([, x]) => x)), 16),
    tasti ? `<tr><td class="dentro" style="padding:0 44px 4px;">${tasti}</td></tr>` : '',
    blocco(riquadro(a.consegna, consegna(o))),
    blocco(colonne(a.importi, conti.slice(0, -1), { ultimaForte: true }), sotto),
  ].join('\n    ');
  // Con più camicie il resto dell'ordine viene prima delle camicie: Gmail taglia un'email oltre i 102 KB circa, e con
  // tante camicie (ognuna circa 10 KB) il taglio cadeva su misure, cliente, consegna e importi (revisione del
  // 2026-11-29). Così cade soltanto fra le camicie, che sono numerate «Camicia 3 di 8». L'email di una camicia sola,
  // approvata così, resta com'era
  const corpo = `${apertura(a.etichetta, dati.numero, `${nome} · ${pagato}`)}
    ${blocco(riquadroTaglia(t), 14)}
    ${diverso ? blocco(avvisoRosso(diverso)) : ''}
    ${tot > 1 ? `${restoOrdine(14)}\n    ${blocchiCamicie(0)}` : `${blocchiCamicie(14)}\n    ${restoOrdine(0)}`}
    <tr><td class="dentro" style="padding:16px 44px 38px;font-family:${CARATTERE};font-size:13px;line-height:20px;color:${TENUE};">${pulisci(pagato)}${nota ? `<br>${pulisci(nota)}` : ''}</td></tr>`;

  const rigaVera = ([p, id, x]) => `${p}: ${haNomeVero(x)
    ? [x.articolo, x.codice, dubbioTessuto(x), x.gruppo && `${a.campo_tessuto.gruppo}: ${x.gruppo}`, x.cartella && `${a.campo_tessuto.cartella}: ${x.cartella}`, x.posizione && `${a.campo_tessuto.posizione}: ${x.posizione}`, x.composizione].filter(Boolean).join(' · ')
    : a.tessuto_mancante.toUpperCase()} (${riempi(a.tessuto_sito, { nome: tessutoSito(id, A_ENDERO), id })})`;
  const sezione = (titolo, elenco) => [titolo.toUpperCase(), ...elenco.map(([e, x]) => `${e}: ${String(x).replace(/\n/g, ', ')}`), ''];
  // (nel testo semplice lo stesso ordine dell'HTML)
  const testoCamicie = camicie.flatMap((c, i) => [...sezione(titoloCamicia(i), scelteCamicia(c, A_ENDERO)), a.tessuti.toUpperCase(), ...tessutiOrdine(c, dati.tessutiVeri, A_ENDERO).map(rigaVera), '']);
  const testoResto = [
    `${a.misure.toUpperCase()} · ${a.misure_nota}`, ...misureOrdine(o).map(([e, x]) => `${e}: ${x}`), '',
    ...sezione(a.cliente, clienti.filter(([, x]) => x)), wa ? `WhatsApp: https://wa.me/${wa}` : '', '',
    ...sezione(a.consegna, consegna(o)),
    ...sezione(a.importi, conti),
  ];
  const testo = [
    `${a.etichetta} · ${dati.numero}`, `${nome} · ${pagato}`, '',
    `${a.taglia.toUpperCase()}: ${t?.riga || a.taglia_assente}`,
    t?.daVerificare ? `${a.verifica.toUpperCase()}: ${(t.motivi || []).join('; ')}` : '',
    diverso, '',
    ...(tot > 1 ? [...testoResto, ...testoCamicie] : [...testoCamicie, ...testoResto]), nota,
  ].filter((x, i, arr) => x !== '' || (i > 0 && arr[i - 1] !== '')).join('\n');
  const oggetto = inRiga(`${P ? `${P.oggetto} ` : ''}${t?.riga ? riempi(a.oggetto, { numero: dati.numero, nome, taglia: t.riga }) : riempi(a.oggetto_senza_taglia, { numero: dati.numero, nome })}`);
  const anteprima = [P?.a_endero, t?.riga, tot > 1 ? riempi(a.quante, { n: o.conti?.quantita || tot }) : `${camicie[0].quantita || 1} × ${tessutoSito(camicie[0].tessuto, A_ENDERO)}`, euro(totale / 100)].filter(Boolean).join(' · ');
  return { oggetto, testo: P ? `${P.a_endero}\n\n${testo}` : testo, html: pagina({ titolo: oggetto, anteprima, tipo: 'ordine', corpo, nota: a.piede, avviso: P?.a_endero }), allegati };
}

/** La conferma dell'ordine per il cliente: nomi dei tessuti del sito (mai quelli veri), consegna, totale, WhatsApp. */
export function ordinePerCliente(dati) {
  const t = testi.ordine.al_cliente;
  const o = ordineDiOggi(dati.ordine || {});
  const saluto = riempi(t.saluto, { nome: inRiga(o.cliente?.nome).split(' ')[0] || '' });
  const whatsapp = `${sito.contatti.whatsapp_link}?text=${encodeURIComponent(riempi(t.whatsapp_testo, { numero: dati.numero }))}`;
  const etichetta = riempi(t.etichetta, { numero: dati.numero });
  // nel riepilogo solo ciò che il sito ha controllato: le note per il corriere (testo libero) restano fuori
  const camicie = camicieDi(o);
  const tot = camicie.length;
  const titoloCamicia = (i) => (tot > 1 ? riempi(testi.ordine.a_endero.camicia_n, { n: i + 1, tot }) : t.riepilogo);
  // in fondo, perché riceve l'email: per una camicia la frase approvata, per più camicie (anche due della stessa) la
  // stessa al plurale (verifica del 2026-11-29: «hai fatto un ordine» aveva cambiato anche l'email di una camicia)
  const capi = camicie.reduce((n, c) => n + (Number(c.quantita) || 1), 0);
  const piede = capi > 1 ? t.piede_camicie : t.piede;
  const dove = consegna(o, { note: false });
  const conti = importi(o, { dettagli: false, totaleCentesimi: Number.isInteger(dati.totaleCentesimi) ? dati.totaleCentesimi : null });
  const misure = misureCliente(o);
  // in cima, al posto della foto di sempre, la sua camicia com'è l'ha creata (proprietario, 2026-11-27): allegata. Con
  // più camicie, in cima resta la foto di sempre e ogni camicia ha la sua sopra le sue scelte (2026-11-28)
  const allegati = allegatiMiniature(dati);
  const conFoto = new Set(allegati.map((x) => x.content_id));
  const testata = tot === 1 && conFoto.has(cid(0)) ? { src: `cid:${cid(0)}`, alt: t.alt_camicia } : null;
  const fotoCamicia = (c, i) => (tot > 1 && conFoto.has(cid(i)) ? `<tr><td class="dentro" align="center" style="padding:0 44px 10px;"><img src="cid:${cid(i)}" width="300" alt="${pulisci(descriviCamicia(t.alt_camicia_n, c, { n: i + 1 }))}" style="display:block;width:100%;max-width:300px;height:auto;border:0;border-radius:14px;background:${BLU};color:${FILO};font-family:${CARATTERE};font-size:14px;line-height:22px;"></td></tr>` : '');
  const corpo = `${apertura(etichetta, saluto, t.testo)}
    ${camicie.map((c, i) => `${fotoCamicia(c, i)}<tr><td class="dentro" style="padding:0 44px 14px;">${colonne(titoloCamicia(i), scelteCamicia(c))}</td></tr>`).join('\n    ')}
    ${misure.length ? `<tr><td class="dentro" style="padding:0 44px 14px;">${colonne(t.misure, misure)}</td></tr>` : ''}
    <tr><td class="dentro" style="padding:0 44px 14px;">${riquadro(t.consegna, dove)}</td></tr>
    <tr><td class="dentro" style="padding:0 44px 8px;">${colonne(testi.ordine.a_endero.importi, conti, { ultimaForte: true })}</td></tr>
    <tr><td class="dentro" style="padding:22px 44px 12px;">${tasto(t.whatsapp, whatsapp)}\n${tasto(t.rimando.testo, dominio() + t.rimando.href, { pieno: false })}</td></tr>
    <tr><td class="dentro" style="padding:6px 44px 38px;font-family:${CARATTERE};font-size:15px;line-height:22px;color:${BLU};">${pulisci(t.firma)}<br><strong style="letter-spacing:0.12em;text-transform:uppercase;">Endero</strong></td></tr>`;
  const testo = [saluto, t.testo, '', `${t.riepilogo} · ${dati.numero}`, '', ...camicie.flatMap((c, i) => [...(tot > 1 ? [titoloCamicia(i)] : []), ...scelteCamicia(c).map(([e, v]) => `${e}: ${v}`), '']),
    ...(misure.length ? [t.misure, ...misure.map(([e, v]) => `${e}: ${v}`), ''] : []),
    ...dove.map(([e, v]) => `${e}: ${v.replace(/\n/g, ', ')}`), '',
    ...conti.map(([e, v]) => `${e}: ${v}`), '',
    `${t.whatsapp}: ${whatsapp}`, '', t.firma, 'Endero', '', `${sito.contatti.via}, ${sito.contatti.citta} · ${sito.contatti.email}`].join('\n').replace(/\n{3,}/g, '\n\n');
  const P = dati.prova ? testi.ordine.prova : null;
  const oggetto = inRiga(`${P ? `${P.oggetto} ` : ''}${riempi(t.oggetto, { numero: dati.numero })}`);
  // (ordine di prova: la frase in cima, al plurale con più camicie)
  const prova = P ? (capi > 1 ? P.al_cliente_camicie : P.al_cliente) : '';
  return { oggetto, testo: P ? `${prova}\n\n${testo}` : testo, html: pagina({ titolo: oggetto, anteprima: `${P ? `${prova} ` : ''}${saluto} ${t.testo}`, tipo: 'ordine', corpo, nota: piede, avviso: P ? prova : undefined, testata }), allegati };
}

/** A pagamento fatto: l'ordine a Endero e a Ennio, la conferma al cliente. Restituisce { endero, cliente }.
 *  `dopoEndero`, se c'è, si chiama appena l'ordine a Endero è partito, prima della conferma al cliente (worker/ordine.mjs
 *  lo segna come arrivato: se il Worker si fermasse fra le due email, Endero non lo riceverebbe una seconda volta). */
export async function avvisaOrdine(env, dati, { dopoEndero } = {}) {
  await datiDelBackoffice(env);
  const esito = { endero: false, cliente: false };
  const elenco = String(env.EMAIL_ORDINI || env.EMAIL_DESTINATARIO || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!env.RESEND_API_KEY || !elenco.length) return esito;
  // l'indirizzo del cliente deve essere un'email semplice e scritta bene: niente virgole o nomi che aggiungono destinatari
  const cliente = [dati.emailCliente, dati.ordine?.cliente?.email].find((x) => x && !controlla('email', x, { obbligatorio: true }));
  try {
    // niente «Rispondi a» del cliente: una risposta porterebbe citati il nome vero dei tessuti e la taglia, che restano
    // a Endero (revisione del 2026-11-26). Per scrivere al cliente ci sono i tasti, che aprono un messaggio nuovo
    esito.endero = await manda(env, { a: elenco, ...ordinePerEndero(dati), rispondiA: env.EMAIL_RISPOSTE || 'info@endero.men' });
  } catch (errore) {
    console.error('ordine a Endero non partito', dati.numero, errore);
  }
  if (esito.endero && dopoEndero) {
    try { await dopoEndero(); } catch (errore) { console.error('ordine a Endero partito, ma non segnato', dati.numero, errore); }
  }
  // se l'ordine a Endero non è partito, Stripe ripete l'avviso e si rimanda tutto: la conferma aspetta quel giro,
  // così il cliente non la riceve due volte
  if (cliente && esito.endero) {
    try {
      esito.cliente = await manda(env, { a: [cliente], ...ordinePerCliente(dati), rispondiA: rispostaCliente(env) });
    } catch (errore) {
      console.error('conferma dell\'ordine al cliente non partita', dati.numero, errore);
    }
  }
  return esito;
}

// ================================================================ le email dell'avanzamento (backoffice)
//
// Dal backoffice (worker/gestione/ordini.mjs; proprietario, 2026-12-08: «un'email al cliente solo a "Spedito", con il
// numero di tracciamento che scrive lui (per il ritiro: "pronta da ritirare")»). Una volta sola per ordine, dopo una
// conferma che dice a chi parte: lo decide chi la chiama. Qui solo l'email e l'invio, allo stesso indirizzo della
// conferma dell'ordine (quello scritto nella pagina di Stripe, se c'è).

/** L'indirizzo del cliente a cui scrivere: un'email semplice e scritta bene, o '' (come in avvisaOrdine). */
export function emailDelCliente(dati) {
  return [dati.emailCliente, ordineDiOggi(dati.ordine || {})?.cliente?.email].find((x) => x && !controlla('email', x, { obbligatorio: true })) || '';
}

/**
 * L'email al cliente quando l'ordine è «spedito» (con corriere e numero di spedizione) o «pronta» da ritirare (con
 * indirizzo e orari della sede). `dati`: { numero, ordine, tracciamento, corriere, prova, orari? }.
 */
export function avanzamentoPerCliente(dati, passo) {
  const A = testi.ordine.avanzamento, T = A[passo === 'pronta' ? 'pronta' : 'spedito'];
  const o = ordineDiOggi(dati.ordine || {});
  const camicie = camicieDi(o);
  const capi = camicie.reduce((n, c) => n + (Number(c.quantita) || 1), 0);
  const piu = capi > 1;
  const valori = { numero: dati.numero };
  const saluto = riempi(testi.ordine.al_cliente.saluto, { nome: inRiga(o.cliente?.nome).split(' ')[0] || '' });
  const frase = piu ? T.testo_camicie : T.testo;
  const etichetta = riempi((piu && T.etichetta_camicie) || T.etichetta, valori);
  const c = sito.contatti;
  let elenco;
  if (passo === 'pronta') {
    elenco = [[A.ordine, dati.numero], [T.indirizzo, `${c.via}\n${c.cap} ${c.citta} (${c.provincia})`], [T.orari, dati.orari || orariSede || doveSiamo.sede?.pannello?.orari || '']];
  } else {
    const a = o.spedizione?.indirizzo;
    const paese = a?.paese && a.paese !== 'IT' ? `\n${nomePaese(a.paese) || a.paese}` : '';
    elenco = [[A.ordine, dati.numero], [T.corriere, inRiga(dati.corriere)], [T.numero, inRiga(dati.tracciamento)],
      ...(a ? [[T.destinatario, a.destinatario], [T.indirizzo, `${a.indirizzo}\n${a.cap} ${a.citta}${a.provincia ? ` (${a.provincia})` : ''}${paese}`]] : [])];
  }
  elenco = elenco.filter(([, v]) => String(v || '').trim());
  const whatsapp = `${c.whatsapp_link}?text=${encodeURIComponent(riempi(A.whatsapp_testo, valori))}`;
  const tasti = passo === 'pronta'
    ? `${tasto(T.mappa, c.mappa)}\n${tasto(A.whatsapp, whatsapp, { pieno: false })}`
    : `${tasto(A.whatsapp, whatsapp)}\n${tasto(A.rimando.testo, dominio() + A.rimando.href, { pieno: false })}`;
  const piede = piu ? testi.ordine.al_cliente.piede_camicie : testi.ordine.al_cliente.piede;
  const corpo = `${apertura(etichetta, saluto, frase)}
    <tr><td class="dentro" style="padding:0 44px 8px;">${riquadro(T.riquadro, elenco)}</td></tr>
    <tr><td class="dentro" style="padding:22px 44px 12px;">${tasti}</td></tr>
    <tr><td class="dentro" style="padding:6px 44px 38px;font-family:${CARATTERE};font-size:15px;line-height:22px;color:${BLU};">${pulisci(A.firma)}<br><strong style="letter-spacing:0.12em;text-transform:uppercase;">Endero</strong></td></tr>`;
  const P = dati.prova ? testi.ordine.prova : null;
  const prova = P ? (piu ? P.al_cliente_camicie : P.al_cliente) : '';
  const oggetto = inRiga(`${P ? `${P.oggetto} ` : ''}${riempi(piu ? T.oggetto_camicie : T.oggetto, valori)}`);
  const testo = [prova, prova ? '' : null, saluto, frase, '', `${T.riquadro}:`, ...elenco.map(([e, v]) => `${e}: ${String(v).replace(/\n/g, ', ')}`), '',
    passo === 'pronta' ? `${T.mappa}: ${c.mappa}` : '', `${A.whatsapp}: ${whatsapp}`, '', A.firma, 'Endero', '',
    `${c.via}, ${c.citta} · ${c.email}`].filter((x) => x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { oggetto, testo, html: pagina({ titolo: oggetto, anteprima: `${prova ? `${prova} ` : ''}${saluto} ${frase}`, tipo: 'ordine', corpo, nota: piede, avviso: prova || undefined }) };
}

/**
 * Manda l'email dell'avanzamento al cliente. Restituisce { partita, a, motivo }: motivo 'senza_email' (nessun indirizzo
 * buono), 'spenta' (senza la chiave delle email, come sul computer: non si manda nulla, si scrive nei registri),
 * 'errore' (Resend ha detto di no, o la rete).
 */
export async function avvisaAvanzamento(env, dati, passo) {
  await datiDelBackoffice(env);
  const a = emailDelCliente(dati);
  if (!a) return { partita: false, a: '', motivo: 'senza_email' };
  const e = avanzamentoPerCliente(dati, passo);
  if (!env.RESEND_API_KEY) {
    console.log(`email al cliente non mandata (email spente): «${e.oggetto}» per ${a}`);
    return { partita: false, a, motivo: 'spenta' };
  }
  try {
    const partita = await manda(env, { a: [a], ...e, rispondiA: rispostaCliente(env) });
    return partita ? { partita, a } : { partita, a, motivo: 'errore' };
  } catch (errore) {
    console.error('email dell\'avanzamento non partita', dati.numero, errore);
    return { partita: false, a, motivo: 'errore' };
  }
}

// per il backoffice (worker/gestione/accesso.mjs: il codice per entrare)
export { manda };
