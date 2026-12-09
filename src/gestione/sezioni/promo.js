// Backoffice, «Promo e barra» (proprietario, 2026-12-08, punto 19 della direzione creativa): la promo sulle camicie
// (da quante camicie, quanto sconto, dal giorno, fino al giorno) e la barra in cima a ogni pagina del sito. Una promo
// sola alla volta: «Nuova promo» svuota nome e date, e si salva al posto di quella di prima. «Togli la promo» spegne
// promo e barra in un tocco (dal 2026-12-09): restano scritte, per riaccenderle. API in
// worker/gestione/configuratore.mjs (configuratore/promo).
import { h, api, attesa, testa, tasto, pillola, scheda, modulo, errore, avviso, metti, conferma, lasciare, ErroreApi } from '../kit.js';
import { ICONE } from './icone.js';
import { confermaCambi } from './configuratore.js';
import { NIENTE, rigaLunga, adatta } from './comune.js';

const STATI = { spenta: ['Spenta', 'grigio'], programmata: ['Programmata', 'giallo'], in_corso: ['In corso', 'verde'], finita: ['Finita', 'grigio'] };
const GIORNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const GIORNO_ANNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** '2027-01-06' → «6 gennaio» (con l'anno: «6 gennaio 2027»). */
const giorno = (g, anno = false) => (/^\d{4}-\d{2}-\d{2}$/.test(g || '') ? (anno ? GIORNO_ANNO : GIORNO).format(new Date(`${g}T12:00:00Z`)) : '');
const annulla = () => Object.assign(new Error('annullato'), { name: 'AbortError' });
// con la barra accesa la frase corta serve: sul telefono la frase intera non ci sta e si leggerebbe tagliata a metà
// parola (revisione dal telefono del 2026-12-09; la stessa frase nel Worker, worker/gestione/configuratore.mjs)
const BREVE_VUOTA = 'Da riempire: sul telefono la frase intera non ci sta.';
// e se frase corta e invito corto insieme non ci stanno sulla riga del telefono, la frase si leggerebbe a metà
// («Ordina 5…»: seconda verifica dal telefono del 2026-12-09). Si misura solo qui: il Worker non ha i caratteri
const NON_CI_STA = 'Sul telefono non ci sta tutta: accorcia la frase corta o l\'invito corto.';

/** Una riga sullo stato della promo, in parole. */
function riassunto(p, stato) {
  if (stato === 'spenta') return 'Non vale, e la barra non si vede.';
  if (stato === 'finita') return `È finita il ${giorno(p.al, true)}. Per una nuova, cambia le date.`;
  const quanto = `−${p.sconto}% da ${p.da} camicie`;
  if (stato === 'programmata') return `${quanto}, dal ${giorno(p.dal, true)} al ${giorno(p.al, true)}.`;
  return `${quanto}, fino al ${giorno(p.al, true)} compreso.`;
}

export default {
  id: 'promo',
  nome: 'Promo e barra',
  icona: ICONE.promo,
  async mostra(dove, { segnale }) {
    const corpo = h('div', { class: 'gc' });
    let m = null;
    const nuova = () => {
      if (!m) return;
      const c = (n) => m.caselle.get(n).casella;
      const vecchio = c('nome').value;
      if (c('etichetta').value === vecchio) c('etichetta').value = '';
      if (c('scadenza').value === `Fino al ${giorno(c('al').value)}`) c('scadenza').value = '';
      c('nome').value = ''; c('dal').value = ''; c('al').value = '';
      c('attiva').checked = true;
      ricorda();
      anteprima();
      c('nome').focus();
      avviso('Scrivi nome e date, poi Salva.');
    };
    // Togli la promo: spenta la promo e spenta la barra, con il resto com'è salvato (ciò che è scritto e non salvato
    // prima si chiede, come uscendo)
    let salvata = null, togliendo = false;
    const togli = async () => {
      if (!m || !salvata || togliendo) return;
      if (!salvata.attiva && !salvata.barra) { avviso('La promo è già tolta.'); return; }
      if (!(await lasciare(m.el))) return;
      if (!(await conferma('Togliere la promo?', { si: 'Togli', dettaglio: 'Lo sconto e la barra spariscono subito dal sito.' }))) return;
      togliendo = true;
      try {
        const fatto = await api('configuratore/promo', { metodo: 'PUT', corpo: { ...salvata, attiva: false, barra: false } });
        riempi(fatto.promo);
        disegnaStato(fatto.promo, fatto.stato);
        avviso('Promo tolta');
      } catch (e) { errore(e); } finally { togliendo = false; }
    };
    dove.append(testa('Promo e barra', {
      sotto: 'Lo sconto sulle camicie e la barra in cima al sito.',
      tasti: [tasto('Togli la promo', togli, { tipo: 'chiaro' }), tasto('Nuova promo', nuova, { tipo: 'chiaro' })],
    }), corpo);

    let r;
    try { r = await attesa(corpo, api('configuratore/promo', { segnale })); } catch (e) { errore(e); return; }
    salvata = r.promo;
    const max = r.barra_massimi || {};
    const stato = h('div', { class: 'gc-stato' });
    const disegnaStato = (p, s) => metti(stato, pillola(...STATI[s]), h('p', { class: 'gc-frase' }, riassunto(p, s)));
    disegnaStato(r.promo, r.stato);

    const barraFinta = h('p', { class: 'gc-barra', 'aria-hidden': 'true' });
    // e la riga del telefono (larga al più 360 punti): sconto, frase corta e invito corto
    const barraTelefono = h('p', { class: 'gc-barra gc-barra--telefono', 'aria-hidden': 'true' });
    // la stessa riga, larga come la barra del sito su un telefono di 360 punti e fuori dalla vista: dice se la frase
    // corta ci sta tutta (l'anteprima sopra è larga quanto la scheda, sul telefono anche meno di 360)
    const misura = h('p', { class: 'gc-barra gc-barra--telefono gc-barra--misura', 'aria-hidden': 'true' });
    const avvisoTelefono = h('p', { class: 'gc-avviso-telefono', role: 'status', hidden: true }, NON_CI_STA);
    m = modulo([
      { tipo: 'sezione', etichetta: 'Promo' },
      { nome: 'attiva', etichetta: 'Promo accesa', tipo: 'interruttore', largo: true },
      { nome: 'nome', etichetta: 'Nome', tipo: 'testo', obbligatorio: true, max: 40, segnaposto: 'Promo Natale' },
      { nome: 'sconto', etichetta: 'Sconto (%)', tipo: 'numero', obbligatorio: true, max: 2 },
      { nome: 'da', etichetta: 'Da quante camicie', tipo: 'numero', obbligatorio: true, max: 4 },
      { nome: 'dal', etichetta: 'Dal giorno', tipo: 'data', aiuto: 'Vuoto: da subito.' },
      { nome: 'al', etichetta: 'Fino al giorno (compreso)', tipo: 'data', obbligatorio: true },
      { tipo: 'sezione', etichetta: 'Barra in cima al sito' },
      { nome: 'barra', etichetta: 'Barra accesa', tipo: 'interruttore', aiuto: 'Si vede solo mentre la promo è in corso.', largo: true },
      { nome: 'etichetta', etichetta: 'Etichetta', tipo: 'testo', max: max.etichetta || 30 },
      { nome: 'testo', etichetta: 'Frase', tipo: 'area', righe: 1, max: max.testo || 90, largo: true },
      { nome: 'scadenza', etichetta: 'Scadenza', tipo: 'testo', max: max.scadenza || 30 },
      { nome: 'breve', etichetta: 'Frase corta sul telefono', tipo: 'testo', max: max.breve || 30, aiuto: 'Si legge sul telefono, al posto della frase.' },
      { nome: 'invito', etichetta: 'Invito al configuratore', tipo: 'testo', max: max.invito || 40 },
      { nome: 'invito_breve', etichetta: 'Invito corto sul telefono', tipo: 'testo', max: max.invito_breve || 20 },
    ], r.promo, {
      scritta: 'Salva',
      salva: async () => {
        const v = m.valori();
        for (const nome of m.caselle.keys()) m.segna(nome, '');
        if (v.barra && !v.breve) throw new ErroreApi(BREVE_VUOTA, 422, 'breve');
        if (v.barra && nonCiSta()) throw new ErroreApi(NON_CI_STA, 422, 'breve');
        // i numeri come sono scritti: i controlli li fa il Worker
        const corpoPut = { ...v, da: m.caselle.get('da').casella.value.trim(), sconto: m.caselle.get('sconto').casella.value.trim() };
        const prova = await api('configuratore/promo', { metodo: 'PUT', corpo: { ...corpoPut, prova: true } });
        if (!prova.cambi.length) { m.salvato(); avviso(NIENTE); throw annulla(); }
        if (!(await confermaCambi('Salvare la promo?', prova.cambi))) throw annulla();
        const fatto = await api('configuratore/promo', { metodo: 'PUT', corpo: corpoPut });
        salvata = fatto.promo;
        disegnaStato(fatto.promo, fatto.stato);
        ricorda();
      },
    });
    const c = (n) => m.caselle.get(n).casella;
    // (la frase della barra è lunga: va a capo e si rilegge intera)
    rigaLunga(c('testo'));

    // la barra come si vedrà (in piccolo), e i testi che seguono nome, numeri e data quando dicevano quelli di prima
    function anteprima() {
      const s = c('sconto').value.trim();
      metti(barraFinta,
        h('span', { class: 'gc-barra__sconto' }, `−${s || '…'}%`),
        h('span', { class: 'gc-barra__etichetta' }, c('etichetta').value),
        h('span', {}, c('testo').value),
        h('span', { class: 'gc-barra__scadenza' }, c('scadenza').value),
        h('span', { class: 'gc-barra__invito' }, c('invito').value));
      // (senza la frase corta il sito mostra la frase intera, con i puntini se non ci sta: src/parti/telaio.mjs)
      for (const riga of [barraTelefono, misura]) {
        metti(riga,
          h('span', { class: 'gc-barra__sconto' }, `−${s || '…'}%`),
          h('span', { class: 'gc-barra__breve' }, c('breve').value.trim() || c('testo').value),
          h('span', { class: 'gc-barra__invito' }, c('invito_breve').value));
      }
      for (const b of [barraFinta, barraTelefono]) b.classList.toggle('gc-barra--spenta', !(c('barra').checked && c('attiva').checked));
      avvisoTelefono.hidden = !(c('barra').checked && nonCiSta());
    }
    // la frase corta scritta, sulla riga del telefono, finisce con i puntini (vuota: lo dice già BREVE_VUOTA)
    function nonCiSta() {
      if (!misura.isConnected || !c('breve').value.trim()) return false;
      const frase = misura.querySelector('.gc-barra__breve');
      return !!frase && frase.scrollWidth > frase.clientWidth + 1;
    }
    // il modulo com'è salvato (dopo «Togli la promo»): niente da salvare, niente da chiedere uscendo
    function riempi(p) {
      salvata = p;
      for (const [nome, { c: campo, casella }] of m.caselle) {
        if (!(nome in p)) continue;
        if (campo.tipo === 'interruttore') casella.checked = !!p[nome]; else casella.value = p[nome] ?? '';
        m.segna(nome, '');
      }
      ricorda();
      adatta(c('testo'));
      anteprima();
      m.el.dispatchEvent(new Event('change'));
      m.salvato();
    }
    let ultimo = {};
    function ricorda() { ultimo = { nome: c('nome').value, da: c('da').value.trim(), sconto: c('sconto').value.trim(), al: c('al').value }; }
    const sostituisci = (nomi, da, a) => { for (const n of nomi) c(n).value = c(n).value.replace(da, a); };
    const segui = () => {
      const ora = { nome: c('nome').value, da: c('da').value.trim(), sconto: c('sconto').value.trim(), al: c('al').value };
      if (ora.nome !== ultimo.nome && c('etichetta').value === ultimo.nome) c('etichetta').value = ora.nome.slice(0, max.etichetta || 30);
      // (i numeri si ricordano solo quando sono numeri: scrivendo una cifra alla volta la casella passa da vuota)
      const numero = (x) => /^\d+$/.test(x);
      if (numero(ora.da) && numero(ultimo.da) && ora.da !== ultimo.da) sostituisci(['testo', 'breve'], new RegExp(`\\b${ultimo.da}(?= camici)`), ora.da);
      if (numero(ora.sconto) && numero(ultimo.sconto) && ora.sconto !== ultimo.sconto) sostituisci(['testo', 'breve'], new RegExp(`\\b${ultimo.sconto}%`), `${ora.sconto}%`);
      if (ora.al !== ultimo.al && ora.al && (!c('scadenza').value || c('scadenza').value === `Fino al ${giorno(ultimo.al)}`)) c('scadenza').value = `Fino al ${giorno(ora.al)}`;
      ultimo = { ...ora, da: numero(ora.da) ? ora.da : ultimo.da, sconto: numero(ora.sconto) ? ora.sconto : ultimo.sconto, al: ora.al || ultimo.al };
      adatta(c('testo'));
      anteprima();
    };
    m.el.addEventListener('input', segui);
    m.el.addEventListener('change', segui);
    ricorda();
    anteprima();
    // l'anteprima sta in fondo ai campi, sopra «Salva»
    m.el.insertBefore(h('div', { class: 'gc-anteprima' }, h('p', { class: 'gc-frase' }, 'Così la barra:'), barraFinta,
      h('p', { class: 'gc-frase' }, 'Sul telefono:'), barraTelefono, avvisoTelefono, misura), m.el.querySelector('.g-modulo__tasti'));
    metti(corpo, scheda('', stato), scheda('', m.el));
    // (la misura vuole la riga nella pagina e i caratteri arrivati)
    anteprima();
    document.fonts?.ready.then(() => { if (misura.isConnected) anteprima(); });
  },
};
