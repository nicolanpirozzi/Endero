// Backoffice, «Utenti» (proprietario, 2026-12-08: «altri utenti»): chi può entrare. Si aggiunge un'email (con un nome
// per il registro), si toglie, si spegne. Dal 2026-12-09 («Tutto… può essere… cancellato») si toglie o si spegne
// chiunque, anche sé stessi, purché resti almeno un'altra persona che può entrare: il controllo sta nella stessa
// scrittura, così due persone che si tolgono a vicenda nello stesso momento non lasciano il backoffice senza nessuno.
// «Che può entrare» vuol dire accesa e già entrata almeno una volta: un'email appena aggiunta, magari scritta male,
// non basta (revisione del 2026-12-09: il proprietario si toglieva lasciando solo «prvoa@…», e nessuno entrava più).
// Chi toglie o spegne sé stesso esce subito (le sue sessioni si cancellano con lui).
//   GET    /gestione/api/utenti            → { utenti: [{ email, nome, attivo, ultimo_accesso, io }] }
//   POST   /gestione/api/utenti            { email, nome } → aggiunto (o riacceso)
//   PATCH  /gestione/api/utenti/<email>    { nome?, attivo? }
//   DELETE /gestione/api/utenti/<email>
import { json, errore, corpoJson, testo, nonTrovato } from './base.mjs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// (nella scrittura: c'è ancora un'altra persona accesa che è già entrata; ?1 è l'email di chi esce)
const RESTA_UN_ALTRO = 'EXISTS (SELECT 1 FROM gestori g WHERE g.email <> ?1 AND g.attivo = 1 AND g.ultimo_accesso IS NOT NULL)';
const NESSUNO = 'Deve restare almeno un\'altra persona che può entrare.';
// (gli altri accesi non sono mai entrati: prima entri uno di loro, così si sa che la sua email è giusta)
const MAI_ENTRATI = 'Prima un\'altra persona deve entrare qui almeno una volta: così si è sicuri che la sua email è giusta.';
/** Il rifiuto quando non resta nessuno: dice se gli altri accesi ci sono ma non sono mai entrati. */
async function rifiuto(env, email) {
  const altri = await env.DB.prepare('SELECT COUNT(*) AS n FROM gestori WHERE email <> ? AND attivo = 1').bind(email).first();
  return errore(Number(altri?.n || 0) ? MAI_ENTRATI : NESSUNO, 422);
}
const cambiate = (esito) => Number(esito?.meta?.changes || 0) > 0;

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
  if (metodo === 'PATCH') {
    // (il corpo si legge una volta sola: la seconda lettura dava null, e il nome non si salvava; revisione del 2026-12-09)
    const d = await corpoJson(r.request);
    if (!d) return errore('Richiesta non valida.', 400);
    // (spento con qualsiasi valore che vuol dire «spento»: false, 0, null, "")
    const nome = 'nome' in d ? testo(d.nome, 60) : u.nome;
    const attivo = 'attivo' in d ? (d.attivo ? 1 : 0) : u.attivo;
    if (nome === u.nome && attivo === u.attivo) return json({ ok: true });
    // spegnere chi può entrare: solo se ne resta un altro, nella stessa scrittura
    const esito = await env.DB.prepare(`UPDATE gestori SET nome = ?2, attivo = ?3 WHERE email = ?1${attivo || !u.attivo ? '' : ` AND ${RESTA_UN_ALTRO}`}`).bind(email, nome, attivo).run();
    if (!cambiate(esito)) return rifiuto(env, email);
    if (!attivo) await env.DB.prepare('DELETE FROM sessioni WHERE email = ?').bind(email).run();
    // la frase dice ciò che è cambiato
    const frasi = [];
    if (attivo !== u.attivo) frasi.push(attivo ? `Riacceso ${email}` : `Spento ${email}`);
    if (nome !== u.nome) frasi.push(nome ? `Nome di ${email}: «${u.nome || '—'}» → «${nome}»` : `Tolto il nome di ${email}`);
    await r.registra({ cosa: 'utenti', rif: email, frase: frasi.join(' · '), prima: u, dopo: { email, nome, attivo } });
    return json({ ok: true, uscito: email === gestore.email && !attivo });
  }
  if (metodo === 'DELETE') {
    const via = await env.DB.prepare(`DELETE FROM gestori WHERE email = ?1 AND ${RESTA_UN_ALTRO}`).bind(email).run();
    if (!cambiate(via)) return rifiuto(env, email);
    await env.DB.prepare('DELETE FROM sessioni WHERE email = ?').bind(email).run();
    await r.registra({ cosa: 'utenti', rif: email, frase: email === gestore.email ? `Tolto ${email} (si è tolto da solo)` : `Tolto ${email}`, prima: u });
    return json({ ok: true, uscito: email === gestore.email });
  }
  return errore('Non trovato.', 404);
}
