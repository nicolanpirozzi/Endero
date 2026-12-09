// La pagina del backoffice (/gestione/): l'accesso con l'email e il codice di 6 cifre, poi le sezioni. L'indirizzo
// dice dove si è (#/ordini/12): il tasto Indietro del browser torna alla schermata di prima, e un link si può mandare.
// Con qualcosa di scritto e non salvato, prima di cambiare schermata si chiede (kit.js, lasciare()).
import { h, metti, api, quandoEsce, quandoRiprova, ErroreApi, errore, icona, attesa, apri, vai, lasciare, rimetti, chiudiFinestre, togliErrori } from './kit.js';
import { SEZIONI } from './sezioni/index.js';

const radice = document.getElementById('gestione');
let io = null;

// ------------------------------------------------------------------ accesso

function accesso() {
  io = null;
  document.title = 'Entra · Gestione Endero';
  const email = h('input', { id: 'accesso-email', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, placeholder: 'nome@esempio.it', spellcheck: 'false', autocapitalize: 'off' });
  const codice = h('input', { id: 'accesso-codice', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: 6, placeholder: '000000', class: 'g-codice' });
  const frase = h('p', { class: 'g-accesso__frase', role: 'status' });
  const sbaglio = h('p', { class: 'g-campo__errore', role: 'alert', hidden: true });
  const tasto = h('button', { type: 'submit', class: 'g-tasto g-tasto--largo' }, 'Mandami il codice');
  // sotto la casella del codice: un altro codice alla stessa email, o un'altra email
  const ancora = h('button', { type: 'button', class: 'g-link' }, 'Mandami un altro codice');
  const cambia = h('button', { type: 'button', class: 'g-link' }, 'Cambia email');
  const altro = h('div', { class: 'g-accesso__altri', hidden: true }, ancora, cambia);
  const passoCodice = h('div', { class: 'g-campo', hidden: true }, h('label', { for: 'accesso-codice', class: 'g-campo__etichetta' }, 'Codice'), codice);
  const passoEmail = h('div', { class: 'g-campo' }, h('label', { for: 'accesso-email', class: 'g-campo__etichetta' }, 'Email'), email);
  let fase = 'email';
  const mostraErrore = (t) => { sbaglio.textContent = t; sbaglio.hidden = !t; };
  const vaiCodice = (di = 'un codice') => {
    fase = 'codice';
    passoEmail.hidden = true; passoCodice.hidden = false; altro.hidden = false;
    frase.textContent = `Ti abbiamo mandato ${di} a ${email.value.trim()}. Scrivilo qui.`;
    tasto.textContent = 'Entra';
    codice.value = '';
    codice.focus();
  };
  // un altro codice: se è passato meno di un minuto dal primo, il Worker lo dice («Aspetta un minuto…»)
  ancora.addEventListener('click', async () => {
    if (ancora.disabled || tasto.disabled) return;
    mostraErrore('');
    ancora.disabled = true;
    try {
      await api('accesso/codice', { corpo: { email: email.value.trim() } });
      mostraErrore('');
      vaiCodice('un altro codice');
    } catch (err) {
      mostraErrore(err instanceof ErroreApi ? err.frase : 'Qualcosa non ha funzionato. Riprova.');
    } finally {
      ancora.disabled = false;
    }
  });
  cambia.addEventListener('click', () => {
    fase = 'email';
    passoEmail.hidden = false; passoCodice.hidden = true; altro.hidden = true;
    frase.textContent = ''; mostraErrore(''); tasto.textContent = 'Mandami il codice';
    email.focus();
  });
  // il codice incollato o scritto per intero entra da solo
  codice.addEventListener('input', () => { codice.value = codice.value.replace(/\D/g, '').slice(0, 6); mostraErrore(''); if (codice.value.length === 6) modulo.requestSubmit(); });
  const modulo = h('form', { class: 'g-accesso__modulo', novalidate: true }, passoEmail, passoCodice, sbaglio, tasto, altro);
  modulo.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (tasto.disabled) return;
    mostraErrore('');
    if (fase === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { mostraErrore('Scrivi la tua email.'); email.focus(); return; }
    if (fase === 'codice' && codice.value.length !== 6) { mostraErrore('Il codice ha 6 cifre.'); codice.focus(); return; }
    tasto.disabled = true;
    const prima = tasto.textContent;
    tasto.textContent = 'Un attimo…';
    try {
      if (fase === 'email') { await api('accesso/codice', { corpo: { email: email.value.trim() } }); vaiCodice(); }
      else {
        const r = await api('accesso/entra', { corpo: { email: email.value.trim(), codice: codice.value } });
        io = { email: r.email, nome: r.nome, prova: r.prova === true };
        guscio();
      }
    } catch (err) {
      // un codice è appena partito (la pagina ricaricata dopo «Mandami il codice»): vale ancora, si scrive quello
      if (fase === 'email' && err instanceof ErroreApi && err.stato === 429 && err.campo === 'appena') {
        vaiCodice();
        frase.textContent = `Scrivi il codice che ti abbiamo appena mandato a ${email.value.trim()}.`;
        return;
      }
      mostraErrore(err instanceof ErroreApi ? err.frase : 'Qualcosa non ha funzionato. Riprova.');
      if (fase === 'codice') { codice.select(); }
    } finally {
      tasto.disabled = false;
      if (tasto.textContent === 'Un attimo…') tasto.textContent = fase === 'codice' ? 'Entra' : prima;
    }
  });
  metti(radice, h('main', { class: 'g-accesso' },
    h('div', { class: 'g-accesso__scheda' },
      h('svg', {}),
      h('h1', { class: 'g-accesso__titolo' }, 'Gestione del sito'),
      frase, modulo)));
  // il logo in cima (dal foglio di simboli della pagina)
  radice.querySelector('.g-accesso__scheda > svg').replaceWith(logo('g-accesso__logo'));
  email.focus();
}

function logo(classe) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', classe);
  s.setAttribute('viewBox', '0 0 207.8 38.5');
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', 'Endero');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#endero-scritta');
  s.append(u);
  return s;
}

// ------------------------------------------------------------------ il guscio: menu e schermata

let corpo = null, menu = null, barra = null, controllo = null;

function guscio() {
  const voci = SEZIONI.map((s) => h('a', { class: 'g-menu__voce', href: `#/${s.id}`, dataset: { sezione: s.id } }, icona(s.icona), h('span', {}, s.nome)));
  // sul telefono: in basso le sezioni principali e «Altro», che apre tutte le altre
  const principali = SEZIONI.filter((s) => s.principale);
  const altro = h('button', { type: 'button', class: 'g-barra__voce', 'aria-haspopup': 'dialog', onclick: apriAltro },
    icona('<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>'), h('span', {}, 'Altro'));
  barra = h('nav', { class: 'g-barra', 'aria-label': 'Sezioni' },
    principali.map((s) => h('a', { class: 'g-barra__voce', href: `#/${s.id}`, dataset: { sezione: s.id } }, icona(s.icona), h('span', {}, s.corto || s.nome))), altro);
  menu = h('nav', { class: 'g-menu', 'aria-label': 'Sezioni' },
    h('a', { class: 'g-menu__logo', href: '#/' }, logo('g-menu__scritta'), h('span', { class: 'g-menu__sotto' }, 'Gestione')),
    h('div', { class: 'g-menu__voci' }, voci),
    h('div', { class: 'g-menu__piede' },
      h('a', { class: 'g-menu__sito', href: '/', target: '_blank', rel: 'noopener' }, 'Vedi il sito ↗'),
      h('p', { class: 'g-menu__io' }, io?.nome || io?.email || ''),
      h('button', { type: 'button', class: 'g-link', onclick: esci }, 'Esci')));
  corpo = h('main', { class: 'g-corpo', id: 'contenuto', tabindex: '-1' });
  // (sul sito di prova una striscia in cima: dati finti, niente arriva ai clienti)
  const prova = io?.prova ? h('p', { class: 'g-prova', role: 'note' }, h('strong', {}, 'Sito di prova'), ' · ordini e richieste finti: niente arriva ai clienti') : null;
  metti(radice, h('div', { class: 'g-guscio' }, prova, menu, corpo, barra));
  mostra();
}

// (le voci sono link: vai() chiude il foglio prima di cambiare schermata, e Indietro lo chiude senza cambiarla)
// Solo le sezioni che non stanno già nella barra in basso (il foglio si apre da lì), e in fondo, sempre in vista anche
// sui telefoni bassi, «Vedi il sito» ed «Esci»: se le sezioni non ci stanno, scorrono loro.
function apriAltro() {
  const d = h('dialog', { class: 'g-altro', 'aria-label': 'Altre sezioni' },
    h('div', { class: 'g-altro__dentro' },
      SEZIONI.filter((s) => !s.principale).map((s) => h('a', { class: 'g-altro__voce', href: `#/${s.id}` }, icona(s.icona), h('span', {}, s.nome)))),
    h('div', { class: 'g-altro__piede' },
      h('a', { class: 'g-altro__voce', href: '/', target: '_blank', rel: 'noopener' }, h('span', {}, 'Vedi il sito ↗')),
      h('button', { type: 'button', class: 'g-altro__voce g-altro__esci', onclick: () => esci() }, h('span', {}, `Esci (${io?.nome || io?.email || ''})`))));
  apri(d);
}

async function esci() {
  if (!(await lasciare())) return;
  chiudiFinestre();
  try { await api('accesso/esci', { corpo: {} }); } catch { /* si esce comunque */ }
  location.hash = '';
  accesso();
}

let mostrato = null;   // l'indirizzo della schermata in vista

/** La schermata dell'indirizzo (#/sezione/parti…). Le finestre e gli avvisi d'errore rimasti se ne vanno. */
async function mostra() {
  if (!io || !corpo) return;
  mostrato = location.hash;
  chiudiFinestre();
  togliErrori();
  const [id = '', ...parti] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((x) => decodeURIComponent(x));
  const s = SEZIONI.find((x) => x.id === id) || SEZIONI[0];
  for (const a of document.querySelectorAll('[data-sezione]')) { if (a.dataset.sezione === s.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  document.title = `${s.nome} · Gestione Endero`;
  controllo?.abort();
  controllo = new AbortController();
  const dove = h('div', { class: 'g-schermata' });
  metti(corpo, dove);
  corpo.scrollTop = 0;
  scrollTo(0, 0);
  try {
    await s.mostra(dove, { parti, segnale: controllo.signal, io, vai });
  } catch (e) {
    if (e?.name !== 'AbortError') { errore(e); }
  }
}
// Indietro o Avanti del browser (i link passano da vai(), che ha già chiesto): con qualcosa di non salvato prima si
// chiede, e «Resta» rimette l'indirizzo della schermata in vista
addEventListener('hashchange', async () => {
  if (!io || !corpo || location.hash === mostrato) return;
  if (!(await lasciare())) { rimetti(mostrato); return; }
  mostra();
});
quandoEsce(() => { if (io) accesso(); }, () => io?.email || '');
quandoRiprova(() => mostra());

// ------------------------------------------------------------------ avvio: già dentro?
(async () => {
  try {
    const r = await attesa(radice, api('accesso/io'), 'Un attimo…');
    io = { email: r.email, nome: r.nome, prova: r.prova === true };
    guscio();
  } catch {
    accesso();
  }
})();
