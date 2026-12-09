// Backoffice, sezione «catalogo»: come ciò che è salvato nel database cambia le pagine del sito (worker/pagine.mjs).
// `c` è il contesto delle pagine (build/pagine.mjs, già copiato: si può cambiare), `dati` ciò che è nel database
// (worker/gestione/applica.mjs, leggiDati). Può restituire { ritocca(percorso, html) } per ritoccare l'HTML finito.
//
// Finché il backoffice non ha mai aperto i prodotti (nessuna impostazione «catalogo.seminati»: worker/gestione/catalogo.mjs)
// il catalogo resta quello del build. Dopo, è quello del database, più ciò che il build ha aggiunto e il database non ha
// ancora visto. Le foto caricate entrano nell'indice delle foto della collezione, accanto a quelle di oggi.
import { catalogoDiPartenza, collezioneDalCatalogo, indiceFoto, indirizzoProdotto } from '../../src/catalogo.mjs';

const vero = (v) => v === true || v === 1 || v === '1';

// I prodotti di «La collezione» in pagina iniziale scelti dal backoffice (worker/gestione/catalogo.mjs): { prodotti: [id] },
// da 1 a 12, in ordine. Finché non si sceglie niente restano i dodici look di contenuti/it/home.json (vetrina.look).
export const VETRINA = 'catalogo.vetrina';
export const VETRINA_MASSIMO = 12;
// Le categorie e i prodotti tolti dal backoffice (worker/gestione/catalogo.mjs, segnaTolti): { categorie: [id],
// prodotti: { id: categoria } }. Le loro pagine di prima rimandano (vai, qui sotto).
export const TOLTI = 'catalogo.tolti';
const PAGINA_CATEGORIA = /^\/collezione\/([a-z0-9-]+)\/$/;
const PAGINA_PRODOTTO = /^\/collezione\/([a-z0-9-]+)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/;

/** I prodotti dei look di partenza (nomi di foto): quello che ha la foto come copertina o, se no, fra le sue foto. */
export function vetrinaDiPartenza(files, prodotti) {
  const ids = (files || []).map((f) => (prodotti.find((p) => p.foto?.[0] === f) || prodotti.find((p) => p.foto?.includes(f)))?.id).filter(Boolean);
  return [...new Set(ids)];
}

/**
 * I prodotti di «La collezione» in pagina iniziale come li usa il sito, in ordine: una regola sola per le pagine (qui
 * sotto) e per la schermata «Pagina iniziale» del backoffice (catalogo.mjs), così il backoffice elenca sempre ciò che il
 * sito mostra (revisione del 2026-12-09: il backoffice diceva «Nessun prodotto» e il sito ne mostrava 11).
 *   - quelli scelti, finché almeno uno è sul sito (un nascosto resta nell'elenco e torna quando lo si riaccende);
 *   - se no quelli dei look di partenza (contenuti/it/home.json), finché almeno uno è sul sito;
 *   - se no i primi della collezione.
 * `scelta`: l'impostazione salvata ({ prodotti: [id] }) o null; `prodotti`: tutti quelli del database; `sulSito`: gli id
 * dei prodotti con una pagina, nell'ordine della collezione; `partenza`: i file dei look di partenza.
 * → { ids, ripiego }: `ripiego` vero quando c'è una scelta ma nessuno dei suoi prodotti è sul sito.
 */
export function vetrinaInVigore({ scelta, prodotti, sulSito, partenza, quanti = VETRINA_MASSIMO }) {
  const ci = new Set(prodotti.map((p) => p.id));
  const visti = new Set(sulSito);
  const conUno = (ids) => ids.some((x) => visti.has(x));
  const scelti = Array.isArray(scelta?.prodotti) ? scelta.prodotti.filter((x) => ci.has(x)) : [];
  if (conUno(scelti)) return { ids: scelti.slice(0, quanti), ripiego: false };
  const ripiego = scelti.length > 0;
  const diPartenza = vetrinaDiPartenza(partenza, prodotti);
  if (conUno(diPartenza)) return { ids: diPartenza.slice(0, quanti), ripiego };
  return { ids: [...sulSito].slice(0, quanti), ripiego };
}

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
  // La pagina iniziale: i prodotti di vetrinaInVigore (scelti, di partenza o i primi della collezione), con la loro
  // copertina di oggi (src/parti/sezioni.mjs, vetrina, li ritrova dalla foto). I nascosti o tolti non ci sono.
  if (c.testiHome?.vetrina) {
    const copertina = (id) => col.look.find((k) => k.prodotto === id)?.file;
    const quanti = c.testiHome.vetrina.quanti || VETRINA_MASSIMO;
    const { ids } = vetrinaInVigore({ scelta: dati.impostazioni?.[VETRINA], prodotti, sulSito: col.look.map((k) => k.prodotto), partenza: c.testiHome.vetrina.look, quanti });
    c.testiHome = { ...c.testiHome, vetrina: { ...c.testiHome.vetrina, look: ids.map(copertina).filter(Boolean).slice(0, quanti) } };
  }
  // Le pagine di una categoria o di un prodotto tolti (revisione del 2026-12-09: rispondevano «non trovata», e sono
  // indirizzi che Google e i clienti hanno già): la categoria porta alla collezione, il prodotto alla sua categoria se ha
  // ancora una pagina, se no alla collezione. Tolti sono quelli segnati dal backoffice e quelli del catalogo di partenza
  // che non ci sono più. Un prodotto o una categoria nascosti (ancora nel database) restano «non trovata».
  const tolti = dati.impostazioni?.[TOLTI] || {};
  const ciSonoC = new Set(categorie.map((x) => x.id)), ciSonoP = new Set(prodotti.map((x) => x.id));
  const toltaC = (id) => !ciSonoC.has(id) && ((tolti.categorie || []).includes(id) || vecchieC.has(id));
  const toltoP = (id) => !ciSonoP.has(id) && (Object.hasOwn(tolti.prodotti || {}, id) || vecchiP.has(id));
  const vai = (percorso) => {
    const pc = PAGINA_CATEGORIA.exec(percorso);
    if (pc) return toltaC(pc[1]) ? '/collezione/' : null;
    const p = PAGINA_PRODOTTO.exec(percorso);
    // (solo i prodotti che c'erano davvero: un indirizzo inventato sotto una categoria tolta resta «non trovata», riprova
    // del 2026-12-09)
    if (!p || ciSonoP.has(p[2]) || !toltoP(p[2])) return null;
    return pagine.has(`/collezione/${p[1]}/`) ? `/collezione/${p[1]}/` : '/collezione/';
  };
  return {
    vai,
    ritocca: (percorso, html) => html.replace(/href="(\/collezione\/([a-z0-9-]+)\/(?:[a-z0-9-]+\/)?)(#[^"]*)?"/g, (tutto, indirizzo, categoria, ancora) => {
      if (pagine.has(indirizzo)) return tutto;
      const suaCategoria = `/collezione/${categoria}/`;
      return pagine.has(suaCategoria) ? `href="${suaCategoria}"` : 'href="/collezione/"';
    }),
  };
}
