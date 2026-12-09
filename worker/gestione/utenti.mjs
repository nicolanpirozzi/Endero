// Backoffice, «Utenti» (proprietario, 2026-12-08: «altri utenti»): chi può entrare. Si aggiunge un'email (con un nome
// per il registro), si toglie, si spegne. Non ci si può togliere da soli: resterebbe senza nessuno.
//   GET    /gestione/api/utenti            → { utenti: [{ email, nome, attivo, ultimo_accesso, io }] }
//   POST   /gestione/api/utenti            { email, nome } → aggiunto (o riacceso)
//   PATCH  /gestione/api/utenti/<email>    { nome?, attivo? }
//   DELETE /gestione/api/utenti/<email>
import { json, errore, corpoJson, testo, nonTrovato } from './base.mjs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function api(r) {
  const { env, metodo, parti, gestore } = r;
  if (metodo === 'GET' && !parti.length) {
    const { results } = await env.DB.prepare('SELECT email, nome, attivo, ultimo_accesso FROM gestori ORDER BY creato').all();
    return json({ ok: true, utenti: results.map((u) => ({ ...u, attivo: !!u.attivo, io: u.email === gestore.email })) });
  }
  if (metodo === 'POST' && !parti.length) {
    const d = await corpoJson(r.request);
    const email = testo(d?.email, 160).toLowerCase();
    const nome = testo(d?.nome, 60);
    if (!EMAIL.test(email)) return errore('Scrivi un\'email giusta.', 422, 'email');
    await env.DB.prepare('INSERT INTO gestori (email, nome, attivo) VALUES (?1, ?2, 1) ON CONFLICT (email) DO UPDATE SET attivo = 1, nome = CASE WHEN ?2 = \'\' THEN nome ELSE ?2 END').bind(email, nome).run();
    await r.registra({ cosa: 'utenti', rif: email, frase: `Aggiunto ${email}` });
    return json({ ok: true });
  }
  const email = String(parti[0] || '').toLowerCase();
  const u = email && await env.DB.prepare('SELECT email, nome, attivo FROM gestori WHERE email = ?').bind(email).first();
  if (!u) return nonTrovato();
  if (email === gestore.email && metodo === 'DELETE') return errore('Non puoi toglierti da solo.', 422);
  if (metodo === 'PATCH') {
    // (il corpo si legge una volta sola: la seconda lettura dava null, e il nome non si salvava; revisione del 2026-12-09)
    const d = await corpoJson(r.request);
    if (!d) return errore('Richiesta non valida.', 400);
    // spegnersi da soli no, con qualsiasi valore che vuol dire «spento» (false, 0, null, "")
    if (email === gestore.email && 'attivo' in d && !d.attivo) return errore('Non puoi toglierti da solo.', 422);
    const nome = 'nome' in d ? testo(d.nome, 60) : u.nome;
    const attivo = 'attivo' in d ? (d.attivo ? 1 : 0) : u.attivo;
    if (nome === u.nome && attivo === u.attivo) return json({ ok: true });
    await env.DB.prepare('UPDATE gestori SET nome = ?, attivo = ? WHERE email = ?').bind(nome, attivo, email).run();
    if (!attivo) await env.DB.prepare('DELETE FROM sessioni WHERE email = ?').bind(email).run();
    // la frase dice ciò che è cambiato
    const frasi = [];
    if (attivo !== u.attivo) frasi.push(attivo ? `Riacceso ${email}` : `Spento ${email}`);
    if (nome !== u.nome) frasi.push(nome ? `Nome di ${email}: «${u.nome || '—'}» → «${nome}»` : `Tolto il nome di ${email}`);
    await r.registra({ cosa: 'utenti', rif: email, frase: frasi.join(' · '), prima: u, dopo: { email, nome, attivo } });
    return json({ ok: true });
  }
  if (metodo === 'DELETE') {
    await env.DB.prepare('DELETE FROM sessioni WHERE email = ?').bind(email).run();
    await env.DB.prepare('DELETE FROM gestori WHERE email = ?').bind(email).run();
    await r.registra({ cosa: 'utenti', rif: email, frase: `Tolto ${email}`, prima: u });
    return json({ ok: true });
  }
  return errore('Non trovato.', 404);
}
