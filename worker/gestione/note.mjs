// Backoffice: le note interne su ordini e richieste (proprietario, 2026-12-08: «note interne su ordini e richieste»).
// Le scrive chi gestisce, le legge solo chi gestisce: il cliente non le vede mai (non vanno in nessuna email né pagina
// del sito). Tabella `note` (db/gestione.sql). Le usano worker/gestione/ordini.mjs e richieste.mjs:
//   POST   /gestione/api/<ordini|richieste>/<id>/note       { testo } → { note }
//   PATCH  /gestione/api/<ordini|richieste>/<id>/note/<n>   { testo, prima } → { note }
//   DELETE /gestione/api/<ordini|richieste>/<id>/note/<n>   { prima? }       → { note }
// `prima`: il testo che la pagina mostrava. Se un'altra scheda l'ha appena cambiato, 409 con `cambiato: true` e niente
// si scrive (verifica del 2026-12-09: la seconda scheda rimetteva il suo testo sopra quello nuovo, senza avviso).
// Togliendo, `prima` c'è nelle pagine di oggi; senza (una pagina di prima) la nota si toglie come prima.
// Una nota la cambia o la toglie chiunque sia entrato, anche se l'ha scritta un altro (proprietario, 2026-12-09: «Tutto
// quello che è presente sul sito può essere… aggiornato, modificato e cancellato»): sotto resta chi l'ha scritta.
import { json, errore, corpoJson, testo } from './base.mjs';

export const NOTA_MASSIMA = 2000;   // caratteri
export const NOTA_CAMBIATA = 'Qualcun altro ha appena cambiato questa nota: rileggila e riprova.';
const PAGINA_VECCHIA = 'La pagina è da aggiornare: ricaricala e riprova.';
const cambiata = () => json({ ok: false, errore: NOTA_CAMBIATA, cambiato: true }, 409);

/** Le note di un ordine o di una richiesta, dalla più vecchia: [{ id, testo, email, nome, quando }]. */
export async function leggiNote(env, tipo, rif) {
  try {
    const { results } = await env.DB.prepare(`SELECT n.id, n.testo, n.email, g.nome, n.quando FROM note n LEFT JOIN gestori g ON g.email = n.email
      WHERE n.tipo = ? AND n.rif = ? ORDER BY n.quando, n.id`).bind(tipo, String(rif)).all();
    return results.map((x) => ({ ...x, nome: x.nome || '' }));
  } catch (e) {
    // (un database senza la tabella delle note: la scheda si apre lo stesso, senza note)
    console.error('note non lette', String(e?.message || e));
    return [];
  }
}

/**
 * Aggiunge una nota (dal corpo della richiesta) e risponde con tutte le note. `frase`: per il registro, senza il nome
 * del cliente. Il testo della nota nel registro non va: può avere telefono o indirizzo del cliente, e la nota si
 * cancella con la sua richiesta o il suo ordine (worker/conservazione.mjs), il registro no.
 */
export async function aggiungiNota(r, tipo, rif, frase, { rifRegistro = rif } = {}) {
  const d = await corpoJson(r.request);
  const t = testo(d?.testo, NOTA_MASSIMA, { righe: true });
  if (!t) return errore('Scrivi la nota.', 422, 'testo');
  await r.env.DB.prepare('INSERT INTO note (tipo, rif, testo, email) VALUES (?, ?, ?, ?)').bind(tipo, String(rif), t, r.gestore.email).run();
  await r.registra({ cosa: tipo, rif: String(rifRegistro), frase });
  return json({ ok: true, note: await leggiNote(r.env, tipo, rif) });
}

/**
 * Cambia il testo di una nota (PATCH, dal corpo { testo }) o la toglie (DELETE), e risponde con tutte le note. `n`: il
 * numero della nota, dall'indirizzo. Come per le note nuove, nel registro né il testo di prima né quello di dopo.
 * `rifRegistro`: il riferimento per il registro (per un ordine il suo numero, che resta leggibile anche dopo).
 */
export async function cambiaNota(r, tipo, rif, n, frase, { rifRegistro = rif } = {}) {
  // (una nota tolta da un'altra scheda: la sua frase, non quella generica «forse l'ha tolto», riprova del 2026-12-09)
  const nonTrovato = () => errore('Questa nota non c\'è più: l\'ha tolta qualcun altro.', 404);
  const id = Number(n);
  if (!Number.isInteger(id) || id <= 0) return nonTrovato();
  const db = r.env.DB;
  const d = await corpoJson(r.request);
  // il testo che la pagina mostrava (con la DELETE può mancare: una pagina di prima)
  const visto = typeof d?.prima === 'string' ? d.prima : null;
  const ancora = async () => !!(await db.prepare('SELECT 1 AS c FROM note WHERE id = ? AND tipo = ? AND rif = ?').bind(id, tipo, String(rif)).first());
  if (r.metodo === 'DELETE') {
    const via = visto === null
      ? await db.prepare('DELETE FROM note WHERE id = ? AND tipo = ? AND rif = ?').bind(id, tipo, String(rif)).run()
      : await db.prepare('DELETE FROM note WHERE id = ? AND tipo = ? AND rif = ? AND testo = ?').bind(id, tipo, String(rif), visto).run();
    if (!Number(via?.meta?.changes || 0)) return visto !== null && (await ancora()) ? cambiata() : nonTrovato();
  } else {
    if (!d) return errore('Richiesta non valida.', 400);
    const t = testo(d.testo, NOTA_MASSIMA, { righe: true });
    if (!t) return errore('Scrivi la nota.', 422, 'testo');
    if (visto === null) return errore(PAGINA_VECCHIA, 409);
    const prima = await db.prepare('SELECT testo FROM note WHERE id = ? AND tipo = ? AND rif = ?').bind(id, tipo, String(rif)).first();
    if (!prima) return nonTrovato();
    if (prima.testo !== visto) return cambiata();
    // (lo stesso testo: niente da salvare, e niente nel registro)
    if (prima.testo === t) return json({ ok: true, cambiato: false, note: await leggiNote(r.env, tipo, rif) });
    // (e solo se è ancora quello letto qui: due salvataggi nello stesso istante)
    const fatto = await db.prepare('UPDATE note SET testo = ? WHERE id = ? AND tipo = ? AND rif = ? AND testo = ?').bind(t, id, tipo, String(rif), visto).run();
    if (!Number(fatto?.meta?.changes || 0)) return (await ancora()) ? cambiata() : nonTrovato();
  }
  await r.registra({ cosa: tipo, rif: String(rifRegistro), frase });
  return json({ ok: true, note: await leggiNote(r.env, tipo, rif) });
}
