// Backoffice, «Azienda e orari» (proprietario, 2026-12-08: «modificare i dati dell'azienda (se necessario)»): i dati
// dell'azienda, come si controllano e come cambiano le pagine.
//
// I dati: { ragione_sociale, partita_iva, via, cap, citta, provincia, whatsapp, email, instagram }. Finché il backoffice
// non li ha salvati valgono quelli di contenuti/it/sito.json. Quando cambiano, ogni testo del sito che diceva il valore
// vecchio dice quello nuovo (piè di pagina, Dove siamo, domande frequenti, pagine legali, dati per Google…): una
// sostituzione sola, dal più lungo al più corto, così un valore nuovo non viene a sua volta sostituito.
// Interpretazione nostra, da far vedere al proprietario: le frasi che nominano altro della zona («in provincia di
// Napoli», «Giugliano, Napoli» nei titoli) non cambiano da sole: si cambiano in «Testi e domande».
import { controlla, numeroInternazionale } from '../../src/controlli.mjs';

export const CAMPI_AZIENDA = ['ragione_sociale', 'partita_iva', 'via', 'cap', 'citta', 'provincia', 'whatsapp', 'email', 'instagram'];
export const NOMI_AZIENDA = {
  ragione_sociale: 'Ragione sociale', partita_iva: 'Partita IVA', via: 'Indirizzo', cap: 'CAP', citta: 'Città', provincia: 'Provincia',
  whatsapp: 'WhatsApp', email: 'Email pubblica', instagram: 'Instagram',
};

const INSTAGRAM = /instagram\.com\/([A-Za-z0-9._]{1,30})\/?/i;
const utenteInstagram = (link) => (String(link || '').match(INSTAGRAM) || [])[1] || '';
export const linkInstagram = (utente) => (utente ? `https://www.instagram.com/${utente}/` : '');

/** I dati dell'azienda scritti nei testi del sito (sito.json). */
export function aziendaDa(sito) {
  const c = sito.contatti || {};
  return {
    ragione_sociale: sito.societa?.ragione_sociale || '',
    partita_iva: sito.societa?.partita_iva || '',
    via: c.via || '', cap: c.cap || '', citta: c.citta || '', provincia: c.provincia || '',
    whatsapp: c.whatsapp || '', email: c.email || '',
    instagram: utenteInstagram((sito.social || []).find((s) => /instagram/i.test(s.nome))?.link),
  };
}

/** Il numero WhatsApp nelle tre forme del sito: da leggere, internazionale, link. '' se non è un numero. */
export function formeWhatsapp(v) {
  const cifre = numeroInternazionale(v);
  if (!cifre) return null;
  let leggibile;
  if (cifre.startsWith('39')) {
    const n = cifre.slice(2);
    leggibile = n.startsWith('3') ? (n.length === 10 ? `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}` : `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`)
      : `${n.slice(0, n.startsWith('06') || n.startsWith('02') ? 2 : 3)} ${n.slice(n.startsWith('06') || n.startsWith('02') ? 2 : 3)}`;
    return { whatsapp: leggibile, whatsapp_internazionale: `+39 ${leggibile}`, whatsapp_link: `https://wa.me/${cifre}` };
  }
  leggibile = `+${String(v).replace(/[^\d ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^00/, '')}`;
  return { whatsapp: leggibile, whatsapp_internazionale: leggibile, whatsapp_link: `https://wa.me/${cifre}` };
}

/** Il link della mappa (lo stesso modo di contenuti/it/sito.json). */
export const linkMappa = (nome, via, citta) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${nome}, ${via}, ${citta}` })}`;

const spazi = (v) => String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Controlla e pulisce i dati scritti nel backoffice. { valori } oppure { campo, errore } (il primo che non va).
 */
export function controllaAzienda(d) {
  const v = {};
  const sbaglio = (campo, errore) => ({ campo, errore });
  v.ragione_sociale = spazi(d?.ragione_sociale).slice(0, 121);
  if (v.ragione_sociale.length < 3 || v.ragione_sociale.length > 120) return sbaglio('ragione_sociale', 'Scrivi la ragione sociale.');
  if (/[<>]/.test(v.ragione_sociale)) return sbaglio('ragione_sociale', 'Senza < e >.');
  v.partita_iva = spazi(d?.partita_iva).replace(/^IT/i, '').replace(/[\s.-]/g, '');
  if (!/^\d{11}$/.test(v.partita_iva)) return sbaglio('partita_iva', 'La partita IVA ha 11 cifre.');
  if (controlla('partita_iva', v.partita_iva)) return sbaglio('partita_iva', 'Questa partita IVA non esiste: controlla le cifre.');
  v.via = spazi(d?.via);
  if (v.via.length < 3 || v.via.length > 80 || /[<>]/.test(v.via)) return sbaglio('via', 'Scrivi via e numero.');
  v.cap = spazi(d?.cap);
  if (!/^\d{5}$/.test(v.cap)) return sbaglio('cap', 'Il CAP ha 5 cifre.');
  v.citta = spazi(d?.citta);
  if (v.citta.length < 2 || v.citta.length > 60 || /[<>\d]/.test(v.citta)) return sbaglio('citta', 'Scrivi la città.');
  v.provincia = spazi(d?.provincia).toUpperCase();
  if (!/^[A-Z]{2}$/.test(v.provincia)) return sbaglio('provincia', 'La sigla ha 2 lettere, come NA.');
  const w = formeWhatsapp(spazi(d?.whatsapp));
  if (!w) return sbaglio('whatsapp', 'Controlla il numero, per esempio 333 854 8712.');
  v.whatsapp = w.whatsapp;
  v.email = spazi(d?.email).toLowerCase();
  if (controlla('email', v.email, { obbligatorio: true })) return sbaglio('email', 'Scrivi un\'email giusta, come info@esempio.it.');
  const ig = spazi(d?.instagram);
  v.instagram = utenteInstagram(ig) || ig.replace(/^@/, '');
  if (v.instagram && !/^[A-Za-z0-9._]{1,30}$/.test(v.instagram)) return sbaglio('instagram', 'Scrivi il nome del profilo, come endero_official.');
  return { valori: v };
}

// ------------------------------------------------------------------ la sostituzione nei testi

const RE = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Le coppie [vecchio, nuovo, modo] di ciò che è cambiato, dalla più lunga: modo 'testo' (spazi anche non separabili) o 'cifre'. */
export function coppie(a, b) {
  const out = [];
  const metti = (vecchio, nuovo, modo = 'testo') => { if (vecchio && nuovo !== undefined && vecchio !== nuovo) out.push([vecchio, nuovo, modo]); };
  const wa = formeWhatsapp(a.whatsapp), wb = formeWhatsapp(b.whatsapp);
  metti(`${a.cap} ${a.citta} (${a.provincia})`, `${b.cap} ${b.citta} (${b.provincia})`);
  metti(`${a.citta} (${a.provincia})`, `${b.citta} (${b.provincia})`);
  metti(`${a.cap} ${a.citta}`, `${b.cap} ${b.citta}`);
  metti(a.ragione_sociale, b.ragione_sociale);
  metti(a.via, b.via);
  metti(a.citta, b.citta);
  metti(a.partita_iva, b.partita_iva, 'cifre');
  if (wa && wb) {
    metti(wa.whatsapp_internazionale, wb.whatsapp_internazionale);
    metti(wa.whatsapp, wb.whatsapp);
    metti(wa.whatsapp_link.replace('https://', ''), wb.whatsapp_link.replace('https://', ''));
  }
  metti(a.email, b.email);
  if (a.instagram && b.instagram) metti(linkInstagram(a.instagram), linkInstagram(b.instagram));
  return out.sort((x, y) => y[0].length - x[0].length);
}

/** Una funzione che sostituisce le coppie in un testo, in una passata sola. */
export function sostitutore(elenco) {
  if (!elenco.length) return (s) => s;
  const pezzi = elenco.map(([vecchio, , modo]) => (modo === 'cifre' ? `(?<!\\d)(${RE(vecchio)})(?!\\d)` : `(${RE(vecchio).replace(/ /g, '[ \\u00a0]')})`));
  const re = new RegExp(pezzi.join('|'), 'giu');
  return (s) => s.replace(re, (...m) => {
    const i = m.slice(1, elenco.length + 1).findIndex((x) => x !== undefined);
    const [, nuovo] = elenco[i];
    const trovato = m[0];
    // gli spazi che non vanno a capo restano tali: tutti, o l'ultimo («Endero S.r.l.s.» nel piè di pagina)
    const fissi = (trovato.match(/ /g) || []).length;
    if (!fissi) return nuovo;
    if (fissi === (trovato.match(/[  ]/g) || []).length) return nuovo.replace(/ /g, ' ');
    const k = nuovo.lastIndexOf(' ');
    return k < 0 ? nuovo : `${nuovo.slice(0, k)} ${nuovo.slice(k + 1)}`;
  });
}

/** Sostituisce in ogni testo di `v` (oggetti ed elenchi, senza le note «_»). Restituisce una copia. */
export function sostituisciTutto(v, f) {
  if (typeof v === 'string') return f(v);
  if (Array.isArray(v)) return v.map((x) => sostituisciTutto(x, f));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k.startsWith('_') ? x : sostituisciTutto(x, f)]));
  return v;
}

// le parti del contesto delle pagine (build/pagine.mjs) che hanno testi
const PARTI = ['sito', 'testiHome', 'servizio', 'testi', 'prodotti', 'testiConfiguratore', 'promo'];

/** Applica i dati dell'azienda `b` al contesto delle pagine `c` (già copiato): testi, contatti, società, social. */
export function applicaAzienda(c, b) {
  const a = aziendaDa(c.sito);
  const f = sostitutore(coppie(a, b));
  for (const p of PARTI) if (c[p]) c[p] = sostituisciTutto(c[p], f);
  const w = formeWhatsapp(b.whatsapp) || {};
  const s = c.sito;
  s.societa = { ...s.societa, ragione_sociale: b.ragione_sociale, partita_iva: b.partita_iva };
  s.contatti = { ...s.contatti, via: b.via, cap: b.cap, citta: b.citta, provincia: b.provincia, email: b.email, ...w, mappa: linkMappa(s.nome || 'Endero', b.via, b.citta) };
  // Instagram: tolto il profilo, via anche dal piè di pagina, dal menu e dai dati per Google
  if (!b.instagram && a.instagram) {
    const vecchio = linkInstagram(a.instagram);
    s.social = (s.social || []).filter((x) => x.link !== vecchio);
    for (const col of s.piede?.colonne || []) col.voci = col.voci.filter((x) => x.link !== vecchio);
    if (s.menu?.contatti) s.menu.contatti = s.menu.contatti.filter((x) => x.link !== vecchio);
  } else if (b.instagram && !a.instagram) {
    s.social = [...(s.social || []), { nome: 'Instagram', link: linkInstagram(b.instagram) }];
  }
  return c;
}

/**
 * Per chi manda le email o scrive pagine fuori dal sito (worker/email.mjs, worker/ordine.mjs): i contatti, la società e
 * i social di `sito` (contenuti/it/sito.json) con i dati salvati dal backoffice, se ci sono. Senza database, o senza le
 * tabelle del backoffice, quelli di sito.json.
 */
export async function sitoConAzienda(env, sito) {
  try {
    const r = env?.DB && await env.DB.prepare("SELECT valore FROM impostazioni WHERE chiave = 'azienda'").first();
    const b = r ? JSON.parse(r.valore) : null;
    if (!b) return sito;
    return applicaAzienda({ sito: structuredClone(sito) }, b).sito;
  } catch {
    return sito;
  }
}
