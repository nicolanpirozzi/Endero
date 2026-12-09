// L'ordine del configuratore di camicie su misura, dal lato del Worker (direzione creativa, punto 16, «Pagamento e
// ordine»). Il percorso:
//
//   POST /api/ordine   la pagina manda l'ordine (JSON con lo script, modulo normale senza). Qui si ricontrolla tutto con
//                      le stesse regole della pagina (src/configuratore/ordine.mjs), si rifà il prezzo (quello che arriva
//                      dal browser non conta mai), si calcola la taglia (worker/taglie.mjs), si salva l'ordine «da
//                      pagare» e si apre la pagina di pagamento di Stripe.
//   POST /api/miniatura subito dopo l'ordine la pagina manda la miniatura di ogni camicia (una richiesta per camicia,
//                      con il gettone che le ha dato /api/ordine): finisce allegata alle email dell'ordine.
//   POST /api/stripe   Stripe avvisa che il pagamento è fatto (webhook firmato): l'ordine diventa «pagato», una volta
//                      sola, e partono le email a Endero e a Ennio (con il nome vero dei tessuti) e al cliente.
//
// Le email di un ordine pagato partono una volta sola (emailOrdine): chi le manda «prende» l'invio per cinque minuti, e
// se non arrivano a Endero lo lascia a chi riprova (Stripe, il tasto della pagina di prova, il controllo di ogni quarto
// d'ora: rimandaOrdini).
//
// Finché il Worker non ha la chiave di Stripe (o il database, come nell'anteprima) il pagamento è spento: l'ordine si
// controlla lo stesso, ma la risposta è { ok: true, pagamento: 'non_attivo' } e non si salva né si manda nulla.
//
// Il pagamento di prova (proprietario, 2026-11-27: «per stripe crea solo una demo poi lo collegheremo, ora mi va bene
// fare un test fake»; «Per tutti, scritto chiaro»). Con la variabile PAGAMENTO_PROVA = "1" e senza la chiave di Stripe,
// l'ordine si salva come quello vero e, al posto della pagina di Stripe, si apre una pagina nostra che dice chiaro che è
// una prova e non addebita nulla:
//   GET  /api/pagamento-prova   la pagina, con l'ordine e il totale (o, t: l'ordine e il suo gettone, una volta sola)
//   POST /api/pagamento-prova   «Completa il pagamento di prova»: l'ordine diventa «pagato» (pagamento = 'prova') e
//                               partono le email, segnate PROVA in oggetto e in cima (worker/email.mjs). Il grazie solo
//                               se l'ordine è arrivato a Endero; se no la pagina lo dice e il tasto lo rimanda
// Appena c'è la chiave di Stripe, il pagamento vero prende il suo posto da sé.
//
// Segreti del Worker, mai nel repository: STRIPE_SECRET_KEY (la chiave segreta di Stripe, sk_…), STRIPE_WEBHOOK_SECRET
// (la chiave del webhook, whsec_…), EMAIL_ORDINI (chi riceve gli ordini, uno o più indirizzi separati da virgola; se
// manca, EMAIL_DESTINATARIO), più quelli che ci sono già (TURNSTILE_SECRET, RESEND_API_KEY). Variabile facoltativa:
// STRIPE_API, l'indirizzo base delle API di Stripe (solo per i controlli, che usano una Stripe finta).
// Configurazione riservata, archivio KV legato come RISERVATO: «riservato/taglie» (le camicie campione delle otto
// taglie) e «riservato/tessuti» (il nome vero di ogni tessuto nella cartella colori). Se manca, l'ordine passa lo
// stesso: senza taglia calcolata, e con il nome del sito al posto di quello vero.
//
// Questo file non è il punto d'ingresso del Worker: può esportare anche costanti (vedi CLAUDE.md, 2026-11-20).

import configuratore from '../contenuti/it/configuratore.json';
import catalogo from '../contenuti/it/tessuti.json';
import sito from '../contenuti/it/sito.json';
import { controllaOrdine, ordinePulito, ordineDiOggi, conti as contiDi, euro, MISURE, CAMPI_CAMICIA, MASSIMO_CAMICIE, PROMO, TESTI, pezziDi, camicieDi, usaImpostazioni } from '../src/configuratore/ordine.mjs';
import { senzaInvisibili } from '../src/controlli.mjs';
import { leggiConfigurazione, perIlReparto } from './taglie.mjs';
import { avvisaOrdine } from './email.mjs';
import { sitoConAzienda } from './gestione/azienda.mjs';
import { ORDINI_GIORNI, dimentica, pulisciOrdini } from './conservazione.mjs';
import { leggiCodice, dimenticaTentativi, troppiTentativi, prenotaCodice, liberaVecchi, chiaveCliente, codiceScaduto, pagamentoDiProva, PAGA_ENTRO } from './codici.mjs';

const S = configuratore.scheda;
/** Gli id dei tessuti che esistono: un tessuto che non è nel catalogo non si ordina. */
export const TESSUTI = new Set(catalogo.tessuti.map((t) => t.id));
const PESO_MASSIMO = 32768;            // byte: un ordine compilato ne pesa pochi, il resto è abuso
// La miniatura della camicia per le email (src/configuratore/miniatura.js, proprietario 2026-11-27): un quadrato JPEG
// di 1200 punti, che con il vetro blu pesa fra 70 e 160 KB. Si accetta fino a 250 KB, solo di quella misura e solo se
// è fatto come un JPEG vero e niente altro (vedi jpegPulito): ciò che arriva qui finisce, allegato, in un'email
export const MINIATURA = { lato: 1200, peso: 250 * 1024 };
// (la richiesta può essere più grande della miniatura buona: una miniatura troppo pesante si scarta, l'ordine no)
const PESO_CON_MINIATURA = PESO_MASSIMO + Math.ceil((400 * 1024) / 3) * 4 + 64;
const PESO_WEBHOOK = 262144;           // un evento di Stripe è grande qualche kilobyte
const TOLLERANZA = 300;                // secondi: una firma di Stripe più vecchia di cinque minuti non vale (anche ripetuta)
const PAGINA = '/camicie-su-misura/configuratore/';
const PROVA = '/api/pagamento-prova';
// (WhatsApp ed email delle pagine qui sotto: quelli dell'azienda, cambiati dal backoffice o dei file, `contattiDi`)
// le ore scritte nel database: «2026-11-29T12:30:00Z», adesso o un po' fa («5 minutes», «7 days»)
const ORA = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";
const FA = (quanto) => `strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${quanto}')`;

// ---------------------------------------------------------------- i campi che si accettano

// tutti i campi del configuratore con la loro lunghezza massima (dai testi della pagina, dove c'è); ogni altro campo
// che arriva (un prezzo, un totale, un nome inventato) si butta
const MASSIMI = new Map();
const metti = (nome, max = 64) => MASSIMI.set(nome, max);
for (const c of S.camicia.campi) {
  metti(c.nome, c.tipo === 'quantita' ? 8 : 64);
  for (const f of c.se_si || []) metti(f.nome, f.tipo === 'lettere' ? 12 : 64);
}
for (const m of MISURE) metti(m.nome, 12);
for (const c of S.dati.campi) metti(c.nome, c.massimo || 160);
metti('spedizione');
metti('paese', 4);
for (const c of S.spedizione.indirizzo.campi) metti(c.nome, Math.max(c.massimo || 160, 8));
metti('codice', 64);
metti('privacy', 8);
// i campi di una camicia, per le camicie dell'elenco `camicie` (più camicie in un ordine, 2026-11-28)
const CAMPO_CAMICIA = new Map(CAMPI_CAMICIA.map((n) => [n, MASSIMI.get(n) || 64]));

// i nomi dei campi per la pagina d'errore senza script: «Tessuto del taschino: scegli il tessuto del taschino.». Quelli
// in vigore, con i nomi cambiati dal backoffice («Tessuto · Tasca sul petto: scegli il tessuto.», verifica del
// 2026-12-09): si leggono dopo usaImpostazioni
function etichette() {
  const V = TESTI.scheda;
  return {
    ...Object.fromEntries(V.camicia.campi.flatMap((c) => [[c.nome, c.etichetta], ...(c.se_si || []).map((f) => [f.nome, f.etichetta])])),
    ...Object.fromEntries(MISURE.map((m) => [m.nome, m.etichetta])),
    ...Object.fromEntries(V.dati.campi.map((c) => [c.nome, c.etichetta])),
    ...Object.fromEntries(V.spedizione.indirizzo.campi.map((c) => [c.nome, c.etichetta])),
    spedizione: V.passi.find((p) => p.id === 'spedizione')?.nome || 'Spedizione',
    paese: V.spedizione.paese?.etichetta || 'Paese',
    codice: V.pagamento.codice?.etichetta || 'Codice sconto',
    privacy: 'Privacy',
  };
}

/** Un valore che arriva da fuori, come testo pulito: niente caratteri di controllo né invisibili, tagliato al massimo. */
function testo(v, max) {
  if (v === true) v = 'si';
  else if (v === false) v = 'no';
  else if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return '';
  return senzaInvisibili(v).replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max);
}

/**
 * I dati dell'ordine come li vuole src/configuratore/ordine.mjs: piatti, solo i campi previsti, testi puliti.
 * `fonte` è un oggetto (JSON) o un FormData (modulo senza script).
 */
export function datiPuliti(fonte) {
  const d = {};
  const leggi = (nome) => (typeof fonte?.get === 'function' ? fonte.get(nome) : Object.hasOwn(fonte || {}, nome) ? fonte[nome] : undefined);
  for (const [nome, max] of MASSIMI) {
    const v = testo(leggi(nome), max);
    if (v) d[nome] = v;
  }
  // con lo script, le camicie dell'ordine: un elenco di camicie piatte, con gli stessi campi e gli stessi limiti (al più
  // una in più del massimo: il controllo dirà che sono troppe). Senza script c'è la camicia sola dei campi piatti
  const lista = typeof fonte?.get === 'function' ? null : fonte?.camicie;
  if (Array.isArray(lista)) {
    d.camicie = lista.slice(0, MASSIMO_CAMICIE + 1).map((c) => {
      const x = {};
      if (c && typeof c === 'object' && !Array.isArray(c)) {
        for (const [nome, max] of CAMPO_CAMICIA) {
          const v = testo(Object.hasOwn(c, nome) ? c[nome] : undefined, max);
          if (v) x[nome] = v;
        }
      }
      return x;
    });
  }
  return d;
}

// ---------------------------------------------------------------- la miniatura della camicia

/** Il base64 in byte, con un ciclo semplice (Uint8Array.from con una funzione costa venti volte tanto: revisione del
 *  2026-11-27, 15 ms di CPU per una miniatura). null se non è base64. */
export function daBase64(s) {
  let t;
  try { t = atob(s); } catch { return null; }
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return b;
}

/**
 * Un JPEG fatto come lo fanno i browser (canvas.toDataURL) e niente altro: i segmenti di un'immagine (APPn, DQT, SOF0-2,
 * DHT, DRI, COM, pochi kilobyte in tutto fuori dai dati), i dati compressi dopo ogni SOS (dove FF è seguito solo da 00,
 * da D0-D7 o dal segmento che segue), e FFD9 come ultimi due byte, senza niente dopo. Così non passano una pagina con
 * una misura finta in testa, un archivio accodato, un file troncato (revisione del 2026-11-27).
 * @returns {number[]|null} [larghezza, altezza], o null se il file non va
 */
export function jpegPulito(b) {
  const n = b.length;
  if (n < 1024 || b[0] !== 0xff || b[1] !== 0xd8 || b[n - 2] !== 0xff || b[n - 1] !== 0xd9) return null;
  let i = 2, misura = null, extra = 0, scansioni = 0;
  while (i < n) {
    if (b[i] !== 0xff) return null;
    let m = b[i + 1];
    while (m === 0xff && i + 2 < n) { i++; m = b[i + 1]; }          // riempimento fra i segmenti
    if (m === 0xd9) return i + 2 === n && misura && scansioni ? misura : null;
    if (i + 4 > n) return null;
    const lungo = (b[i + 2] << 8) | b[i + 3];
    if (lungo < 2 || i + 2 + lungo > n) return null;
    const dati = i + 4;
    if (m >= 0xe0 && m <= 0xef || m === 0xfe) {                       // APP0-15 e COM: profili, dati della foto
      extra += lungo;
      if (extra > 16384) return null;
    } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {              // la cornice: base, estesa, progressiva
      if (misura || lungo < 8) return null;
      misura = [(b[dati + 3] << 8) | b[dati + 4], (b[dati + 1] << 8) | b[dati + 2]];
    } else if (m === 0xda) {                                          // una scansione: i dati compressi fino al segmento dopo
      if (!misura) return null;
      scansioni++;
      let k = i + 2 + lungo;
      for (;;) {
        if (k + 1 >= n) return null;
        if (b[k] !== 0xff) { k++; continue; }
        const d = b[k + 1];
        if (d === 0x00 || (d >= 0xd0 && d <= 0xd7)) { k += 2; continue; }
        if (d === 0xff) { k++; continue; }
        break;
      }
      i = k;
      continue;
    } else if (m !== 0xdb && m !== 0xc4 && m !== 0xdd) {              // DQT, DHT, DRI; tutto il resto no
      return null;
    }
    i += 2 + lungo;
  }
  return null;
}

/**
 * La miniatura mandata con l'ordine, se è buona: il testo base64 del JPEG; '' se manca o non va (l'ordine parte
 * lo stesso, e l'email mette la sua foto di sempre).
 */
export function miniaturaValida(v) {
  const testa = 'data:image/jpeg;base64,';
  if (typeof v !== 'string' || !v.startsWith(testa)) return '';
  const b64 = v.slice(testa.length);
  if (!b64 || b64.length > Math.ceil(MINIATURA.peso / 3) * 4 || b64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return '';
  const b = daBase64(b64);
  const m = b && jpegPulito(b);
  return m && m[0] === MINIATURA.lato && m[1] === MINIATURA.lato ? b64 : '';
}

// ---------------------------------------------------------------- la risposta

const BASE = { 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const json = (dati, status = 200) => Response.json(dati, { status, headers: BASE });
const pulisci = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// i segnaposto da confermare ([[ ]]) nell'anteprima sono gialli; in una risposta del Worker si toglie solo la cornice
const senzaSegnaposto = (s) => String(s || '').replace(/\[\[|\]\]/g, '');

/** WhatsApp (link) ed email dell'azienda: quelli salvati dal backoffice, o quelli dei file (revisione del 2026-12-09:
 *  le pagine qui sotto dicevano sempre quelli dei file). */
async function contattiDi(env) {
  const c = (await sitoConAzienda(env, sito)).contatti || {};
  return { whatsapp: c.whatsapp_link || sito.contatti.whatsapp_link, email: c.email || sito.contatti.email };
}

/** La pagina semplice per chi ordina senza script: un titolo, le frasi, il ritorno al configuratore. */
function paginaSemplice(titolo, frasi, status, tasti = [], contatti = { whatsapp: sito.contatti.whatsapp_link }) {
  // (`tasti`: collegamenti sotto le frasi, [indirizzo, testo]; per l'offerta dedicata WhatsApp ed email)
  const corpo = frasi.map((f) => `<p>${pulisci(f)}</p>`).join('')
    + (tasti.length ? `<p>${tasti.map(([a, x]) => `<a href="${pulisci(a)}"${a.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${pulisci(x)}</a>`).join(' · ')}</p>` : '');
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${pulisci(titolo)} · Endero</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;padding:24px;max-width:560px;margin-inline:auto;text-align:center;font:300 15px/1.6 system-ui,sans-serif;color:#0f285e;background:#faf9f7}a{color:inherit}h1{font-size:22px;font-weight:600;text-transform:uppercase}h1,p{margin:0}</style></head>
<body><h1>${pulisci(titolo)}</h1>${corpo}<p>Torna indietro con il tasto del browser: quello che hai scritto resta lì.</p><p><a href="${PAGINA}">Torna al configuratore</a> · <a href="${pulisci(contatti.whatsapp)}">Scrivici su WhatsApp</a></p></body></html>`;
  return new Response(html, { status, headers: { ...BASE, 'Content-Type': 'text/html; charset=utf-8' } });
}

// ---------------------------------------------------------------- impostazioni del backoffice

/**
 * Le impostazioni del configuratore salvate dal backoffice (prezzi, sconti, spedizioni, scelte e tessuti spenti,
 * promo: src/configuratore/impostazioni.mjs), lette a ogni ordine: { chiave: valore }. Senza database, o con un database
 * che non ha la tabella del backoffice, {}: valgono i file. Un altro errore del database si fa sentire (l'ordine non
 * parte con i prezzi sbagliati).
 */
export async function impostazioniOrdine(env) {
  if (!env.DB) return {};
  let righe;
  try {
    righe = (await env.DB.prepare("SELECT chiave, valore FROM impostazioni WHERE chiave LIKE 'configuratore.%'").all()).results || [];
  } catch (e) {
    if (/no such table/i.test(String(e?.message || e))) return {};
    throw e;
  }
  return Object.fromEntries(righe.map((r) => { try { return [r.chiave, JSON.parse(r.valore)]; } catch { return [r.chiave, null]; } }));
}

// ---------------------------------------------------------------- configurazione riservata

/** Legge un JSON dall'archivio riservato; null se il legame, la voce o il JSON mancano. */
export async function riservato(env, chiave) {
  if (!env.RISERVATO?.get) return null;
  try {
    const t = await env.RISERVATO.get(chiave);
    return t ? JSON.parse(t) : null;
  } catch (errore) {
    console.error('configurazione riservata non leggibile', chiave, String(errore));
    return null;
  }
}

/**
 * La taglia di partenza per il reparto: { taglia, riga, variazioni, daVerificare, motivi, testo }, o null se la tabella
 * riservata non c'è. Le misure sono quelle della camicia stesa (le larghezze le raddoppia taglie.mjs, campi con giro).
 */
export async function taglia(env, misure) {
  const tabella = await riservato(env, 'riservato/taglie');
  if (!tabella) return null;
  try {
    return perIlReparto(misure, leggiConfigurazione(tabella));
  } catch (errore) {
    console.error('taglia non calcolata', String(errore));
    return null;
  }
}

// ---------------------------------------------------------------- Stripe

const stripeBase = (env) => String(env.STRIPE_API || 'https://api.stripe.com').replace(/\/$/, '');

/** Il corpo della richiesta a Stripe per la pagina di pagamento, già in forma di modulo. */
export function sessioneStripe(ordine, { id, numero, origine, scade = 0 }) {
  const c = ordine.conti;
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  // con un codice sconto la pagina di Stripe scade presto (PAGA_ENTRO, worker/codici.mjs): dopo, il codice torna libero
  if (scade) p.set('expires_at', String(scade));
  p.set('locale', 'it');
  // una riga per camicia, al prezzo già scontato (i conti sono in centesimi: src/configuratore/ordine.mjs)
  const kc = c.codice && c.codice.applicato !== false ? c.codice : null;
  const parole = [
    c.sconto?.percento ? `${c.sconto.promo ? `${c.sconto.nome || PROMO.nome}: ` : ''}sconto ${c.sconto.percento}%` : '',
    kc && kc.importo ? `codice ${kc.codice}` : '',
  ].filter(Boolean);
  const sconto = parole.length ? ` · ${parole.join(', ')} compreso` : '';
  let k = 0;
  if (kc?.tipo === 'importo' && kc.importo) {
    // il codice a importo fisso non si divide in centesimi giusti fra le camicie: una riga sola, con il totale scontato
    p.set(`line_items[${k}][price_data][currency]`, 'eur');
    p.set(`line_items[${k}][price_data][unit_amount]`, String(c.capi));
    p.set(`line_items[${k}][price_data][product_data][name]`, c.quantita > 1 ? `Camicie su misura Endero (${c.quantita})` : 'Camicia su misura Endero');
    p.set(`line_items[${k}][price_data][product_data][description]`, `Ordine ${numero}${sconto}`);
    p.set(`line_items[${k}][quantity]`, '1');
    k++;
  } else {
    c.righe.forEach((riga, i) => {
      p.set(`line_items[${k}][price_data][currency]`, 'eur');
      p.set(`line_items[${k}][price_data][unit_amount]`, String(riga.unitario));
      p.set(`line_items[${k}][price_data][product_data][name]`, c.righe.length > 1 ? `Camicia su misura Endero ${i + 1}` : 'Camicia su misura Endero');
      p.set(`line_items[${k}][price_data][product_data][description]`, `Ordine ${numero}${sconto}`);
      p.set(`line_items[${k}][quantity]`, String(riga.quantita));
      k++;
    });
  }
  if (c.spedizione > 0) {
    const modo = S.spedizione.opzioni.find((s) => s.id === ordine.spedizione.modo);
    p.set(`line_items[${k}][price_data][currency]`, 'eur');
    p.set(`line_items[${k}][price_data][unit_amount]`, String(c.spedizione));
    p.set(`line_items[${k}][price_data][product_data][name]`, `${modo?.nome || 'Spedizione'}${modo?.dettaglio ? ` · ${modo.dettaglio}` : ''}`);
    p.set(`line_items[${k}][quantity]`, '1');
  }
  p.set('customer_email', ordine.cliente.email);
  p.set('client_reference_id', id);
  p.set('metadata[ordine]', id);
  p.set('metadata[numero]', numero);
  p.set('payment_intent_data[metadata][ordine]', id);
  p.set('payment_intent_data[metadata][numero]', numero);
  p.set('success_url', `${origine}${PAGINA}?ordine=fatto`);
  p.set('cancel_url', `${origine}${PAGINA}?ordine=annullato`);
  return p;
}

/**
 * Chiude una pagina di pagamento di Stripe ancora aperta. Risponde 'chiusa' (ora non si può più pagare), 'pagata' (Stripe
 * non la chiude perché il cliente l'ha appena completata: l'avviso del pagamento arriva fra poco) o 'aperta' (non si è
 * chiusa: Stripe non risponde, manca la chiave). La usa il backoffice prima di cancellare un ordine da pagare
 * (worker/gestione/ordini-cambia.mjs).
 */
export async function chiudiPagina(env, sessione) {
  if (!env.STRIPE_SECRET_KEY || !/^cs_[A-Za-z0-9_]+$/.test(String(sessione))) return 'aperta';
  try {
    const r = await fetch(`${stripeBase(env)}/v1/checkout/sessions/${sessione}/expire`, { method: 'POST', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
    const dati = await r.json().catch(() => ({}));
    if (r.ok && dati.status === 'expired') return 'chiusa';
    // già scaduta da sé (il tempo per pagare un ordine con un codice è finito): Stripe rifiuta di chiuderla, e la si
    // guarda (prima l'ordine vecchio restava a tenersi il codice: verifica del 2026-12-08); o già completata dal cliente
    const g = await fetch(`${stripeBase(env)}/v1/checkout/sessions/${sessione}`, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
    const s = await g.json().catch(() => ({}));
    if (g.ok && s.status === 'expired') return 'chiusa';
    return g.ok && s.status === 'complete' ? 'pagata' : 'aperta';
  } catch {
    return 'aperta';
  }
}
/** Chiude una pagina di pagamento di Stripe ancora aperta: vero se ora non si può più pagare (chiudiPagina). */
export const chiudiPagamento = async (env, sessione) => (await chiudiPagina(env, sessione)) === 'chiusa';

/** Apre la pagina di pagamento. Restituisce { id, url } o lancia un errore. */
async function apriPagamento(env, corpo, id) {
  const risposta = await fetch(`${stripeBase(env)}/v1/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      // la stessa richiesta ripetuta (rete che cade a metà) non apre due pagamenti
      'Idempotency-Key': id,
    },
    body: corpo.toString(),
  });
  const dati = await risposta.json().catch(() => ({}));
  if (!risposta.ok || typeof dati.url !== 'string' || !/^https:\/\//.test(dati.url) || typeof dati.id !== 'string') {
    throw new Error(`Stripe ha risposto ${risposta.status}: ${JSON.stringify(dati.error?.message || dati).slice(0, 200)}`);
  }
  return { id: dati.id.slice(0, 255), url: dati.url };
}

// ---------------------------------------------------------------- POST /api/ordine

const casuale = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function ordine(request, env, ctx) {
  const vuoleJson = (request.headers.get('Accept') || '').includes('application/json')
    || (request.headers.get('Content-Type') || '').includes('application/json');
  const T = S.pagamento;
  // (senza script le risposte sono pagine, con i contatti dell'azienda)
  const contatti = vuoleJson ? undefined : await contattiDi(env);
  const pagina = (titolo, frasi, stato, tasti) => paginaSemplice(titolo, frasi, stato, tasti, contatti);
  const sbaglio = (stato, frase) => (vuoleJson ? json({ ok: false, errore: frase }, stato) : pagina('Ordine non inviato', [frase], stato));

  // solo dal sito stesso e di peso ragionevole
  const origineSito = new URL(request.url).origin;
  const origine = request.headers.get('Origin');
  if (origine && origine !== origineSito) return sbaglio(403, 'Richiesta non valida.');
  // (in JSON può arrivare anche la miniatura della camicia: allora il limite è più alto, vedi MINIATURA)
  const inJson = (request.headers.get('Content-Type') || '').includes('application/json');
  const peso = inJson ? PESO_CON_MINIATURA : PESO_MASSIMO;
  if (Number(request.headers.get('Content-Length') || 0) > peso) return sbaglio(413, 'Richiesta troppo grande.');

  let fonte;
  try {
    if (inJson) {
      const grezzo = await request.text();
      if (grezzo.length > peso) return sbaglio(413, 'Richiesta troppo grande.');
      fonte = JSON.parse(grezzo);
      if (!fonte || typeof fonte !== 'object' || Array.isArray(fonte)) throw new Error('non è un oggetto');
      // il peso in più vale solo per la miniatura: il resto dell'ordine sta nel limite di sempre
      if (grezzo.length - (typeof fonte.immagine === 'string' ? fonte.immagine.length : 0) > PESO_MASSIMO) return sbaglio(413, 'Richiesta troppo grande.');
    } else {
      // il modulo senza script: letto con lo stesso limite anche quando la richiesta non dice quanto pesa
      const corpo = await request.arrayBuffer();
      if (corpo.byteLength > PESO_MASSIMO) return sbaglio(413, 'Richiesta troppo grande.');
      fonte = await new Response(corpo, { headers: { 'Content-Type': request.headers.get('Content-Type') || '' } }).formData();
    }
  } catch {
    return sbaglio(400, 'Richiesta non valida.');
  }
  const leggi = (nome) => (typeof fonte.get === 'function' ? fonte.get(nome) : fonte[nome]);
  // esca per i programmi automatici: una persona non vede e non compila questo campo
  if (testo(leggi('sito_web'), 200)) return vuoleJson ? json({ ok: true, pagamento: 'non_attivo' }) : pagina('Pagamento non attivo', [senzaSegnaposto(T.non_attivo)], 200);

  const d = datiPuliti(fonte);
  // le impostazioni del backoffice (prezzi, scelte e tessuti spenti, promo), dal database a ogni ordine: le regole qui
  // sotto le usano. Si rimettono in vigore subito prima di ogni conto: fra un'attesa e l'altra il Worker può servire
  // un altro ordine
  let imp;
  try { imp = await impostazioniOrdine(env); } catch (e) {
    console.error('impostazioni del configuratore non lette', String(e?.message || e));
    return sbaglio(500, senzaSegnaposto(T.errore));
  }
  usaImpostazioni(imp);
  const errori = controllaOrdine(d, { tessuti: TESSUTI });
  if (Object.keys(errori).length) {
    if (vuoleJson) return json({ ok: false, errori }, 422);
    // (oltre 100 camicie la frase del proprietario, così com'è: «Contattaci per ordini superiori ai 100 pz…»)
    const E = etichette();
    const riga = ([c, f]) => (typeof f !== 'string' ? TESTI.scheda.errori.camicie : c === 'pezzi' ? f : `${E[c] || c}: ${f.charAt(0).toLowerCase()}${f.slice(1)}`);
    // oltre 100 camicie o con il bottone su richiesta, anche senza script i due tasti del riquadro: WhatsApp (con
    // quante camicie) ed email (revisione del 2026-11-29)
    const R = TESTI.scheda.richiesta;
    const offerta = R && (errori.pezzi || errori.bottone) ? [
      [`${contatti.whatsapp}?text=${encodeURIComponent(errori.pezzi ? R.wa_pezzi.replace('{n}', pezziDi(camicieDi(d))) : R.wa_bottone)}`, R.whatsapp],
      [`mailto:${contatti.email}?subject=${encodeURIComponent(R.oggetto)}`, R.email],
    ] : [];
    return pagina('Ordine non inviato', Object.entries(errori).map(riga), 422, offerta);
  }

  // pagamento spento (manca la chiave di Stripe, o il database come nell'anteprima): l'ordine è giusto, ma non parte.
  // Si risponde prima dell'antispam, così il gettone di Turnstile non si spreca
  // Acceso solo se c'è TUTTO ciò che serve perché un ordine pagato arrivi a Endero: con una chiave sola il cliente
  // pagherebbe e l'ordine non arriverebbe a nessuno (revisione del 2026-11-26)
  if (!pagamentoAcceso(env)) {
    // (con il totale rifatto qui, senza codice, e l'ora: la pagina non li usa, servono alle prove del sito di prova)
    const ora = Date.now();
    return vuoleJson ? json({ ok: true, pagamento: 'non_attivo', totale: contiDi(d, { adesso: ora }).totale, adesso: ora }) : pagina('Pagamento non attivo', [senzaSegnaposto(T.non_attivo)], 200);
  }

  // il codice sconto, se c'è (2026-12-08): esiste, è acceso, non è scaduto né esaurito, il cliente non l'ha già usato, e
  // la spesa arriva al suo minimo. Prima dell'antispam: un codice che non vale si dice senza sprecare il gettone; ma la
  // prova conta fra i tentativi di /api/codice, se no qui si potrebbero provare codici a raffica (revisione del
  // 2026-12-08). L'ora
  // è quella del Worker, e la pagina la riceve con il totale: a cavallo della fine della Promo, o con l'orologio del
  // telefono sbagliato, la pagina può aver mostrato un altro totale, e così lo sa (revisione del 2026-11-29)
  const adesso = Date.now();
  const KC = S.pagamento.codice;
  const noCodice = (frase) => (vuoleJson ? json({ ok: false, errori: { codice: frase } }, 422) : pagina('Ordine non inviato', [`${etichette().codice}: ${frase.charAt(0).toLowerCase()}${frase.slice(1)}`], 422));
  let codice = null;
  if (d.codice) {
    if (await troppiTentativi(env, request, adesso)) return noCodice(KC.errori.troppi);
    const x = await leggiCodice(env, d.codice, { email: d.email, adesso });
    let frase = x.errore ? (KC.errori[x.errore] || KC.errori.non_valido) : '';
    if (x.errore === 'rete') return sbaglio(500, senzaSegnaposto(T.errore));
    if (!frase) {
      usaImpostazioni(imp);
      const prova = contiDi(d, { adesso, codice: x.codice });
      if (prova.codice?.applicato === false) frase = prova.codice.motivo === 'minimo' ? KC.errori.minimo.replace('{minimo}', euro(prova.codice.minimo)) : KC.errori[prova.codice.motivo] || KC.errori.non_valido;
    }
    if (frase) return noCodice(frase);
    codice = x.codice;
  }

  // antispam, come per i moduli: obbligatorio appena la chiave segreta è configurata
  if (env.TURNSTILE_SECRET) {
    let superata = false;
    try {
      const verifica = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: testo(leggi('cf-turnstile-response'), 4096), remoteip: request.headers.get('CF-Connecting-IP') || '' }),
      });
      superata = Boolean((await verifica.json()).success);
    } catch (errore) {
      console.error('verifica antispam non riuscita', errore);
    }
    if (!superata) return sbaglio(403, 'La verifica antispam non è riuscita. Riprova.');
  }

  // l'ordine come lo vuole il reparto: pulito, con il prezzo rifatto qui (all'ora di sopra) e la taglia di partenza
  usaImpostazioni(imp);
  const o = ordinePulito(d, { adesso, codice });
  const t = await taglia(env, o.misure);
  const id = casuale();
  const c = o.conti;
  let numero;
  try {
    const riga = await env.DB.prepare(
      `INSERT INTO ordini (id, ordine, email, quantita, camicia_centesimi, spedizione_centesimi, totale_centesimi, taglia, paese)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING n, creato`
    ).bind(id, JSON.stringify(o), o.cliente.email, c.quantita, c.capi, c.spedizione || 0, c.totale,
      t ? JSON.stringify({ taglia: t.taglia, riga: t.riga, variazioni: t.variazioni, daVerificare: t.daVerificare, motivi: t.motivi }) : '',
      request.cf?.country || '').first();
    // il numero leggibile, che il cliente e Endero si dicono al telefono: E-2026-000123
    numero = `E-${String(riga.creato).slice(0, 4)}-${String(riga.n).padStart(6, '0')}`;
    await env.DB.prepare('UPDATE ordini SET numero = ? WHERE id = ?').bind(numero, id).run();
  } catch (errore) {
    console.error('ordine non salvato', errore);
    return sbaglio(500, senzaSegnaposto(T.errore));
  }
  // il codice sconto e chi l'ha usato, per contarne gli usi (worker/codici.mjs). L'ordine prende il codice solo se nel
  // frattempo nessun altro ha preso l'ultimo uso (due ordini mandati insieme: revisione del 2026-12-08); se no si
  // annulla e il cliente vede il perché, con il totale senza codice. Senza codice si scrive solo chi ordina, a parte come
  // il gettone: su un database senza la colonna (db/codici.sql non ancora lanciato) l'ordine va avanti
  const usato = o.conti.codice && o.conti.codice.applicato !== false ? o.conti.codice.codice : '';
  const chi = chiaveCliente(o.cliente.email);
  const annulla = () => env.DB.prepare("UPDATE ordini SET stato = 'annullato', aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(id).run().catch(() => {});
  if (usato) {
    let preso = false;
    try {
      // i suoi ordini con questo codice lasciati da pagare (tornando indietro dal pagamento) si annullano: il codice
      // torna suo. Se non riesce, l'ordine nuovo va avanti lo stesso e il conto dirà se il codice è ancora libero
      await liberaVecchi(env, usato, chi, { scadi: (sessione) => chiudiPagamento(env, sessione) }).catch((errore) => console.error('ordini vecchi non liberati', numero, String(errore?.message || errore)));
      preso = await prenotaCodice(env, id, usato, chi);
    } catch (errore) {
      console.error('codice dell\'ordine non salvato', numero, String(errore?.message || errore));
      await annulla();
      return sbaglio(500, senzaSegnaposto(T.errore));
    }
    if (!preso) {
      await annulla();
      const x = await leggiCodice(env, usato, { email: o.cliente.email, adesso, cliente: true });
      return noCodice(KC.errori[x.errore] || KC.errori.esaurito);
    }
  } else {
    try {
      await env.DB.prepare('UPDATE ordini SET chiave_email = ? WHERE id = ?').bind(chi, id).run();
    } catch (errore) {
      console.error('cliente dell\'ordine non salvato', numero, String(errore?.message || errore));
    }
  }
  // il gettone con cui la pagina manda, subito dopo, la miniatura di ogni camicia (POST /api/miniatura): se non si
  // salva (un database senza la colonna) l'ordine va avanti lo stesso, senza miniature
  let miniature = null;
  if (inJson) {
    const gettone = casuale();
    try {
      await env.DB.prepare('UPDATE ordini SET gettone = ? WHERE id = ?').bind(gettone, id).run();
      miniature = { o: id, t: gettone };
    } catch (errore) {
      console.error('gettone delle miniature non salvato', numero, String(errore));
    }
  }
  // la miniatura mandata con l'ordine stesso (la pagina di prima del 2026-11-28, una camicia sola): se non c'è o non si
  // salva, l'ordine va avanti lo stesso (e l'email mette la foto di sempre).
  // Resta nella riga solo finché servono le email: partite quelle, si toglie (miniaturaUsata); un ordine mai pagato la
  // perde nella pulizia della notte dopo un giorno (worker/conservazione.mjs)
  const foto = inJson ? miniaturaValida(fonte.immagine) : '';
  if (foto) {
    try {
      await env.DB.prepare('UPDATE ordini SET immagine = ? WHERE id = ?').bind(foto, id).run();
    } catch (errore) {
      console.error('miniatura non salvata', numero, String(errore));
    }
  }

  // il pagamento di prova: una pagina nostra al posto di quella di Stripe, con un gettone che vale per quest'ordine
  if (pagamentoDiProva(env)) {
    const gettone = casuale();
    try {
      await env.DB.prepare("UPDATE ordini SET sessione = ?, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(`prova:${gettone}`, id).run();
    } catch (errore) {
      console.error('pagamento di prova non preparato', numero, errore);
      return sbaglio(500, senzaSegnaposto(T.errore));
    }
    // (un indirizzo di questo sito, senza dominio: la pagina accetta solo Stripe o il sito stesso)
    const vai = `${PROVA}?o=${id}&t=${gettone}`;
    if (vuoleJson) return json({ ok: true, vai, totale: c.totale, adesso, ...(miniature ? { miniature } : {}) });
    return new Response(null, { status: 303, headers: { ...BASE, Location: vai } });
  }

  let sessione;
  try {
    sessione = await apriPagamento(env, sessioneStripe(o, { id, numero, origine: origineSito, scade: usato ? Math.floor(adesso / 1000) + PAGA_ENTRO : 0 }), id);
  } catch (errore) {
    console.error('pagamento non aperto', numero, String(errore));
    await env.DB.prepare("UPDATE ordini SET stato = 'annullato', aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(id).run().catch(() => {});
    return sbaglio(502, senzaSegnaposto(T.errore));
  }
  await env.DB.prepare("UPDATE ordini SET sessione = ?, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(sessione.id, id).run()
    .catch((errore) => console.error('sessione non salvata', numero, errore));
  if (vuoleJson) return json({ ok: true, vai: sessione.url, totale: c.totale, adesso, ...(miniature ? { miniature } : {}) });
  return new Response(null, { status: 303, headers: { ...BASE, Location: sessione.url } });
}

// ---------------------------------------------------------------- POST /api/stripe

const daEsadecimale = (h) => (/^[0-9a-f]{64}$/i.test(h) ? Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)) : null);

/**
 * Vero se l'intestazione Stripe-Signature firma questo corpo: HMAC-SHA256 di «t.corpo» con la chiave del webhook,
 * una delle firme v1 uguale, e t entro cinque minuti da adesso. Il confronto lo fa crypto.subtle.verify, a tempo
 * costante.
 */
export async function firmaValida(corpo, intestazione, segreto, adesso = Date.now()) {
  if (!segreto || !intestazione) return false;
  const parti = String(intestazione).split(',').map((x) => x.trim().split('='));
  const t = parti.find(([k]) => k === 't')?.[1];
  const firme = parti.filter(([k]) => k === 'v1').map(([, v]) => daEsadecimale(v || '')).filter(Boolean);
  if (!/^\d{1,12}$/.test(t || '') || !firme.length) return false;
  if (Math.abs(adesso / 1000 - Number(t)) > TOLLERANZA) return false;
  const chiave = await crypto.subtle.importKey('raw', new TextEncoder().encode(segreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const dati = new TextEncoder().encode(`${t}.${corpo}`);
  for (const f of firme) if (await crypto.subtle.verify('HMAC', chiave, f, dati)) return true;
  return false;
}

/** Il pagamento di prova: chiesto con PAGAMENTO_PROVA = "1", e solo finché non c'è la chiave di Stripe. */
export { pagamentoDiProva };

/** Il pagamento è acceso: ci sono il database, le email e chi le riceve, e le chiavi di Stripe (anche quella del
 *  webhook) o il pagamento di prova. */
function pagamentoAcceso(env) {
  const resto = !!(env.DB && env.RESEND_API_KEY && (env.EMAIL_ORDINI || env.EMAIL_DESTINATARIO));
  return resto && (pagamentoDiProva(env) || !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET));
}

export async function stripe(request, env, ctx) {
  const no = (status, frase) => new Response(frase, { status, headers: BASE });
  if (!env.STRIPE_WEBHOOK_SECRET || !env.DB) return no(503, 'Pagamento non attivo');
  if (Number(request.headers.get('Content-Length') || 0) > PESO_WEBHOOK) return no(413, 'Troppo grande');
  // il corpo grezzo, così com'è arrivato: la firma è calcolata su questi byte
  const corpo = await request.text();
  if (corpo.length > PESO_WEBHOOK) return no(413, 'Troppo grande');
  if (!(await firmaValida(corpo, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return no(400, 'Firma non valida');

  let evento;
  try { evento = JSON.parse(corpo); } catch { return no(400, 'Evento non valido'); }
  const tipo = evento?.type;
  const s = evento?.data?.object || {};
  // con le carte il pagamento è fatto alla fine della pagina di Stripe; con i metodi che arrivano dopo (bonifico SEPA,
  // se un giorno si accendono) l'avviso giusto è async_payment_succeeded. Gli altri eventi: ricevuti e basta
  const pagato = (tipo === 'checkout.session.completed' && s.payment_status === 'paid') || tipo === 'checkout.session.async_payment_succeeded';
  if (!pagato) return json({ ricevuto: true });

  const id = typeof s.client_reference_id === 'string' ? s.client_reference_id : s.metadata?.ordine;
  if (!/^[0-9a-f]{32}$/.test(String(id || ''))) {
    console.error('pagamento senza ordine riconoscibile', s.id);
    return json({ ricevuto: true });
  }
  const pagatoCentesimi = Number.isInteger(s.amount_total) ? s.amount_total : null;
  // da pagare → pagato, una volta sola: un evento ripetuto non trova più nulla da cambiare. Anche un ordine annullato
  // (non dovrebbe succedere: si annulla solo chiudendo prima la sua pagina di Stripe): il cliente ha pagato, e l'ordine
  // deve arrivare a Endero. L'email della pagina di Stripe (email_pagamento) si scrive solo se non c'è già: una corretta
  // dal backoffice prima del pagamento (worker/gestione/ordini-cambia.mjs) vale più di quella con cui si era aperta la
  // pagina (verifica del 2026-12-09: conferma e «Spedito» partivano all'indirizzo sbagliato)
  await env.DB.prepare(
    `UPDATE ordini SET stato = 'pagato', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       pagamento = ?, pagato_centesimi = ?, email_pagamento = CASE WHEN COALESCE(email_pagamento, '') <> '' THEN email_pagamento ELSE ? END
     WHERE id = ? AND stato IN ('da_pagare', 'annullato')`
  ).bind(String(s.payment_intent || s.id || '').slice(0, 255), pagatoCentesimi, testo(s.customer_details?.email, 160), id).run();
  const riga = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(id).first();
  if (!riga) {
    console.error('pagamento per un ordine che non c\'è', id);
    return json({ ricevuto: true });
  }
  if (riga.stato !== 'pagato') return json({ ricevuto: true });
  if (riga.sessione && s.id && riga.sessione !== s.id) console.error('sessione di Stripe diversa da quella salvata', riga.numero);
  if (pagatoCentesimi !== null && pagatoCentesimi !== riga.totale_centesimi) console.error('importo pagato diverso dal totale', riga.numero, pagatoCentesimi, riga.totale_centesimi);

  // le email partono una volta sola (emailOrdine). Stripe riprova finché non riceve un 200: quindi 200 solo quando
  // l'ordine è arrivato a Endero. Se l'avviso a Endero non parte, un errore (Stripe riprova più tardi, e solo allora si
  // rimanda); se un'altra richiesta lo sta mandando, 503: se quella si ferma a metà, al nuovo tentativo di Stripe la sua
  // presa sarà scaduta (prima del 2026-11-29 qui si rispondeva 200, e l'ordine restava muto per sempre)
  // senza la chiave delle email si risponde con un errore: Stripe riprova, e l'ordine pagato non resta muto
  if (!env.RESEND_API_KEY) return no(500, 'Email non configurata');
  // (un pagamento fatto con le chiavi di prova di Stripe arriva al reparto segnato PROVA, non come un ordine vero)
  const invio = await emailOrdine(env, ctx, id, evento.livemode === false ? { prova: true } : {});
  if (invio === 'inviate') return json({ ricevuto: true });
  return invio === 'in_corso' ? no(503, 'Invio in corso') : no(500, 'Email non partita');
}

// ---------------------------------------------------------------- le email di un ordine pagato
//
// La colonna email_inviate: 0 da mandare, 2 invio in corso (preso da una richiesta all'ora scritta in `aggiornato`),
// 1 arrivato a Endero. Prima del 2026-11-29 chi prendeva l'invio scriveva subito 1: se poi il Worker si fermava (un
// errore passeggero del database, la scheda chiusa, Stripe che smette di aspettare mentre le email si caricano su
// Resend) l'ordine restava pagato e muto per sempre (revisione del 2026-11-29). Ora la presa scade dopo cinque minuti,
// ogni errore la lascia, e 1 si scrive solo quando l'email a Endero è partita. Nessuna colonna nuova: `aggiornato` c'era.

// dopo cinque minuti senza esito la presa vale come abbandonata: chi l'aveva si è fermato a metà
const PRESA_MINUTI = 5;
// la pagina di prova, se l'ordine lo sta mandando un'altra richiesta (il tasto premuto due volte), aspetta al più tanto
const ATTESA_PROVA = 12000, PASSO_ATTESA = 400;
// il controllo di ogni quarto d'ora (rimandaOrdini): il cron è in wrangler.sito.toml e wrangler.toml. Uno solo: i cron
// sono contati per account Cloudflare, che il proprietario usa anche per altri progetti. La pulizia della notte
// (worker/conservazione.mjs) gira con lo stesso cron, una volta al giorno, nel giro delle 3:15 (ora di Greenwich)
export const RIMANDA_CRON = '*/15 * * * *';
/** Il giro del cron è quello della pulizia di ogni notte (3:15-3:29 UTC: uno al giorno con un cron ogni 15 minuti). */
export const giroDellaNotte = (evento) => {
  const t = new Date(evento?.scheduledTime ?? Date.now());
  return t.getUTCHours() === 3 && t.getUTCMinutes() >= 15 && t.getUTCMinutes() < 30;
};
const RIMANDA_DOPO = '10 minutes', RIMANDA_GIORNI = 7, RIMANDA_PER_VOLTA = 1;
// La ricerca guarda anche quando l'ordine è stato fatto, così usa l'indice ordini_per_stato (stato, creato) e legge solo
// gli ordini recenti: quelli pagati si tengono 10 anni, il cron gira 96 volte al giorno e D1 conta le righe lette
// (verifica del 2026-11-29: con 20.000 ordini pagati ne leggeva 20.000 a ogni giro, quasi due milioni al giorno). Il
// margine è largo apposta: un ordine si può pagare finché la pulizia della notte non lo cancella (ORDINI_GIORNI, più il
// giorno di quella pulizia: la pagina di prova riaperta tardi, un bonifico che arriva dopo), quindi uno pagato
// nell'ultima settimana può essere stato fatto fino a 38 giorni prima. Si leggono così le righe di poco più di un mese
const RIMANDA_CREATO = `${ORDINI_GIORNI + 1 + RIMANDA_GIORNI} days`;

/** Com'è l'invio delle email di un ordine: 'inviate', 'in_corso' (lo sta facendo un'altra richiesta) o 'non_partite'. */
async function statoInvio(env, id) {
  try {
    const r = await env.DB.prepare('SELECT email_inviate FROM ordini WHERE id = ?').bind(id).first();
    return r?.email_inviate === 1 ? 'inviate' : r?.email_inviate === 2 ? 'in_corso' : 'non_partite';
  } catch (errore) {
    console.error('stato dell\'invio non letto', id, String(errore));
    return 'non_partite';
  }
}

/**
 * Manda le email di un ordine pagato, una volta sola: le manda chi «prende» l'invio. `extra` si aggiunge ai dati delle
 * email ({ prova: true }: PROVA in oggetto e in cima). Restituisce come è andata (vedi statoInvio). Il lavoro è affidato
 * a ctx.waitUntil: continua anche se chi l'ha chiesto se ne va (la scheda chiusa, Stripe che smette di aspettare), che
 * altrimenti Cloudflare può fermare a metà.
 */
export function emailOrdine(env, ctx, id, extra = {}) {
  const lavoro = inviaOrdine(env, id, extra);
  if (ctx?.waitUntil) ctx.waitUntil(lavoro);
  return lavoro;
}

async function inviaOrdine(env, id, extra) {
  let presa = null;
  try {
    presa = await env.DB.prepare(
      `UPDATE ordini SET email_inviate = 2, aggiornato = ${ORA}
       WHERE id = ? AND stato = 'pagato' AND (email_inviate = 0 OR (email_inviate = 2 AND aggiornato < ${FA(`${PRESA_MINUTI} minutes`)}))
       RETURNING aggiornato`
    ).bind(id).first();
  } catch (errore) {
    // (se la presa è stata scritta lo stesso, scade fra cinque minuti)
    console.error('invio delle email non preso', id, String(errore));
    return 'non_partite';
  }
  if (!presa) return statoInvio(env, id);
  let partite = false;
  // l'email a Endero è partita: l'ordine è arrivato (anche se poi la conferma al cliente non partisse)
  const segna = async () => {
    partite = true;
    for (let k = 0; k < 2; k++) {
      try {
        await env.DB.prepare('UPDATE ordini SET email_inviate = 1 WHERE id = ?').bind(id).run();
        return;
      } catch (errore) {
        console.error('email partite ma non segnate', id, String(errore));
      }
    }
  };
  try {
    const riga = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(id).first();
    await avvisaOrdine(env, { ...(await comeEmail(env, riga)), ...extra }, { dopoEndero: segna });
  } catch (errore) {
    console.error('email dell\'ordine non partite', id, errore);
  } finally {
    // non è arrivato a Endero, per qualunque motivo: l'invio si lascia (solo se è ancora questa presa), e chi riprova lo
    // riprende. Se nemmeno questo riesce, la presa scade da sé
    if (!partite) {
      await env.DB.prepare(`UPDATE ordini SET email_inviate = 0, aggiornato = ${ORA} WHERE id = ? AND email_inviate = 2 AND aggiornato = ?`).bind(id, presa.aggiornato).run()
        .catch((errore) => console.error('invio delle email non lasciato: si riprende fra cinque minuti', id, String(errore)));
    }
  }
  if (!partite) return 'non_partite';
  await miniaturaUsata(env, id);
  return 'inviate';
}

/**
 * La rete di sicurezza, ogni quarto d'ora (scheduled in worker/index.js e worker/anteprima.js): un ordine pagato che
 * dopo dieci minuti non è ancora arrivato a Endero si rimanda (il cliente della pagina di prova che ha chiuso la scheda
 * sull'avviso d'errore, un invio fermato a metà; Stripe riprova da sé, ma per tre giorni al più). Uno per volta, come
 * un avviso di Stripe, partendo da quello lasciato da più tempo; quelli pagati da più di una settimana no. Restituisce
 * quanti ne ha mandati.
 */
export async function rimandaOrdini(env) {
  if (!env.DB || !env.RESEND_API_KEY) return 0;
  let righe = [];
  try {
    righe = (await env.DB.prepare(
      `SELECT id, numero, sessione FROM ordini
       WHERE stato = 'pagato' AND creato > ${FA(RIMANDA_CREATO)} AND email_inviate <> 1
         AND pagato < ${FA(RIMANDA_DOPO)} AND pagato > ${FA(`${RIMANDA_GIORNI} days`)}
         AND (email_inviate = 0 OR aggiornato < ${FA(`${PRESA_MINUTI} minutes`)})
       ORDER BY aggiornato LIMIT ${RIMANDA_PER_VOLTA}`
    ).all()).results || [];
  } catch (errore) {
    // (un database senza la tabella degli ordini: niente da rimandare)
    if (!/no such table/i.test(String(errore?.message || errore))) console.error('ordini da rimandare non letti', String(errore));
    return 0;
  }
  let mandati = 0;
  for (const r of righe) {
    // (un pagamento con le chiavi di prova di Stripe: la sua pagina di pagamento comincia con cs_test_)
    const invio = await emailOrdine(env, null, r.id, /^cs_test_/.test(String(r.sessione || '')) ? { prova: true } : {});
    console.log('ordine pagato rimandato a Endero', r.numero, invio);
    if (invio === 'inviate') mandati++;
  }
  return mandati;
}

/**
 * Il lavoro di ogni giro del cron (scheduled in worker/index.js e worker/anteprima.js): gli ordini da rimandare e, nel
 * giro delle 3:15, la pulizia della notte (worker/conservazione.mjs). Ogni lavoro va fino in fondo anche se un altro
 * fallisce: con Promise.all l'attesa affidata a waitUntil finiva al primo errore, e Cloudflare può fermare lì il lavoro
 * rimasto, un ordine a metà invio o l'altra pulizia (verifica del 2026-11-29). Gli errori restano nei registri.
 */
export function giroDelCron(evento, env) {
  const lavori = [['ordini da rimandare', rimandaOrdini(env)], ['prove dei codici', dimenticaTentativi(env.DB)]];
  if (giroDellaNotte(evento)) lavori.push(['richieste vecchie', dimentica(env.DB)], ['ordini vecchi', pulisciOrdini(env.DB)]);
  return Promise.allSettled(lavori.map(([, lavoro]) => lavoro)).then((esiti) => esiti.forEach((esito, k) => {
    if (esito.status === 'rejected') console.error('lavoro del cron non riuscito:', lavori[k][0], String(esito.reason?.message || esito.reason));
  }));
}

/** Partite le email, la miniatura non serve più: la riga dell'ordine torna leggera, e la foto della camicia non resta
 *  nel database per gli anni in cui si tiene l'ordine pagato (revisione del 2026-11-27). */
async function miniaturaUsata(env, id) {
  try {
    await env.DB.prepare("UPDATE ordini SET immagine = '' WHERE id = ? AND immagine <> ''").bind(id).run();
  } catch { /* un database senza la colonna: niente da togliere */ }
  try {
    await env.DB.prepare('DELETE FROM miniature WHERE ordine = ?').bind(id).run();
  } catch { /* un database senza la tabella: niente da togliere */ }
}

// ---------------------------------------------------------------- POST /api/miniatura

// una miniatura alla volta: il JPEG (al più MINIATURA.peso) in base64, più l'ordine, il gettone e il numero della camicia
const PESO_UNA_MINIATURA = Math.ceil((400 * 1024) / 3) * 4 + 512;
// la pagina le manda appena l'ordine è salvato, e aspetta al più 14 secondi (src/configuratore/scheda.js,
// mandaMiniature): dopo dieci minuti il gettone non vale più (fino al 2026-11-29 un'ora)
const MINIATURE_MINUTI = 10;
// Tutte le miniature degli ordini non ancora pagati, insieme: al più tante (circa 100 MB). Un ordine può portarne fino a
// 10 da 0,33 MB, e un ordine mai pagato le tiene fino alla pulizia della notte dopo un giorno: senza un tetto, un
// centinaio di ordini fatti apposta riempirebbe il database, e con lui contatti, rivenditori e ordini veri (revisione del
// 2026-11-29). Oltre, la miniatura non si salva e l'email mette la foto di sempre, come quando manca.
export const MINIATURE_MASSIME = 300;

/**
 * POST /api/miniatura { o, t, n, immagine }: la miniatura della camicia n (0 la prima) dell'ordine o, con il gettone t
 * che /api/ordine ha dato alla pagina. Solo per un ordine da pagare, nei primi dieci minuti, una volta per camicia, e
 * solo un JPEG vero di 1200 × 1200 (miniaturaValida). Una richiesta per camicia: così ogni immagine si controlla da
 * sola, nel tempo di una richiesta.
 */
export async function miniaturaCamicia(request, env) {
  const no = (stato, frase) => json({ ok: false, errore: frase }, stato);
  if (request.method !== 'POST') return new Response('Metodo non consentito', { status: 405, headers: { ...BASE, Allow: 'POST' } });
  if (!env.DB) return no(503, 'Non attivo.');
  const origine = request.headers.get('Origin');
  if (origine && origine !== new URL(request.url).origin) return no(403, 'Richiesta non valida.');
  if (Number(request.headers.get('Content-Length') || 0) > PESO_UNA_MINIATURA) return no(413, 'Richiesta troppo grande.');
  let f;
  try {
    const grezzo = await request.text();
    if (grezzo.length > PESO_UNA_MINIATURA) return no(413, 'Richiesta troppo grande.');
    f = JSON.parse(grezzo);
  } catch {
    return no(400, 'Richiesta non valida.');
  }
  const o = typeof f?.o === 'string' ? f.o : '', t = typeof f?.t === 'string' ? f.t : '', n = f?.n;
  if (!/^[0-9a-f]{32}$/.test(o) || !/^[0-9a-f]{32}$/.test(t) || !Number.isInteger(n) || n < 0 || n >= MASSIMO_CAMICIE) return no(400, 'Richiesta non valida.');
  let riga = null;
  try {
    riga = await env.DB.prepare('SELECT ordine, stato, gettone, creato FROM ordini WHERE id = ?').bind(o).first();
  } catch (errore) {
    console.error('ordine della miniatura non letto', String(errore));
  }
  if (!riga || !riga.gettone || riga.gettone !== t || riga.stato !== 'da_pagare') return no(404, 'Ordine non trovato.');
  if (!(Date.now() - Date.parse(riga.creato) <= MINIATURE_MINUTI * 60000)) return no(410, 'Troppo tardi.');
  let quante = 0;
  try { quante = ordineDiOggi(JSON.parse(riga.ordine))?.camicie?.length || 0; } catch { quante = 0; }
  if (n >= quante) return no(400, 'Richiesta non valida.');
  // una volta per camicia: la pagina la manda una volta sola, e con lo stesso gettone non si riscrive (prima ogni
  // richiesta era una scrittura nel database, per un'ora, dopo un solo controllo antispam: revisione del 2026-11-29).
  // Prima di guardare l'immagine, che costa di più
  try {
    if (await env.DB.prepare('SELECT 1 FROM miniature WHERE ordine = ? AND n = ?').bind(o, n).first()) return no(409, 'Già arrivata.');
    const tutte = await env.DB.prepare("SELECT COUNT(*) AS n FROM miniature m JOIN ordini o ON o.id = m.ordine WHERE o.stato = 'da_pagare'").first();
    if (Number(tutte?.n) >= MINIATURE_MASSIME) {
      console.error('miniature degli ordini non pagati al massimo:', tutte.n);
      return no(503, 'Non ora.');
    }
  } catch (errore) {
    console.error('miniature non contate', o, n, String(errore));
    return no(500, 'Miniatura non salvata.');
  }
  const foto = miniaturaValida(f.immagine);
  if (!foto) return no(422, 'Immagine non valida.');
  let scritta;
  try {
    scritta = await env.DB.prepare('INSERT INTO miniature (ordine, n, immagine) VALUES (?, ?, ?) ON CONFLICT (ordine, n) DO NOTHING').bind(o, n, foto).run();
  } catch (errore) {
    console.error('miniatura non salvata', o, n, String(errore));
    return no(500, 'Miniatura non salvata.');
  }
  // (due richieste insieme per la stessa camicia: la seconda non scrive nulla)
  if (!(scritta.meta?.changes > 0)) return no(409, 'Già arrivata.');
  return json({ ok: true });
}

// ---------------------------------------------------------------- /api/pagamento-prova

const centesimiInEuro = (c) => `${(Number(c || 0) / 100).toFixed(2).replace('.', ',')} €`;

/** La pagina del pagamento di prova, nei colori del sito. Dice chiaro che non addebita nulla. Con `invio`: l'ordine è
 *  pagato ma non è arrivato a Endero ('non_partite', o 'in_corso' se un'altra richiesta lo sta ancora mandando), e il
 *  tasto lo rimanda. */
function paginaProva({ numero, totale, o, t, invio = '', capi = 1, whatsapp = sito.contatti.whatsapp_link }, status = 200, intestazioni = {}) {
  const P = S.pagamento.prova;
  // con più camicie «le camicie non vengono cucite», come nell'email (revisione del 2026-11-29)
  const avviso = Number(capi) > 1 && P.avviso_camicie ? P.avviso_camicie : P.avviso;
  const errore = invio === 'non_partite' || invio === 'in_corso';
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${pulisci(P.titolo)} · Endero</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:300 16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f285e;background:#f5f3ef}
main{width:100%;max-width:480px;background:#fff;border-radius:20px;padding:36px 28px;box-shadow:0 1px 2px rgba(15,40,94,.06),0 12px 32px rgba(15,40,94,.08)}
.etichetta{margin:0;font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#5b6b8c}
h1{margin:10px 0 0;font-size:26px;line-height:1.2;font-weight:600;text-transform:uppercase;letter-spacing:.01em}
.avviso{margin:18px 0 0;padding:14px 16px;border-radius:12px;background:#fff3c4;font-weight:500}
.errore{margin:18px 0 0;padding:14px 16px;border-radius:12px;background:#fbeae6;color:#9c2a1a;font-weight:600}
.attesa{margin:18px 0 0;padding:14px 16px;border-radius:12px;background:#e9eef8;font-weight:600}
dl{margin:22px 0 0;display:grid;grid-template-columns:1fr auto;gap:8px 16px}dt{color:#5b6b8c}dd{margin:0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.totale{font-size:22px}
form{margin:26px 0 0}button{width:100%;min-height:52px;border:0;border-radius:999px;background:#0f285e;color:#fff;font-family:inherit;font-weight:600;font-size:15px;line-height:1;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
button:focus-visible,a:focus-visible{outline:2px solid #2a63f5;outline-offset:3px}
.annulla{display:block;margin:16px 0 0;text-align:center;color:inherit}
</style></head>
<body><main>
<p class="etichetta">${pulisci(riempiProva(P.etichetta, { numero }))}</p>
<h1>${pulisci(P.titolo)}</h1>
<p class="avviso">${pulisci(avviso)}</p>
<dl><dt>${pulisci(P.ordine)}</dt><dd>${pulisci(numero)}</dd><dt>${pulisci(P.totale)}</dt><dd class="totale">${pulisci(totale)}</dd></dl>
${invio === 'in_corso' ? `<p class="attesa" role="status">${pulisci(P.in_corso)}</p>\n` : errore ? `<p class="errore" role="alert">${pulisci(P.non_partito)}</p>\n` : ''}<form method="post" action="${PROVA}"><input type="hidden" name="o" value="${pulisci(o)}"><input type="hidden" name="t" value="${pulisci(t)}"><button type="submit">${pulisci(errore ? P.riprova : P.paga)}</button></form>
${errore
    // (pagato: «Annulla» non vale più, resta WhatsApp)
    ? `<a class="annulla" href="${pulisci(whatsapp)}">${pulisci(P.whatsapp)}</a>`
    : `<a class="annulla" href="${PAGINA}?ordine=annullato">${pulisci(P.annulla)}</a>`}
</main></body></html>`;
  return new Response(html, { status, headers: { ...BASE, ...intestazioni, 'Content-Type': 'text/html; charset=utf-8' } });
}

/** Il tasto premuto due volte: l'ordine lo sta mandando l'altra richiesta, e si aspetta (al più ATTESA_PROVA) come va. */
async function aspettaInvio(env, id, invio) {
  for (let k = 0; invio === 'in_corso' && k < ATTESA_PROVA / PASSO_ATTESA; k++) {
    await new Promise((fatto) => setTimeout(fatto, PASSO_ATTESA));
    invio = await statoInvio(env, id);
  }
  return invio;
}
const riempiProva = (modello, valori) => String(modello).replace(/\{(\w+)\}/g, (_, k) => valori[k] ?? '');

/** GET e POST /api/pagamento-prova (vedi in cima al file). */
export async function pagamentoProva(request, env, ctx) {
  const P = S.pagamento.prova;
  const contatti = await contattiDi(env);
  const fuori = (frase, stato = 404) => paginaSemplice(P.titolo, [frase], stato, [], contatti);
  if (!pagamentoDiProva(env) || !env.DB) return fuori(P.spento, 404);
  let o = '', t = '';
  if (request.method === 'GET') {
    const u = new URL(request.url);
    o = u.searchParams.get('o') || ''; t = u.searchParams.get('t') || '';
  } else if (request.method === 'POST') {
    const origine = request.headers.get('Origin');
    if (origine && origine !== new URL(request.url).origin) return fuori('Richiesta non valida.', 403);
    if (Number(request.headers.get('Content-Length') || 0) > 2048) return fuori('Richiesta non valida.', 413);
    try {
      const f = await request.formData();
      o = String(f.get('o') || ''); t = String(f.get('t') || '');
    } catch {
      return fuori('Richiesta non valida.', 400);
    }
  } else {
    return new Response('Metodo non consentito', { status: 405, headers: { ...BASE, Allow: 'GET, POST' } });
  }
  if (!/^[0-9a-f]{32}$/.test(o) || !/^[0-9a-f]{32}$/.test(t)) return fuori(P.non_trovato, 404);
  const riga = await env.DB.prepare('SELECT * FROM ordini WHERE id = ? AND sessione = ?').bind(o, `prova:${t}`).first();
  if (!riga) return fuori(P.non_trovato, 404);
  const grazie = () => new Response(null, { status: 303, headers: { ...BASE, Location: `${PAGINA}?ordine=fatto` } });
  // il grazie solo quando l'ordine è arrivato a Endero; se no la pagina lo dice e il tasto lo rimanda (revisione del
  // 2026-11-29: prima il cliente vedeva il grazie, e l'ordine restava nel database senza che nessuno lo sapesse)
  // Se l'altra richiesta lo sta ancora mandando quando l'attesa finisce (Resend lentissimo, o un invio fermato da poco, la
  // cui presa non è ancora scaduta) non si dice che non è partito: si dice di riprovare tra poco (verifica del 2026-11-29)
  const dopo = async (invio) => {
    const esito = await aspettaInvio(env, o, invio);
    if (esito === 'inviate') return grazie();
    const pagina = { numero: riga.numero, totale: centesimiInEuro(riga.totale_centesimi), o, t, invio: esito, capi: riga.quantita, whatsapp: contatti.whatsapp };
    return esito === 'in_corso' ? paginaProva(pagina, 503, { 'Retry-After': '5' }) : paginaProva(pagina, 502);
  };
  if (riga.stato === 'pagato') {
    // già pagato e arrivato (il tasto premuto due volte, la pagina ricaricata): al grazie, senza rifare nulla
    if (riga.email_inviate === 1) return grazie();
    // pagato ma non ancora arrivato: il tasto lo rimanda; ricaricando la pagina si aspetta solo un invio già in corso
    return dopo(request.method === 'POST' ? await emailOrdine(env, ctx, o, { prova: true }) : await statoInvio(env, o));
  }
  if (riga.stato !== 'da_pagare') return fuori(P.non_trovato, 404);
  // con un codice sconto si paga entro PAGA_ENTRO, come sulla pagina di Stripe: dopo, il codice torna libero
  if (codiceScaduto(riga)) return fuori(P.scaduto || P.non_trovato, 410);
  if (request.method === 'GET') return paginaProva({ numero: riga.numero, totale: centesimiInEuro(riga.totale_centesimi), o, t, capi: riga.quantita, whatsapp: contatti.whatsapp });

  // da pagare → pagato, una volta sola (con due clic insieme lo cambia uno solo)
  await env.DB.prepare(
    `UPDATE ordini SET stato = 'pagato', pagato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
       pagamento = 'prova', pagato_centesimi = totale_centesimi
     WHERE id = ? AND sessione = ? AND stato = 'da_pagare'`
  ).bind(o, `prova:${t}`).run();
  // poi le email, una volta sola: le manda chi prende l'invio, l'altro clic aspetta come va
  return dopo(await emailOrdine(env, ctx, o, { prova: true }));
}

/** Dalla riga salvata a ciò che serve alle email: l'ordine, il numero, la taglia, gli importi, i nomi veri dei tessuti. */
export async function comeEmail(env, riga) {
  let o = {}, t = null;
  try { o = ordineDiOggi(JSON.parse(riga.ordine)) || {}; } catch { o = {}; }
  try { t = riga.taglia ? JSON.parse(riga.taglia) : null; } catch { t = null; }
  const veri = (await riservato(env, 'riservato/tessuti')) || {};
  return {
    numero: riga.numero,
    ordine: o,
    taglia: t,
    pagato: riga.pagato ? new Date(riga.pagato) : new Date(),
    pagatoCentesimi: riga.pagato_centesimi,
    totaleCentesimi: riga.totale_centesimi,
    // l'indirizzo che il cliente ha scritto nella pagina di Stripe, se c'è: è quello con cui ha pagato
    emailCliente: riga.email_pagamento || o.cliente?.email || '',
    tessutiVeri: veri && typeof veri === 'object' ? veri : {},
    // pagato con il pagamento di prova: le email lo dicono in oggetto e in cima
    prova: riga.pagamento === 'prova',
    // le miniature delle camicie (src/configuratore/miniatura.js), dove ci sono: il JPEG in base64 di ogni camicia, nello
    // stesso ordine delle camicie, che va allegato alle email
    miniature: await miniatureDi(env, riga),
  };
}

/** Le miniature di un ordine, per camicia (un elenco con dei buchi dove manca). Quella mandata con l'ordine stesso
 *  (prima del 2026-11-28, nella colonna `immagine`) vale per la prima camicia. */
async function miniatureDi(env, riga) {
  const lista = [];
  try {
    const r = await env.DB.prepare('SELECT n, immagine FROM miniature WHERE ordine = ? ORDER BY n').bind(riga.id).all();
    for (const x of r.results || []) if (Number.isInteger(x.n) && x.n >= 0 && x.n < MASSIMO_CAMICIE && typeof x.immagine === 'string' && x.immagine) lista[x.n] = x.immagine;
  } catch { /* un database senza la tabella: nessuna miniatura */ }
  if (!lista[0] && typeof riga.immagine === 'string' && riga.immagine) lista[0] = riga.immagine;
  return lista;
}
