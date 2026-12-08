// Il catalogo della collezione (proprietario, 2026-12-08: «Ogni foto è un prodotto»; punto 19 della direzione
// creativa): categorie e prodotti. Lo usano il build (build/pagine.mjs), che lo fa dai 46 look di
// contenuti/it/collezione.json, e il Worker, che lo prende dal database quando il backoffice lo ha cambiato
// (worker/gestione/applica-catalogo.mjs). Da qui escono, uguali per tutti e due, i testi che le pagine della
// collezione già sanno leggere (lookbook, categorie, look) e l'elenco delle pagine dei prodotti.
//
// Un prodotto: { id, titolo, descrizione, categoria, visibile, ordine, prezzo (centesimi o null), taglie, colori,
// foto (nomi: le foto di oggi in public/foto/collezione/, o quelle caricate dal backoffice), grande }.
// Una categoria: { id, nome, titolo, descrizione (il testo della pagina), meta (la descrizione per Google), visibile, ordine }.
// Qui non si legge nessun file: chi chiama passa i testi.

/** L'indirizzo della pagina di un prodotto. */
export const indirizzoProdotto = (p) => `/collezione/${p.categoria}/${p.id}/`;

/** Le foto caricate dal backoffice hanno un nome così (le foto di oggi cominciano con il tipo: maglieria-…). */
export const FOTO_CARICATA = /^foto-[a-z0-9]{10}$/;

/** Gli identificativi che si possono usare negli indirizzi: minuscole, cifre e trattini. */
export const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Il nome di un prodotto di partenza, dal nome della sua foto senza il tipo davanti
 * (maglieria-dolcevita-trecce-blu-notte → dolcevita-trecce-blu-notte): l'indirizzo è già sotto la categoria.
 */
function idDaFile(file, tipo) {
  const prefisso = `${String(tipo).split('-')[0]}-`;
  return file.startsWith(prefisso) && file.length > prefisso.length ? file.slice(prefisso.length) : file;
}

/**
 * Il catalogo di partenza, dai testi della collezione: le categorie del lookbook e un prodotto per ogni look, con la
 * descrizione della foto come titolo provvisorio (i nomi veri dei capi li dà il proprietario), senza prezzo.
 */
export function catalogoDiPartenza(collezione) {
  const tipi = collezione?.lookbook?.tipi || [];
  const categorie = tipi.map((t, i) => {
    const k = collezione.categorie?.[t.id] || {};
    return { id: t.id, nome: t.nome, titolo: k.titolo || t.nome, descrizione: k.testo || '', meta: k.meta?.descrizione || '', visibile: true, ordine: i };
  });
  const usati = new Set();
  const prodotti = (collezione?.look || []).map((k, i) => {
    let id = idDaFile(k.file, k.tipo);
    if (usati.has(id) || tipi.some((t) => t.id === id)) id = k.file;
    usati.add(id);
    return { id, titolo: k.alt, descrizione: '', categoria: k.tipo, visibile: true, ordine: i, prezzo: null, taglie: [], colori: [], foto: [k.file], grande: Boolean(k.grande) };
  });
  return { categorie, prodotti };
}

/**
 * Come una foto caricata dal backoffice entra nell'indice delle foto della collezione (lo stesso delle foto di oggi,
 * public/foto/collezione/foto.json): `v` le larghezze in AVIF (può essere vuoto: non tutti i browser lo sanno fare),
 * `vWebp` quelle del formato che va ovunque, `formato` quale (webp o jpg), `forma` larghezza su altezza.
 */
export function indiceFoto(f) {
  const formati = Array.isArray(f.formati) ? f.formati : [];
  const di = (tipo) => [...new Set(formati.filter((x) => x.formato === tipo).map((x) => Number(x.larghezza)))].filter((w) => w > 0).sort((a, b) => a - b);
  const altro = di('webp').length ? 'webp' : 'jpg';
  return { v: di('avif'), vWebp: di(altro), formato: altro, forma: Math.round((f.larghezza / f.altezza) * 10000) / 10000 };
}

/** Un titolo per Google entro `max` caratteri: si taglia a una parola intera, con i puntini. */
export function accorcia(testo, max) {
  const s = String(testo || '').trim();
  if (s.length <= max) return s;
  const pezzo = s.slice(0, max - 1);
  const spazio = pezzo.lastIndexOf(' ');
  return `${(spazio > max * 0.5 ? pezzo.slice(0, spazio) : pezzo).replace(/[\s,.;:·–-]+$/, '')}…`;
}

const perOrdine = (a, b) => (a.ordine ?? 0) - (b.ordine ?? 0);

/**
 * I testi della collezione (contenuti/it/collezione.json) rifatti dal catalogo: solo le categorie visibili, e in
 * ciascuna i prodotti visibili che hanno almeno una foto, nel loro ordine. Restituisce gli stessi testi con
 * `lookbook.tipi`, `categorie` e `look` nuovi (le pagine della collezione li leggono come sempre), più `prodotti`:
 * quelli che hanno una pagina, ognuno con il suo indirizzo e le sue foto. Le categorie senza prodotti in vista non ci
 * sono: niente pagina vuota.
 * @param {object} collezione  i testi della collezione
 * @param {object} catalogo    { categorie, prodotti }
 * @param {object} archivio    l'indice delle foto della collezione ({ indice }): una foto che non c'è si salta
 */
export function collezioneDalCatalogo(collezione, catalogo, archivio) {
  const orig = collezione.categorie || {};
  const descrizioniFoto = new Map((collezione.look || []).map((k) => [k.file, k.alt]));
  const categorie = [...catalogo.categorie].filter((c) => c.visibile).sort(perOrdine);
  const visibili = new Set(categorie.map((c) => c.id));
  const prodotti = [];
  for (const c of categorie) {
    for (const p of catalogo.prodotti.filter((x) => x.categoria === c.id && x.visibile).sort(perOrdine)) {
      const foto = (p.foto || []).filter((f) => archivio?.indice?.[f]).map((f) => ({ file: f, alt: descrizioniFoto.get(f) || p.titolo }));
      if (!foto.length || !visibili.has(p.categoria)) continue;
      prodotti.push({ ...p, foto, indirizzo: indirizzoProdotto(p), nomeCategoria: c.nome });
    }
  }
  const look = prodotti.map((p) => ({ file: p.foto[0].file, tipo: p.categoria, alt: p.foto[0].alt, grande: Boolean(p.grande), capo: p.indirizzo, titolo: p.titolo, foto: p.foto.map((f) => f.file), prodotto: p.id }));
  const conPagina = categorie.filter((c) => look.some((k) => k.tipo === c.id));
  const testiCategorie = Object.fromEntries(conPagina.map((c) => {
    const o = orig[c.id] || {};
    // il titolo per Google: quello scritto nei testi, finché il titolo della pagina è quello; per le altre, dal titolo
    const titoloGoogle = o.meta?.titolo && c.titolo === o.titolo ? o.meta.titolo
      : `${c.titolo} · Collezione Endero`.length <= 60 ? `${c.titolo} · Collezione Endero` : `${accorcia(c.titolo, 51)} · Endero`;
    const descrizione = c.meta || o.meta?.descrizione || `${c.titolo}: capi Endero fatti in Italia. Guarda le foto e chiedi la disponibilità su WhatsApp.`;
    return [c.id, {
      titolo: c.titolo || c.nome,
      testo: c.descrizione || '',
      meta: {
        titolo: titoloGoogle,
        descrizione: accorcia(descrizione, 160),
        immagine: o.meta?.immagine || collezione.meta?.immagine,
        immagine_alt: o.meta?.immagine_alt || collezione.meta?.immagine_alt,
      },
    }];
  }));
  return {
    ...collezione,
    lookbook: { ...collezione.lookbook, tipi: conPagina.map((c) => ({ id: c.id, nome: c.nome })) },
    categorie: testiCategorie,
    look,
    prodotti: prodotti.filter((p) => testiCategorie[p.categoria]),
  };
}
