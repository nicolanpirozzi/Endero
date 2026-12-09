// Le foto caricate dal backoffice per i riquadri delle sezioni («Pagine del sito»): come si chiamano, dove stanno e
// come entrano nell'indice delle foto delle pagine. Le usano l'API (sezioni.mjs), le pagine (applica-sezioni.mjs) e
// il Worker che le serve (worker/anteprima.js, fotoSezione).
//
// Archivio KV FOTO: sezioni/<id>/<verso>-<larghezza>.<formato>; tabella foto_sezioni (db/foto-sezioni.sql); sul sito
// /foto/sezioni/<id>-<verso>-<larghezza>.<formato>. Ogni caricamento ha un id nuovo: niente ?v=, niente foto vecchie
// nei browser.

/** Il nome di una foto caricata per una sezione: sez- e dieci lettere o cifre. */
export const FOTO_SEZIONE = /^sez-[a-z0-9]{10}$/;
/** La cartella sul sito. */
export const CARTELLA_SEZIONI = '/foto/sezioni/';
const INDIRIZZO = /^\/foto\/sezioni\/(sez-[a-z0-9]{10})-(o|v)-(\d{2,4})\.(avif|webp|jpg)$/;
export const TIPI = { avif: 'image/avif', webp: 'image/webp', jpg: 'image/jpeg' };

/** La chiave nell'archivio KV di un file. */
export const chiaveFoto = (id, verso, larghezza, formato) => `sezioni/${id}/${verso}-${larghezza}.${formato}`;

/**
 * Una riga di foto_sezioni ({ id, formati: [{ verso, larghezza, altezza, formato }] }) come voce dell'indice delle foto
 * (src/parti/base.mjs, foto e fotoIntera): `o`/`v` le larghezze in AVIF (anche vuote), `oWebp`/`vWebp` quelle del
 * formato che va ovunque, `formato` quale, `formaO` e `forma` larghezza su altezza dei due ritagli, `cartella`.
 */
export function indiceFotoSezione(riga) {
  const formati = Array.isArray(riga?.formati) ? riga.formati : [];
  const comune = formati.some((x) => x.formato === 'webp') ? 'webp' : 'jpg';
  const di = (verso, tipo) => [...new Set(formati.filter((x) => x.verso === verso && x.formato === tipo).map((x) => Number(x.larghezza)))].filter((w) => w > 0).sort((a, b) => a - b);
  const forma = (verso) => {
    const x = formati.find((y) => y.verso === verso && y.altezza > 0);
    return x ? Math.round((x.larghezza / x.altezza) * 10000) / 10000 : undefined;
  };
  const g = { cartella: CARTELLA_SEZIONI, formato: comune };
  for (const verso of ['o', 'v']) {
    const comuni = di(verso, comune);
    if (!comuni.length) continue;
    g[verso] = di(verso, 'avif');
    g[`${verso}Webp`] = comuni;
  }
  if (g.o) g.formaO = forma('o');
  if (g.v) g.forma = forma('v');
  return g;
}

/** L'indirizzo della miniatura di una foto caricata (la più piccola, nel formato che va ovunque). */
export function miniaturaSezione(riga) {
  const g = indiceFotoSezione(riga);
  const verso = g.vWebp ? 'v' : 'o';
  const w = g[`${verso}Webp`]?.[0];
  return w ? `${CARTELLA_SEZIONI}${riga.id}-${verso}-${w}.${g.formato}` : '';
}

/**
 * Una foto caricata per una sezione, dall'archivio FOTO: la risposta con il suo tipo, o null se l'indirizzo non è di
 * una di queste foto (o la foto non c'è: allora risponde la pagina «non trovata» del sito).
 */
export async function fotoSezione(request, env) {
  const m = INDIRIZZO.exec(new URL(request.url).pathname);
  if (!m || !env.FOTO || !['GET', 'HEAD'].includes(request.method)) return null;
  // (cache breve: una foto tolta deve sparire presto anche dove Cloudflare l'aveva già servita)
  const corpo = await env.FOTO.get(chiaveFoto(m[1], m[2], m[3], m[4]), { type: 'arrayBuffer', cacheTtl: 300 }).catch(() => null);
  if (!corpo) return null;
  return new Response(request.method === 'HEAD' ? null : corpo, { headers: { 'Content-Type': TIPI[m[4]], 'Content-Length': String(corpo.byteLength) } });
}
