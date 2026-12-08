// Backoffice, «Vendite» (proprietario, 2026-12-08: «numeri delle vendite»). API in worker/gestione/numeri.mjs.
// Incassato e ordini pagati del periodo, confrontati con il periodo prima; media, camicie, tessuti e colli più scelti,
// codici sconto, richieste per tipo. Gli ordini di prova stanno a parte, dietro «Mostra le prove»: mai mescolati.
// Le barre sono disegnate con il CSS (ordini.css), senza librerie.
import { h, api, attesa, testa, scheda, vuoto, filtri, errore, euro, metti, interruttore } from '../kit.js';
import { ICONE } from './icone.js';
import { ricordo } from './pezzi-ordini.js';

const PERIODI = [{ id: '7', nome: '7 giorni' }, { id: '30', nome: '30 giorni' }, { id: 'mese', nome: 'Questo mese' }, { id: 'anno', nome: 'Quest\'anno' }];
// (con la preposizione: «rispetto ai 7 giorni prima», «rispetto allo stesso punto del mese scorso»)
const PRIMA = { 7: 'ai 7 giorni prima', 30: 'ai 30 giorni prima', mese: 'allo stesso punto del mese scorso', anno: 'allo stesso punto dell\'anno scorso' };
const NUMERO = new Intl.NumberFormat('it-IT');
const GIORNO = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', timeZone: 'Europe/Rome' });

export default {
  id: 'numeri',
  nome: 'Vendite',
  principale: true,
  icona: ICONE.numeri,
  async mostra(dove, { segnale }) {
    const stato = ricordo.numeri;
    const zonaTesta = h('div');
    const zonaFiltri = h('div', { class: 'go-numeri-filtri' });
    const corpo = h('div', { class: 'go-numeri' });
    dove.append(zonaTesta, zonaFiltri, corpo);
    let giro = 0;
    const disegnaFiltri = () => {
      const f = filtri(PERIODI, stato.periodo, (id) => { stato.periodo = id; disegnaFiltri(); ricarica(); });
      f.setAttribute('aria-label', 'Periodo');
      const prove = h('label', { class: 'go-interruttore' },
        interruttore(stato.prove, async (acceso) => { stato.prove = acceso; await ricarica(); }, 'Mostra le prove'), h('span', {}, 'Mostra le prove'));
      metti(zonaFiltri, f, prove);
    };
    async function carica() {
      const mio = ++giro;
      const r = await attesa(corpo, api(`numeri?periodo=${encodeURIComponent(stato.periodo)}&prove=${stato.prove ? 1 : 0}`, { segnale }), 'Conto…');
      if (mio !== giro) return;
      const p = r.periodo;
      const dal = GIORNO.format(new Date(p.da)), al = GIORNO.format(new Date(p.a));
      metti(zonaTesta, testa('Vendite', { sotto: `${p.nome} · ${dal === al ? dal : `dal ${dal} al ${al}`}` }));
      metti(corpo, disegna(r));
    }
    // (anche cambiando periodo: un errore diventa la frase, mai un errore lasciato a metà)
    const ricarica = () => carica().catch((e) => { if (e?.name === 'AbortError') return; errore(e); metti(corpo, vuoto('I numeri non si sono caricati. Riprova.')); });
    disegnaFiltri();
    await ricarica();
  },
};

/** Tutta la pagina dei numeri. */
function disegna(r) {
  const { adesso: a, prima: b, prove } = r;
  const rispetto = PRIMA[r.periodo.id];
  const avviso = prove
    ? h('p', { class: 'go-avviso-prova', role: 'note' }, h('span', { class: 'g-pillola go-prova' }, 'PROVA'),
      h('span', {}, 'Solo gli ordini di prova: nessun addebito, non sono vendite.'))
    : r.altre.ordini ? h('p', { class: 'go-nota-piccola' }, `In più ${r.altre.ordini} ${r.altre.ordini === 1 ? 'ordine' : 'ordini'} di prova (${euro(r.altre.incassato)}), contati a parte: «Mostra le prove».`) : null;
  const riquadri = h('div', { class: 'go-cifre' },
    cifra('Incassato', euro(a.incassato), confronto(a.incassato, b.incassato, rispetto, euro)),
    cifra('Ordini pagati', NUMERO.format(a.ordini), confronto(a.ordini, b.ordini, rispetto, (x) => NUMERO.format(x))),
    cifra('Media per ordine', a.ordini ? euro(a.media) : '—', b.ordini ? `Prima: ${euro(b.media)}` : ''),
    cifra('Camicie vendute', NUMERO.format(a.camicie), b.camicie ? `Prima: ${NUMERO.format(b.camicie)}` : ''));
  if (!a.ordini && !b.ordini && !r.richieste.some((x) => x.n)) {
    return [avviso, riquadri, vuoto(prove ? 'Nessun ordine di prova in questo periodo.' : 'Nessuna vendita in questo periodo.')];
  }
  return [
    avviso,
    riquadri,
    scheda(r.periodo.id === 'anno' ? 'Incassato mese per mese' : 'Incassato giorno per giorno', andamento(r.andamento, r.periodo.id === 'anno')),
    h('div', { class: 'go-numeri__due' },
      scheda('Tessuti più scelti', classifica(r.tessuti, { unita: ['camicia', 'camicie'], campione: true })),
      scheda('Colli più scelti', classifica(r.colli, { unita: ['camicia', 'camicie'] }))),
    h('div', { class: 'go-numeri__due' },
      scheda('Codici sconto usati', codici(r.codici)),
      scheda('Richieste arrivate', classifica(r.richieste.filter((x) => x.n), { unita: ['richiesta', 'richieste'], vuotoFrase: 'Nessuna richiesta in questo periodo.' }))),
  ];
}

function cifra(etichetta, valore, sotto) {
  return h('section', { class: 'go-cifra' }, h('h2', { class: 'go-cifra__etichetta' }, etichetta), h('p', { class: 'go-cifra__valore' }, valore), sotto ? h('p', { class: 'go-cifra__sotto' }, sotto) : null);
}

/** «+12% rispetto a…» (verde se sale, rosso se scende). */
function confronto(x, y, rispetto, scrivi) {
  if (!y && !x) return h('span', {}, `Anche prima: ${scrivi(0)}`);
  if (!y) return h('span', { class: 'go-su' }, `Prima: ${scrivi(0)}`);
  const d = Math.round(((x - y) / y) * 100);
  if (!d) return h('span', {}, `Invariato rispetto ${rispetto}`);
  return h('span', { class: d > 0 ? 'go-su' : 'go-giu' }, `${d > 0 ? '▲ +' : '▼ −'}${Math.abs(d)}% rispetto ${rispetto} (${scrivi(y)})`);
}

/** Le colonne dell'incassato, una per giorno (o per mese). */
function andamento(secchi, perMese) {
  const massimo = Math.max(...secchi.map((s) => s.incassato), 0);
  if (!massimo) return h('p', { class: 'go-nota-piccola' }, 'Nessun incasso in questo periodo.');
  const ogni = secchi.length > 14 ? 7 : 1;
  return h('div', { class: 'go-andamento' },
    h('p', { class: 'go-andamento__massimo' }, `${perMese ? 'Il mese migliore' : 'Il giorno migliore'}: ${euro(massimo)}`),
    h('ol', { class: 'go-colonne' }, secchi.map((s, i) => {
      const pieno = h('span', { class: 'go-colonna__pieno' });
      pieno.style.setProperty('--quanto', String(Math.max(s.incassato ? 3 : 0, Math.round((s.incassato / massimo) * 100))));
      // (le date sotto: una ogni settimana contando dall'ultimo giorno, che c'è sempre)
      const scritta = (secchi.length - 1 - i) % ogni === 0;
      return h('li', { class: 'go-colonna', title: `${s.etichetta}: ${euro(s.incassato)} · ${s.ordini} ${s.ordini === 1 ? 'ordine' : 'ordini'}`, 'aria-label': `${s.etichetta}: ${euro(s.incassato) || '0 €'}, ${s.ordini} ${s.ordini === 1 ? 'ordine' : 'ordini'}` },
        h('span', { class: 'go-colonna__barra' }, pieno),
        h('span', { class: 'go-colonna__giorno', 'aria-hidden': 'true' }, scritta ? s.etichetta : ''));
    })));
}

/** Una classifica a barre orizzontali: [{ id?, nome, n }]. */
function classifica(voci, { unita = ['', ''], campione = false, vuotoFrase = 'Ancora niente in questo periodo.' } = {}) {
  if (!voci.length) return h('p', { class: 'go-nota-piccola' }, vuotoFrase);
  const massimo = Math.max(...voci.map((v) => v.n));
  return h('ol', { class: 'go-classifica' }, voci.map((v) => {
    const pieno = h('span', { class: 'go-classifica__pieno' });
    pieno.style.setProperty('--quanto', String(Math.max(4, Math.round((v.n / massimo) * 100))));
    return h('li', { class: 'go-classifica__voce' },
      campione ? h('img', { class: 'go-classifica__campione', src: `/camicia/tessuti/${encodeURIComponent(v.id)}.webp`, alt: '', loading: 'lazy', width: 36, height: 36 }) : null,
      h('span', { class: 'go-classifica__testo' },
        h('span', { class: 'go-classifica__riga' }, h('span', { class: 'go-classifica__nome' }, v.nome), h('span', { class: 'go-classifica__n' }, `${NUMERO.format(v.n)} ${v.n === 1 ? unita[0] : unita[1]}`)),
        h('span', { class: 'go-classifica__barra' }, pieno)));
  }));
}

function codici(voci) {
  if (!voci.length) return h('p', { class: 'go-nota-piccola' }, 'Nessun codice usato in questo periodo.');
  return h('ul', { class: 'go-codici' }, voci.map((c) => h('li', { class: 'go-codici__voce' },
    h('span', { class: 'go-codici__codice' }, c.codice),
    h('span', { class: 'go-codici__n' }, `${c.n} ${c.n === 1 ? 'ordine' : 'ordini'}`),
    h('span', { class: 'go-codici__sconto' }, [c.sconto ? `−${euro(c.sconto)}` : '', c.spedizione ? 'spedizione gratis' : ''].filter(Boolean).join(' · ') || '—'))));
}
