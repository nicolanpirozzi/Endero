// Backoffice, «Pagine del sito»: le foto dei riquadri, le sezioni da nascondere e ciò che c'è in cima alla pagina
// iniziale (proprietario, 2026-12-09: «Testi, foto e sezioni»). Vedi worker/gestione/index.mjs per `r`. L'elenco dei
// riquadri e delle sezioni che si nascondono è in src/sezioni-sito.mjs (RIQUADRI, NASCONDIBILI); come cambiano le
// pagine: applica-sezioni.mjs. I testi della stessa schermata stanno in sito.mjs.
//
//   GET    /gestione/api/sezioni/<pagina>          → { pronto, nascoste: ['<sezione>'], apertura?, scelte?, foto: { <riquadro>: stato } }
//                                                    stato: { miniatura, alt, alto, cambiata, cambiato, partenza: { miniatura, alt, alto } | null }
//   PUT    /gestione/api/sezioni/mostra            { sezione: '<pagina>:<sezione>', mostra }
//   POST   /gestione/api/sezioni/foto/<riquadro>   multipart: alt, e i file «<verso>-<larghezza>.<formato>» di ogni ritaglio
//                                                  (src/gestione/sezioni/ritaglio.js, comprimi)
//   PUT    /gestione/api/sezioni/foto/<riquadro>   { alt?, alto? }
//   DELETE /gestione/api/sezioni/foto/<riquadro>   (torna la foto di partenza)
//   PUT    /gestione/api/sezioni/apertura          { scelta: 'video' | 'ferma' | 'foto' }
//
// Nel registro solo nomi di pagine e sezioni e le descrizioni delle foto: mai dati di clienti.
import contesto from '../generato/contesto.json';
import { json, errore, nonTrovato, corpoJson, testo, impostazione, scriviImpostazione } from './base.mjs';
import { PAGINE as SEZIONI_SITO, PARTI, RIQUADRI, NASCONDIBILI, APERTURA, FONDO } from '../../src/sezioni-sito.mjs';
import { leggi } from './sito-testi.mjs';
import { impronta } from '../../src/parti/base.mjs';
import { formatoVero, misureVere } from './immagini.mjs';
import { FOTO_SEZIONE, TIPI, chiaveFoto, miniaturaSezione } from './foto-sezioni.mjs';

const PESO_FILE = 3 * 1024 * 1024;            // byte: un file (una larghezza in un formato)
const PESO_FOTO = 16 * 1024 * 1024;           // byte: tutta la richiesta di una foto (tutti i ritagli)
const ALT_MIN = 3, ALT_MAX = 200;
const leggiJson = (x) => { try { return JSON.parse(x); } catch { return null; } };

/** Il nome di una foto caricata: sez- e dieci lettere o cifre a caso. */
function nuovoNome() {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(10));
  return `sez-${[...b].map((x) => a[x % a.length]).join('')}`;
}

/** Le foto caricate (id → riga), o null se la tabella non c'è (migrazione db/foto-sezioni.sql non ancora lanciata). */
async function righeFoto(env) {
  try {
    const { results } = await env.DB.prepare('SELECT id, formati FROM foto_sezioni').all();
    return new Map(results.map((x) => [x.id, { ...x, formati: leggiJson(x.formati) || [] }]));
  } catch (e) {
    if (/no such table/i.test(String(e?.message || e))) return null;
    throw e;
  }
}

const salvateDi = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const nascosteDi = (v) => (Array.isArray(v) ? v.filter((k) => NASCONDIBILI.has(k)) : []);

/** La foto di partenza di un riquadro ({ file, alt, fuoco }, dai testi del sito), o null (la foto al posto del video). */
function partenzaDi(r) {
  const posto = leggi(PARTI[r.parte]?.(contesto), r.percorso);
  return posto && typeof posto === 'object' && posto.file ? posto : null;
}

/** La miniatura di una foto di partenza: la più piccola, nel verso del primo ritaglio del riquadro se c'è. */
function miniaturaPartenza(r, partenza) {
  const archivio = contesto.sito.foto?.[r.archivio];
  const g = archivio?.indice?.[partenza?.file];
  if (!g) return '';
  const comuni = (verso) => g[`${verso}Webp`] || g[verso];
  const verso = [r.ritagli[0].verso, 'v', 'o'].find((x) => comuni(x)?.length);
  if (!verso) return '';
  return `${g.cartella || archivio.cartella}${partenza.file}-${verso}-${comuni(verso)[0]}.${g.formato || 'webp'}${impronta(archivio, partenza.file)}`;
}

/** Ciò che vale per un riquadro: la voce salvata se vale ancora (la sua foto c'è; senza foto, la partenza è la stessa). */
function salvataValida(r, x, righe) {
  if (!x || typeof x !== 'object') return null;
  if (x.file) return FOTO_SEZIONE.test(x.file) && righe?.has(x.file) ? x : null;
  const partenza = partenzaDi(r);
  return partenza && x.partenza === partenza.file ? x : null;
}

/** Lo stato di un riquadro per la pagina del backoffice. */
function statoRiquadro(r, salvate, righe) {
  const partenza = partenzaDi(r);
  const x = salvataValida(r, salvate[r.id], righe);
  const da = partenza ? { miniatura: miniaturaPartenza(r, partenza), alt: partenza.alt || '', alto: partenza.fuoco === 'alto' } : null;
  return {
    miniatura: x?.file ? miniaturaSezione(righe.get(x.file)) : da?.miniatura || '',
    alt: (x && typeof x.alt === 'string' && x.alt) || da?.alt || '',
    alto: x && typeof x.alto === 'boolean' ? x.alto : Boolean(da?.alto),
    cambiata: Boolean(x?.file),
    cambiato: Boolean(x),
    partenza: da,
  };
}

// (il nome del riquadro solo dove la sezione ne ha più d'uno: «Su misura · In cima», «Su misura · Fatta sulle tue misure · Foto 3»)
const QUANTE = new Map(SEZIONI_SITO.flatMap((p) => p.sezioni.map((s) => [`${p.id}:${s.id}`, s.foto.length])));
const nomeRiquadro = (r) => `${r.nomePagina} · ${r.nomeSezione}${QUANTE.get(`${r.pagina}:${r.sezione}`) > 1 ? ` · ${r.nome}` : ''}`;
const nomeSezione = (k) => { const s = NASCONDIBILI.get(k); return s ? `${s.nomePagina} · ${s.nomeSezione}` : k; };
const nomeApertura = (id) => APERTURA.find((x) => x.id === id)?.nome || APERTURA[0].nome;

export async function api(r) {
  const { metodo, parti } = r;
  const [cosa, id] = parti;
  if (cosa === 'mostra' && metodo === 'PUT') return mostra(r);
  if (cosa === 'apertura' && metodo === 'PUT') return apertura(r);
  if (cosa === 'foto' && id) {
    if (!RIQUADRI.has(id)) return nonTrovato();
    if (metodo === 'POST') return caricaFoto(r, RIQUADRI.get(id));
    if (metodo === 'PUT') return sistemaFoto(r, RIQUADRI.get(id));
    if (metodo === 'DELETE') return togliFoto(r, RIQUADRI.get(id));
  }
  if (cosa && !id && metodo === 'GET') return pagina(r, cosa);
  return errore('Non trovato.', 404);
}

// ------------------------------------------------------------------ una pagina

async function pagina(r, id) {
  const { env } = r;
  const p = SEZIONI_SITO.find((x) => x.id === id);
  if (!p) return nonTrovato();
  const [salvate, nascoste, scelta, righe] = await Promise.all([
    impostazione(env, 'sezioni.foto').then(salvateDi), impostazione(env, 'sezioni.nascoste').then(nascosteDi),
    impostazione(env, 'sezioni.apertura'), righeFoto(env),
  ]);
  const foto = {};
  for (const s of p.sezioni) for (const q of s.foto) foto[q.id] = statoRiquadro(RIQUADRI.get(q.id), salvate, righe);
  const conApertura = p.sezioni.some((s) => s.video);
  return json({
    ok: true,
    // senza l'archivio delle foto o la tabella si vedono le foto, ma non si cambiano
    pronto: Boolean(env.FOTO) && righe !== null,
    nascoste: nascoste.filter((k) => k.startsWith(`${id}:`)).map((k) => k.slice(id.length + 1)),
    ...(conApertura ? { apertura: APERTURA.some((x) => x.id === scelta) ? scelta : 'video', scelte: APERTURA, fondo: FONDO.id } : {}),
    foto,
  });
}

// ------------------------------------------------------------------ mostra o nascondi una sezione

async function mostra(r) {
  const { env } = r;
  const d = await corpoJson(r.request);
  const k = String(d?.sezione || '');
  if (!NASCONDIBILI.has(k) || typeof d?.mostra !== 'boolean') return errore('Richiesta non valida.', 400);
  const prima = nascosteDi(await impostazione(env, 'sezioni.nascoste'));
  const era = !prima.includes(k);
  if (era === d.mostra) return json({ ok: true, cambiati: 0 });
  const dopo = d.mostra ? prima.filter((x) => x !== k) : [...prima, k];
  await scriviImpostazione(env, 'sezioni.nascoste', dopo, r.gestore.email);
  await r.tocca();
  await r.registra({
    cosa: 'sito', rif: `sezione:${k}`,
    frase: `${d.mostra ? 'Sezione di nuovo sul sito' : 'Sezione nascosta'}: ${nomeSezione(k)}`,
    prima: { sul_sito: era }, dopo: { sul_sito: d.mostra },
  });
  return json({ ok: true, cambiati: 1 });
}

// ------------------------------------------------------------------ in cima alla pagina iniziale

async function apertura(r) {
  const { env } = r;
  const d = await corpoJson(r.request);
  const scelta = String(d?.scelta || '');
  if (!APERTURA.some((x) => x.id === scelta)) return errore('Richiesta non valida.', 400);
  const prima = (await impostazione(env, 'sezioni.apertura')) || 'video';
  if (prima === scelta) return json({ ok: true, cambiati: 0 });
  if (scelta === 'foto') {
    const x = salvateDi(await impostazione(env, 'sezioni.foto'))[FONDO.id];
    if (!salvataValida(FONDO, x, await righeFoto(env))?.file) return errore('Prima carica la foto.', 422, 'fondo');
  }
  await scriviImpostazione(env, 'sezioni.apertura', scelta, r.gestore.email);
  await r.tocca();
  await r.registra({
    cosa: 'sito', rif: 'apertura',
    frase: `In cima alla pagina iniziale: ${nomeApertura(prima)} → ${nomeApertura(scelta)}`,
    prima: { apertura: nomeApertura(prima) }, dopo: { apertura: nomeApertura(scelta) },
  });
  return json({ ok: true, cambiati: 1 });
}

// ------------------------------------------------------------------ foto

/** La descrizione scritta: '' se va bene, altrimenti la frase. */
function controllaAlt(v) {
  if (v.length < ALT_MIN) return 'Scrivi cosa si vede nella foto: serve a chi non la vede e a Google.';
  if (v.length > ALT_MAX) return `Al più ${ALT_MAX} caratteri (ora ${v.length}).`;
  if (/[<>{}]|\[\[|\]\]/.test(v)) return 'Solo testo: senza < > { } e parentesi quadre doppie.';
  return '';
}

/** Via dall'archivio e dalla tabella le foto caricate che nessun riquadro usa più. */
async function pulisci(env, nomi) {
  const caricate = [...new Set(nomi)].filter((n) => FOTO_SEZIONE.test(n || ''));
  if (!caricate.length) return;
  const usate = new Set(Object.values(salvateDi(await impostazione(env, 'sezioni.foto'))).map((x) => x?.file).filter(Boolean));
  for (const n of caricate.filter((x) => !usate.has(x))) {
    const f = await env.DB.prepare('SELECT formati FROM foto_sezioni WHERE id = ?').bind(n).first();
    if (env.FOTO && f) await Promise.all((leggiJson(f.formati) || []).map((x) => env.FOTO.delete(chiaveFoto(n, x.verso, x.larghezza, x.formato)).catch(() => {})));
    await env.DB.prepare('DELETE FROM foto_sezioni WHERE id = ?').bind(n).run();
  }
}

async function caricaFoto(r, q) {
  const { env, request } = r;
  if (!env.FOTO) return errore('Qui il caricamento delle foto non c\'è.', 503);
  if ((await righeFoto(env)) === null) return errore('Il caricamento delle foto non è ancora pronto: serve un passo tecnico.', 503);
  if (Number(request.headers.get('Content-Length') || 0) > PESO_FOTO) return errore('La foto è troppo pesante.', 413);
  if (!/^multipart\/form-data/i.test(request.headers.get('Content-Type') || '')) return errore('Richiesta non valida.', 400);
  let modulo;
  try { modulo = await request.formData(); } catch { return errore('La foto non è arrivata intera. Riprova.', 400); }
  const alt = testo(modulo.get('alt'), 1000);
  const noAlt = controllaAlt(alt);
  if (noAlt) return errore(noAlt, 422, 'alt');
  const file = modulo.getAll('file').filter((f) => f && typeof f === 'object' && typeof f.arrayBuffer === 'function');
  const massimo = q.ritagli.reduce((n, t) => n + t.larghezze.length * 2, 0);
  if (!file.length || file.length > massimo) return errore('Richiesta non valida.', 400);
  const formati = [], pezzi = [];
  let totale = 0;
  for (const f of file) {
    const m = /^([ov])-(\d{3,4})\.(avif|webp|jpg)$/.exec(f.name || '');
    if (!m) return errore('Questa non è una foto.', 422);
    const verso = m[1], w = Number(m[2]), formato = m[3];
    const t = q.ritagli.find((x) => x.verso === verso);
    if (!t || !t.larghezze.includes(w) || formati.some((x) => x.verso === verso && x.larghezza === w && x.formato === formato)) return errore('Richiesta non valida.', 400);
    if (f.size > PESO_FILE) return errore('La foto è troppo pesante.', 413);
    totale += f.size;
    if (totale > PESO_FOTO) return errore('La foto è troppo pesante.', 413);
    const b = new Uint8Array(await f.arrayBuffer());
    if (formatoVero(b) !== formato) return errore('Questa non è una foto (solo JPEG, WebP o AVIF).', 422);
    const misure = misureVere(b, formato);
    const altezza = Math.round(w / t.forma);
    if (!misure || misure[0] !== w || Math.abs(misure[1] - altezza) > 2) return errore('Questa foto non si legge. Prova con un\'altra.', 422);
    formati.push({ verso, larghezza: w, altezza: misure[1], formato });
    pezzi.push({ verso, w, formato, b });
  }
  // ogni ritaglio, nel formato che va in tutti i browser (lo stesso per tutti: WebP, o JPEG dove il browser non sa fare
  // il WebP), almeno alla larghezza più piccola; l'AVIF solo dove c'è anche quello
  const comune = formati.some((x) => x.formato === 'webp') ? 'webp' : 'jpg';
  if (formati.some((x) => x.formato !== 'avif' && x.formato !== comune)) return errore('Richiesta non valida.', 400);
  for (const t of q.ritagli) if (!formati.some((x) => x.verso === t.verso && x.formato === comune && x.larghezza === t.larghezze[0])) return errore('Manca un ritaglio della foto. Riprova.', 400);
  if (formati.some((x) => x.formato === 'avif' && !formati.some((y) => y.verso === x.verso && y.larghezza === x.larghezza && y.formato === comune))) return errore('Richiesta non valida.', 400);

  const nome = nuovoNome();
  await Promise.all(pezzi.map((x) => env.FOTO.put(chiaveFoto(nome, x.verso, x.w, x.formato), x.b, { metadata: { tipo: TIPI[x.formato] } })));
  await env.DB.prepare('INSERT INTO foto_sezioni (id, riquadro, formati, da) VALUES (?1, ?2, ?3, ?4)').bind(nome, q.id, JSON.stringify(formati), r.gestore?.email || '').run();
  const salvate = salvateDi(await impostazione(env, 'sezioni.foto'));
  const partenza = partenzaDi(q);
  const prima = salvataValida(q, salvate[q.id], await righeFoto(env));
  const voce = { file: nome, alt, alto: false, partenza: partenza?.file || '' };
  await scriviImpostazione(env, 'sezioni.foto', { ...salvate, [q.id]: voce }, r.gestore.email);
  if (salvate[q.id]?.file) await pulisci(env, [salvate[q.id].file]);
  await r.tocca();
  await r.registra({
    cosa: 'sito', rif: `foto:${q.id}`, frase: `Foto cambiata: ${nomeRiquadro(q)}`,
    prima: { foto: prima?.file ? 'caricata prima' : partenza ? 'di partenza' : 'nessuna', alt: (prima?.alt || partenza?.alt || '') },
    dopo: { foto: 'nuova', alt },
  });
  return json({ ok: true, nome }, 201);
}

async function sistemaFoto(r, q) {
  const { env } = r;
  const d = await corpoJson(r.request);
  if (!d || (d.alt === undefined && d.alto === undefined) || (d.alto !== undefined && typeof d.alto !== 'boolean')) return errore('Richiesta non valida.', 400);
  const salvate = salvateDi(await impostazione(env, 'sezioni.foto'));
  const righe = await righeFoto(env);
  const stato = statoRiquadro(q, salvate, righe);
  if (!stato.miniatura) return errore('Prima carica la foto.', 422);
  const x = salvataValida(q, salvate[q.id], righe);
  const partenza = partenzaDi(q);
  const voce = x ? { ...x } : { partenza: partenza?.file || '' };
  const prima = { alt: stato.alt, alto: stato.alto }, dopo = { ...prima };
  if (d.alt !== undefined) {
    const alt = testo(d.alt, 1000);
    const no = controllaAlt(alt);
    if (no) return errore(no, 422, 'alt');
    voce.alt = alt; dopo.alt = alt;
  }
  if (d.alto !== undefined) { voce.alto = d.alto; dopo.alto = d.alto; }
  if (prima.alt === dopo.alt && prima.alto === dopo.alto) return json({ ok: true, cambiati: 0 });
  // tornato tutto com'era nella foto di partenza: la voce non serve più
  const comePartenza = !voce.file && partenza && dopo.alt === (partenza.alt || '') && dopo.alto === (partenza.fuoco === 'alto');
  const nuove = { ...salvate };
  if (comePartenza) delete nuove[q.id]; else nuove[q.id] = voce;
  await scriviImpostazione(env, 'sezioni.foto', nuove, r.gestore.email);
  await r.tocca();
  const cosa = [prima.alt !== dopo.alt ? 'descrizione cambiata' : '', prima.alto !== dopo.alto ? (dopo.alto ? 'parte alta in vista' : 'foto al centro') : ''].filter(Boolean).join(', ');
  await r.registra({ cosa: 'sito', rif: `foto:${q.id}`, frase: `Foto: ${nomeRiquadro(q)} (${cosa})`, prima, dopo });
  return json({ ok: true, cambiati: 1 });
}

async function togliFoto(r, q) {
  const { env } = r;
  const salvate = salvateDi(await impostazione(env, 'sezioni.foto'));
  const x = salvate[q.id];
  if (!x) return json({ ok: true, cambiati: 0 });
  const righe = await righeFoto(env);
  const prima = statoRiquadro(q, salvate, righe);
  const nuove = { ...salvate };
  delete nuove[q.id];
  await scriviImpostazione(env, 'sezioni.foto', nuove, r.gestore.email);
  // senza la sua foto, in cima alla pagina iniziale torna il video
  let frase = `Foto di partenza rimessa: ${nomeRiquadro(q)}`;
  if (q.id === FONDO.id) {
    frase = `Foto tolta: ${nomeRiquadro(q)}`;
    if ((await impostazione(env, 'sezioni.apertura')) === 'foto') {
      await scriviImpostazione(env, 'sezioni.apertura', 'video', r.gestore.email);
      frase += ` (in cima torna il ${nomeApertura('video').toLowerCase()})`;
    }
  }
  if (x.file) await pulisci(env, [x.file]);
  await r.tocca();
  const partenza = partenzaDi(q);
  await r.registra({
    cosa: 'sito', rif: `foto:${q.id}`, frase,
    prima: { foto: prima.cambiata ? 'caricata' : 'di partenza', alt: prima.alt, alto: prima.alto },
    dopo: { foto: partenza ? 'di partenza' : 'nessuna', alt: partenza?.alt || '', alto: partenza?.fuoco === 'alto' },
  });
  return json({ ok: true, cambiati: 1 });
}

