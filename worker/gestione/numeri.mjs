// Backoffice, «Vendite» (proprietario, 2026-12-08: «numeri delle vendite», fra le proposte del «tanto altro»).
//
//   GET /gestione/api/numeri?periodo=7|30|mese|anno&prove=0|1
//     → { periodo, adesso, prima, andamento, tessuti, colli, codici, richieste, altre }
//
// Incassato e ordini pagati nel periodo, confrontati con il periodo prima (lo stesso numero di giorni); media per
// ordine, camicie vendute, tessuti e colli più scelti, codici sconto usati, richieste arrivate per tipo. Gli ordini di
// prova si contano a parte, mai insieme a quelli veri: con prove=1 i numeri sono quelli delle sole prove, e `altre`
// dice quanti sono gli ordini dell'altro tipo nel periodo. I giorni sono quelli di Roma.
import { json, errore } from './base.mjs';
import { PROVA_SQL } from './ordini.mjs';
import { TIPI } from './richieste.mjs';
import { tessutoSito, nomiDelSito } from '../email.mjs';
import catalogo from '../../contenuti/it/tessuti.json';
import configuratore from '../../contenuti/it/configuratore.json';

const NOMI_TESSUTI = new Map(catalogo.tessuti.map((t) => [t.id, t.nome]));
/** Un nome cambiato dal backoffice, con quello di partenza fra parentesi (come nella scheda dell'ordine). */
const conNuovo = (partenza, nuovo) => (nuovo && nuovo !== partenza ? `${nuovo} (${partenza})` : partenza);
const COLLI = new Map((configuratore.scheda.camicia.campi.find((c) => c.nome === 'collo')?.opzioni || []).map((o) => [o.id, o.nome]));
export const PERIODI = { 7: 'Ultimi 7 giorni', 30: 'Ultimi 30 giorni', mese: 'Questo mese', anno: 'Quest\'anno' };
const GIORNO = 864e5;
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

// ---------------------------------------------------------------- l'ora di Roma

const PARTI = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
/** Anno, mese (1-12) e giorno di Roma di un istante. */
export function aRoma(ms) {
  const p = Object.fromEntries(PARTI.formatToParts(new Date(ms)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { a: p.year, m: p.month, g: p.day, ore: p.hour, min: p.minute, sec: p.second };
}
/** La mezzanotte di Roma di un giorno (anche fuori misura: il 32 dicembre è il 1° gennaio), in millisecondi. */
export function mezzanotte(a, m, g) {
  const utc = Date.UTC(a, m - 1, g);
  // lo scarto di Roma da UTC in quel momento (1 o 2 ore), visto due volte per i giorni del cambio d'ora
  const scarto = (ms) => { const r = aRoma(ms); return Date.UTC(r.a, r.m - 1, r.g, r.ore, r.min, r.sec) - ms; };
  const primo = utc - scarto(utc);
  return utc - scarto(primo);
}
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Il periodo e quello di prima, in millisecondi: { da, a, primaDa, primaA, secchi: [{ da, a, etichetta }] }. Il periodo
 * di prima dura quanto quello di adesso (per il mese e l'anno: dal primo giorno fino allo stesso punto).
 */
export function periodo(id, ora = Date.now()) {
  const r = aRoma(ora);
  let da, primaDa, primaA;
  if (id === 'mese' || id === 'anno') {
    da = id === 'mese' ? mezzanotte(r.a, r.m, 1) : mezzanotte(r.a, 1, 1);
    primaDa = id === 'mese' ? mezzanotte(r.a, r.m - 1, 1) : mezzanotte(r.a - 1, 1, 1);
    primaA = Math.min(primaDa + (ora - da), da);
  } else {
    const giorni = id === '30' ? 30 : 7;
    da = mezzanotte(r.a, r.m, r.g - (giorni - 1));
    primaDa = mezzanotte(r.a, r.m, r.g - (2 * giorni - 1));
    primaA = da;
  }
  // i secchi dell'andamento: un giorno ciascuno, o un mese per l'anno
  const secchi = [];
  if (id === 'anno') {
    for (let m = 1; m <= r.m; m++) secchi.push({ da: mezzanotte(r.a, m, 1), a: mezzanotte(r.a, m + 1, 1), etichetta: MESI[m - 1] });
  } else {
    for (let t = da; t < ora;) {
      const x = aRoma(t + 3600e3);
      const fine = mezzanotte(x.a, x.m, x.g + 1);
      secchi.push({ da: t, a: fine, etichetta: `${x.g} ${MESI[x.m - 1]}` });
      t = fine;
    }
  }
  return { da, a: ora, primaDa, primaA, secchi };
}

// ---------------------------------------------------------------- i numeri

/** I conti di un elenco di ordini pagati: incassato, ordini, camicie, media. */
function somma(righe) {
  const incassato = righe.reduce((t, x) => t + (Number(x.incasso) || 0), 0);
  const ordini = righe.length;
  return { incassato, ordini, camicie: righe.reduce((t, x) => t + (Number(x.quantita) || 0), 0), media: ordini ? Math.round(incassato / ordini) : 0 };
}

export async function api(r) {
  const { env, metodo, url } = r;
  if (metodo !== 'GET' || r.parti.length) return errore('Non trovato.', 404);
  const id = Object.hasOwn(PERIODI, url.searchParams.get('periodo') || '') ? url.searchParams.get('periodo') : '30';
  const prove = url.searchParams.get('prove') === '1';
  const ora = Date.now();
  const p = periodo(id, ora);
  const [da, a, primaDa] = [iso(p.da), iso(p.a + 1000), iso(p.primaDa)];
  const quando = 'COALESCE(pagato, creato)';
  const tipo = prove ? PROVA_SQL : `NOT ${PROVA_SQL}`;
  const nelPeriodo = `stato = 'pagato' AND ${quando} >= ?1 AND ${quando} < ?2 AND ${tipo}`;
  // (le camicie: gli ordini di oggi le hanno in `camicie`; quelli di prima del 2026-11-28 una sola, nei campi in cima)
  const camicie = (campo) => `SELECT id, SUM(n) AS n FROM (
      SELECT json_extract(c.value, '$.${campo}') AS id, COALESCE(json_extract(c.value, '$.quantita'), 1) AS n FROM ordini o, json_each(o.ordine, '$.camicie') c WHERE ${nelPeriodo}
      UNION ALL
      SELECT json_extract(ordine, '$.${campo}') AS id, COALESCE(json_extract(ordine, '$.quantita'), 1) AS n FROM ordini WHERE ${nelPeriodo} AND json_type(ordine, '$.camicie') IS NULL
    ) WHERE id IS NOT NULL GROUP BY id ORDER BY n DESC, id LIMIT 6`;
  const [ordini, altre, tessuti, colli, richieste] = await env.DB.batch([
    env.DB.prepare(`SELECT ${quando} AS quando, COALESCE(pagato_centesimi, totale_centesimi) AS incasso, quantita FROM ordini
      WHERE stato = 'pagato' AND ${quando} >= ?1 AND ${quando} < ?2 AND ${tipo}`).bind(primaDa, a),
    env.DB.prepare(`SELECT COUNT(*) AS ordini, COALESCE(SUM(COALESCE(pagato_centesimi, totale_centesimi)), 0) AS incassato FROM ordini
      WHERE stato = 'pagato' AND ${quando} >= ?1 AND ${quando} < ?2 AND ${prove ? `NOT ${PROVA_SQL}` : PROVA_SQL}`).bind(da, a),
    env.DB.prepare(camicie('tessuto')).bind(da, a),
    env.DB.prepare(camicie('collo')).bind(da, a),
    env.DB.prepare('SELECT tipo, COUNT(*) AS n FROM richieste WHERE creata >= ?1 AND creata < ?2 GROUP BY tipo').bind(da, a),
  ]);
  // i codici sconto (su un database di prima di db/codici.sql la colonna non c'è: nessun codice)
  let codici = [];
  try {
    const { results } = await env.DB.prepare(`SELECT codice, COUNT(*) AS n, COALESCE(SUM(json_extract(ordine, '$.conti.codice.importo')), 0) AS sconto,
      MAX(CASE WHEN json_extract(ordine, '$.conti.codice.spedizione') THEN 1 ELSE 0 END) AS spedizione
      FROM ordini WHERE ${nelPeriodo} AND codice != '' GROUP BY codice ORDER BY n DESC, codice LIMIT 10`).bind(da, a).all();
    codici = results.map((x) => ({ codice: x.codice, n: x.n, sconto: x.sconto || 0, spedizione: !!x.spedizione }));
  } catch (e) {
    if (!/no such column/i.test(String(e?.message || e))) throw e;
  }
  const tutte = ordini.results.map((x) => ({ ...x, ms: Date.parse(x.quando) }));
  // (i nomi sul sito cambiati dal backoffice, con quello di partenza)
  const nomi = await nomiDelSito(env);
  const adesso = tutte.filter((x) => x.ms >= p.da);
  const prima = tutte.filter((x) => x.ms >= p.primaDa && x.ms < p.primaA);
  const perTipo = Object.fromEntries(richieste.results.map((x) => [TIPI[x.tipo] ? x.tipo : 'contatto', 0]));
  for (const x of richieste.results) perTipo[TIPI[x.tipo] ? x.tipo : 'contatto'] += x.n;
  return json({
    ok: true,
    periodo: { id, nome: PERIODI[id], da: iso(p.da), a: iso(p.a), primaDa: iso(p.primaDa), primaA: iso(p.primaA) },
    prove,
    adesso: somma(adesso),
    prima: somma(prima),
    andamento: p.secchi.map((s) => {
      const dentro = adesso.filter((x) => x.ms >= s.da && x.ms < s.a);
      return { etichetta: s.etichetta, incassato: dentro.reduce((t, x) => t + (Number(x.incasso) || 0), 0), ordini: dentro.length };
    }),
    tessuti: tessuti.results.map((x) => ({ id: x.id, nome: NOMI_TESSUTI.has(x.id) ? tessutoSito(x.id, { nomi, conPartenza: true }) : x.id, n: x.n })),
    colli: colli.results.map((x) => ({ id: x.id, nome: conNuovo(COLLI.get(x.id) || x.id, nomi.colli?.[x.id]), n: x.n })),
    codici,
    richieste: Object.entries(TIPI).map(([t, nome]) => ({ tipo: t, nome, n: perTipo[t] || 0 })),
    // gli ordini dell'altro tipo (di prova, o veri) nello stesso periodo: si dice che ci sono, non si sommano
    altre: { ordini: altre.results[0]?.ordini || 0, incassato: altre.results[0]?.incassato || 0 },
  });
}
