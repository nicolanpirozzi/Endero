// Backoffice, «Pagine del sito» (proprietario, 2026-12-09: «Tutto quello che è presente sul sito può essere…
// aggiornato, modificato e cancellato»). Tutti i testi delle pagine, pagina per pagina e sezione per sezione, nell'ordine
// in cui si vedono sul sito: in cima «Come appare su Google», poi le sezioni; le domande frequenti dentro la loro pagina.
// Un tocco su un testo apre una finestra per cambiarlo. Film dell'apertura, camicia 3D, prodotti e camicia su misura
// stanno altrove. L'elenco delle pagine e delle sezioni: src/sezioni-sito.mjs; i testi: worker/gestione/sito-testi.mjs;
// API: worker/gestione/sito.mjs (testi, domande).
//
//   #/testi                     le pagine, per gruppi
//   #/testi/<pagina>            una pagina: Google, poi le sezioni con i loro testi
//   #/testi/domande/<pagina>    (indirizzo di prima) la pagina, sulle sue domande frequenti
//
// Ogni scheda di sezione tiene due posti vuoti, per chi aggiunge l'interruttore «Mostra sul sito» e le foto:
// `[data-posto="mostra"]` accanto al titolo e `[data-posto="foto"]` sotto i testi (vedi src/sezioni-sito.mjs).
import { h, api, attesa, testa, tasto, scheda, elenco, modulo, finestra, conferma, avviso, errore, metti, vuoto, pillola, ErroreApi, seguiModifiche, salvato } from '../kit.js';
import { ICONE } from './icone.js';
import { NIENTE, rigaLunga, adatta } from './comune.js';
import { arricchisci } from './sezioni-foto.js';

const apriPagina = (indirizzo, scritta = 'Apri la pagina ↗') => h('a', { class: 'g-tasto g-tasto--chiaro', href: indirizzo, target: '_blank', rel: 'noopener' }, scritta);
const SALVATO = 'Salvato. La pagina è già aggiornata.';
// le parentesi quadre dei testi da confermare (sul sito colorano il testo di giallo): qui non si vedono, e salvando
// il testo è confermato
const PARENTESI = /\[\[|\]\]/;
const pulito = (s) => String(s ?? '').replace(/\[\[|\]\]/g, '');
// come il Worker legge un testo (worker/gestione/base.mjs, testo): niente a capo, niente spazi in cima e in fondo
const comeSalvato = (s) => String(s ?? '').normalize('NFC').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
const plurale = (n, uno, tanti) => `${n} ${n === 1 ? uno : tanti}`;

export default {
  id: 'testi',
  nome: 'Pagine del sito',
  icona: ICONE.testi,
  async mostra(dove, { parti, segnale }) {
    if (parti[0] === 'domande' && parti[1]) return pagina(dove, parti[1], segnale, 'domande');
    if (parti[0]) return pagina(dove, parti[0], segnale);
    return indice(dove, segnale);
  },
};

// ------------------------------------------------------------------ l'elenco delle pagine

async function indice(dove, segnale) {
  const corpo = h('div');
  dove.append(testa('Pagine del sito', { sotto: 'Tocca una pagina per cambiarne i testi.' }), corpo);
  try {
    const t = await attesa(corpo, api('sito/testi', { segnale }));
    metti(corpo, t.gruppi.map((g) => {
      const pagine = t.pagine.filter((p) => p.gruppo === g.id);
      if (!pagine.length) return null;
      return scheda(g.nome, g.avviso ? h('p', { class: 'g-testi-avviso' }, g.avviso) : null, elenco(pagine.map((p) => ({
        titolo: p.nome, href: `#/testi/${p.id}`,
        sotto: [plurale(p.quanti, 'testo', 'testi'), p.cambiati ? `${p.cambiati} cambiat${p.cambiati === 1 ? 'o' : 'i'}` : ''].filter(Boolean).join(' · '),
        pillola: p.ricontrolla ? pillola('Ricontrolla', 'giallo') : p.cambiati ? pillola('Cambiati', 'blu') : null,
      }))));
    }));
  } catch (e) { errore(e); }
}

// ------------------------------------------------------------------ una pagina

async function pagina(dove, id, segnale, verso = '') {
  const corpo = h('div');
  dove.append(corpo);
  let p, d;
  try {
    [p, d] = await attesa(corpo, Promise.all([api(`sito/testi/${encodeURIComponent(id)}`, { segnale }).then((x) => x.pagina), api('sito/domande', { segnale })]));
  } catch (e) {
    if (e instanceof ErroreApi && e.stato === 404) { metti(corpo, testa('Pagine del sito', { indietro: 'testi' }), vuoto('Questa pagina non c\'è.')); return; }
    errore(e); return;
  }
  const scatole = new Map();
  const google = h('div');
  // dopo un salvataggio: la pagina com'è adesso, senza perdere il punto in cui si era
  const ricarica = async (fuoco) => {
    p = (await api(`sito/testi/${encodeURIComponent(id)}`)).pagina;
    disegna();
    corpo.querySelector(`[data-testo="${CSS.escape(fuoco)}"]`)?.focus({ preventScroll: true });
  };
  const elencoTesti = (testi, sezione) => (testi.length ? h('ul', { class: 'g-testi' }, testi.map((t) => h('li', {}, riga(t, () => apriTesto(t, p, sezione, ricarica))))) : null);
  const titoloGoogle = p.gruppo === 'servizio' ? 'Nella scheda del browser' : 'Come appare su Google';
  function disegna() {
    metti(google, p.gruppo === 'servizio' ? null : anteprimaGoogle(p), elencoTesti(p.google, titoloGoogle));
    for (const s of p.sezioni) metti(scatole.get(s.id), elencoTesti(s.testi, s.nome));
  }
  const sezioni = p.sezioni.map((s) => {
    scatole.set(s.id, h('div'));
    const dom = s.domande && d.pagine.find((x) => x.id === s.domande);
    return h('section', { class: 'g-scheda g-sezione', id: `sezione-${s.id}`, dataset: { sezione: s.id } },
      h('div', { class: 'g-sezione__testa' },
        h('h2', { class: 'g-scheda__titolo' }, s.nome),
        h('div', { class: 'g-sezione__posto', dataset: { posto: 'mostra' }, hidden: true })),
      s.ancheIn.length ? h('p', { class: 'g-sezione__nota' }, `Si vede anche in: ${s.ancheIn.join(', ')}.`) : null,
      s.nota ? h('p', { class: 'g-sezione__nota' }, s.nota) : null,
      scatole.get(s.id),
      h('div', { class: 'g-sezione__posto', dataset: { posto: 'foto' }, hidden: true }),
      dom ? domande(dom, d) : null);
  });
  disegna();
  metti(corpo,
    testa(p.nome, { indietro: 'testi', sotto: 'Tocca un testo per cambiarlo. La pagina cambia appena salvi.', tasti: [apriPagina(p.apri, p.gruppo === 'tutte' ? 'Apri il sito ↗' : 'Apri la pagina ↗')] }),
    p.avviso ? h('p', { class: 'g-testi-avviso' }, p.avviso) : null,
    p.google.length ? h('section', { class: 'g-scheda g-sezione', dataset: { sezione: 'google' } }, h('h2', { class: 'g-scheda__titolo' }, titoloGoogle), google) : null,
    sezioni);
  // l'interruttore «Mostra sul sito» e le foto (sezioni-foto.js): prima di andare alla sezione chiesta, che scende
  await arricchisci(corpo, p, segnale);
  if (verso) corpo.querySelector(`[data-sezione="${CSS.escape(verso)}"]`)?.scrollIntoView({ block: 'start' });
}

/** L'anteprima del risultato su Google: indirizzo, titolo, descrizione (`cambi`: { id: testo } mentre si scrive). */
function anteprimaGoogle(p, cambi = {}) {
  const v = (tipo) => { const t = p.google.find((x) => x.tipo === tipo); return t ? pulito(t.id in cambi ? cambi[t.id] : t.valore) : ''; };
  const titolo = v('google_titolo');
  if (!titolo) return null;
  const pezzi = p.indirizzo.split('/').filter(Boolean);
  const indirizzo = [String(p.dominio || '').replace(/^https?:\/\//, ''), ...pezzi].join(' › ');
  return h('div', { class: 'g-google', role: 'img', 'aria-label': `Su Google: ${titolo}` },
    h('p', { class: 'g-google__indirizzo' }, indirizzo),
    h('p', { class: 'g-google__titolo' }, titolo),
    v('google_descrizione') ? h('p', { class: 'g-google__descrizione' }, v('google_descrizione')) : null);
}

/** Una riga che si tocca: nome, testo com'è sul sito, e i segni (cambiato, da confermare, da ricontrollare). */
function riga(t, apri) {
  const vuota = !t.valore;
  const daConfermare = t.daConfermare && !t.cambiato && !t.ricontrolla;
  const segni = [
    t.ricontrolla ? pillola('Ricontrolla', 'giallo') : null,
    t.nonSiVede ? pillola('Non si vede', 'giallo') : null,
    t.cambiato ? pillola('Cambiato', 'blu') : null,
    daConfermare ? pillola('Da confermare', 'giallo') : null,
    t.ancheIn.length ? h('span', { class: 'g-testo__anche' }, `Si vede anche in: ${t.ancheIn.join(', ')}`) : null,
  ].filter(Boolean);
  return h('button', { type: 'button', class: 'g-testo', dataset: { testo: t.id }, onclick: apri },
    h('span', { class: 'g-testo__nome' }, t.nome),
    h('span', { class: `g-testo__valore${vuota ? ' g-testo__valore--vuoto' : ''}` }, vuota ? 'Vuoto: sul sito non si vede' : pulito(t.valore)),
    segni.length ? h('span', { class: 'g-testo__segni' }, segni) : null);
}

/** I controlli del Worker (worker/gestione/sito.mjs, controllaTesto), qui prima di mandare. */
function controlla(t, v) {
  if (!v) return t.facoltativo ? '' : 'Da riempire.';
  if (/[<>]/.test(v)) return 'Solo testo: senza < e >.';
  if (PARENTESI.test(v)) return 'Togli le parentesi quadre: sul sito colorano il testo di giallo.';
  if (/[{}]/.test(v)) return 'Solo testo: senza { e }.';
  if (v.length < t.min) return `Almeno ${t.min} caratteri (ora ${v.length}).`;
  if (v.length > t.max) return `Al più ${t.max} caratteri (ora ${v.length}).`;
  if (t.tipo === 'google_titolo' && !/endero/i.test(v)) return 'Il titolo deve dire «Endero».';
  return '';
}

// Una parola più lunga di così, in un testo corto (titoli, nomi, tasti), sul telefono può andare a capo a metà o uscire
// dal suo riquadro (verifica del 2026-12-09, «Personalizzazione» nei titoli grandi): la finestra lo dice, senza
// fermare il salvataggio. Le parole più lunghe dei testi di partenza hanno 13 lettere.
const PAROLA_LUNGA = /\p{L}{14,}/u;

/** Una casella della finestra di un testo `t`: il contatore, l'errore sotto, gli aiuti. */
function campoTesto(t, p) {
  const cid = `t-${t.id.replace(/[^a-z0-9]+/gi, '-')}`;
  const c = { t, partenza: pulito(t.partenza), allaPartenza: false };
  // da ricontrollare: nella casella il testo salvato (sul sito ora c'è quello di partenza nuovo)
  c.iniziale = t.ricontrolla ? pulito(t.salvato) : pulito(t.valore);
  c.daConfermare = t.daConfermare && !t.cambiato && !t.ricontrolla;
  c.casella = rigaLunga(h('textarea', {
    id: cid, class: t.area ? 'g-testo__casella--area' : null, maxlength: t.max + 40, autocomplete: 'off', spellcheck: 'true',
    'aria-describedby': `${cid}-errore ${cid}-aiuto`,
  }, c.iniziale));
  const conta = h('span', { class: 'g-testi-conta', 'aria-live': 'polite' });
  const err = h('p', { class: 'g-campo__errore', id: `${cid}-errore`, hidden: true });
  // (una parola lunga: un consiglio, che cambia mentre si scrive)
  const lunga = t.tipo === 'testo' && !t.area ? h('p', { class: 'g-testo__nota g-testo__nota--giallo', hidden: true, dataset: { parolaLunga: '' } }) : null;
  c.valore = () => comeSalvato(c.casella.value);
  c.misura = () => {
    const v = c.valore(), n = v.length;
    conta.textContent = `${n}/${t.max}`;
    conta.classList.toggle('g-testi-conta--fuori', n > t.max || (n > 0 && n < t.min) || (!n && !t.facoltativo));
    const parola = lunga && (v.match(PAROLA_LUNGA) || [])[0];
    if (lunga) { lunga.hidden = !parola; lunga.textContent = parola ? `«${parola}» è una parola lunga: sul telefono può andare a capo a metà. Se puoi, usane una più corta.` : ''; }
  };
  c.segna = (frase) => {
    err.textContent = frase; err.hidden = !frase;
    if (frase) c.casella.setAttribute('aria-invalid', 'true'); else c.casella.removeAttribute('aria-invalid');
  };
  // ciò che si manda: null torna al testo di partenza
  c.invio = () => (c.allaPartenza && c.valore() === c.partenza ? null : c.valore());
  // niente da salvare: lo stesso testo (un testo da confermare o da ricontrollare, salvato così com'è, vale come conferma)
  c.niente = () => (c.invio() === null ? !t.cambiato && !t.ricontrolla : c.valore() === c.iniziale && !t.ricontrolla && !c.daConfermare);
  const aiuti = [
    t.nonSiVede ? h('p', { class: 'g-testo__nota g-testo__nota--giallo' }, t.nonSiVede) : null,
    t.ricontrolla ? h('p', { class: 'g-testo__nota g-testo__nota--giallo' }, h('strong', {}, 'Il testo di partenza è cambiato: ricontrollalo.'),
      ` Sul sito ora c'è: «${c.partenza || 'niente'}». Salva per rimettere il tuo, o torna al testo di partenza.`) : null,
    c.daConfermare ? h('p', { class: 'g-testo__nota g-testo__nota--giallo' }, h('strong', {}, 'Da confermare.'), ' Rileggilo e salva: così è confermato.') : null,
    t.facoltativo ? h('p', { class: 'g-testo__nota' }, 'Puoi lasciarlo vuoto: sul sito non si vede.') : null,
    t.stretto ? h('p', { class: 'g-testo__nota' }, 'Sul telefono c\'è poco spazio accanto al logo: tienila corta. Sui telefoni più piccoli una scritta più lunga di quella di partenza può finire con i puntini.') : null,
    t.ancheIn.length ? h('p', { class: 'g-testo__nota' }, `Si vede anche in: ${t.ancheIn.join(', ')}. Lì si cambia a parte.`) : null,
    t.tipo === 'google_titolo' && p.gruppo !== 'servizio' ? h('p', { class: 'g-testo__nota' }, 'Deve dire «Endero», ed essere diverso da quello delle altre pagine.') : null,
    t.tipo === 'google_descrizione' ? h('p', { class: 'g-testo__nota' }, 'Google la mostra sotto il titolo.') : null,
    lunga,
  ];
  c.nodo = h('div', { class: 'g-campo g-campo--largo', dataset: { campoTesto: t.id } },
    h('div', { class: 'g-testi-riga' }, h('label', { for: cid, class: 'g-campo__etichetta' }, t.nome), conta),
    c.casella, err,
    h('div', { id: `${cid}-aiuto` }, aiuti));
  c.casella.addEventListener('input', () => { c.segna(''); c.allaPartenza = c.allaPartenza && c.valore() === c.partenza; });
  return c;
}

/**
 * La finestra di un testo: la casella con il contatore, «Torna al testo di partenza», Salva. Le scritte dei tasti in
 * cima che vanno in coppia (`t.coppia`: l'intera e la breve, che sul telefono deve esserne la fine) stanno insieme
 * nella stessa finestra, con un Salva solo che le manda insieme: una alla volta non si potevano cambiare (verifica del
 * 2026-12-09). «Torna al testo di partenza» rimette tutte e due.
 */
function apriTesto(t, p, sezione, ricarica) {
  const tutti = [...p.google, ...p.sezioni.flatMap((x) => x.testi)];
  const coppia = t.coppia ? [t.coppia.intera, t.coppia.breve].map((id) => tutti.find((x) => x.id === id)) : [];
  const ts = coppia.length === 2 && coppia.every(Boolean) ? coppia : [t];
  const inCoppia = ts.length === 2;
  const campi = ts.map((x) => campoTesto(x, p));
  const questo = campi.find((c) => c.t.id === t.id) || campi[0];
  const torna = h('button', { type: 'button', class: 'g-link g-testi-torna' }, 'Torna al testo di partenza');
  const prova = /^google_/.test(t.tipo) && p.gruppo !== 'servizio' ? h('div', { class: 'g-testo__prova' }) : null;
  const misura = () => {
    for (const c of campi) c.misura();
    torna.hidden = campi.every((c) => c.valore() === c.partenza && (c.allaPartenza || (!c.t.cambiato && !c.t.ricontrolla)));
    if (prova) metti(prova, anteprimaGoogle(p, { [t.id]: questo.valore() }));
  };
  for (const c of campi) c.casella.addEventListener('input', misura);
  torna.addEventListener('click', () => {
    for (const c of campi) {
      c.allaPartenza = true;
      c.casella.value = c.partenza;
      c.casella.dispatchEvent(new Event('input', { bubbles: true }));
      adatta(c.casella);
    }
    questo.casella.focus();
  });
  // (le due scritte in coppia: come si leggono, con quelle di partenza come esempio)
  const spiega = inCoppia ? h('p', { class: 'g-testo__nota' },
    `Al computer si legge la scritta intera, sul telefono solo la breve: la breve deve essere la fine dell'intera, come «${campi[0].partenza}» e «${campi[1].partenza}».`) : null;
  const salva = h('button', { type: 'submit', class: 'g-tasto' }, 'Salva');
  const form = seguiModifiche(h('form', { class: 'g-modulo g-testo__modulo', novalidate: true },
    h('div', { class: 'g-modulo__campi' },
      spiega ? h('div', { class: 'g-campo g-campo--largo' }, spiega) : null,
      campi.map((c) => c.nodo),
      h('div', { class: 'g-campo g-campo--largo' }, torna, prova)),
    h('div', { class: 'g-modulo__tasti' }, salva)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (salva.disabled) return;
    let sbaglio = null;
    for (const c of campi) {
      const frase = c.invio() === null ? '' : controlla(c.t, c.valore());
      c.segna(frase);
      if (frase && !sbaglio) sbaglio = c;
    }
    // la coppia: la breve è la fine dell'intera (come la guarda il Worker, worker/gestione/sito.mjs)
    if (!sbaglio && inCoppia) {
      const [intera, breve] = campi.map((c) => (c.invio() === null ? c.partenza : c.valore()));
      if (!intera.toLowerCase().endsWith(breve.toLowerCase())) {
        sbaglio = campi[1];
        sbaglio.segna(`Sul telefono si vede solo questa: deve essere la fine della scritta intera («${intera}»).`);
      }
    }
    if (sbaglio) { sbaglio.casella.focus(); return; }
    const daMandare = campi.filter((c) => !c.niente());
    if (!daMandare.length) { salvato(form); f.chiudi(); avviso(NIENTE); return; }
    salva.disabled = true; salva.textContent = 'Salvo…';
    try {
      await api('sito/testi', { metodo: 'PUT', corpo: { valori: Object.fromEntries(daMandare.map((c) => [c.t.id, c.invio()])) } });
      salvato(form);
      f.chiudi();
      avviso(SALVATO);
      ricarica(t.id).catch(errore);
    } catch (er) {
      const c = er instanceof ErroreApi && campi.find((x) => x.t.id === er.campo);
      if (c) { c.segna(er.frase); c.casella.focus(); } else errore(er);
    } finally { salva.disabled = false; salva.textContent = 'Salva'; }
  });
  const f = finestra(sezione, form, { larga: t.area || !!prova });
  misura();
  questo.casella.focus();
}

// ------------------------------------------------------------------ le domande frequenti di una pagina

/** L'elenco delle domande frequenti, dentro la scheda della sua sezione: ogni azione salva subito. */
function domande(dati, tutte) {
  const id = dati.id;
  // il prezzo di partenza con cui il Worker ha scritto le risposte: torna con ogni salvataggio, così una cifra rimasta
  // vecchia (prezzo cambiato mentre questa pagina era aperta) si riconosce ancora come prezzo
  let prezzo = tutte.prezzo;
  const LINK = tutte.link || [];
  // vero se la risposta (come la mostra il Worker) ha il prezzo che segue quello della camicia: «A partire da <prezzo> €»,
  // la stessa regola di conSegnaposto (worker/gestione/applica-configuratore.mjs)
  const segue = (t) => {
    if (!Number.isInteger(prezzo) || prezzo <= 0) return false;
    const cifre = [String(prezzo), prezzo.toLocaleString('it-IT', { useGrouping: 'always' })].map((x) => x.replace('.', '\\.'));
    return new RegExp(`a partire da\\s+(${cifre.join('|')})(?=\\s*(€|euro\\b))`, 'i').test(String(t || ''));
  };
  let voci = dati.voci;
  let cambiate = dati.cambiate;
  let occupato = false;
  const lista = h('div', { class: 'g-domande-box' });
  const prendi = (r) => { voci = r.voci; cambiate = r.cambiate ?? cambiate; prezzo = r.prezzo ?? prezzo; };
  // per mandarle: com'erano (le voci da confermare restano con le loro parentesi, uguali a quelle di partenza)
  const daMandare = (v) => ({ domanda: v.domanda, risposta: v.risposta, ...(v.link ? { link: v.link } : {}) });

  async function manda(nuove, frase) {
    if (occupato) return false;
    occupato = true;
    lista.setAttribute('aria-busy', 'true');
    try {
      const r = await api(`sito/domande/${id}`, { metodo: 'PUT', corpo: { voci: nuove.map(daMandare), prezzo } });
      prendi(r);
      disegna();
      avviso(r.cambiati ? frase : NIENTE);
      return true;
    } finally { occupato = false; lista.removeAttribute('aria-busy'); }
  }
  const sposta = async (i, verso) => {
    const j = i + verso;
    if (j < 0 || j >= voci.length) return;
    const nuove = voci.slice();
    [nuove[i], nuove[j]] = [nuove[j], nuove[i]];
    try { await manda(nuove, 'Spostata. La pagina è già aggiornata.'); } catch (e) { errore(e); }
    lista.querySelectorAll('.g-domande__voce')[j]?.querySelector(verso < 0 ? '[data-su]' : '[data-giu]')?.focus();
  };
  const togli = async (i) => {
    const ultima = voci.length === 1;
    if (!(await conferma('Togliere questa domanda?', { si: 'Togli', dettaglio: ultima ? 'È l\'ultima: la sezione Domande frequenti sparirà da questa pagina.' : pulito(voci[i].domanda) }))) return;
    try { await manda(voci.filter((_, k) => k !== i), ultima ? 'Tolta. La pagina non ha più domande frequenti.' : 'Tolta. La pagina è già aggiornata.'); } catch (e) { errore(e); }
  };
  const nomeLink = (href) => LINK.find((l) => l.href === href)?.nome || href;
  const apri = (i) => {
    const v = i === null ? {} : voci[i];
    const scelte = [{ valore: '', nome: 'Nessun link' }, ...LINK.map((l) => ({ valore: l.href, nome: l.nome }))];
    if (v.link?.href && !scelte.some((s) => s.valore === v.link.href)) scelte.push({ valore: v.link.href, nome: pulito(v.link.testo) });
    const m = modulo([
      { nome: 'domanda', etichetta: 'Domanda', tipo: 'area', righe: 1, obbligatorio: true, max: 200, largo: true },
      { nome: 'risposta', etichetta: 'Risposta', tipo: 'area', obbligatorio: true, max: 1000, righe: 6,
        aiuto: prezzo && id !== 'rivenditori' ? `Scrivi «A partire da ${prezzo} €» e il prezzo seguirà quello della camicia.` : null },
      { nome: 'link', etichetta: 'Link sotto la risposta', tipo: 'scelta', opzioni: scelte, largo: true },
      { nome: 'scritta', etichetta: 'Scritta del link', tipo: 'testo', max: 60, largo: true, aiuto: 'Quello che si legge sul link.' },
    ], { domanda: pulito(v.domanda), risposta: pulito(v.risposta), link: v.link?.href || '', scritta: pulito(v.link?.testo) }, {
      scritta: i === null ? 'Aggiungi' : 'Salva', dopo: SALVATO,
      async salva(x) {
        for (const k of ['domanda', 'risposta', 'scritta']) if (PARENTESI.test(x[k])) throw new ErroreApi('Togli le parentesi quadre: sul sito colorano il testo di giallo.', 0, k);
        if (x.link && !x.scritta) throw new ErroreApi('Da riempire.', 0, 'scritta');
        const voce = { domanda: x.domanda, risposta: x.risposta, ...(x.link ? { link: { testo: x.scritta, href: x.link } } : {}) };
        const nuove = (i === null ? [...voci, voce] : voci.map((w, k) => (k === i ? voce : w))).map(daMandare);
        const posto = i === null ? nuove.length - 1 : i;
        // riscritta senza «A partire da <prezzo> €», la cifra non seguirebbe più il prezzo della camicia (revisione del
        // codice, 2026-12-09): si chiede, senza bloccare (una risposta può nominare altre cifre)
        if (i !== null && segue(v.risposta) && !segue(x.risposta)
          && !(await conferma('Il prezzo non seguirà più quello della camicia.', { si: 'Salva lo stesso', no: 'Torna a scrivere', pericolo: false, dettaglio: `Per farlo seguire scrivi «A partire da ${prezzo} €».` }))) {
          throw new ErroreApi(`Per far seguire il prezzo scrivi «A partire da ${prezzo} €».`, 0, 'risposta');
        }
        try {
          if (occupato) throw new ErroreApi('Un attimo: sto ancora salvando.', 0);
          occupato = true;
          prendi(await api(`sito/domande/${id}`, { metodo: 'PUT', corpo: { voci: nuove, prezzo } }));
        } catch (err) {
          // l'errore della voce `posto` va sotto la sua casella
          const m2 = err instanceof ErroreApi && /^(domanda|risposta|link|scritta)-(\d+)$/.exec(err.campo);
          if (m2 && Number(m2[2]) === posto) throw new ErroreApi(err.frase, err.stato, m2[1]);
          throw err;
        } finally { occupato = false; }
        f.chiudi(); disegna();
      },
    });
    rigaLunga(m.caselle.get('domanda').casella);
    // la scritta del link solo se c'è un link; scelto un link, la scritta parte dal nome della pagina
    const sceltaLink = m.caselle.get('link').casella, scritta = m.caselle.get('scritta').casella;
    const mostraScritta = () => { scritta.closest('.g-campo').hidden = !sceltaLink.value; };
    sceltaLink.addEventListener('change', () => {
      if (sceltaLink.value && !scritta.value.trim()) scritta.value = nomeLink(sceltaLink.value);
      mostraScritta();
    });
    mostraScritta();
    const f = finestra(i === null ? 'Nuova domanda' : 'Cambia la domanda', m.el, { larga: true });
    m.caselle.get('domanda').casella.focus();
  };
  const partenza = async () => {
    if (!(await conferma('Tornare alle domande di partenza?', { si: 'Torna', dettaglio: 'Quelle cambiate qui si perdono.' }))) return;
    try {
      prendi(await api(`sito/domande/${id}`, { metodo: 'DELETE' }));
      cambiate = false; disegna(); avviso(SALVATO);
    } catch (e) { errore(e); }
  };
  function disegna() {
    metti(lista,
      voci.length ? h('ol', { class: 'g-domande' }, voci.map((v, i) => h('li', { class: 'g-domande__voce' },
        h('div', { class: 'g-domande__testo' },
          h('p', { class: 'g-domande__domanda' }, pulito(v.domanda)),
          h('p', { class: 'g-domande__risposta' }, pulito(v.risposta)),
          v.link ? h('p', { class: 'g-domande__link' }, `Link: «${pulito(v.link.testo)}» → ${nomeLink(v.link.href)}`) : null,
          v.daConfermare ? h('p', { class: 'g-domande__segni' }, pillola('Da confermare', 'giallo')) : null),
        h('div', { class: 'g-domande__tasti' },
          h('button', { type: 'button', class: 'g-domande__freccia', 'aria-label': `Sposta su: ${pulito(v.domanda)}`, dataset: { su: '' }, disabled: i === 0, onclick: () => sposta(i, -1) }, '↑'),
          h('button', { type: 'button', class: 'g-domande__freccia', 'aria-label': `Sposta giù: ${pulito(v.domanda)}`, dataset: { giu: '' }, disabled: i === voci.length - 1, onclick: () => sposta(i, 1) }, '↓'),
          tasto('Cambia', () => apri(i), { tipo: 'chiaro piccolo' }),
          tasto('Togli', () => togli(i), { tipo: 'chiaro piccolo' })))))
        : h('p', { class: 'g-domande__nessuna' }, 'Nessuna domanda: sul sito la sezione non c\'è.'),
      h('div', { class: 'g-domande__piede' },
        tasto('Aggiungi una domanda', () => apri(null), { tipo: 'chiaro' }),
        cambiate ? h('button', { type: 'button', class: 'g-link', onclick: partenza }, 'Torna alle domande di partenza') : null));
  }
  disegna();
  return lista;
}
