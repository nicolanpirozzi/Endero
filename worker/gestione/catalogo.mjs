// Backoffice, sezione «catalogo» (proprietario, 2026-12-08; punto 19 della direzione creativa): prodotti, categorie e
// foto della collezione. Le API stanno su /gestione/api/catalogo/… (vedi worker/gestione/index.mjs per `r`):
//
//   GET    catalogo                              tutto: categorie e prodotti, con le miniature
//   POST   catalogo/prodotti                     un prodotto nuovo { titolo, categoria }, spento finché non lo si accende
//   POST   catalogo/prodotti/ordine              l'ordine { ids }
//   GET    catalogo/prodotti/<id>                un prodotto, con le sue foto
//   PATCH  catalogo/prodotti/<id>                cambia titolo, descrizione, categoria, prezzo, taglie, colori, visibile, grande
//   DELETE catalogo/prodotti/<id>                lo toglie (e le sue foto caricate, se nessun altro le usa)
//   POST   catalogo/prodotti/<id>/foto           una foto nuova: i file già ritagliati e compressi dalla pagina
//   POST   catalogo/prodotti/<id>/foto/ordine    l'ordine delle foto { foto } (la prima è quella del lookbook)
//   POST   catalogo/prodotti/<id>/foto/sito      una foto di partenza che nessun prodotto usa { nome } (rimette una foto tolta)
//   DELETE catalogo/prodotti/<id>/foto/<nome>    toglie una foto dal prodotto
//   GET    catalogo/foto                         le foto di partenza che nessun prodotto usa (per «Dalle foto del sito»)
//   POST   catalogo/categorie                    una categoria nuova { nome }
//   POST   catalogo/categorie/ordine             l'ordine { ids }
//   PATCH  catalogo/categorie/<id>               cambia nome, titolo, testo, descrizione per Google, visibile
//   DELETE catalogo/categorie/<id>               la toglie: vuota, con { sposta } (dove vanno i suoi prodotti) o con
//                                                { conProdotti: true } (via anche i suoi prodotti, con le loro foto)
//   GET    catalogo/vetrina                      i prodotti della pagina iniziale («La collezione»), in ordine
//   PUT    catalogo/vetrina                      { prodotti: [id] } da 1 a 12, nell'ordine voluto
//
// Il catalogo di partenza è quello del build (i 46 look di contenuti/it/collezione.json, src/catalogo.mjs): la prima
// volta che il backoffice lo apre si copia nel database («seminato»), e da lì si cambia. Ciò che il build aggiunge dopo
// arriva da sé, una volta sola (impostazione «catalogo.seminati»). Le pagine lo leggono con applica-catalogo.mjs.
//
// Le foto caricate (ritagliate e compresse nel browser: src/gestione/sezioni/prodotti.js) stanno nell'archivio KV FOTO,
// alla voce foto/<id>/<larghezza>.<formato>, e nella tabella `foto`; il sito le serve da /foto/collezione/<id>-v-<larghezza>.<formato>,
// la stessa cartella delle foto di oggi (fotoCaricata, qui sotto). Senza l'archivio il caricamento dice che non c'è,
// e il resto funziona.
import contesto from '../generato/contesto.json';
import { catalogoDiPartenza, collezioneDalCatalogo, indiceFoto, indirizzoProdotto, FOTO_CARICATA, ID } from '../../src/catalogo.mjs';
import { json, errore, nonTrovato, corpoJson, testo, centesimi, slug, impostazione, scriviImpostazione } from './base.mjs';
import { paginaDinamica, pagineInMappa } from '../pagine.mjs';
import { VETRINA, VETRINA_MASSIMO, TOLTI, vetrinaInVigore } from './applica-catalogo.mjs';

const ARCHIVIO = contesto.sito?.foto?.collezione || { cartella: '/foto/collezione/', indice: {}, versioni: {} };
const SEMINATI = 'catalogo.seminati';
// le foto caricate: proporzione della collezione (2:3), pesi e quante
export const FORMA = 2 / 3;
const PESO_FILE = 3 * 1024 * 1024;            // byte: un file (una larghezza in un formato)
const PESO_FOTO = 10 * 1024 * 1024;           // byte: tutta la richiesta di una foto
const FOTO_PER_PRODOTTO = 12;
const TIPI = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' };
// nomi che negli indirizzi del backoffice vogliono dire altro
const RISERVATI = new Set(['ordine', 'categorie', 'nuovo', 'foto', 'vetrina']);

const leggi = (x) => { try { return JSON.parse(x); } catch { return null; } };
const vero = (v) => v === true || v === 1 || v === '1' || v === 'true';
const euroFrase = (c) => (c === null || c === undefined ? '—' : `${new Intl.NumberFormat('it-IT', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(c / 100)} €`);
const virgolette = (s) => `«${s}»`;

// ------------------------------------------------------------------ dati

const normaCategoria = (c) => ({ id: c.id, nome: c.nome, titolo: c.titolo || '', descrizione: c.descrizione || '', meta: c.meta || '', visibile: vero(c.visibile), ordine: Number(c.ordine) || 0 });
const normaProdotto = (p) => ({
  id: p.id, titolo: p.titolo, descrizione: p.descrizione || '', categoria: p.categoria, visibile: vero(p.visibile), ordine: Number(p.ordine) || 0,
  prezzo: p.prezzo === null || p.prezzo === undefined ? null : Number(p.prezzo),
  taglie: Array.isArray(p.taglie) ? p.taglie : leggi(p.taglie) || [], colori: Array.isArray(p.colori) ? p.colori : leggi(p.colori) || [],
  foto: Array.isArray(p.foto) ? p.foto : leggi(p.foto) || [], grande: vero(p.grande), creato: p.creato, aggiornato: p.aggiornato,
});

async function carica(env) {
  const [cat, prod, foto] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM categorie ORDER BY ordine, nome'),
    env.DB.prepare('SELECT * FROM prodotti ORDER BY ordine, creato'),
    env.DB.prepare('SELECT * FROM foto'),
  ]);
  return {
    categorie: cat.results.map(normaCategoria),
    prodotti: prod.results.map(normaProdotto),
    foto: new Map(foto.results.map((f) => [f.id, { ...f, formati: leggi(f.formati) || [] }])),
  };
}

/**
 * Il catalogo del build entra nel database: la prima volta tutto, poi solo ciò che il build ha aggiunto (una categoria o
 * un look nuovi in collezione.json). Ciò che il backoffice ha tolto non torna: i nomi già entrati restano segnati.
 */
async function semina(env) {
  const fatti = await impostazione(env, SEMINATI, null);
  const base = catalogoDiPartenza(contesto.testi?.collezione || {});
  const vecchieC = new Set(fatti?.categorie || []), vecchiP = new Set(fatti?.prodotti || []);
  const nuoveC = base.categorie.filter((c) => !vecchieC.has(c.id));
  const nuoviP = base.prodotti.filter((p) => !vecchiP.has(p.id));
  if (fatti && !nuoveC.length && !nuoviP.length) return;
  // (quelli che arrivano dopo la prima volta vanno in fondo)
  const coda = fatti ? await env.DB.prepare('SELECT (SELECT COALESCE(MAX(ordine), -1) FROM categorie) AS c, (SELECT COALESCE(MAX(ordine), -1) FROM prodotti) AS p').first() : { c: -1, p: -1 };
  const passi = [
    ...nuoveC.map((c, i) => env.DB.prepare('INSERT OR IGNORE INTO categorie (id, nome, titolo, descrizione, meta, visibile, ordine) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)')
      .bind(c.id, c.nome, c.titolo, c.descrizione, c.meta, fatti ? coda.c + 1 + i : c.ordine)),
    ...nuoviP.map((p, i) => env.DB.prepare('INSERT OR IGNORE INTO prodotti (id, titolo, descrizione, categoria, visibile, ordine, prezzo, taglie, colori, foto, grande) VALUES (?1, ?2, \'\', ?3, 1, ?4, NULL, \'[]\', \'[]\', ?5, ?6)')
      .bind(p.id, p.titolo, p.categoria, fatti ? coda.p + 1 + i : p.ordine, JSON.stringify(p.foto), p.grande ? 1 : 0)),
  ];
  if (passi.length) await env.DB.batch(passi);
  await scriviImpostazione(env, SEMINATI, { categorie: [...vecchieC, ...nuoveC.map((c) => c.id)], prodotti: [...vecchiP, ...nuoviP.map((p) => p.id)] }, 'build');
}

/** L'indice delle foto, con quelle caricate. */
function archivioCon(foto) {
  const indice = { ...ARCHIVIO.indice };
  for (const [id, f] of foto) indice[id] = indiceFoto(f);
  return { ...ARCHIVIO, indice };
}

/** Che cosa il sito mostra: i prodotti e le categorie che hanno una pagina (`ordine`: i prodotti, in ordine). */
function sulSito(dati) {
  const col = collezioneDalCatalogo(contesto.testi?.collezione || {}, { categorie: dati.categorie, prodotti: dati.prodotti }, archivioCon(dati.foto));
  return { prodotti: new Set(col.prodotti.map((p) => p.id)), categorie: new Set(col.lookbook.tipi.map((t) => t.id)), ordine: col.prodotti.map((p) => p.id) };
}

/** L'indirizzo di una foto (statica o caricata) alla larghezza più vicina a `voglio`, o ''. */
function indirizzoFoto(nome, foto, voglio = 400) {
  const g = FOTO_CARICATA.test(nome) ? (foto.has(nome) ? indiceFoto(foto.get(nome)) : null) : ARCHIVIO.indice[nome];
  if (!g) return '';
  const larghe = g.vWebp?.length ? g.vWebp : g.v;
  if (!larghe?.length) return '';
  const w = larghe.find((x) => x >= voglio) || larghe[larghe.length - 1];
  const tipo = g.vWebp?.length ? g.formato || 'webp' : 'avif';
  const v = ARCHIVIO.versioni?.[nome] ? `?v=${ARCHIVIO.versioni[nome]}` : '';
  return `${ARCHIVIO.cartella}${nome}-v-${w}.${tipo}${v}`;
}
const fotoEsiste = (nome, foto) => (FOTO_CARICATA.test(nome) ? foto.has(nome) : Boolean(ARCHIVIO.indice[nome]));

/**
 * Perché un prodotto non è sul sito, in poche parole ('' se c'è). Prima la foto: un prodotto nuovo nasce spento, e
 * finché non ha foto è quella che manca; «Nascosto» vuol dire che con la foto è pronto e basta accenderlo.
 */
function perche(p, dati, sito) {
  if (sito.prodotti.has(p.id)) return '';
  if (!p.foto.some((f) => fotoEsiste(f, dati.foto))) return 'Senza foto';
  if (!p.visibile) return 'Nascosto';
  const c = dati.categorie.find((x) => x.id === p.categoria);
  if (!c) return 'Senza categoria';
  if (!c.visibile) return 'Categoria nascosta';
  return 'Non è sul sito';
}

// ------------------------------------------------------------------ controlli dei campi

/** Un elenco scritto con le virgole («S, M, L») o già elenco: voci pulite, senza doppioni, al più 30. */
function elencoDa(v) {
  const voci = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]/) : [];
  const visti = new Set(), fuori = [];
  for (const x of voci) {
    const t = testo(x, 40);
    if (t && !visti.has(t.toLowerCase())) { visti.add(t.toLowerCase()); fuori.push(t); }
  }
  return fuori.slice(0, 30);
}

/** Un nome nuovo per l'indirizzo: dal titolo, diverso da quelli che ci sono. */
async function nomeNuovo(env, tabella, da) {
  let base = slug(da, 50) || (tabella === 'prodotti' ? 'prodotto' : 'categoria');
  if (!ID.test(base)) base = tabella === 'prodotti' ? 'prodotto' : 'categoria';
  if (RISERVATI.has(base) || FOTO_CARICATA.test(base)) base += '-1';
  // (gli id che cominciano con «base-»: fra «base-» e «base.», il carattere dopo il trattino. Non con LIKE: con un
  // titolo lungo il modello passa i 50 byte che D1 accetta, «LIKE or GLOB pattern too complex»; revisione del 2026-12-09)
  const { results } = await env.DB.prepare(`SELECT id FROM ${tabella} WHERE id = ?1 OR (id >= ?2 AND id < ?3)`).bind(base, `${base}-`, `${base}.`).all();
  const presi = new Set(results.map((r) => r.id));
  if (!presi.has(base)) return base;
  for (let i = 2; ; i++) if (!presi.has(`${base}-${i}`)) return `${base}-${i}`;
}

/**
 * I campi di un prodotto da salvare, controllati: { valori } o { errore } (una risposta). Solo quelli che ci sono nel
 * corpo (`tutti`: il titolo e la categoria servono).
 */
function campiProdotto(corpo, categorie, tutti = false) {
  const v = {};
  if (tutti || 'titolo' in corpo) {
    v.titolo = testo(corpo.titolo, 120);
    if (!v.titolo) return { errore: errore('Scrivi il titolo.', 422, 'titolo') };
  }
  if (tutti || 'categoria' in corpo) {
    v.categoria = testo(corpo.categoria, 60);
    if (!categorie.some((c) => c.id === v.categoria)) return { errore: errore('Scegli una categoria.', 422, 'categoria') };
  }
  if ('descrizione' in corpo) v.descrizione = testo(corpo.descrizione, 2000, { righe: true });
  if ('prezzo' in corpo) {
    const vuoto = corpo.prezzo === null || corpo.prezzo === undefined || String(corpo.prezzo).trim() === '';
    v.prezzo = vuoto ? null : centesimi(corpo.prezzo, { max: 5_000_000 });
    if (!vuoto && (v.prezzo === null || v.prezzo <= 0)) {
      return { errore: errore(v.prezzo === 0 ? 'Zero euro non va: lascialo vuoto per non mostrarlo.' : 'Scrivi un prezzo in euro, per esempio 85 o 85,50 (al massimo 50.000).', 422, 'prezzo') };
    }
  }
  if ('taglie' in corpo) v.taglie = elencoDa(corpo.taglie);
  if ('colori' in corpo) v.colori = elencoDa(corpo.colori);
  if ('visibile' in corpo) v.visibile = vero(corpo.visibile);
  if ('grande' in corpo) v.grande = vero(corpo.grande);
  return { valori: v };
}

function campiCategoria(corpo, tutti = false) {
  const v = {};
  if (tutti || 'nome' in corpo) {
    v.nome = testo(corpo.nome, 40);
    if (!v.nome) return { errore: errore('Scrivi il nome.', 422, 'nome') };
  }
  if ('titolo' in corpo) v.titolo = testo(corpo.titolo, 80);
  if ('descrizione' in corpo) v.descrizione = testo(corpo.descrizione, 1500, { righe: true });
  if ('meta' in corpo) {
    v.meta = testo(corpo.meta, 400);
    if (v.meta && v.meta.length < 70) return { errore: errore('Almeno 70 caratteri, o lasciala vuota.', 422, 'meta') };
    if (v.meta.length > 160) return { errore: errore('Al massimo 160 caratteri.', 422, 'meta') };
  }
  if ('visibile' in corpo) v.visibile = vero(corpo.visibile);
  return { valori: v };
}

/**
 * Le parole di una modifica per il registro: «prezzo — → 85 €; nascosto». `nascosto`: la parola quando esce dal sito
 * («nascosta» per una categoria).
 */
function cambiamenti(prima, dopo, nomi, nascosto = 'nascosto') {
  const frasi = [];
  for (const [k, v] of Object.entries(dopo)) {
    const p = prima[k];
    if (JSON.stringify(p) === JSON.stringify(v)) continue;
    if (k === 'visibile') frasi.push(v ? 'di nuovo sul sito' : nascosto);
    else if (k === 'grande') frasi.push(v ? 'foto grande nel lookbook' : 'foto normale nel lookbook');
    else if (k === 'prezzo') frasi.push(`prezzo ${euroFrase(p)} → ${euroFrase(v)}`);
    else if (k === 'categoria') frasi.push(`categoria ${nomi(p)} → ${nomi(v)}`);
    else if (Array.isArray(v)) frasi.push(`${k} ${p?.length ? p.join(', ') : '—'} → ${v.length ? v.join(', ') : '—'}`);
    else if (k === 'descrizione' || k === 'meta') frasi.push(k === 'meta' ? 'descrizione per Google cambiata' : 'testo cambiato');
    else frasi.push(`${k} ${virgolette(p || '—')} → ${virgolette(v || '—')}`);
  }
  return frasi;
}
const soloCambiati = (prima, dopo) => {
  const a = {}, b = {};
  for (const [k, v] of Object.entries(dopo)) if (JSON.stringify(prima[k]) !== JSON.stringify(v)) { a[k] = prima[k]; b[k] = v; }
  return [a, b];
};

// ------------------------------------------------------------------ foto: controllo dei file
// (in comune con le foto delle sezioni: worker/gestione/immagini.mjs)
import { formatoVero, misureVere } from './immagini.mjs';

/** Un nome per una foto caricata: foto- e dieci lettere o cifre a caso. */
function nomeFoto() {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(10));
  return `foto-${[...b].map((x) => a[x % a.length]).join('')}`;
}

/** Via le foto caricate che nessun prodotto usa più: dall'archivio e dalla tabella. */
async function pulisciFoto(env, nomi) {
  const caricate = [...new Set(nomi)].filter((n) => FOTO_CARICATA.test(n));
  if (!caricate.length) return;
  const { results } = await env.DB.prepare('SELECT foto FROM prodotti').all();
  const usate = new Set(results.flatMap((r) => leggi(r.foto) || []));
  for (const n of caricate.filter((x) => !usate.has(x))) {
    const f = await env.DB.prepare('SELECT formati FROM foto WHERE id = ?').bind(n).first();
    if (env.FOTO && f) await Promise.all((leggi(f.formati) || []).map((x) => env.FOTO.delete(`foto/${n}/${x.larghezza}.${x.formato}`).catch(() => {})));
    await env.DB.prepare('DELETE FROM foto WHERE id = ?').bind(n).run();
  }
}

// ------------------------------------------------------------------ le API

export async function api(r) {
  const { env, metodo, parti } = r;
  await semina(env);
  const [cosa, id, sotto, nome] = parti;
  if (!cosa && metodo === 'GET') return tutto(r);
  if (cosa === 'foto' && !id && metodo === 'GET') return fotoLibere(r);
  if (cosa === 'vetrina' && !id) {
    if (metodo === 'GET') return vetrina(r);
    if (metodo === 'PUT') return salvaVetrina(r);
  }
  if (cosa === 'prodotti') {
    if (!id && metodo === 'POST') return nuovoProdotto(r);
    if (id === 'ordine' && !sotto && metodo === 'POST') return ordina(r, 'prodotti');
    if (id && !sotto) {
      if (metodo === 'GET') return unProdotto(r, id);
      if (metodo === 'PATCH') return cambiaProdotto(r, id);
      if (metodo === 'DELETE') return togliProdotto(r, id);
    }
    if (id && sotto === 'foto') {
      if (!nome && metodo === 'POST') return caricaFoto(r, id);
      if (nome === 'ordine' && metodo === 'POST') return ordinaFoto(r, id);
      if (nome === 'sito' && metodo === 'POST') return fotoDelSito(r, id);
      if (nome && nome !== 'ordine' && nome !== 'sito' && metodo === 'DELETE') return togliFoto(r, id, nome);
    }
  }
  if (cosa === 'categorie') {
    if (!id && metodo === 'POST') return nuovaCategoria(r);
    if (id === 'ordine' && !sotto && metodo === 'POST') return ordina(r, 'categorie');
    if (id && !sotto && metodo === 'PATCH') return cambiaCategoria(r, id);
    if (id && !sotto && metodo === 'DELETE') return togliCategoria(r, id);
  }
  return errore('Non trovato.', 404);
}

/**
 * Il riquadro della pagina iniziale che porta a una categoria (1, 2 o 3, come in Pagine del sito → Pagina iniziale → La
 * collezione), o 0. Togliendo o nascondendo la categoria il backoffice lo dice: il riquadro resta, e porta a tutta la
 * collezione (revisione del 2026-12-09). Con la sezione nascosta non si vede, e non serve dirlo.
 */
function riquadriDelleCategorie(nascoste) {
  if (Array.isArray(nascoste) && nascoste.includes('home:collezione')) return new Map();
  const riquadri = contesto.testiHome?.categorie?.riquadri || [];
  return new Map(riquadri.map((x, i) => [/^\/collezione\/([a-z0-9-]+)\/$/.exec(x?.href || '')?.[1], i + 1]).filter(([id]) => id));
}

async function tutto({ env }) {
  const dati = await carica(env);
  const sito = sulSito(dati);
  const quanti = (c) => dati.prodotti.filter((p) => p.categoria === c).length;
  const riquadri = riquadriDelleCategorie(await impostazione(env, 'sezioni.nascoste', []));
  return json({
    ok: true,
    fotoAttive: Boolean(env.FOTO),
    categorie: dati.categorie.map((c) => ({ ...c, prodotti: quanti(c.id), sulSito: sito.categorie.has(c.id), indirizzo: `/collezione/${c.id}/`, riquadro: riquadri.get(c.id) || 0 })),
    prodotti: dati.prodotti.map((p) => ({
      id: p.id, titolo: p.titolo, categoria: p.categoria, visibile: p.visibile, ordine: p.ordine, prezzo: p.prezzo, grande: p.grande,
      foto: p.foto.length, miniatura: p.foto.map((f) => indirizzoFoto(f, dati.foto, 200)).find(Boolean) || '',
      sulSito: sito.prodotti.has(p.id), perche: perche(p, dati, sito), indirizzo: indirizzoProdotto(p),
    })),
  });
}

async function unProdotto({ env }, id) {
  const dati = await carica(env);
  const p = dati.prodotti.find((x) => x.id === id);
  if (!p) return nonTrovato();
  const sito = sulSito(dati);
  return json({
    ok: true,
    fotoAttive: Boolean(env.FOTO),
    prodotto: p,
    foto: p.foto.map((f) => ({ nome: f, url: indirizzoFoto(f, dati.foto, 400), caricata: FOTO_CARICATA.test(f) })),
    categorie: dati.categorie.map((c) => ({ id: c.id, nome: c.nome, visibile: c.visibile })),
    sulSito: sito.prodotti.has(p.id), perche: perche(p, dati, sito), indirizzo: indirizzoProdotto(p),
    massimoFoto: FOTO_PER_PRODOTTO,
  });
}

async function nuovoProdotto(r) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  if (!corpo) return errore('Richiesta non valida.', 400);
  const { categorie } = await carica(env);
  const { valori: v, errore: no } = campiProdotto(corpo, categorie, true);
  if (no) return no;
  const id = await nomeNuovo(env, 'prodotti', v.titolo);
  const coda = await env.DB.prepare('SELECT COALESCE(MAX(ordine), -1) AS n FROM prodotti WHERE categoria = ?').bind(v.categoria).first();
  // (nasce spento: va sul sito quando lo si accende, dopo aver messo le foto)
  const p = { titolo: v.titolo, categoria: v.categoria, descrizione: v.descrizione || '', prezzo: v.prezzo ?? null, taglie: v.taglie || [], colori: v.colori || [], visibile: v.visibile ?? false, grande: v.grande ?? false };
  await env.DB.prepare('INSERT INTO prodotti (id, titolo, descrizione, categoria, visibile, ordine, prezzo, taglie, colori, foto, grande) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, \'[]\', ?10)')
    .bind(id, p.titolo, p.descrizione, p.categoria, p.visibile ? 1 : 0, (coda?.n ?? -1) + 1, p.prezzo, JSON.stringify(p.taglie), JSON.stringify(p.colori), p.grande ? 1 : 0).run();
  const nomeC = categorie.find((c) => c.id === p.categoria)?.nome || p.categoria;
  await r.registra({ cosa: 'prodotto', rif: id, frase: `Nuovo prodotto: ${virgolette(p.titolo)} (${nomeC})`, dopo: { id, ...p } });
  await r.tocca();
  return json({ ok: true, id }, 201);
}

async function cambiaProdotto(r, id) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  if (!corpo) return errore('Richiesta non valida.', 400);
  const dati = await carica(env);
  const p = dati.prodotti.find((x) => x.id === id);
  if (!p) return nonTrovato();
  const { valori: v, errore: no } = campiProdotto(corpo, dati.categorie);
  if (no) return no;
  const [prima, dopo] = soloCambiati(p, v);
  if (!Object.keys(dopo).length) return json({ ok: true, id, cambiato: false });
  const n = { ...p, ...dopo };
  // (cambiando categoria va in fondo alla nuova)
  if ('categoria' in dopo) {
    const coda = await env.DB.prepare('SELECT COALESCE(MAX(ordine), -1) AS n FROM prodotti WHERE categoria = ?').bind(n.categoria).first();
    n.ordine = (coda?.n ?? -1) + 1;
  }
  await env.DB.prepare("UPDATE prodotti SET titolo = ?2, descrizione = ?3, categoria = ?4, visibile = ?5, ordine = ?6, prezzo = ?7, taglie = ?8, colori = ?9, grande = ?10, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1")
    .bind(id, n.titolo, n.descrizione, n.categoria, n.visibile ? 1 : 0, n.ordine, n.prezzo, JSON.stringify(n.taglie), JSON.stringify(n.colori), n.grande ? 1 : 0).run();
  const nomeC = (c) => dati.categorie.find((x) => x.id === c)?.nome || c || '—';
  await r.registra({ cosa: 'prodotto', rif: id, frase: `${virgolette(p.titolo)}: ${cambiamenti(prima, dopo, nomeC).join('; ')}`, prima, dopo });
  await r.tocca();
  return json({ ok: true, id, cambiato: true, indirizzo: indirizzoProdotto(n) });
}

async function togliProdotto(r, id) {
  const { env } = r;
  const p = await env.DB.prepare('SELECT * FROM prodotti WHERE id = ?').bind(id).first();
  if (!p) return nonTrovato();
  const prodotto = normaProdotto(p);
  await env.DB.prepare('DELETE FROM prodotti WHERE id = ?').bind(id).run();
  await pulisciFoto(env, prodotto.foto);
  await togliDallaVetrina(r, [id]);
  await segnaTolti(env, { prodotti: [[id, prodotto.categoria]] });
  await r.registra({ cosa: 'prodotto', rif: id, frase: `Prodotto tolto: ${virgolette(prodotto.titolo)}`, prima: prodotto });
  await r.tocca();
  return json({ ok: true });
}

/**
 * Le categorie e i prodotti tolti, segnati per le loro pagine di prima: rimandano alla collezione (o alla categoria del
 * prodotto) invece di «non trovata» (revisione del 2026-12-09: sono indirizzi che Google e i clienti hanno già).
 * `categorie`: [id]; `prodotti`: [[id, categoria]]. Vedi applica-catalogo.mjs, vai.
 */
async function segnaTolti(env, { categorie = [], prodotti = [] }) {
  const t = await impostazione(env, TOLTI, null);
  const c = new Set(Array.isArray(t?.categorie) ? t.categorie : []);
  const p = t?.prodotti && typeof t.prodotti === 'object' ? { ...t.prodotti } : {};
  for (const id of categorie) c.add(id);
  for (const [id, cat] of prodotti) p[id] = cat;
  await scriviImpostazione(env, TOLTI, { categorie: [...c], prodotti: p }, 'sito');
}

/** L'ordine di prodotti o categorie: { ids } nell'ordine voluto (di solito quelli di una categoria). */
async function ordina(r, tabella) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  const ids = Array.isArray(corpo?.ids) ? corpo.ids.map((x) => testo(x, 80)) : null;
  if (!ids?.length || ids.length > 500 || new Set(ids).size !== ids.length) return errore('Richiesta non valida.', 400);
  const { results } = await env.DB.prepare(`SELECT id, ordine${tabella === 'prodotti' ? ', categoria, titolo' : ', nome'} FROM ${tabella}`).all();
  const per = new Map(results.map((x) => [x.id, x]));
  if (ids.some((x) => !per.has(x))) return errore('La lista è cambiata nel frattempo: ricarica la pagina.', 409);
  // le posizioni che queste voci avevano, rimesse nell'ordine nuovo: le altre voci non si spostano
  const posti = ids.map((x) => Number(per.get(x).ordine) || 0).sort((a, b) => a - b);
  for (let i = 1; i < posti.length; i++) if (posti[i] <= posti[i - 1]) posti[i] = posti[i - 1] + 1;
  const prima = [...ids].sort((a, b) => (per.get(a).ordine - per.get(b).ordine) || 0);
  await env.DB.batch(ids.map((x, i) => env.DB.prepare(`UPDATE ${tabella} SET ordine = ?2 WHERE id = ?1`).bind(x, posti[i])));
  if (tabella === 'prodotti') {
    const cat = new Set(ids.map((x) => per.get(x).categoria));
    const nomi = cat.size === 1 ? (await env.DB.prepare('SELECT nome FROM categorie WHERE id = ?').bind([...cat][0]).first())?.nome : '';
    await r.registra({ cosa: 'prodotto', rif: '', frase: `Ordine dei prodotti cambiato${nomi ? ` (${nomi})` : ''}`, prima: prima.map((x) => per.get(x).titolo), dopo: ids.map((x) => per.get(x).titolo) });
  } else {
    await r.registra({ cosa: 'categoria', rif: '', frase: 'Ordine delle categorie cambiato', prima: prima.map((x) => per.get(x).nome), dopo: ids.map((x) => per.get(x).nome) });
  }
  await r.tocca();
  return json({ ok: true });
}

// ------------------------------------------------------------------ foto

async function caricaFoto(r, id) {
  const { env, request } = r;
  if (!env.FOTO) return errore('Qui il caricamento delle foto non c\'è.', 503);
  const p = await env.DB.prepare('SELECT id, titolo, foto FROM prodotti WHERE id = ?').bind(id).first();
  if (!p) return nonTrovato();
  const attuali = leggi(p.foto) || [];
  if (attuali.length >= FOTO_PER_PRODOTTO) return errore(`Al massimo ${FOTO_PER_PRODOTTO} foto per prodotto: togline una.`, 422);
  if (Number(request.headers.get('Content-Length') || 0) > PESO_FOTO) return errore('La foto è troppo pesante.', 413);
  if (!/^multipart\/form-data/i.test(request.headers.get('Content-Type') || '')) return errore('Richiesta non valida.', 400);
  let modulo;
  try { modulo = await request.formData(); } catch { return errore('La foto non è arrivata intera. Riprova.', 400); }
  const larghezza = Number(modulo.get('larghezza')), altezza = Number(modulo.get('altezza'));
  if (!Number.isInteger(larghezza) || !Number.isInteger(altezza) || larghezza < 300 || larghezza > 3000 || Math.abs(larghezza / altezza - FORMA) > 0.02) {
    return errore('La foto va ritagliata in verticale, come le altre della collezione.', 422);
  }
  const file = modulo.getAll('file').filter((f) => f && typeof f === 'object' && typeof f.arrayBuffer === 'function');
  if (!file.length || file.length > 9) return errore('Richiesta non valida.', 400);
  const formati = [];
  const pezzi = [];
  let totale = 0;
  for (const f of file) {
    const m = /^(\d{3,4})\.(avif|webp|jpg)$/.exec(f.name || '');
    if (!m) return errore('Questa non è una foto.', 422);
    const w = Number(m[1]), formato = m[2];
    if (w < 200 || w > larghezza || formati.some((x) => x.larghezza === w && x.formato === formato)) return errore('Richiesta non valida.', 400);
    if (f.size > PESO_FILE) return errore('La foto è troppo pesante.', 413);
    totale += f.size;
    if (totale > PESO_FOTO) return errore('La foto è troppo pesante.', 413);
    const b = new Uint8Array(await f.arrayBuffer());
    if (formatoVero(b) !== formato) return errore('Questa non è una foto (solo JPEG, WebP o AVIF).', 422);
    const misure = misureVere(b, formato);
    if (!misure || misure[0] !== w || Math.abs(misure[1] - Math.round((w * altezza) / larghezza)) > 2) return errore('Questa foto non si legge. Prova con un\'altra.', 422);
    formati.push({ larghezza: w, formato });
    pezzi.push({ w, formato, b });
  }
  // ci vuole il formato che va in tutti i browser (WebP o JPEG), alla larghezza più grande
  if (!formati.some((x) => x.formato !== 'avif' && x.larghezza === larghezza)) return errore('Richiesta non valida.', 400);
  const nome = nomeFoto();
  await Promise.all(pezzi.map((x) => env.FOTO.put(`foto/${nome}/${x.w}.${x.formato}`, x.b, { metadata: { tipo: TIPI[x.formato] } })));
  await env.DB.prepare('INSERT INTO foto (id, larghezza, altezza, formati, da) VALUES (?1, ?2, ?3, ?4, ?5)').bind(nome, larghezza, altezza, JSON.stringify(formati), r.gestore?.email || '').run();
  // (si rilegge: se intanto un'altra foto è entrata, si aggiunge a quella lista)
  const ora = leggi((await env.DB.prepare('SELECT foto FROM prodotti WHERE id = ?').bind(id).first())?.foto) || attuali;
  const dopo = [...ora, nome];
  await env.DB.prepare("UPDATE prodotti SET foto = ?2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1").bind(id, JSON.stringify(dopo)).run();
  await r.registra({ cosa: 'prodotto', rif: id, frase: `${virgolette(p.titolo)}: foto aggiunta`, prima: { foto: ora }, dopo: { foto: dopo } });
  await r.tocca();
  return json({ ok: true, nome, foto: dopo }, 201);
}

async function ordinaFoto(r, id) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  const p = await env.DB.prepare('SELECT titolo, foto FROM prodotti WHERE id = ?').bind(id).first();
  if (!p) return nonTrovato();
  const prima = leggi(p.foto) || [];
  const dopo = Array.isArray(corpo?.foto) ? corpo.foto.map((x) => String(x)) : null;
  if (!dopo || dopo.length !== prima.length || [...dopo].sort().join('|') !== [...prima].sort().join('|')) return errore('Le foto sono cambiate nel frattempo: ricarica la pagina.', 409);
  if (dopo.join('|') === prima.join('|')) return json({ ok: true, foto: dopo });
  await env.DB.prepare("UPDATE prodotti SET foto = ?2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1").bind(id, JSON.stringify(dopo)).run();
  await r.registra({ cosa: 'prodotto', rif: id, frase: `${virgolette(p.titolo)}: ordine delle foto cambiato${dopo[0] !== prima[0] ? ' (nuova foto del lookbook)' : ''}`, prima: { foto: prima }, dopo: { foto: dopo } });
  await r.tocca();
  return json({ ok: true, foto: dopo });
}

async function togliFoto(r, id, nome) {
  const { env } = r;
  const p = await env.DB.prepare('SELECT titolo, foto FROM prodotti WHERE id = ?').bind(id).first();
  if (!p) return nonTrovato();
  const prima = leggi(p.foto) || [];
  if (!prima.includes(nome)) return nonTrovato();
  const dopo = prima.filter((x) => x !== nome);
  await env.DB.prepare("UPDATE prodotti SET foto = ?2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1").bind(id, JSON.stringify(dopo)).run();
  await pulisciFoto(env, [nome]);
  await r.registra({ cosa: 'prodotto', rif: id, frase: `${virgolette(p.titolo)}: foto tolta${dopo.length ? '' : ' (era l\'ultima: il prodotto non è più sul sito)'}`, prima: { foto: prima }, dopo: { foto: dopo } });
  await r.tocca();
  return json({ ok: true, foto: dopo });
}

// ------------------------------------------------------------------ categorie

async function nuovaCategoria(r) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  if (!corpo) return errore('Richiesta non valida.', 400);
  const { valori: v, errore: no } = campiCategoria(corpo, true);
  if (no) return no;
  const id = await nomeNuovo(env, 'categorie', v.nome);
  const coda = await env.DB.prepare('SELECT COALESCE(MAX(ordine), -1) AS n FROM categorie').first();
  const c = { nome: v.nome, titolo: v.titolo || v.nome, descrizione: v.descrizione || '', meta: v.meta || '', visibile: v.visibile ?? true };
  await env.DB.prepare('INSERT INTO categorie (id, nome, titolo, descrizione, meta, visibile, ordine) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(id, c.nome, c.titolo, c.descrizione, c.meta, c.visibile ? 1 : 0, (coda?.n ?? -1) + 1).run();
  await r.registra({ cosa: 'categoria', rif: id, frase: `Nuova categoria: ${virgolette(c.nome)}`, dopo: { id, ...c } });
  await r.tocca();
  return json({ ok: true, id }, 201);
}

async function cambiaCategoria(r, id) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  if (!corpo) return errore('Richiesta non valida.', 400);
  const riga = await env.DB.prepare('SELECT * FROM categorie WHERE id = ?').bind(id).first();
  if (!riga) return nonTrovato();
  const c = normaCategoria(riga);
  const { valori: v, errore: no } = campiCategoria(corpo);
  if (no) return no;
  if ('titolo' in v && !v.titolo) v.titolo = v.nome || c.nome;
  const [prima, dopo] = soloCambiati(c, v);
  if (!Object.keys(dopo).length) return json({ ok: true, id, cambiato: false });
  const n = { ...c, ...dopo };
  await env.DB.prepare("UPDATE categorie SET nome = ?2, titolo = ?3, descrizione = ?4, meta = ?5, visibile = ?6, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1")
    .bind(id, n.nome, n.titolo, n.descrizione, n.meta, n.visibile ? 1 : 0).run();
  await r.registra({ cosa: 'categoria', rif: id, frase: `Categoria ${virgolette(c.nome)}: ${cambiamenti(prima, dopo, (x) => x, 'nascosta').join('; ')}`, prima, dopo });
  await r.tocca();
  return json({ ok: true, id, cambiato: true });
}

/**
 * Toglie una categoria. Con prodotti dentro, due strade (proprietario, 2026-12-09: «Tutto… può essere… cancellato»):
 * { sposta: <categoria> } li sposta in fondo a un'altra categoria; { conProdotti: true } toglie anche loro, con le foto
 * caricate per loro (come togliProdotto). Si può togliere anche l'ultima categoria.
 */
async function togliCategoria(r, id) {
  const { env } = r;
  const corpo = (await corpoJson(r.request)) || {};
  const riga = await env.DB.prepare('SELECT * FROM categorie WHERE id = ?').bind(id).first();
  if (!riga) return nonTrovato();
  const { results: dentro } = await env.DB.prepare('SELECT id, titolo, foto FROM prodotti WHERE categoria = ? ORDER BY ordine').bind(id).all();
  let frase = `Categoria tolta: ${virgolette(riga.nome)}`;
  let dopo = null, tolti = 0;
  if (dentro.length && vero(corpo.conProdotti)) {
    // (la categoria e i suoi prodotti in una scrittura sola; poi le foto caricate che nessuno usa più)
    await env.DB.batch([
      env.DB.prepare('DELETE FROM prodotti WHERE categoria = ?').bind(id),
      env.DB.prepare('DELETE FROM categorie WHERE id = ?').bind(id),
    ]);
    await pulisciFoto(env, dentro.flatMap((p) => leggi(p.foto) || []));
    await togliDallaVetrina(r, dentro.map((p) => p.id));
    await segnaTolti(env, { prodotti: dentro.map((p) => [p.id, id]) });
    // (nel registro: tolta lei e tolti loro, i loro titoli sono nel «prima»)
    frase += ` con ${dentro.length === 1 ? 'il suo prodotto' : `i suoi ${dentro.length} prodotti`}`;
    tolti = dentro.length;
  } else {
    if (dentro.length) {
      const sposta = testo(corpo.sposta, 60);
      if (!sposta) return errore(`Dentro ci sono ${dentro.length === 1 ? 'un prodotto' : `${dentro.length} prodotti`}: scegli dove spostarli, o toglili insieme alla categoria.`, 409, 'sposta');
      const verso = sposta !== id ? await env.DB.prepare('SELECT nome FROM categorie WHERE id = ?').bind(sposta).first() : null;
      if (!verso) return errore('Scegli un\'altra categoria.', 422, 'sposta');
      const coda = await env.DB.prepare('SELECT COALESCE(MAX(ordine), -1) AS n FROM prodotti WHERE categoria = ?').bind(sposta).first();
      await env.DB.batch(dentro.map((p, i) => env.DB.prepare("UPDATE prodotti SET categoria = ?2, ordine = ?3, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1").bind(p.id, sposta, (coda?.n ?? -1) + 1 + i)));
      frase += ` (${dentro.length === 1 ? 'il suo prodotto è passato' : `i suoi ${dentro.length} prodotti sono passati`} in ${virgolette(verso.nome)})`;
      dopo = { prodottiIn: sposta };
    }
    await env.DB.prepare('DELETE FROM categorie WHERE id = ?').bind(id).run();
  }
  await segnaTolti(env, { categorie: [id] });
  await r.registra({ cosa: 'categoria', rif: id, frase, prima: { ...normaCategoria(riga), prodotti: dentro.map((p) => p.titolo) }, dopo });
  await r.tocca();
  return json({ ok: true, tolti });
}

// ------------------------------------------------------------------ foto di partenza

/** Le foto di partenza (quelle del sito, dal build) che nessun prodotto usa: si possono rimettere a un prodotto. */
async function libere(env) {
  const { results } = await env.DB.prepare('SELECT foto FROM prodotti').all();
  const usate = new Set(results.flatMap((x) => leggi(x.foto) || []));
  const look = contesto.testi?.collezione?.look || [];
  const descrizioni = new Map(look.map((k) => [k.file, k.alt || '']));
  // (nell'ordine del lookbook di partenza; le altre, se ce ne sono, in fondo)
  const posto = new Map(look.map((k, i) => [k.file, i]));
  return Object.keys(ARCHIVIO.indice).filter((n) => !FOTO_CARICATA.test(n) && !usate.has(n))
    .sort((a, b) => (posto.get(a) ?? 1e6) - (posto.get(b) ?? 1e6) || a.localeCompare(b))
    .map((n) => ({ nome: n, descrizione: descrizioni.get(n) || '' }));
}

async function fotoLibere({ env }) {
  const foto = await libere(env);
  return json({ ok: true, foto: foto.map((f) => ({ ...f, url: indirizzoFoto(f.nome, new Map(), 400) })) });
}

/** Rimette a un prodotto una foto di partenza che nessuno usa: { nome }. */
async function fotoDelSito(r, id) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  const nome = testo(corpo?.nome, 120);
  const p = await env.DB.prepare('SELECT id, titolo, foto FROM prodotti WHERE id = ?').bind(id).first();
  if (!p) return nonTrovato();
  const prima = leggi(p.foto) || [];
  if (prima.length >= FOTO_PER_PRODOTTO) return errore(`Al massimo ${FOTO_PER_PRODOTTO} foto per prodotto: togline una.`, 422);
  if (!nome || FOTO_CARICATA.test(nome) || !ARCHIVIO.indice[nome]) return errore('Questa foto non c\'è.', 422);
  if (!(await libere(env)).some((f) => f.nome === nome)) return errore('Questa foto intanto è andata a un altro prodotto: scegline un\'altra.', 409);
  const dopo = [...prima, nome];
  await env.DB.prepare("UPDATE prodotti SET foto = ?2, aggiornato = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?1").bind(id, JSON.stringify(dopo)).run();
  await r.registra({ cosa: 'prodotto', rif: id, frase: `${virgolette(p.titolo)}: foto aggiunta (dalle foto del sito)`, prima: { foto: prima }, dopo: { foto: dopo } });
  await r.tocca();
  return json({ ok: true, nome, foto: dopo }, 201);
}

// ------------------------------------------------------------------ pagina iniziale: i prodotti di «La collezione»

/**
 * I prodotti della pagina iniziale, come li mostra il sito (vetrinaInVigore, applica-catalogo.mjs): quelli scelti qui
 * finché almeno uno è sul sito, se no quelli dei dodici look di partenza (contenuti/it/home.json, vetrina.look), se no i
 * primi della collezione. I nascosti scelti restano nell'elenco (tornano quando li si riaccende) ma sul sito non si
 * vedono. → { ids, ripiego } (ripiego: nessuno dei prodotti scelti è sul sito).
 */
async function vetrinaOra(env, dati, sito = sulSito(dati)) {
  const scelta = await impostazione(env, VETRINA, null);
  return vetrinaInVigore({ scelta, prodotti: dati.prodotti, sulSito: sito.ordine, partenza: contesto.testiHome?.vetrina?.look, quanti: contesto.testiHome?.vetrina?.quanti || VETRINA_MASSIMO });
}
const idsVetrina = async (env, dati, sito) => (await vetrinaOra(env, dati, sito)).ids;

/**
 * I prodotti tolti escono anche dalla pagina iniziale scelta (un prodotto nuovo con lo stesso nome non ci rientra da sé).
 * Se non ne resta nessuno, la scelta si cancella: si torna ai look di partenza, sul sito e nel backoffice (revisione del
 * 2026-12-09: salvata vuota, il backoffice diceva «Nessun prodotto» e il sito mostrava quelli di partenza).
 */
async function togliDallaVetrina(r, ids) {
  const v = await impostazione(r.env, VETRINA, null);
  if (!Array.isArray(v?.prodotti)) return;
  const resto = v.prodotti.filter((x) => !ids.includes(x));
  if (resto.length === v.prodotti.length) return;
  if (resto.length) await scriviImpostazione(r.env, VETRINA, { prodotti: resto }, r.gestore?.email || '');
  else await r.env.DB.prepare('DELETE FROM impostazioni WHERE chiave = ?').bind(VETRINA).run();
}

async function vetrina({ env }) {
  const dati = await carica(env);
  const sito = sulSito(dati);
  const { ids, ripiego } = await vetrinaOra(env, dati, sito);
  const posto = new Map(dati.categorie.map((c) => [c.id, c.ordine]));
  const nomeC = new Map(dati.categorie.map((c) => [c.id, c.nome]));
  const per = new Map(dati.prodotti.map((p) => [p.id, p]));
  const voce = (p) => ({
    id: p.id, titolo: p.titolo, categoria: nomeC.get(p.categoria) || '',
    miniatura: p.foto.map((f) => indirizzoFoto(f, dati.foto, 200)).find(Boolean) || '',
    sulSito: sito.prodotti.has(p.id), perche: perche(p, dati, sito),
  });
  // (da aggiungere: i prodotti sul sito non ancora scelti, nell'ordine della collezione)
  const altri = dati.prodotti.filter((p) => sito.prodotti.has(p.id) && !ids.includes(p.id))
    .sort((a, b) => ((posto.get(a.categoria) ?? 0) - (posto.get(b.categoria) ?? 0)) || (a.ordine - b.ordine));
  return json({ ok: true, massimo: VETRINA_MASSIMO, scelti: ids.map((x) => voce(per.get(x))), altri: altri.map(voce), ripiego });
}

async function salvaVetrina(r) {
  const { env } = r;
  const corpo = await corpoJson(r.request);
  const ids = Array.isArray(corpo?.prodotti) ? corpo.prodotti.map((x) => testo(x, 80)) : null;
  if (!ids || ids.some((x) => !x) || new Set(ids).size !== ids.length) return errore('Richiesta non valida.', 400);
  if (!ids.length) return errore('Lascia almeno un prodotto. Per togliere tutta la sezione: Pagine del sito.', 422);
  if (ids.length > VETRINA_MASSIMO) return errore(`Al più ${VETRINA_MASSIMO} prodotti: prima togline uno.`, 422);
  const dati = await carica(env);
  const per = new Map(dati.prodotti.map((p) => [p.id, p]));
  if (ids.some((x) => !per.has(x))) return errore('La lista è cambiata nel frattempo: ricarica la pagina.', 409);
  const sito = sulSito(dati);
  const prima = await idsVetrina(env, dati, sito);
  if (ids.join('|') === prima.join('|')) return json({ ok: true, prodotti: ids, cambiato: false });
  // (si aggiunge solo un prodotto che è sul sito; uno nascosto che c'era già resta, e torna quando lo si riaccende;
  // `rimetti`: quello appena tolto con la «×», che «Annulla» rimette anche se è nascosto)
  const rimetti = testo(corpo?.rimetti, 80);
  if (ids.some((x) => !prima.includes(x) && !sito.prodotti.has(x) && x !== rimetti)) return errore('Questo prodotto non è sul sito: prima accendilo.', 422);
  await scriviImpostazione(env, VETRINA, { prodotti: ids }, r.gestore?.email || '');
  const titolo = (x) => per.get(x)?.titolo || x;
  const entrati = ids.filter((x) => !prima.includes(x)), usciti = prima.filter((x) => !ids.includes(x));
  const frasi = [...entrati.map((x) => `aggiunto ${virgolette(titolo(x))}`), ...usciti.map((x) => `tolto ${virgolette(titolo(x))}`)];
  // (al più tre cambi nella frase; l'elenco intero è nelle righe della voce)
  const detto = frasi.length > 3 ? `${frasi.slice(0, 3).join('; ')}; e altri ${frasi.length - 3} cambi` : frasi.join('; ');
  await r.registra({ cosa: 'prodotto', rif: 'vetrina', frase: `Pagina iniziale: ${detto || 'ordine cambiato'}`,
    prima: { vetrina: prima.map(titolo) }, dopo: { vetrina: ids.map(titolo) } });
  await r.tocca();
  return json({ ok: true, prodotti: ids, cambiato: true });
}

// ------------------------------------------------------------------ per il sito (worker/anteprima.js)

const INDIRIZZO_FOTO = /^\/foto\/collezione\/(foto-[a-z0-9]{10})-v-(\d{2,4})\.(avif|webp|jpg)$/;

/**
 * Una foto caricata dal backoffice, dall'archivio FOTO: la risposta con il suo tipo, o null se l'indirizzo non è di
 * una foto caricata (o la foto non c'è: allora risponde la pagina «non trovata» del sito).
 */
export async function fotoCaricata(request, env) {
  const m = INDIRIZZO_FOTO.exec(new URL(request.url).pathname);
  if (!m || !env.FOTO || !['GET', 'HEAD'].includes(request.method)) return null;
  // (cache breve: una foto tolta deve sparire presto anche dove Cloudflare l'aveva già servita; revisione del 2026-12-09)
  const corpo = await env.FOTO.get(`foto/${m[1]}/${m[2]}.${m[3]}`, { type: 'arrayBuffer', cacheTtl: 300 }).catch(() => null);
  if (!corpo) return null;
  return new Response(request.method === 'HEAD' ? null : corpo, { headers: { 'Content-Type': TIPI[m[3]], 'Content-Length': String(corpo.byteLength) } });
}

const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * La mappa del sito quando le pagine le fa il Worker (dopo un salvataggio del backoffice, worker/pagine.mjs): solo le
 * pagine che ci sono (un prodotto nascosto o tolto esce, uno nuovo entra), con le loro foto. Le date restano quelle
 * del build per le pagine che c'erano. Prima di ogni salvataggio, la mappa del build (`statica`) così com'è.
 */
export async function mappaDelSito(request, env, statica) {
  const url = new URL(request.url);
  const chiedi = (p) => paginaDinamica(new Request(new URL(p, url.origin)), env).catch(() => null);
  if (!(await chiedi('/'))) return statica;
  const percorsi = pagineInMappa();
  if (!percorsi) return statica;
  const scritta = await statica.text();
  const dominio = (scritta.match(/<loc>(https?:\/\/[^/<]+)/) || [])[1] || url.origin;
  const date = new Map([...scritta.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1].slice(dominio.length), m[2]]));
  const righe = [];
  for (const p of percorsi) {
    const pagina = await chiedi(p);
    if (!pagina || pagina.stato !== 200) continue;
    const foto = [...new Set([...pagina.html.matchAll(/<img\b[^>]*\bsrc="(\/(?:foto|camicia(?!\/tessuti\/))\/[^"]+)"/g)].map((m) => m[1]))];
    righe.push(`  <url>\n    <loc>${xml(dominio + p)}</loc>${date.has(p) ? `\n    <lastmod>${date.get(p)}</lastmod>` : ''}${foto.map((f) => `\n    <image:image><image:loc>${xml(dominio + f)}</image:loc></image:image>`).join('')}\n  </url>`);
  }
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${righe.join('\n')}
</urlset>
`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
