// Backoffice, sezione «catalogo»: come ciò che è salvato nel database cambia le pagine del sito (worker/pagine.mjs).
// `c` è il contesto delle pagine (build/pagine.mjs, già copiato: si può cambiare), `dati` ciò che è nel database
// (worker/gestione/applica.mjs, leggiDati). Può restituire { ritocca(percorso, html) } per ritoccare l'HTML finito.
//
// Finché il backoffice non ha mai aperto i prodotti (nessuna impostazione «catalogo.seminati»: worker/gestione/catalogo.mjs)
// il catalogo resta quello del build. Dopo, è quello del database, più ciò che il build ha aggiunto e il database non ha
// ancora visto. Le foto caricate entrano nell'indice delle foto della collezione, accanto a quelle di oggi.
import { catalogoDiPartenza, collezioneDalCatalogo, indiceFoto, indirizzoProdotto } from '../../src/catalogo.mjs';

const vero = (v) => v === true || v === 1 || v === '1';

export function applica(c, dati) {
  const seminati = dati.impostazioni?.['catalogo.seminati'];
  const collezione = c.testi?.collezione;
  if (!seminati || !collezione) return null;
  const base = catalogoDiPartenza(collezione);
  const vecchieC = new Set(seminati.categorie || []), vecchiP = new Set(seminati.prodotti || []);
  const categorie = dati.categorie.map((x) => ({ ...x, visibile: vero(x.visibile), ordine: Number(x.ordine) || 0 }));
  const prodotti = dati.prodotti.map((x) => ({ ...x, visibile: vero(x.visibile), grande: vero(x.grande), ordine: Number(x.ordine) || 0, prezzo: x.prezzo === null || x.prezzo === undefined ? null : Number(x.prezzo) }));
  // (ciò che il build ha aggiunto dopo: in fondo, come farà il backoffice quando lo vedrà)
  const ultimaC = Math.max(-1, ...categorie.map((x) => x.ordine)), ultimoP = Math.max(-1, ...prodotti.map((x) => x.ordine));
  base.categorie.filter((x) => !vecchieC.has(x.id) && !categorie.some((y) => y.id === x.id)).forEach((x, i) => categorie.push({ ...x, ordine: ultimaC + 1 + i }));
  base.prodotti.filter((x) => !vecchiP.has(x.id) && !prodotti.some((y) => y.id === x.id)).forEach((x, i) => prodotti.push({ ...x, ordine: ultimoP + 1 + i }));
  // le foto caricate, nell'indice delle foto della collezione (stessa cartella: worker/gestione/catalogo.mjs le serve)
  const archivio = c.sito?.foto?.collezione;
  if (archivio) {
    archivio.indice = { ...archivio.indice };
    for (const f of dati.foto || []) archivio.indice[f.id] = indiceFoto(f);
  }
  c.catalogo = { categorie, prodotti };
  // Le pagine che ci sono: i link a una categoria o a un prodotto che non hanno più una pagina (la pagina iniziale porta
  // a Maglieria e a Giacche e cappotti) portano alla categoria, o alla collezione.
  const col = collezioneDalCatalogo(collezione, c.catalogo, archivio);
  const pagine = new Set([...col.lookbook.tipi.map((t) => `/collezione/${t.id}/`), ...col.prodotti.map(indirizzoProdotto)]);
  return {
    ritocca: (percorso, html) => html.replace(/href="(\/collezione\/([a-z0-9-]+)\/(?:[a-z0-9-]+\/)?)(#[^"]*)?"/g, (tutto, indirizzo, categoria, ancora) => {
      if (pagine.has(indirizzo)) return tutto;
      const suaCategoria = `/collezione/${categoria}/`;
      return pagine.has(suaCategoria) ? `href="${suaCategoria}"` : 'href="/collezione/"';
    }),
  };
}
