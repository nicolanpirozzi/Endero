// Backoffice, «Ordini» (proprietario, 2026-12-08: «visualizzare gli ordini»; quattro stati e un'email al cliente solo a
// «Spedito», con il numero di spedizione, o a «Pronta da ritirare»). API in worker/gestione/ordini.mjs.
//   #/ordini            l'elenco: i più nuovi in cima, filtri, ricerca, esporta in Excel, «Anche gli ordini di prova»
//   #/ordini/<numero>   la scheda: a che punto è, il cliente, la taglia, le camicie, le misure, la consegna, gli importi, le note
//                       («Modifica» su cliente, consegna e misure; «Cancella l'ordine» in fondo: proprietario, 2026-12-09)
import { h, api, attesa, testa, tasto, scheda, vuoto, dati, elenco, filtri, cercatore, conferma, finestra, avviso, errore, interruttore, data, euro, metti, ErroreApi, seguiModifiche, salvato, vai } from '../kit.js';
import { ICONE } from './icone.js';
import { provaPillola, tastiContatto, tastoEsporta, noteInterne, pillolaStato, ricordo, proveOrdini, titoloConModifica, finestraModifica, tastoCancella } from './pezzi-ordini.js';

// i filtri che stanno a parte (non sono ordini da lavorare)
const A_PARTE = ['da_pagare', 'annullati'];
const CORRIERI = ['BRT', 'GLS', 'SDA', 'Poste Italiane', 'DHL', 'UPS', 'TNT', 'FedEx'];
// la finestra di «Spedito» resta aperta almeno così dopo il tocco su Salva: il secondo tocco di un doppio tocco
// cade sul tasto spento, non sul menu in basso che c'è sotto
const APERTA_ALMENO = 500;
const SITO_DI_PROVA = 'Sito di prova: l\'email non parte.';
// la riga in cima alle finestre «Modifica»: correggere non manda email (proprietario, 2026-12-09)
const EMAIL_PARTITE = 'Le email già partite restano con i dati di prima.';
/** Una misura scritta all'italiana: 24.5 → «24,5». */
const cm = (n) => String(n).replace('.', ',');

export default {
  id: 'ordini',
  nome: 'Ordini',
  principale: true,
  icona: ICONE.ordini,
  async mostra(dove, { parti, segnale }) {
    if (parti[0]) return mostraOrdine(dove, parti[0], { segnale });
    return mostraElenco(dove, { segnale });
  },
};

// ------------------------------------------------------------------ l'elenco

async function mostraElenco(dove, { segnale }) {
  const stato = ricordo.ordini;
  const barra = h('div', { class: 'go-barra-filtri' });
  // gli ordini di prova: dentro o fuori da elenco, numeri ed esportazione (ricordato dal browser)
  const fuori = h('p', { class: 'go-prove__fuori', 'aria-live': 'polite' });
  const prove = h('div', { class: 'go-prove' },
    h('label', { class: 'go-interruttore' },
      interruttore(stato.prove, async (acceso) => { stato.prove = proveOrdini(acceso); da_capo(); }, 'Anche gli ordini di prova'), h('span', {}, 'Anche gli ordini di prova')),
    fuori);
  const corpo = h('div');
  const altro = h('div', { class: 'g-ancora' });
  const voci = [];
  let ultimo = 0;
  const domanda = (extra = {}) => new URLSearchParams({ filtro: stato.filtro, ...(stato.cerca ? { cerca: stato.cerca } : {}), prove: stato.prove ? '1' : '0', ...extra }).toString();
  const oggi = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
  dove.append(
    testa('Ordini', { tasti: [tastoEsporta(() => `ordini/esporta?${domanda()}`, () => `ordini-endero-${oggi()}.csv`)] }),
    barra,
    prove,
    cercatore('Cerca numero, nome o email', (t) => { stato.cerca = t; da_capo(); }, stato.cerca),
    corpo, altro);
  const disegnaFiltri = (lista) => {
    const f = filtri(lista, stato.filtro, (id) => { stato.filtro = id; da_capo(); });
    [...f.children].forEach((b, i) => { if (A_PARTE.includes(lista[i]?.id)) b.classList.add('go-filtro--a-parte'); });
    f.setAttribute('aria-label', 'Filtra gli ordini');
    metti(barra, f);
  };
  // (ogni nuova ricerca o filtro è un «giro»: le risposte di un giro vecchio, arrivate tardi, si buttano)
  let giro = 0;
  function da_capo() { giro++; voci.length = 0; ultimo = 0; carica(); }
  async function carica(ev) {
    const mio = giro;
    const t = ev?.currentTarget;
    if (t) { if (t.disabled) return; t.disabled = true; }
    try {
      const r = await attesa(corpo, api(`ordini?${domanda(ultimo ? { prima: ultimo } : {})}`, { segnale }));
      if (mio !== giro) return;
      disegnaFiltri(r.filtri);
      voci.push(...r.ordini);
      ultimo = r.ultimo;
      fuori.textContent = r.prove ? `${r.prove} ${r.prove === 1 ? 'ordine di prova nascosto' : 'ordini di prova nascosti'}` : '';
      const frase = stato.cerca ? 'Nessun ordine trovato.' : stato.filtro === 'tutti' ? 'Ancora nessun ordine pagato.' : 'Nessun ordine qui.';
      metti(corpo, scheda('', elenco(voci.map((o) => ({
        titolo: h('span', {}, h('span', { class: 'go-numero' }, o.numero || 'Senza numero'), ' · ', o.nome || o.email),
        sotto: [data(o.creato), `${o.quantita} ${o.quantita === 1 ? 'camicia' : 'camicie'}`, o.ritiro ? 'Ritiro in laboratorio' : o.paese && o.paese !== 'IT' ? `${o.consegna} (${o.paese})` : o.consegna].filter(Boolean).join(' · '),
        destra: euro(o.totale),
        pillola: h('span', { class: 'go-pillole' }, o.prova ? provaPillola() : null, pillolaStato(o)),
        href: `#/ordini/${encodeURIComponent(o.numero || o.id)}`,
      })), { vuotoFrase: frase })));
      metti(altro, r.altri ? tasto('Mostra altri', carica, { tipo: 'chiaro' }) : null);
    } catch (e) { errore(e); } finally { if (t) t.disabled = false; }
  }
  await carica();
}

// ------------------------------------------------------------------ la scheda

async function mostraOrdine(dove, chiave, { segnale }) {
  let r;
  try {
    r = await attesa(dove, api(`ordini/${encodeURIComponent(chiave)}`, { segnale }));
  } catch (e) {
    if (e?.name === 'AbortError') return;
    if (e?.mostrato) { dove.prepend(testa('Ordine', { indietro: 'ordini' })); return; }
    dove.append(testa('Ordine', { indietro: 'ordini' }), vuoto(e instanceof ErroreApi && e.stato === 404 ? 'Questo ordine non c\'è.' : 'L\'ordine non si è aperto. Riprova.'));
    if (!(e instanceof ErroreApi && e.stato === 404)) errore(e);
    return;
  }
  let o = r.ordine;
  const zonaStato = h('section', { class: 'g-scheda go-stato', 'aria-label': 'A che punto è' });
  const zonaTesta = h('div');
  const disegnaTesta = () => metti(zonaTesta,
    testa(o.numero || 'Ordine', { sotto: [o.cliente.nome, `ordinato ${data(o.creato).replace(/^(Oggi|Ieri)/, (x) => x.toLowerCase())}`].filter(Boolean).join(' · '), indietro: 'ordini' }),
    o.prova ? h('p', { class: 'go-avviso-prova', role: 'note' }, provaPillola(), h('span', {}, o.avvisoProva)) : null,
    o.stato === 'da_pagare' ? h('p', { class: 'go-avviso-stato' }, 'Da pagare: il cliente non ha completato il pagamento. Non va cucito.') : null,
    o.stato === 'annullato' ? h('p', { class: 'go-avviso-stato' }, 'Annullato: non va cucito.') : null);

  // a che punto è: i quattro passi, il numero di spedizione, l'email al cliente
  const disegnaStato = () => {
    const pagato = o.stato === 'pagato';
    const qui = o.passi.findIndex((p) => p.id === o.avanzamento);
    const passi = h('ol', { class: 'go-passi' }, o.passi.map((p, i) => h('li', { class: `go-passo${i < qui ? ' go-passo--fatto' : ''}${i === qui ? ' go-passo--qui' : ''}` },
      h('button', { type: 'button', class: 'go-passo__tasto', disabled: !pagato, 'aria-current': i === qui ? 'step' : null, onclick: () => cambia(p) },
        h('span', { class: 'go-passo__segno', 'aria-hidden': 'true' }, i < qui ? '' : String(i + 1)),
        h('span', { class: 'go-passo__nome' }, p.nome)))));
    const spedizione = o.tracciamento ? h('div', { class: 'go-spedizione' },
      h('div', {}, h('span', { class: 'go-etichetta' }, 'Spedizione'), h('span', { class: 'go-spedizione__numero' }, [o.corriere, o.tracciamento].filter(Boolean).join(' · '))),
      pagato ? h('button', { type: 'button', class: 'g-link', onclick: () => finestraSpedizione({ soloNumero: true }) }, 'Modifica') : null) : null;
    const passoEmail = o.passi.find((p) => p.email);
    const arrivato = qui >= o.passi.indexOf(passoEmail);
    let email = null;
    if (o.avvisato) {
      email = [h('p', { class: 'go-email go-email--ok' }, `Email al cliente mandata ${data(o.avvisato).replace(/^(Oggi|Ieri)/, (x) => x.toLowerCase())}.`)];
      // il numero di spedizione corretto dopo l'email: il cliente ha ancora quello vecchio
      if (o.numeroVecchio) {
        email.push(h('div', { class: 'go-email go-email--vecchio' }, h('p', {}, `Il cliente ha il numero vecchio: ${o.numeroVecchio}.`),
          o.sitoDiProva ? null : tasto('Manda il numero corretto', async (ev) => {
            const t = ev.currentTarget;
            if (!(await conferma(`Mandare il numero ${o.tracciamento} a ${o.emailAvviso}?`, { si: 'Manda', pericolo: false, dettaglio: 'Riceve di nuovo l\'email «Spedito», con il numero corretto.' }))) return;
            t.disabled = true;
            try { const x = await api(`ordini/${o.id}/numero`, { corpo: {} }); dopo(x, { soloEmail: true }); } catch (e) { errore(e); } finally { t.disabled = false; }
          }, { tipo: 'chiaro piccolo' })));
      }
    } else if (pagato && o.avanzamento === passoEmail.id && o.emailAvviso && o.sitoDiProva) {
      // sul sito di prova l'email non parte mai: lo si dice, senza il riquadro rosso né un tasto che non può riuscire
      email = h('p', { class: 'go-email' }, `Sul sito vero partirebbe un'email a ${o.emailAvviso}.`);
    } else if (pagato && o.avanzamento === passoEmail.id && o.emailAvviso) {
      email = h('div', { class: 'go-email go-email--no' }, h('p', {}, 'L\'email al cliente non è partita.'),
        tasto('Manda l\'email', async (ev) => {
          const t = ev.currentTarget;
          if (!(await conferma(`Mandare l'email a ${o.emailAvviso}?`, { si: 'Manda', pericolo: false, dettaglio: passoEmail.id === 'pronta' ? 'Con indirizzo e orari della sede.' : 'Con il numero di spedizione.' }))) return;
          t.disabled = true;
          try { const x = await api(`ordini/${o.id}/email`, { corpo: {} }); dopo(x, { soloEmail: true }); } catch (e) { errore(e); } finally { t.disabled = false; }
        }, { tipo: 'chiaro piccolo' }));
    } else if (pagato && !arrivato) {
      email = h('p', { class: 'go-email' }, !o.emailAvviso ? 'Il cliente non ha un\'email: nessuna email partirà.'
        : o.sitoDiProva ? `Sul sito vero, a «${passoEmail.nome}» parte un'email al cliente.` : `A «${passoEmail.nome}» parte un'email al cliente.`);
    }
    metti(zonaStato, h('h2', { class: 'g-scheda__titolo' }, 'A che punto è'), passi,
      !pagato ? h('p', { class: 'go-email' }, 'Solo gli ordini pagati vanno avanti.') : null, spedizione, email);
  };

  /** Dopo un salvataggio: la scheda nuova e la frase giusta sull'email. */
  // ciò che la scheda mostra di stato e spedizione: va con ogni cambio, e il Worker non salva se nel frattempo un'altra
  // scheda lo ha cambiato (riprova del 2026-12-09)
  const visto = () => ({ avanzamento: o.avanzamento, tracciamento: o.tracciamento, corriere: o.corriere });
  function dopo(x, { soloEmail = false } = {}) {
    o = x.ordine;
    disegnaStato();
    disegnaTesta();
    const e = x.email;
    const s = soloEmail ? '' : 'Salvato. ';
    if (!e) avviso('Salvato');
    else if (e.esito === 'partita') avviso(`${s}Email mandata a ${e.a}`);
    else if (e.esito === 'gia_partita') avviso(`${s}L'email era già partita.`);
    else if (e.esito === 'spenta') avviso(o.sitoDiProva ? (soloEmail ? SITO_DI_PROVA : 'Salvato') : `${s}Qui le email non partono.`);
    else if (e.esito === 'senza_email') avviso(`${s}Il cliente non ha un'email.`);
    else avviso(`${s}L'email non è partita: riprova dalla scheda.`, 'errore');
  }

  let occupato = false;
  async function cambia(p) {
    if (occupato || p.id === o.avanzamento || o.stato !== 'pagato') return;
    const qui = o.passi.findIndex((x) => x.id === o.avanzamento);
    const dove = o.passi.findIndex((x) => x.id === p.id);
    // «Spedito»: il corriere e il numero, e la conferma di chi riceve l'email
    if (p.id === 'spedito') return finestraSpedizione({});
    if (p.email && !o.avvisato && o.emailAvviso) {
      const vera = !o.sitoDiProva;
      if (!(await conferma(`Segnare come «${p.nome}»?`, { si: vera ? 'Sì, manda l\'email' : 'Sì, segna', pericolo: false,
        dettaglio: vera ? `Parte un'email a ${o.emailAvviso} con indirizzo e orari della sede.` : SITO_DI_PROVA }))) return;
    } else if (dove < qui) {
      if (!(await conferma(`Tornare a «${p.nome}»?`, { si: 'Torna', pericolo: false, dettaglio: o.avvisato ? 'L\'email al cliente non parte di nuovo.' : '' }))) return;
    }
    occupato = true;
    for (const b of zonaStato.querySelectorAll('.go-passo__tasto')) b.disabled = true;
    try { dopo(await api(`ordini/${o.id}`, { metodo: 'PATCH', corpo: { avanzamento: p.id, prima: visto() } })); } catch (e) {
      errore(e);
      // (cambiato da un'altra scheda: la scheda di adesso)
      // (se la rilettura non riesce, i passi tornano toccabili: revisione del 2026-12-09)
      if (e instanceof ErroreApi && e.dati?.cambiato) { if (!(await ricarica())) disegnaStato(); } else disegnaStato();
    } finally { occupato = false; }
  }

  /** La finestra di «Spedito»: corriere e numero di spedizione; dice a chi parte l'email (o perché no). */
  function finestraSpedizione({ soloNumero = false }) {
    const k = Math.random().toString(36).slice(2, 7);
    const frase = soloNumero ? (o.avvisato && !o.sitoDiProva ? 'Il cliente ha già l\'email con questo numero: dopo potrai mandargli quello corretto.'
      : o.sitoDiProva ? SITO_DI_PROVA : 'Correggi il numero: l\'email non parte di nuovo.')
      : o.avvisato ? 'L\'email al cliente era già partita: non parte di nuovo.'
        : !o.emailAvviso ? 'Il cliente non ha un\'email: nessuna email partirà.'
          : o.sitoDiProva ? SITO_DI_PROVA : `Parte un'email a ${o.emailAvviso} con il numero di spedizione.`;
    const corriere = h('input', { id: `go-corriere-${k}`, type: 'text', maxlength: 60, value: o.corriere, list: `go-corrieri-${k}`, autocomplete: 'off', placeholder: 'BRT, GLS, Poste…' });
    const numero = h('input', { id: `go-numero-${k}`, type: 'text', maxlength: 80, value: o.tracciamento, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'characters', 'aria-describedby': `go-numero-${k}-errore` });
    const sbaglio = h('p', { class: 'g-campo__errore', id: `go-numero-${k}-errore`, role: 'alert', hidden: true });
    const segna = (t) => { sbaglio.textContent = t; sbaglio.hidden = !t; if (t) numero.setAttribute('aria-invalid', 'true'); else numero.removeAttribute('aria-invalid'); };
    numero.addEventListener('input', () => segna(''));
    const scritta = soloNumero ? 'Salva' : o.emailAvviso && !o.avvisato && !o.sitoDiProva ? 'Spedito, manda l\'email' : 'Segna come spedito';
    const invia = h('button', { type: 'submit', class: 'g-tasto' }, scritta);
    const m = h('form', { class: 'g-modulo go-spedisci', novalidate: true },
      h('div', { class: 'g-modulo__campi' },
        h('div', { class: 'g-campo g-campo--largo' }, h('label', { class: 'g-campo__etichetta', for: corriere.id }, 'Corriere (facoltativo)'), corriere,
          h('datalist', { id: `go-corrieri-${k}` }, CORRIERI.map((c) => h('option', { value: c })))),
        h('div', { class: 'g-campo g-campo--largo' }, h('label', { class: 'g-campo__etichetta', for: numero.id }, 'Numero di spedizione'), numero, sbaglio)),
      h('p', { class: 'go-email' }, frase),
      h('div', { class: 'g-modulo__tasti' }, invia));
    seguiModifiche(m);
    m.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (invia.disabled) return;
      if (!numero.value.trim()) { segna('Scrivi il numero di spedizione.'); numero.focus(); return; }
      invia.disabled = true;
      invia.textContent = 'Salvo…';
      const partito = Date.now();
      try {
        const x = await api(`ordini/${o.id}`, { metodo: 'PATCH', corpo: { ...(soloNumero ? {} : { avanzamento: 'spedito' }), corriere: corriere.value.trim(), tracciamento: numero.value.trim(), prima: visto() } });
        await new Promise((fatto) => setTimeout(fatto, Math.max(0, APERTA_ALMENO - (Date.now() - partito))));
        f.chiudi();
        dopo(x);
      } catch (err) {
        if (err instanceof ErroreApi && err.campo === 'tracciamento') { segna(err.frase); numero.focus(); }
        else if (err instanceof ErroreApi && err.dati?.cambiato) { salvato(m); f.chiudi(); errore(err); await ricarica(); }
        else errore(err);
      } finally { invia.disabled = false; invia.textContent = scritta; }
    });
    const f = finestra(soloNumero ? 'Numero di spedizione' : 'Spedito', m);
    (o.corriere ? numero : corriere).focus();
  }

  disegnaTesta();
  disegnaStato();

  // le parti che si correggono (cliente, taglia, misure, consegna) si ridisegnano dopo «Modifica»
  const zonaCliente = h('section', { class: 'g-scheda' });
  const zonaTaglia = h('section', { class: 'go-taglia', 'aria-label': 'Taglia per il reparto' });
  const zonaMisure = h('section', { class: 'g-scheda' });
  const zonaConsegna = h('section', { class: 'g-scheda' });
  const mod = () => o.modifica;

  // il cliente
  const disegnaCliente = () => {
    const cl = o.cliente;
    metti(zonaCliente, titoloConModifica('Cliente', mod() ? modificaCliente : null),
      dati([['Nome', cl.nome], ['Telefono', cl.telefono], ['Email', cl.email], ['Email usata per pagare', cl.emailPagamento]]),
      tastiContatto(cl));
  };

  // la taglia di partenza: solo per Endero
  const disegnaTaglia = () => {
    const t = o.taglia;
    const [prima, ...variazioni] = String(t?.riga || '').split(' · ');
    metti(zonaTaglia,
      h('p', { class: 'go-taglia__etichetta' }, 'Taglia per il reparto · solo Endero'),
      t?.riga ? [h('p', { class: 'go-taglia__taglia' }, prima), variazioni.map((x) => h('p', { class: 'go-taglia__variazione' }, x))]
        : h('p', { class: 'go-taglia__variazione' }, 'Taglia non calcolata: parti dalle misure.'),
      t?.superata ? h('p', { class: 'go-taglia__verifica' }, 'Taglia non ricalcolata: le misure sono state corrette dopo. Controllala sulle misure.') : null,
      t?.daVerificare ? h('p', { class: 'go-taglia__verifica' }, `Da verificare con il cliente: ${t.motivi.join('; ')}`) : null);
  };

  // le camicie, con i tessuti per il reparto (non si correggono: sono quelle pagate)
  const camicie = o.camicie.map((c) => scheda(c.titolo,
    dati(c.scelte),
    h('h3', { class: 'go-sottotitolo' }, 'Tessuti'),
    h('ul', { class: 'go-tessuti' }, c.tessuti.map((x) => h('li', { class: 'go-tessuto' },
      h('img', { class: 'go-tessuto__campione', src: `/camicia/tessuti/${encodeURIComponent(x.id)}.webp`, alt: '', loading: 'lazy', width: 56, height: 56 }),
      h('div', { class: 'go-tessuto__testo' },
        h('span', { class: 'go-etichetta' }, x.parte),
        h('span', { class: 'go-tessuto__nome' }, x.nome),
        x.dettagli.map((d) => h('span', { class: 'go-tessuto__dettaglio' }, d)),
        x.dubbio ? h('span', { class: 'go-tessuto__dubbio' }, x.dubbio) : null,
        h('span', { class: 'go-tessuto__sito' }, x.mancante ? `Nome del sito · ${x.id} (manca quello della cartella colori)` : `Sul sito: ${x.sito} · ${x.id}`)))))));
  if (!o.leggibile) camicie.push(vuoto('Il dettaglio di quest\'ordine non si legge.'));

  const disegnaMisure = () => {
    zonaMisure.hidden = !o.misure.length;
    metti(zonaMisure, titoloConModifica('Misure della camicia', mod()?.valori.misure ? modificaMisure : null),
      h('p', { class: 'go-nota-piccola' }, 'La camicia stesa, in centimetri. Tra parentesi il giro.'), h('div', { class: 'go-misure' }, dati(o.misure)));
  };
  const disegnaConsegna = () => metti(zonaConsegna, titoloConModifica(o.ritiro ? 'Ritiro' : 'Spedizione', mod()?.valori.indirizzo ? modificaIndirizzo : null),
    h('div', { class: 'go-a-capo' }, dati(o.consegna)));
  const zonaImporti = h('section', { class: 'g-scheda' });
  const disegnaImporti = () => metti(zonaImporti, h('h2', { class: 'g-scheda__titolo' }, 'Importi'),
    h('div', { class: 'go-importi' }, dati([...o.importi, ['Pagamento', o.pagamento]])),
    o.diverso ? h('p', { class: 'go-avviso-stato' }, `Incassato ${euro(o.pagatoCentesimi)}, totale ${euro(o.totale)}: controlla su Stripe.`) : null);
  const elencoNote = noteInterne(`ordini/${o.id}/note`, r.note);
  const note = scheda('Note interne', elencoNote);

  /** Dopo una correzione: la scheda nuova in tutte le parti che possono essere cambiate. */
  const ridisegna = () => { disegnaTesta(); disegnaStato(); disegnaCliente(); disegnaTaglia(); disegnaMisure(); disegnaConsegna(); disegnaImporti(); };
  /**
   * La scheda di nuovo dal Worker, al suo posto: un'altra scheda (o il cliente che paga) ha appena cambiato l'ordine
   * (verifica del 2026-12-09). Ciò che si sta scrivendo nelle note resta. Falso se l'ordine non c'è più (si torna
   * all'elenco) o non si è riletto.
   */
  async function ricarica() {
    try {
      const y = await api(`ordini/${encodeURIComponent(o.id)}`);
      o = y.ordine;
      ridisegna();
      elencoNote.aggiorna(y.note || []);
      return true;
    } catch (e) {
      if (!(e instanceof ErroreApi && e.stato === 404)) { errore(e); return false; }
      avviso('L\'ordine era già stato cancellato.');
      salvato(dove);
      vai('ordini');
      return false;
    }
  }
  /**
   * Salva una parte corretta ({ cliente } o { indirizzo } o { misure }) e dice com'è andata ('' se non è cambiato
   * niente). Con la parte va com'era quando si è aperta la finestra (`prima`): se un'altra scheda l'ha cambiata nel
   * frattempo, il Worker non salva (409) e la scheda si ricarica (finestraModifica, dopoConflitto).
   */
  async function correggi(parte, prima) {
    const x = await api(`ordini/${encodeURIComponent(o.id)}/dati`, { metodo: 'PATCH', corpo: { ...parte, prima } });
    if (x.cambiato === false) return '';
    o = x.ordine;
    ridisegna();
    return x.taglia === 'ricalcolata' ? 'Salvato. Taglia ricalcolata' : x.taglia === 'non_ricalcolata' ? 'Salvato. Taglia non ricalcolata' : 'Salvato';
  }
  function modificaCliente() {
    const { campi, valori } = mod();
    finestraModifica('Cliente', campi.cliente.map((c) => ({ nome: c.nome, etichetta: c.etichetta, max: c.max, obbligatorio: true, largo: true,
      tipo: c.tipo === 'email' ? 'email' : 'testo', inputmode: c.tipo === 'telefono' ? 'tel' : '' })), valori.cliente,
    (v) => correggi({ cliente: v }, { cliente: valori.cliente }), { frase: EMAIL_PARTITE, dopoConflitto: ricarica });
  }
  function modificaIndirizzo() {
    const { campi, valori, paesi } = mod();
    // il Paese si sceglie solo se la spedizione pagata vale per più Paesi (l'Unione Europea); in Italia resta l'Italia
    const caselle = campi.indirizzo.filter((c) => c.nome !== 'paese' || paesi.length > 1).map((c) => (c.nome === 'paese'
      ? { nome: 'paese', etichetta: c.etichetta, tipo: 'scelta', opzioni: paesi, largo: true }
      : { nome: c.nome, etichetta: c.facoltativo ? `${c.etichetta} (facoltativo)` : c.etichetta, max: c.max, aiuto: c.aiuto || '',
        largo: ['destinatario', 'indirizzo', 'note'].includes(c.nome), obbligatorio: !c.facoltativo && c.nome !== 'provincia', tipo: 'testo',
        inputmode: c.tastiera === 'numeric' ? 'numeric' : '' }));
    const { modulo: m } = finestraModifica('Indirizzo di spedizione', caselle, valori.indirizzo,
      (v) => correggi({ indirizzo: { ...v, paese: v.paese || valori.indirizzo.paese } }, { indirizzo: valori.indirizzo }),
      { frase: `${EMAIL_PARTITE} Il modo di spedire resta quello pagato.`, dopoConflitto: ricarica });
    // la tastiera del CAP segue il Paese, come nel configuratore (tastieraCap): con le lettere dove il CAP ne ha (Paesi
    // Bassi, Irlanda, Malta, Lettonia, Lituania), altrimenti solo cifre (verifica del 2026-12-09)
    const cap = m.caselle.get('cap')?.casella, scelta = m.caselle.get('paese')?.casella;
    const tastiera = () => {
      if (!cap?.hasAttribute('inputmode')) return;
      const lettere = paesi.find((x) => x.valore === (scelta?.value || valori.indirizzo.paese))?.tastiera === 'text';
      cap.setAttribute('inputmode', lettere ? 'text' : 'numeric');
      cap.setAttribute('autocapitalize', lettere ? 'characters' : 'off');
    };
    scelta?.addEventListener('change', tastiera);
    tastiera();
  }
  function modificaMisure() {
    const { campi, valori } = mod();
    finestraModifica('Misure della camicia', campi.misure.map((c) => ({ nome: c.nome, etichetta: `${c.etichetta} (cm)`, tipo: 'testo', max: 6, obbligatorio: true,
      aiuto: `Da ${cm(c.min)} a ${cm(c.max)}`, inputmode: 'decimal' })), valori.misure,
    (v) => correggi({ misure: v }, { misure: valori.misure }),
    { frase: `${EMAIL_PARTITE} La camicia stesa, in centimetri: la taglia per il reparto si ricalcola.`, dopoConflitto: ricarica });
  }

  /** Com'è adesso l'ordine, in parole, per la domanda rifatta dopo un cambio: «pagato», ««Spedito»», «da pagare». */
  const comeOra = () => (o.stato === 'da_pagare' ? 'da pagare' : o.stato === 'annullato' ? 'annullato'
    : o.avanzamento === 'nuovo' ? 'pagato' : `«${o.passi.find((p) => p.id === o.avanzamento)?.nome || o.avanzamento}»`);
  /**
   * «Cancella l'ordine»: una conferma che dice che cosa succede sul sito, poi l'elenco. Con la cancellazione va lo stato
   * che la conferma ha detto: se nel frattempo l'ordine è cambiato (il cliente l'ha pagato, un'altra scheda l'ha
   * spedito), il Worker non cancella (409), la scheda si ricarica e la domanda si rifà con le frasi giuste (verifica del
   * 2026-12-09: un ordine appena pagato si cancellava con la conferma di uno «da pagare»).
   */
  async function cancella({ cambiato = false } = {}) {
    const frasi = [];
    if (o.stato === 'pagato' && !o.prova) frasi.push('Gli ordini pagati vanno tenuti 10 anni per legge: cancellalo solo se è un errore o una prova. Non si conterà più nelle Vendite e non viene rimborsato.');
    else frasi.push(o.prova ? 'È un ordine di prova: sparisce dagli Ordini, con le sue note.' : 'Sparisce dagli Ordini, con le sue note.');
    if (o.pagabile) frasi.push('Il cliente non potrà più pagarlo.');
    if (o.emailNonPartite) frasi.push('Le sue email non sono ancora arrivate a Endero: cancellandolo non arriveranno più.');
    if (o.codiceUsato && o.codice) frasi.push(`Il codice ${o.codice} torna libero.`);
    frasi.push('Non si può annullare.');
    const quale = o.numero ? `l'ordine ${o.numero}` : 'quest\'ordine';
    const domanda = cambiato ? `${quale.charAt(0).toUpperCase()}${quale.slice(1)} è appena cambiato: ora è ${comeOra()}. Cancellarlo lo stesso?` : `Cancellare ${quale}?`;
    if (!(await conferma(domanda, { si: 'Cancella', dettaglio: frasi.join(' ') }))) return;
    try {
      await api(`ordini/${encodeURIComponent(o.id)}?${new URLSearchParams({ stato: o.stato, avanzamento: o.avanzamento })}`, { metodo: 'DELETE' });
      avviso('Ordine cancellato');
    } catch (e) {
      if (e instanceof ErroreApi && e.stato === 409) {
        // l'ordine è cambiato: la scheda di adesso e, se c'è ancora, la domanda con le frasi giuste
        if (e.dati.cambiato) { if (await ricarica()) await cancella({ cambiato: true }); return; }
        errore(e);
        await ricarica();
        return;
      }
      if (!(e instanceof ErroreApi && e.stato === 404)) { errore(e); return; }
      avviso('L\'ordine era già stato cancellato.');
    }
    // una nota scritta a metà non serve più: niente «Uscire senza salvare?»
    salvato(dove);
    vai('ordini');
  }

  disegnaCliente();
  disegnaTaglia();
  disegnaMisure();
  disegnaConsegna();
  disegnaImporti();

  // sul computer due colonne (a destra stato, cliente e il resto); sul telefono una, nell'ordine in cui si lavora
  const conOrdine = (el, n) => { el.style.order = String(n); return el; };
  dove.append(zonaTesta, h('div', { class: 'go-ordine' },
    h('div', { class: 'go-ordine__colonna go-ordine__colonna--lavoro' }, conOrdine(zonaTaglia, 3), camicie.map((c) => conOrdine(c, 4)), conOrdine(zonaMisure, 5)),
    h('div', { class: 'go-ordine__colonna go-ordine__colonna--lato' }, conOrdine(zonaStato, 1), conOrdine(zonaCliente, 2), conOrdine(zonaConsegna, 6), conOrdine(zonaImporti, 7), conOrdine(note, 8))),
  tastoCancella('Cancella l\'ordine', () => cancella()));
}
