// Backoffice, «Registro delle modifiche» (proprietario, 2026-12-08): chi ha cambiato che cosa e quando, dal più nuovo.
//   GET /gestione/api/registro?prima=<id>   → { voci: [{ id, quando, email, nome, cosa, rif, frase }], altre }
//   GET /gestione/api/registro/<id>         → la voce con il prima e il dopo
import { json, errore, nonTrovato } from './base.mjs';

const PAGINA = 50;

export async function api(r) {
  const { env, metodo, parti, url } = r;
  if (metodo !== 'GET') return errore('Non trovato.', 404);
  if (parti[0]) {
    const v = await env.DB.prepare('SELECT * FROM registro WHERE id = ?').bind(Number(parti[0]) || 0).first();
    if (!v) return nonTrovato();
    const leggi = (x) => { try { return x === null ? null : JSON.parse(x); } catch { return null; } };
    return json({ ok: true, voce: { ...v, prima: leggi(v.prima), dopo: leggi(v.dopo) } });
  }
  const prima = Number(url.searchParams.get('prima')) || 0;
  const cosa = url.searchParams.get('cosa') || '';
  const { results } = await env.DB.prepare(`SELECT r.id, r.quando, r.email, g.nome, r.cosa, r.rif, r.frase FROM registro r LEFT JOIN gestori g ON g.email = r.email
    WHERE (?1 = 0 OR r.id < ?1) AND (?2 = '' OR r.cosa = ?2) ORDER BY r.id DESC LIMIT ${PAGINA + 1}`).bind(prima, cosa).all();
  return json({ ok: true, voci: results.slice(0, PAGINA), altre: results.length > PAGINA });
}
