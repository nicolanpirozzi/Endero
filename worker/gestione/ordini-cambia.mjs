// Backoffice, «Ordini»: correggere e cancellare un ordine (proprietario, 2026-12-09: «Tutto quello che è presente sul
// sito può essere… aggiornato, modificato e cancellato»; si cancellano «Tutti, anche i pagati»; si correggono «Cliente,
// spedizione e misure»: camicie e prezzo restano quelli pagati). Le usa worker/gestione/ordini.mjs:
//
//   DELETE /gestione/api/ordini/<numero o id>?stato=&avanzamento=          → { ok, numero }
//   PATCH  /gestione/api/ordini/<id>/dati  { cliente? | indirizzo? | misure?, prima } → { ok, cambiato, ordine, taglia }
//
// Due schede aperte sullo stesso ordine (verifica del 2026-12-09): ogni modifica porta come era quella parte quando si
// è aperta la finestra (`prima`), e la cancellazione lo stato che diceva la conferma. Se nel database non è più così,
// 409 con `cambiato: true` e niente si scrive: la pagina ricarica la scheda (e per «Cancella» rifà la domanda giusta).
//
// Cancellare: l'ordine, le sue miniature e le sue note vanno via insieme (un batch di D1 è una transazione). Il numero
// E-AAAA-NNNNNN non torna mai: il contatore della tabella è AUTOINCREMENT, e un ordine nuovo prende il numero dopo il più
// alto mai dato. Un ordine che sta mandando le sue email (email_inviate = 2 da meno di 5 minuti) aspetta; uno da pagare
// con la pagina di Stripe aperta si cancella solo dopo averla chiusa (altrimenti il cliente potrebbe pagare un ordine
// che non c'è più). Dal registro va via il numero di spedizione scritto nelle voci di prima del 2026-12-09.
//
// Correggere: nel JSON dell'ordine cambiano solo cliente, misure e spedizione.indirizzo; il resto resta com'era, byte
// per byte (anche negli ordini salvati prima del 2026-11-28, con la camicia nei campi in cima). Gli stessi controlli
// della pagina e del Worker (src/configuratore/ordine.mjs, controllaOrdine). Cambiando l'email cambiano anche le colonne
// email, chiave_email (gli usi dei codici sconto «uno per cliente») ed email_pagamento (a chi parte l'email «Spedito»);
// cambiando una misura si rifà la taglia per il reparto. Nessuna email parte: quelle già partite restano come erano.
// La colonna `aggiornato` non si tocca (è l'ora della presa delle email: worker/ordine.mjs).
import { json, errore, nonTrovato, corpoJson } from './base.mjs';
import { chiudiPagina, taglia as tagliaPerIlReparto } from '../ordine.mjs';
import { chiaveCliente } from '../codici.mjs';
import { controllaOrdine, controllaIndirizzo, MISURE, PAESI_TUTTI as PAESI, SPEDIZIONI_TUTTE as SPEDIZIONI, numero, pulisciCap, provincia } from '../../src/configuratore/ordine.mjs';
import { senzaInvisibili } from '../../src/controlli.mjs';
import configuratore from '../../contenuti/it/configuratore.json';

const PRESA_MINUTI = 5;          // la presa delle email di un ordine (PRESA_MINUTI di worker/ordine.mjs)
// le frasi delle due schede aperte (la pagina ricarica la scheda da sola: si dice che cosa fare dopo)
export const CAMBIATO = 'Qualcun altro ha appena cambiato quest\'ordine: ricontrolla i dati e riprova.';
export const CAMBIATO_STATO = 'Quest\'ordine è appena cambiato: ricontrollalo prima di cancellarlo.';
export const APPENA_PAGATO = 'Il cliente ha appena pagato quest\'ordine: fra un minuto lo vedi tra i pagati.';
// una pagina di prima di queste regole (rimasta aperta mentre il Worker cambiava): non dice che cosa ha visto
export const PAGINA_VECCHIA = 'La pagina è da aggiornare: ricaricala e riprova.';
const APRE_MINUTI = 5;           // un ordine da pagare senza pagina di pagamento: la sta aprendo adesso
const STRIPE_ORE = 25;           // una pagina di pagamento di Stripe dura al più 24 ore: dopo è chiusa da sé
export const EMAIL_IN_CORSO = 'Le email di questo ordine stanno partendo: riprova fra un minuto.';

const leggi = (x) => { try { return x ? JSON.parse(x) : null; } catch { return null; } };
const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const pulito = (v, max) => (typeof v === 'string' || typeof v === 'number' ? senzaInvisibili(String(v)).replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** I valori di una finestra «Modifica» (`visti`) sono quelli di adesso (`ora`, da modifica())? */
const stessiValori = (visti, ora) => !!ora && Object.keys(ora).every((k) => String(visti[k] ?? '') === String(ora[k] ?? ''));
/** 409: un'altra scheda ha appena cambiato l'ordine (la pagina ricarica la sua). */
const cambiato = (frase, extra = {}) => json({ ok: false, errore: frase, cambiato: true, ...extra }, 409);
/** Un ordine di prova: pagato con il pagamento di prova, o con le chiavi di prova di Stripe (cs_test_…). */
export const diProva = (riga) => riga.pagamento === 'prova' || /^cs_test_/.test(String(riga.sessione || ''));

// ------------------------------------------------------------------ i moduli della scheda

const S = configuratore.scheda;
const massimo = (campi, nome, di = 160) => campi.find((c) => c.nome === nome)?.massimo || di;
const DATI = S.dati.campi;
const INDIRIZZO = S.spedizione.indirizzo.campi;
// i nomi corti, per il registro (mai i valori: sono dati del cliente)
const CORTI = { nome: 'nome', telefono: 'telefono', email: 'email', destinatario: 'chi riceve', indirizzo: 'via', cap: 'CAP', citta: 'città',
  provincia: 'provincia', paese: 'Paese', note: 'note per il corriere' };

/** La zona della spedizione pagata (italia, ue): quella del modo scelto, o del Paese dell'indirizzo. */
function zonaDi(o) {
  const modo = SPEDIZIONI.find((s) => s.id === o?.spedizione?.modo);
  return modo?.zona || PAESI.find((p) => p.id === (o?.spedizione?.indirizzo?.paese || 'IT'))?.zona || 'italia';
}
/** Una misura per la casella: 16.5 → «16,5». */
const cifra = (n) => (typeof n === 'number' && Number.isFinite(n) ? String(n).replace('.', ',') : typeof n === 'string' ? n : '');

/**
 * Le caselle dei tre moduli «Modifica» della scheda e i loro valori di adesso: cliente, indirizzo (solo se l'ordine si
 * spedisce: il modo di consegna non cambia, il Paese solo dentro la zona pagata) e misure (con i massimi: i minimi non ci sono più dal 2026-12-10).
 */
export function modifica(o) {
  const cl = oggetto(o?.cliente) || {};
  const ind = oggetto(o?.spedizione?.indirizzo);
  const zona = zonaDi(o);
  return {
    campi: {
      cliente: DATI.map((c) => ({ nome: c.nome, etichetta: c.etichetta, max: c.massimo, tipo: c.tipo === 'tel' ? 'telefono' : c.tipo === 'email' ? 'email' : 'testo' })),
      indirizzo: [
        ...INDIRIZZO.map((c) => ({ nome: c.nome === 'note_consegna' ? 'note' : c.nome, etichetta: c.etichetta, max: c.massimo, aiuto: c.aiuto || '',
          tastiera: c.tastiera || '', facoltativo: !!c.facoltativo })),
        { nome: 'paese', etichetta: S.spedizione.paese.etichetta, tipo: 'scelta' },
      ],
      misure: MISURE.map((m) => ({ nome: m.nome, etichetta: m.etichetta, max: m.max })),   // nessun minimo dal 2026-12-10
    },
    valori: {
      cliente: { nome: cl.nome || '', telefono: cl.telefono || '', email: cl.email || '' },
      indirizzo: ind ? { destinatario: ind.destinatario || '', indirizzo: ind.indirizzo || '', cap: ind.cap || '', citta: ind.citta || '',
        provincia: ind.provincia || '', paese: ind.paese || 'IT', note: ind.note || '' } : null,
      misure: oggetto(o?.misure) ? Object.fromEntries(MISURE.map((m) => [m.nome, cifra(o.misure[m.nome])])) : null,
    },
    // i Paesi dove può andare la spedizione già pagata, con la tastiera del loro CAP sul telefono: con le lettere dove il
    // CAP ne ha (Paesi Bassi, Irlanda, Malta, Lettonia, Lituania), come nel configuratore (tastieraCap)
    paesi: ind ? PAESI.filter((p) => p.zona === zona).map((p) => ({ valore: p.id, nome: p.nome, tastiera: /[A-Z]/.test(p.cap || '') ? 'text' : 'numeric' })) : [],
  };
}

// ------------------------------------------------------------------ correggere

/**
 * Corregge cliente, indirizzo o misure (dal corpo della richiesta). `scheda(env, riga)` fa la scheda nuova. Un errore
 * va sotto la sua casella: `campo` è il primo, `errori` tutti ({ campo: frase }).
 */
export async function correggiOrdine(r, riga, { scheda }) {
  const { env } = r;
  const d = await corpoJson(r.request);
  if (!d || !(oggetto(d.cliente) || oggetto(d.indirizzo) || oggetto(d.misure))) return errore('Richiesta non valida.', 400);
  const grezzo = oggetto(leggi(riga.ordine));
  if (!grezzo) return errore('Il dettaglio di quest\'ordine non si legge: non si può correggere.', 422);
  if (oggetto(d.indirizzo) && !oggetto(grezzo.spedizione?.indirizzo)) return errore('Quest\'ordine non ha un indirizzo: si ritira in laboratorio.', 422);
  if (oggetto(d.misure) && !oggetto(grezzo.misure)) return errore('Quest\'ordine non ha misure.', 422);
  // la parte che si corregge deve essere ancora come quando si è aperta la finestra: se un'altra scheda l'ha cambiata
  // nel frattempo, salvare rimetterebbe in silenzio i valori vecchi nelle caselle che non si sono toccate
  const adesso = modifica(grezzo).valori;
  for (const parte of ['cliente', 'indirizzo', 'misure'].filter((k) => oggetto(d[k]))) {
    const visti = oggetto(oggetto(d.prima)?.[parte]);
    if (!visti) return errore(PAGINA_VECCHIA, 409);
    if (!stessiValori(visti, adesso[parte])) return cambiato(CAMBIATO);
  }
  // si cambia solo ciò che si corregge: il resto del JSON resta com'era
  const nuovo = JSON.parse(riga.ordine);
  const errori = {};
  const cambi = {};
  let email = null;

  if (oggetto(d.cliente)) {
    const x = d.cliente;
    const v = { nome: pulito(x.nome, massimo(DATI, 'nome', 120)), telefono: pulito(x.telefono, massimo(DATI, 'telefono', 40)), email: pulito(x.email, massimo(DATI, 'email')) };
    const e = controllaOrdine(v, { passo: 'dati' });
    Object.assign(errori, e);
    if (!Object.keys(e).length) {
      const prima = oggetto(grezzo.cliente) || {};
      const quali = ['nome', 'telefono', 'email'].filter((k) => String(prima[k] ?? '') !== v[k]);
      if (quali.length) {
        if (!oggetto(nuovo.cliente)) nuovo.cliente = {};
        for (const k of quali) nuovo.cliente[k] = v[k];
        cambi.cliente = quali.map((k) => CORTI[k]);
        if (quali.includes('email')) email = v.email;
      }
    }
  }

  if (oggetto(d.indirizzo)) {
    const vecchio = grezzo.spedizione.indirizzo;
    const x = d.indirizzo;
    const v = { destinatario: pulito(x.destinatario, massimo(INDIRIZZO, 'destinatario', 120)), indirizzo: pulito(x.indirizzo, massimo(INDIRIZZO, 'indirizzo')),
      cap: pulito(x.cap, massimo(INDIRIZZO, 'cap', 10)), citta: pulito(x.citta, massimo(INDIRIZZO, 'citta', 80)), provincia: pulito(x.provincia, massimo(INDIRIZZO, 'provincia', 30)),
      note: pulito(x.note, massimo(INDIRIZZO, 'note_consegna', 200)) };
    const zona = zonaDi(grezzo);
    const paese = PAESI.find((p) => p.id === pulito(x.paese, 4).toUpperCase()) || null;
    const e = {};
    // il modo di consegna è pagato: il Paese cambia solo dentro la sua zona
    if (!paese || paese.zona !== zona) e.paese = zona === 'italia' ? 'La spedizione pagata è per l\'Italia: il Paese non cambia.' : 'La spedizione pagata è per l\'Unione Europea: scegli uno dei suoi Paesi.';
    else {
      // (gli stessi controlli dell'indirizzo del configuratore, senza guardare se il modo di consegna pagato è ancora
      // acceso: spento dal backoffice dopo l'ordine, l'indirizzo dell'ordine si corregge lo stesso)
      for (const [k, frase] of Object.entries(controllaIndirizzo({ ...v, note_consegna: v.note }, paese))) {
        e[k === 'note_consegna' ? 'note' : k] = frase;
      }
    }
    Object.assign(errori, e);
    if (!Object.keys(e).length) {
      const pulite = { destinatario: v.destinatario, indirizzo: v.indirizzo, cap: pulisciCap(v.cap), citta: v.citta, provincia: paese.id === 'IT' ? provincia(v.provincia) : '',
        paese: paese.id, note: v.note };
      const quali = Object.keys(pulite).filter((k) => String(vecchio[k] ?? (k === 'paese' ? 'IT' : '')) !== pulite[k]);
      if (quali.length) {
        // (il Paese si scrive sempre: gli indirizzi di prima del 2026-12-08 non l'avevano, ed erano in Italia)
        for (const [k, val] of Object.entries(pulite)) nuovo.spedizione.indirizzo[k] = val;
        cambi.indirizzo = quali.map((k) => CORTI[k]);
      }
    }
  }

  if (oggetto(d.misure)) {
    const vecchie = grezzo.misure;
    const scritte = Object.fromEntries(MISURE.map((m) => [m.nome, m.nome in d.misure ? pulito(d.misure[m.nome], 10) : cifra(vecchie[m.nome])]));
    const e = controllaOrdine(scritte, { passo: 'misure' });
    Object.assign(errori, e);
    if (!Object.keys(e).length) {
      const quali = MISURE.filter((m) => Number(vecchie[m.nome]) !== numero(scritte[m.nome]));
      if (quali.length) {
        for (const m of quali) nuovo.misure[m.nome] = numero(scritte[m.nome]);
        cambi.misure = quali.map((m) => m.etichetta.toLowerCase());
      }
    }
  }

  const sbagli = Object.entries(errori);
  if (sbagli.length) return json({ ok: false, errore: sbagli[0][1], campo: sbagli[0][0], errori }, 422);
  if (!Object.keys(cambi).length) return json({ ok: true, cambiato: false, ordine: await scheda(env, riga) });

  // le misure cambiate: la taglia per il reparto si rifà con la tabella riservata; senza, resta quella di prima, segnata
  // come superata (la scheda lo dice: è stata calcolata con le misure di prima)
  let taglia = null, esitoTaglia = '';
  if (cambi.misure) {
    const t = await tagliaPerIlReparto(env, nuovo.misure);
    if (t) {
      taglia = JSON.stringify({ taglia: t.taglia, riga: t.riga, variazioni: t.variazioni, daVerificare: t.daVerificare, motivi: t.motivi });
      esitoTaglia = 'ricalcolata';
    } else {
      const vecchia = oggetto(leggi(riga.taglia));
      if (vecchia) taglia = JSON.stringify({ ...vecchia, superata: true });
      esitoTaglia = 'non_ricalcolata';
    }
  }

  // si salva solo se nessuno l'ha cambiato fra la lettura e la scrittura (due salvataggi nello stesso istante)
  const scrivi = async (conChiave) => {
    const campi = ['ordine = ?'], valori = [JSON.stringify(nuovo)];
    if (email !== null) {
      // l'email a cui partono conferma, «Spedito» e «Pronta» (email_pagamento, worker/ordine.mjs comeEmail): quella nuova
      // se c'era già, e anche su un ordine non ancora pagato, così il pagamento che arriva dopo non rimette quella con cui
      // si era aperta la pagina di Stripe (il webhook la scrive solo se è vuota). Su un ordine pagato senza (il pagamento
      // di prova) resta vuota: vale l'email del cliente
      campi.push('email = ?', "email_pagamento = CASE WHEN stato <> 'pagato' OR COALESCE(email_pagamento, '') <> '' THEN ? ELSE email_pagamento END");
      valori.push(email, email);
      if (conChiave) { campi.push('chiave_email = ?'); valori.push(chiaveCliente(email)); }
    }
    if (taglia !== null) { campi.push('taglia = ?'); valori.push(taglia); }
    return env.DB.prepare(`UPDATE ordini SET ${campi.join(', ')} WHERE id = ? AND ordine = ?`).bind(...valori, riga.id, riga.ordine).run();
  };
  let fatto;
  try { fatto = await scrivi(true); } catch (e) {
    // (un database senza la colonna chiave_email, db/codici.sql non ancora lanciato)
    if (!/no such column:? chiave_email/i.test(String(e?.message || e))) throw e;
    fatto = await scrivi(false);
  }
  if (!Number(fatto?.meta?.changes || 0)) {
    const ancora = await env.DB.prepare('SELECT 1 AS c FROM ordini WHERE id = ?').bind(riga.id).first();
    return ancora ? cambiato(CAMBIATO) : nonTrovato();
  }

  // nel registro solo che cosa è cambiato, mai i valori (sono dati del cliente, e il registro resta dopo l'ordine)
  const numeroOrdine = riga.numero || riga.id;
  const parti = [];
  if (cambi.cliente) parti.push(`cliente corretto (${cambi.cliente.join(', ')})`);
  if (cambi.indirizzo) parti.push(`indirizzo corretto (${cambi.indirizzo.join(', ')})`);
  if (cambi.misure) parti.push(`misure corrette: ${cambi.misure.join(', ')}`);
  if (esitoTaglia) parti.push(esitoTaglia === 'ricalcolata' ? 'taglia ricalcolata' : 'taglia non ricalcolata');
  await r.registra({
    cosa: 'ordine', rif: numeroOrdine, frase: `Ordine ${riga.numero || ''}: ${parti.join('; ')}`,
    dopo: {
      ...(cambi.cliente ? { cliente: cambi.cliente.join(', ') } : {}), ...(cambi.indirizzo ? { indirizzo: cambi.indirizzo.join(', ') } : {}),
      ...(cambi.misure ? { misure: cambi.misure.join(', ') } : {}), ...(esitoTaglia ? { taglia: esitoTaglia === 'ricalcolata' ? 'ricalcolata' : 'non ricalcolata' } : {}),
    },
  });
  const nuova = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
  return json({ ok: true, cambiato: true, ordine: await scheda(env, nuova), taglia: esitoTaglia });
}

// ------------------------------------------------------------------ cancellare

/** Le email dell'ordine stanno partendo adesso (presa di meno di 5 minuti). */
const emailInCorso = (riga, adesso = Date.now()) => riga.email_inviate === 2 && adesso - Date.parse(riga.aggiornato) < PRESA_MINUTI * 60e3;

/**
 * Una voce del registro di prima del 2026-12-09 senza il numero di spedizione: «spedizione BRT 0123…» diventa «numero
 * di spedizione cambiato», «numero di spedizione corretto (0123…)» perde il numero; nel prima e dopo resta solo che il
 * numero è cambiato. `numeri`: i numeri di spedizione che l'ordine ha avuto. { frase, prima, dopo, cambiata }.
 */
export function vocePulita(v, numeri) {
  const tutti = [...numeri].filter((n) => n.length >= 3);
  let frase = String(v.frase || '').replace(/numero di spedizione corretto \([^)]*\)/g, 'numero di spedizione corretto');
  const m = frase.match(/(: |, )spedizione (.*)$/);
  if (m && tutti.some((n) => m[2].includes(n))) frase = `${frase.slice(0, m.index)}${m[1]}numero di spedizione cambiato`;
  // (per sicurezza, ogni altro punto in cui il numero fosse rimasto, dopo «Ordine E-…:»)
  const dove = frase.indexOf(': ');
  if (dove >= 0) {
    let resto = frase.slice(dove);
    for (const n of tutti.filter((x) => x.length >= 6)) resto = resto.split(n).join('…');
    frase = frase.slice(0, dove) + resto;
  }
  const prima = leggi(v.prima), dopo = leggi(v.dopo);
  const conNumero = (o) => !!oggetto(o) && ('tracciamento' in o || 'numero_mandato' in o);
  const via = (o) => {
    if (!conNumero(o)) return o;
    const { tracciamento, numero_mandato, ...resto } = o;
    return resto;
  };
  const p = via(prima), q = via(dopo);
  // il numero era cambiato: lo si dice ancora, senza scriverlo
  if (oggetto(prima) && oggetto(dopo) && 'tracciamento' in dopo && prima.tracciamento !== dopo.tracciamento) q.numero_spedizione = dopo.tracciamento ? 'cambiato' : 'tolto';
  const testo = (o) => (o === null || o === undefined ? null : JSON.stringify(o));
  return {
    frase,
    prima: conNumero(prima) ? testo(p) : v.prima ?? null,
    dopo: conNumero(dopo) ? testo(q) : v.dopo ?? null,
    cambiata: frase !== v.frase || conNumero(prima) || conNumero(dopo),
  };
}

const NOMI_STATO = { pagato: 'pagato', da_pagare: 'da pagare', annullato: 'annullato' };

/** A che punto è un ordine, come lo dice la conferma di «Cancella l'ordine»: lo stato e (per i pagati) l'avanzamento. */
const punto = (riga) => ({ stato: String(riga.stato || ''), avanzamento: String(riga.avanzamento || '') || 'nuovo' });

/**
 * Cancella un ordine (in ogni stato), con le sue miniature e le sue note. Nell'indirizzo lo stato e l'avanzamento che
 * diceva la conferma (?stato=&avanzamento=): se nel frattempo l'ordine è cambiato (pagato dal cliente, spedito da
 * un'altra scheda), non si cancella e la pagina rifà la domanda con le frasi giuste. Il controllo è anche nella DELETE
 * stessa, così vale fino all'ultimo istante.
 */
export async function cancellaOrdine(r, riga) {
  const { env } = r;
  const adesso = Date.now();
  const q = r.url?.searchParams;
  const visto = { stato: q?.get('stato') || '', avanzamento: q?.get('avanzamento') || '' };
  if (!visto.stato || !visto.avanzamento) return errore(PAGINA_VECCHIA, 409);
  const diverso = (x) => { const p = punto(x); return p.stato !== visto.stato || p.avanzamento !== visto.avanzamento; };
  if (diverso(riga)) return cambiato(CAMBIATO_STATO, punto(riga));
  if (emailInCorso(riga, adesso)) return errore(EMAIL_IN_CORSO, 409);
  if (riga.stato === 'da_pagare') {
    const sessione = String(riga.sessione || '');
    const eta = adesso - Date.parse(riga.creato);
    // la pagina di pagamento si sta aprendo adesso: fra poco il cliente potrebbe pagare
    if (!sessione && !(eta > APRE_MINUTI * 60e3)) return errore('Il cliente sta aprendo il pagamento proprio adesso: riprova fra qualche minuto.', 409);
    // la pagina di Stripe si chiude prima (dopo 24 ore è chiusa da sé): se non si chiude, il cliente potrebbe ancora
    // pagare; se Stripe non la chiude perché il cliente l'ha appena pagata, lo si dice (l'avviso del pagamento arriva fra
    // poco e l'ordine diventa pagato: «riprova fra qualche minuto» avrebbe portato a cancellarlo)
    if (/^cs_/.test(sessione) && !(eta > STRIPE_ORE * 3600e3)) {
      const pagina = await chiudiPagina(env, sessione);
      if (pagina === 'pagata') return errore(APPENA_PAGATO, 409);
      if (pagina !== 'chiusa') return errore('La pagina di pagamento di quest\'ordine è ancora aperta e non si è chiusa: riprova fra qualche minuto.', 409);
    }
  }

  // le voci del registro di quest'ordine, senza i numeri di spedizione (quelle di prima del 2026-12-09 li avevano)
  const numeri = new Set([riga.tracciamento, riga.avvisato_numero].filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()));
  let voci = [];
  try {
    voci = (await env.DB.prepare("SELECT id, frase, prima, dopo FROM registro WHERE cosa = 'ordine' AND rif IN (?, ?)").bind(riga.numero || riga.id, riga.id).all()).results || [];
  } catch (e) { console.error('registro dell\'ordine non letto', String(e?.message || e)); }
  for (const v of voci) for (const x of [leggi(v.prima), leggi(v.dopo)]) {
    for (const k of ['tracciamento', 'numero_mandato']) if (oggetto(x) && typeof x[k] === 'string' && x[k].trim()) numeri.add(x[k].trim());
  }
  const pulite = voci.map((v) => ({ id: v.id, ...vocePulita(v, numeri) })).filter((v) => v.cambiata);

  // tutto insieme: se l'ordine non si cancella (le email partono, è cambiato nel frattempo), non si tocca nient'altro
  const via = 'NOT EXISTS (SELECT 1 FROM ordini WHERE id = ?)';
  const ordine = env.DB.prepare(`DELETE FROM ordini WHERE id = ? AND stato = ? AND COALESCE(NULLIF(avanzamento, ''), 'nuovo') = ?
    AND NOT (email_inviate = 2 AND aggiornato > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${PRESA_MINUTI} minutes')) RETURNING n`).bind(riga.id, visto.stato, visto.avanzamento);
  const resto = [
    env.DB.prepare(`DELETE FROM note WHERE tipo = 'ordine' AND rif = ? AND ${via}`).bind(riga.id, riga.id),
    ...pulite.map((v) => env.DB.prepare(`UPDATE registro SET frase = ?, prima = ?, dopo = ? WHERE id = ? AND ${via}`).bind(v.frase, v.prima, v.dopo, v.id, riga.id)),
  ];
  const miniature = env.DB.prepare(`DELETE FROM miniature WHERE ordine = ? AND ${via}`).bind(riga.id, riga.id);
  let esiti;
  try {
    esiti = await env.DB.batch([ordine, miniature, ...resto]);
  } catch (e) {
    // (un database senza la tabella delle miniature, db/ordini-camicie.sql non ancora lanciato)
    if (!/no such table:? miniature/i.test(String(e?.message || e))) throw e;
    esiti = await env.DB.batch([ordine, ...resto]);
  }
  if (!(esiti[0]?.results || []).length) {
    const ancora = await env.DB.prepare('SELECT * FROM ordini WHERE id = ?').bind(riga.id).first();
    if (!ancora) return nonTrovato();
    return diverso(ancora) ? cambiato(CAMBIATO_STATO, punto(ancora)) : errore(EMAIL_IN_CORSO, 409);
  }
  const prova = diProva(riga);
  await r.registra({
    cosa: 'ordine', rif: riga.numero || riga.id,
    frase: `Ordine ${riga.numero || ''}: cancellato (${prova ? 'di prova' : NOMI_STATO[riga.stato] || riga.stato})`,
    prima: { stato: riga.stato, ...(riga.stato === 'pagato' ? { avanzamento: riga.avanzamento || 'nuovo' } : {}), prova, ...(riga.codice ? { codice: riga.codice } : {}) },
  });
  return json({ ok: true, numero: riga.numero || '' });
}
