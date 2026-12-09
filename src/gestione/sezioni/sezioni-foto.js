// Backoffice, «Pagine del sito»: dentro le schede delle sezioni (testi.js), l'interruttore «Mostra sul sito», le foto
// dei riquadri e, in cima alla pagina iniziale, la scelta tra video, immagine ferma e foto (proprietario, 2026-12-09:
// «Testi, foto e sezioni»). Riempie i due posti vuoti di ogni scheda: `[data-posto="mostra"]` e `[data-posto="foto"]`.
// API: worker/gestione/sezioni.mjs. Il ritaglio e la compressione: ritaglio.js.
import { h, api, metti, tasto, pillola, conferma, avviso, errore, finestra, seguiModifiche, salvato } from '../kit.js';
import { ritaglia, comprimi } from './ritaglio.js';

const SALVATO = 'Salvato. La pagina è già aggiornata.';
const PESO_ORIGINALE = 40 * 1024 * 1024;     // byte: la foto scelta dal telefono o dal computer, prima del ritaglio
const PESO_FILE = 2.8 * 1024 * 1024;         // byte: un file pronto (il Worker ne accetta 3 MB)
const DESCRIZIONE = { etichetta: 'Cosa si vede nella foto', aiuto: 'Una frase semplice: la legge chi non vede la foto, e Google.', max: 200 };
const enc = encodeURIComponent;

/**
 * Riempie le schede di una pagina. `corpo` contiene le schede (`[data-sezione]`), `p` è la pagina come la dà
 * sito/testi/<pagina> (le sezioni con `nascondibile`, `foto`, `video`).
 */
export async function arricchisci(corpo, p, segnale) {
  const conCose = p.sezioni.some((s) => s.nascondibile || s.foto.length || s.video);
  if (!conCose) return;
  let stato;
  const carica = async () => { stato = await api(`sezioni/${enc(p.id)}`, { segnale }); };
  try { await carica(); } catch (e) { if (e?.name !== 'AbortError') errore(e); return; }
  const ridisegna = async () => { await carica(); disegna(); };

  function disegna() {
    for (const s of p.sezioni) {
      const scheda = corpo.querySelector(`[data-sezione="${CSS.escape(s.id)}"]`);
      if (!scheda) continue;
      const posto = (k) => scheda.querySelector(`[data-posto="${k}"]`);
      const nascosta = stato.nascoste.includes(s.id);
      scheda.classList.toggle('g-sezione--nascosta', Boolean(s.nascondibile) && nascosta);
      if (s.nascondibile) {
        const m = posto('mostra');
        m.hidden = false;
        metti(m, mostra(s, p, nascosta, ridisegna));
      }
      const fotoDentro = [
        s.video && stato.scelte ? apertura(stato, ridisegna) : null,
        ...s.foto.map((q) => riquadro(q, s, stato, ridisegna)),
      ].filter(Boolean);
      const f = posto('foto');
      f.hidden = !fotoDentro.length;
      metti(f, fotoDentro.length ? h('div', { class: 'g-foto-sezione' }, fotoDentro) : null);
    }
  }
  disegna();
}

// ------------------------------------------------------------------ mostra sul sito

function mostra(s, p, nascosta, ridisegna) {
  const effetto = s.nascondibile?.effetto || '';
  const casella = h('input', { type: 'checkbox', role: 'switch', class: 'g-interruttore', checked: !nascosta, 'aria-label': `Mostra sul sito: ${s.nome}` });
  casella.addEventListener('change', async () => {
    const mostrala = casella.checked;
    if (!mostrala) {
      const si = await conferma(`Nascondere «${s.nome}»?`, {
        si: 'Nascondi', pericolo: false,
        dettaglio: `${effetto ? `${effetto} ` : ''}Testi e foto restano qui: la rimetti sul sito con un tocco.`,
      });
      if (!si) { casella.checked = true; return; }
    }
    casella.disabled = true;
    try {
      await api('sezioni/mostra', { metodo: 'PUT', corpo: { sezione: `${p.id}:${s.id}`, mostra: mostrala } });
      avviso(mostrala ? 'Di nuovo sul sito.' : 'Nascosta. La pagina è già aggiornata.');
      await ridisegna();
    } catch (e) {
      casella.checked = !mostrala;
      casella.disabled = false;
      errore(e);
    }
  });
  return h('div', { class: 'g-mostra' },
    nascosta ? pillola('Nascosta', 'grigio') : null,
    h('label', { class: 'g-mostra__riga' }, h('span', {}, 'Mostra sul sito'), casella));
}

// ------------------------------------------------------------------ in cima alla pagina iniziale

function apertura(stato, ridisegna) {
  const conFoto = Boolean(stato.foto[stato.fondo]?.cambiata);
  const nome = `apertura-${Math.random().toString(36).slice(2, 8)}`;
  const scelte = stato.scelte.map((x) => {
    const manca = x.id === 'foto' && !conFoto;
    const radio = h('input', { type: 'radio', name: nome, value: x.id, checked: stato.apertura === x.id, disabled: manca });
    radio.addEventListener('change', async () => {
      if (!radio.checked) return;
      for (const r of gruppo.querySelectorAll('input')) r.disabled = true;
      try {
        await api('sezioni/apertura', { metodo: 'PUT', corpo: { scelta: x.id } });
        avviso(SALVATO);
      } catch (e) { errore(e); }
      await ridisegna().catch(errore);
    });
    return h('label', { class: `g-scelta${manca ? ' g-scelta--spenta' : ''}` }, radio,
      h('span', { class: 'g-scelta__testo' },
        h('span', { class: 'g-scelta__nome' }, x.nome),
        h('span', { class: 'g-scelta__riga' }, manca ? 'Prima carica la foto qui sotto.' : x.riga)));
  });
  const gruppo = h('fieldset', { class: 'g-apertura' }, h('legend', { class: 'g-apertura__titolo' }, 'In cima alla pagina'), scelte,
    h('p', { class: 'g-apertura__nota' }, 'Il titolo resta sempre. Il video non si carica da qui: per cambiarlo serve un passo tecnico.'));
  return gruppo;
}

// ------------------------------------------------------------------ un riquadro con la foto

function riquadro(q, s, stato, ridisegna) {
  const x = stato.foto[q.id];
  if (!x) return null;
  const titolo = s.foto.length > 1 || q.nome !== 'Foto' ? q.nome : 'Foto';
  const miniatura = x.miniatura
    ? h('img', { class: 'g-foto-riquadro__img', src: x.miniatura, alt: '', loading: 'lazy', decoding: 'async' })
    : h('span', { class: 'g-foto-riquadro__vuota' }, 'Nessuna foto');
  const forma = q.ritagli[0].forma;
  const cornice = h('div', { class: 'g-foto-riquadro__cornice' }, miniatura);
  cornice.style.setProperty('--forma', String(forma));

  const scegli = h('input', { type: 'file', accept: 'image/*', class: 'g-foto-riquadro__file', tabindex: '-1', 'aria-hidden': 'true' });
  scegli.addEventListener('change', () => {
    const file = scegli.files?.[0];
    scegli.value = '';
    if (file) prepara(file, q, x, ridisegna);
  });
  const tasti = [];
  if (stato.pronto) {
    tasti.push(tasto(x.miniatura ? 'Cambia foto' : 'Carica la foto', () => scegli.click(), { tipo: x.miniatura ? 'chiaro' : '' }));
    if (x.miniatura) tasti.push(tasto('Cosa si vede', () => descrizione(q, x, ridisegna), { tipo: 'chiaro' }));
    if (x.cambiato) tasti.push(tasto(x.partenza ? 'Torna alla foto di partenza' : 'Togli la foto', () => torna(q, x, stato, ridisegna), { tipo: 'chiaro' }));
  }
  // la parte alta in vista: solo dove la foto sta in un riquadro che la può tagliare sopra e sotto
  let alto = null;
  // (non per la foto al posto del video: è ritagliata nella forma dello schermo)
  if (stato.pronto && x.miniatura && q.id !== stato.fondo) {
    const casella = h('input', { type: 'checkbox', role: 'switch', class: 'g-interruttore', checked: x.alto, 'aria-label': `Tieni in vista la parte alta: ${titolo}` });
    casella.addEventListener('change', async () => {
      casella.disabled = true;
      try {
        await api(`sezioni/foto/${enc(q.id)}`, { metodo: 'PUT', corpo: { alto: casella.checked } });
        avviso(SALVATO);
        await ridisegna();
      } catch (e) { casella.checked = !casella.checked; casella.disabled = false; errore(e); }
    });
    alto = h('label', { class: 'g-foto-riquadro__alto' }, h('span', {}, 'Tieni in vista la parte alta', h('small', {}, 'Per visi e cappelli, se sul sito restano tagliati.')), casella);
  }
  return h('article', { class: 'g-foto-riquadro', dataset: { riquadro: q.id } },
    cornice,
    h('div', { class: 'g-foto-riquadro__testo' },
      h('h3', { class: 'g-foto-riquadro__nome' }, titolo, x.cambiata ? pillola('Cambiata', 'blu') : null),
      q.ancheIn?.length ? h('p', { class: 'g-foto-riquadro__nota' }, `Si vede anche in: ${q.ancheIn.join(', ')}.`) : null,
      q.nota ? h('p', { class: 'g-foto-riquadro__nota' }, q.nota) : null,
      x.alt ? h('p', { class: 'g-foto-riquadro__alt' }, h('span', {}, 'Cosa si vede: '), x.alt) : null,
      stato.pronto ? null : h('p', { class: 'g-foto-riquadro__nota' }, 'Qui le foto non si possono cambiare.'),
      alto,
      tasti.length ? h('div', { class: 'g-foto-riquadro__tasti' }, tasti) : null,
      scegli));
}

/** La foto scelta: si apre, si controlla, si ritaglia (un passo per ritaglio) e si carica con la sua descrizione. */
async function prepara(file, q, x, ridisegna) {
  if ((file.type && !/^image\//.test(file.type)) || /svg/.test(file.type)) { avviso('Questa non è una foto.', 'errore'); return; }
  if (file.size > PESO_ORIGINALE) { avviso('La foto è troppo pesante: al massimo 40 MB.', 'errore'); return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); avviso('Questa foto non si apre. Prova con un\'altra.', 'errore'); return; }
  const W = img.naturalWidth, H = img.naturalHeight;
  // per ogni ritaglio la foto deve dare almeno la larghezza più piccola
  const corto = q.ritagli.find((t) => Math.min(W, H * t.forma) < t.larghezze[0] - 0.5);
  if (corto) {
    URL.revokeObjectURL(url);
    avviso(`La foto è troppo piccola: serve almeno ${corto.larghezze[0]} × ${Math.round(corto.larghezze[0] / corto.forma)} punti.`, 'errore');
    return;
  }
  // (con due ritagli ogni passo dice per quale formato è, anche nell'avviso della foto piccola; con uno solo il ritaglio
  // vale per tutti gli schermi: verifica del 2026-12-09, «Telefono» con l'avviso sugli schermi grandi)
  const due = q.ritagli.length > 1;
  const passi = q.ritagli.map((t) => ({
    forma: t.forma, nome: due ? t.nome : 'Ritaglio', dove: due ? (t.verso === 'v' ? 'sul telefono' : 'sugli schermi larghi') : '',
    minima: t.larghezze[0], massima: t.larghezze[t.larghezze.length - 1],
  }));
  ritaglia(img, url, async (tagli, alt) => {
    const modulo = new FormData();
    modulo.append('alt', alt);
    for (const [i, t] of q.ritagli.entries()) await comprimi(img, tagli[i], { forma: t.forma, larghezze: t.larghezze, modulo, prefisso: `${t.verso}-`, peso: PESO_FILE });
    return api(`sezioni/foto/${enc(q.id)}`, { corpo: modulo });
  }, () => { avviso('Foto caricata. La pagina è già aggiornata.'); ridisegna().catch(errore); }, {
    // (il titolo non dice quanti passi: li conta la riga sotto, «1 di 3 · Schermi larghi», con la descrizione)
    passi, descrizione: DESCRIZIONE, titolo: 'Ritaglia la foto',
  });
}

/** «Cosa si vede nella foto»: una finestra con la frase. */
function descrizione(q, x, ridisegna) {
  const id = `alt-${Math.random().toString(36).slice(2, 8)}`;
  const campo = h('textarea', { id, rows: '3', maxlength: String(DESCRIZIONE.max), autocomplete: 'off', spellcheck: 'true' });
  campo.value = x.alt || '';
  const err = h('p', { class: 'g-campo__errore', role: 'alert', hidden: true });
  const form = h('form', { class: 'g-modulo', novalidate: true },
    h('div', { class: 'g-campo g-campo--largo' },
      h('label', { class: 'g-campo__etichetta', for: id }, DESCRIZIONE.etichetta), campo, err,
      h('p', { class: 'g-campo__aiuto' }, DESCRIZIONE.aiuto)),
    h('div', { class: 'g-modulo__tasti' }, tasto('Annulla', () => f.chiudi(), { tipo: 'chiaro' }), h('button', { type: 'submit', class: 'g-tasto' }, 'Salva')));
  seguiModifiche(form);
  campo.addEventListener('input', () => { err.hidden = true; campo.removeAttribute('aria-invalid'); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = campo.value.replace(/\s+/g, ' ').trim();
    if (v.length < 3) { err.textContent = 'Scrivi cosa si vede nella foto: serve a chi non la vede e a Google.'; err.hidden = false; campo.setAttribute('aria-invalid', 'true'); campo.focus(); return; }
    const invia = form.querySelector('[type="submit"]');
    invia.disabled = true;
    try {
      await api(`sezioni/foto/${enc(q.id)}`, { metodo: 'PUT', corpo: { alt: v } });
      salvato(form);
      f.chiudi();
      avviso(SALVATO);
      await ridisegna();
    } catch (e2) {
      invia.disabled = false;
      if (e2?.campo === 'alt') { err.textContent = e2.frase || e2.message; err.hidden = false; campo.focus(); } else errore(e2);
    }
  });
  const f = finestra('Cosa si vede nella foto', form);
  campo.focus();
}

/** «Torna alla foto di partenza» (o, per la foto al posto del video, «Togli la foto»): una conferma, poi via. */
async function torna(q, x, stato, ridisegna) {
  const fondo = !x.partenza;
  const dettaglio = fondo
    ? `${stato.apertura === 'foto' ? 'In cima alla pagina iniziale torna il video. ' : ''}${x.cambiata ? 'La foto caricata si cancella. Non si può annullare.' : ''}`
    : `Sul sito torna la foto di prima, con la sua descrizione.${x.cambiata ? ' La foto caricata si cancella. Non si può annullare.' : ''}`;
  const si = await conferma(fondo ? 'Togliere la foto?' : 'Tornare alla foto di partenza?', { si: fondo ? 'Togli la foto' : 'Torna alla foto di partenza', dettaglio: dettaglio.trim() });
  if (!si) return;
  try {
    await api(`sezioni/foto/${enc(q.id)}`, { metodo: 'DELETE' });
    avviso(SALVATO);
    await ridisegna();
  } catch (e) { errore(e); }
}
