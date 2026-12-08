// Il servizio di posta di endero.men per il sito di prova del backoffice (proprietario, 2026-12-08: prima «Su un sito
// di prova» separato, con dati finti). Il sito di prova (endero-prova, wrangler.prova.toml) non ha la chiave delle email:
// chiede a endero-sito di mandare il codice per entrare, con un collegamento tra i due Worker (service binding `POSTA`,
// che si chiama come una funzione: env.POSTA.codiceGestione(email, codice)). Da internet qui non si arriva.
//
// Passa solo un codice di 6 cifre, e solo verso le email scritte nel segreto GESTORI_EMAIL di endero-sito (separate da
// virgole; mai nel repository). Nient'altro: chi chiedesse altro non riceve nulla.
import { WorkerEntrypoint } from 'cloudflare:workers';

/** L'email con il codice: breve, con il codice grande. `prova`: è il codice del sito di prova. */
export function emailCodice(codice, { prova = false } = {}) {
  const dove = prova ? 'nella gestione del sito di prova di Endero' : 'nella gestione del sito Endero';
  const oggetto = prova ? `Sito di prova · il tuo codice per entrare: ${codice}` : `Il tuo codice per entrare: ${codice}`;
  const testo = `Il tuo codice per entrare ${dove} è ${codice}.\n\nVale 10 minuti. Se non l'hai chiesto tu, ignora questa email.\n\nEndero`;
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${oggetto}</title></head>
<body style="margin:0;padding:0;background:#faf9f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf9f7;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;">
<tr><td style="padding:28px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;letter-spacing:0.24em;font-weight:700;color:#0f285e;">ENDERO · ${prova ? 'SITO DI PROVA' : 'GESTIONE'}</td></tr>
<tr><td style="padding:16px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;color:#0f285e;">Il tuo codice per entrare:</td></tr>
<tr><td style="padding:12px 32px;font-family:Helvetica,Arial,sans-serif;font-size:36px;line-height:44px;letter-spacing:0.3em;font-weight:700;color:#0f285e;">${codice}</td></tr>
<tr><td style="padding:0 32px 28px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:20px;color:#5b6b8c;">Vale 10 minuti. Se non l'hai chiesto tu, ignora questa email.</td></tr>
</table></td></tr></table></body></html>`;
  return { oggetto, testo, html };
}

/** Le email a cui il servizio può scrivere (dal segreto GESTORI_EMAIL), in minuscolo. */
export function ammesse(env) {
  return new Set(String(env.GESTORI_EMAIL || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
}

/** Manda il codice, se email e codice vanno bene. Vero se Resend l'ha preso in carico. */
export async function mandaCodiceProva(env, email, codice) {
  const a = String(email || '').trim().toLowerCase();
  const c = String(codice || '');
  if (!/^\d{6}$/.test(c) || !ammesse(env).has(a) || !env.RESEND_API_KEY) return false;
  const e = emailCodice(c, { prova: true });
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_MITTENTE || 'Endero <noreply@endero.men>', to: [a], subject: e.oggetto, text: e.testo, html: e.html }),
  });
  if (!r.ok) console.error('codice del sito di prova non partito', r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

/** Il servizio, esportato dal Worker principale (worker/anteprima.js) con il nome `Posta`. */
export class Posta extends WorkerEntrypoint {
  async codiceGestione(email, codice) {
    return mandaCodiceProva(this.env, email, codice);
  }
}
