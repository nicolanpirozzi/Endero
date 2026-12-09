// Backoffice, «Pagine del sito»: come le foto delle sezioni, le sezioni nascoste e la scelta in cima alla pagina
// iniziale cambiano le pagine del sito (worker/pagine.mjs). `c` è il contesto delle pagine (già copiato: si può
// cambiare), `dati` ciò che è nel database (worker/gestione/applica.mjs, leggiDati). Viene dopo i testi
// (applica-sito.mjs): così un testo salvato non cancella la foto, e la descrizione della foto è quella del riquadro.
//
// Nel database (worker/gestione/sezioni.mjs):
//   impostazione «sezioni.foto»      = { '<riquadro>': { file?, alt?, alto?, partenza } } (solo i riquadri cambiati).
//                                      `file` è una foto caricata (tabella foto_sezioni); `partenza` il file della foto
//                                      di partenza quando si è salvato: se nei testi del sito cambia, la descrizione e
//                                      «la parte alta» salvate senza una foto nuova non si applicano più.
//   impostazione «sezioni.nascoste»  = ['<pagina>:<sezione>', …]
//   impostazione «sezioni.apertura»  = 'video' | 'ferma' | 'foto'
// Ciò che non va (un riquadro che non c'è più, una foto senza la sua riga) si salta: le pagine si fanno lo stesso.
import { RIQUADRI, NASCONDIBILI, PARTI, FONDO } from '../../src/sezioni-sito.mjs';
import { capitoloSaltato } from '../../src/pagine/chi-siamo.mjs';
import { leggi } from './sito-testi.mjs';
import { indiceFotoSezione, CARTELLA_SEZIONI, FOTO_SEZIONE } from './foto-sezioni.mjs';

/** Il posto { file, alt, fuoco } di un riquadro nel contesto `c` (quello della foto al posto del video si crea). */
export function postoDi(c, r) {
  const parte = PARTI[r.parte]?.(c);
  if (!parte) return null;
  const posto = leggi(parte, r.percorso);
  if (posto && typeof posto === 'object' && !Array.isArray(posto)) return posto;
  if (r.id !== FONDO.id) return null;
  const k = r.percorso.split('.');
  const dentro = leggi(parte, k.slice(0, -1).join('.'));
  if (!dentro || typeof dentro !== 'object') return null;
  dentro[k.at(-1)] = {};
  return dentro[k.at(-1)];
}

export function applica(c, dati) {
  const imp = dati?.impostazioni || {};
  // il capitolo di Chi siamo che nella sua pagina non si ripete (ha la foto di «In cima») resta quello, anche quando le
  // foto cambiano: si decide prima, con le foto di partenza (src/pagine/chi-siamo.mjs)
  const cultura = c.testi?.cultura;
  if (cultura && cultura.capitolo_saltato === undefined) cultura.capitolo_saltato = capitoloSaltato(cultura);

  const righe = new Map((Array.isArray(dati?.fotoSezioni) ? dati.fotoSezioni : []).map((x) => [x.id, x]));
  const salvate = imp['sezioni.foto'];
  for (const [id, x] of Object.entries(salvate && typeof salvate === 'object' ? salvate : {})) {
    const r = RIQUADRI.get(id);
    if (!r || !x || typeof x !== 'object') continue;
    const posto = postoDi(c, r);
    if (!posto) continue;
    if (x.file) {
      const riga = FOTO_SEZIONE.test(x.file) ? righe.get(x.file) : null;
      if (!riga) continue;
      // la foto caricata entra nell'archivio del riquadro, con la sua cartella (le altre foto restano dove sono)
      const archivio = c.sito.foto?.[r.archivio] || { cartella: CARTELLA_SEZIONI, indice: {}, versioni: {} };
      c.sito.foto = { ...c.sito.foto, [r.archivio]: { ...archivio, indice: { ...archivio.indice, [x.file]: indiceFotoSezione(riga) } } };
      posto.file = x.file;
    } else if (posto.file !== x.partenza) continue;
    if (typeof x.alt === 'string' && x.alt.trim()) posto.alt = x.alt.trim();
    if (x.alto === true) posto.fuoco = 'alto';
    else if (x.alto === false) delete posto.fuoco;
  }

  const nascoste = imp['sezioni.nascoste'];
  if (Array.isArray(nascoste)) c.sito.nascoste = nascoste.filter((k) => NASCONDIBILI.has(k));
  const apertura = imp['sezioni.apertura'];
  if (apertura === 'ferma' || apertura === 'foto') c.sito.apertura = apertura;
  return null;
}
