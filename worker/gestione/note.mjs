// Backoffice: le note interne su ordini e richieste (proprietario, 2026-12-08: «note interne su ordini e richieste»).
// Le scrive chi gestisce, le legge solo chi gestisce: il cliente non le vede mai (non vanno in nessuna email né pagina
// del sito). Tabella `note` (db/gestione.sql). Le usano worker/gestione/ordini.mjs e richieste.mjs:
//   POST /gestione/api/<ordini|richieste>/<id>/note   { testo } → { note }
import { json, errore, corpoJson, testo } from './base.mjs';

export const NOTA_MASSIMA = 2000;   // caratteri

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
export async function aggiungiNota(r, tipo, rif, frase) {
  const d = await corpoJson(r.request);
  const t = testo(d?.testo, NOTA_MASSIMA, { righe: true });
  if (!t) return errore('Scrivi la nota.', 422, 'testo');
  await r.env.DB.prepare('INSERT INTO note (tipo, rif, testo, email) VALUES (?, ?, ?, ?)').bind(tipo, String(rif), t, r.gestore.email).run();
  await r.registra({ cosa: tipo, rif: String(rif), frase });
  return json({ ok: true, note: await leggiNote(r.env, tipo, rif) });
}
