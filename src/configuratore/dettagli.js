// I dettagli che si guardano da vicino nel passo Camicia (proprietario, 2026-12-03; docs/direzione-creativa.md,
// punto 17). Mentre si sceglie l'interno del collo, l'interno del polso, il colore dell'asola, il filato dei bottoni o
// le iniziali, la camicia mostra da vicino quella parte, con il tessuto o il colore scelto, e la vista resta «finché
// cambio voce» (parole sue):
// - interno collo e iniziali: uno zoom sulla camicia intera, tinta lì dentro alla grandezza che serve;
// - interno polso: il polsino «risvoltato all'insù» (un primo piano calcolato a parte con Blender). Ogni volta che si
//   entra nella voce il polsino si apre e si risvolta sotto gli occhi (un film di fotogrammi calcolati, tinti come il
//   primo piano: «così da far capire che stiamo guardando l'interno»); poi resta risvoltato mentre si provano i
//   tessuti. Con il movimento ridotto, o se il film non arriva in tempo, c'è subito il polsino già risvoltato;
// - asola e filato: un bottone del petto con la sua asola e il filo «a zampa di gallina» (un altro primo piano).
// Il fintone non ha zoom: cambia sulla camicia intera.
// Sul computer, dove la camicia resta accanto al riquadro, è lo zoom del palco (lo stesso delle misure: guida.js) con
// sopra la vista nitida, sfumata ai bordi. Dove la camicia non resta in vista (telefono, tablet, finestre strette) è
// un «riquadro fisso in alto» (scelta sua), sotto la testata: un tocco lo chiude, e torna alla scelta dopo.
// Quale parte è in vista lo dice scheda.js (`endero:parte`); le viste le fa vesti.js (`vista`), che sa cosa si è scelto.

const ridotto = matchMedia('(prefers-reduced-motion: reduce)');
const COMPARE = 280;           // millisecondi: la vista che compare (la stessa durata è nel CSS)
// Il film del polsino, in millisecondi: quanto dura il movimento (la velocità l'ha lasciata a noi: «Scegli tu»),
// quanto resta fermo il polsino chiuso prima di aprirsi, quanto si aspetta un film che non è ancora arrivato
// (oltre, si mostra il polsino già risvoltato: il film si vedrà la prossima volta) e quanto i suoi fotogrammi, una
// volta comparso il primo (su un telefono lento a tingerli il polsino non resta chiuso ad aspettare)
const FILM = { durata: 1600, ferma: 240, attesa: 1500, pronti: 2500 };
const pausa = (ms) => new Promise((fatto) => setTimeout(fatto, ms));
const morbido = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** Sposta la pagina di `di` punti: lo fa src/sito.js, passando dallo scorrimento morbido. */
const scorri = (di) => document.dispatchEvent(new CustomEvent('endero:scorri', { detail: { di, subito: false } }));
const butta = (tela) => { if (tela && tela.tagName === 'CANVAS') tela.width = tela.height = 0; };

/**
 * @param {HTMLElement} palco  il palco della camicia
 * @param {object|null} G      quello che restituisce guida(): { sulPalco, area, inquadra, lascia, azzera }
 * @param {object|null} V      quello che restituisce vesti(): { vista, riquadroDi, film, anticipa }
 */
export function dettagli(palco, G, V) {
  if (!palco || !V) return;
  const fitto = () => Math.min(2, window.devicePixelRatio || 1);
  const sulPalco = () => !!G && G.sulPalco();
  let parte = null, campo = null;
  let turno = 0;                 // ogni vista nuova annulla i passi rimasti a quella di prima
  let modo = '';                 // 'palco' | 'scatola' | '': dove sta la vista adesso
  // Il film di questa voce è ancora da vedere: lo si deve entrando nella voce, e resta dovuto finché non è arrivato in
  // fondo (o non si è rinunciato). Così la scelta che di solito segue subito l'ingresso (il tocco su «Personalizzato»
  // fa entrare nella voce e, un attimo dopo, cambia la camicia) rifà la vista senza portarsi via il film.
  let dovuto = false;

  // ------------------------------------------------------------ il film (il polsino che si apre e si risvolta)
  /** Chiede il film di `p` a vesti.js, se è ancora dovuto. Risponde { arriva(), lascia() }: `arriva` dà il film, o
   *  null se non c'è o non è pronto entro `FILM.attesa`; `lascia` lo butta, quando non serve più. */
  function chiediFilm(p, mio) {
    if (!dovuto || ridotto.matches || !V.film) return null;
    let scaduto = false, avuto = null;
    const promessa = V.film(p, () => mio === turno && !scaduto).then((F) => {
      if (scaduto || mio !== turno) { F?.butta(); return null; }
      return (avuto = F);
    });
    return {
      arriva: () => Promise.race([promessa, pausa(FILM.attesa).then(() => { if (!avuto) scaduto = true; return avuto; })]),
      lascia: () => { scaduto = true; avuto?.butta(); avuto = null; },
    };
  }
  /** La tela su cui si proietta il film `F`, con il primo fotogramma già disegnato. */
  function telaFilm(F) {
    const tela = document.createElement('canvas');
    tela.width = F.larga; tela.height = F.alta;
    tela.dataset.film = '';            // (per i controlli: questa tela è il film, non la vista ferma)
    disegna(tela.getContext('2d'), F, 0);
    return tela;
  }
  /** Il film al punto `pos` (fotogrammi, anche a metà fra due: sfumano uno nell'altro). */
  function disegna(g, F, pos) {
    const i = Math.min(F.n - 1, Math.floor(pos)), f = pos - i;
    const a = F.fotogrammi[i], b = F.fotogrammi[i + 1];
    if (!a) return;
    g.globalAlpha = 1;
    g.drawImage(a.img, a.x, a.y, a.w, a.h, 0, 0, F.larga, F.alta);
    if (b && f > 0.01) { g.globalAlpha = f; g.drawImage(b.img, b.x, b.y, b.w, b.h, 0, 0, F.larga, F.alta); g.globalAlpha = 1; }
  }
  /** Proietta il film sulla sua tela, dal primo all'ultimo fotogramma; `alPasso(t)` a ogni passo, con t da 0 a 1.
   *  Risponde vero se è arrivato in fondo (falso: nel frattempo si è cambiata voce, o scelta). */
  async function proietta(F, tela, mio, alPasso) {
    await pausa(FILM.ferma);
    if (mio !== turno || !(await Promise.race([F.tutti, pausa(FILM.pronti).then(() => false)])) || mio !== turno) return false;
    const g = tela.getContext('2d');
    return new Promise((fatto) => {
      let inizio = 0;
      const passo = (ora) => {
        if (mio !== turno || !tela.isConnected) { fatto(false); return; }
        inizio ||= ora;
        const t = Math.min(1, (ora - inizio) / FILM.durata);
        disegna(g, F, t * (F.n - 1));
        alPasso?.(t);
        if (t < 1) requestAnimationFrame(passo); else fatto(true);
      };
      requestAnimationFrame(passo);
    });
  }

  // ------------------------------------------------------------ sul palco (computer)
  // Un livello grande quanto il fotogramma, con lo stesso zoom degli altri (vesti.css): la vista nitida sta nel suo
  // riquadro, sopra la camicia ingrandita.
  let strato = null, quadro = null;
  const preparaStrato = () => {
    if (strato) return;
    strato = Object.assign(document.createElement('div'), { className: 'configura__dettaglio' });
    strato.setAttribute('aria-hidden', 'true');
    palco.querySelector('.configura__invito')?.before(strato);
    if (!strato.isConnected) palco.append(strato);
  };
  const via = (el) => { if (!el) return; el.remove(); butta(el.firstElementChild); };
  const sfuma = (el) => {
    if (!el) return;
    if (ridotto.matches) { via(el); return; }
    el.style.opacity = '0';
    setTimeout(() => via(el), COMPARE + 60);
  };
  /** La vista `v` nel suo riquadro del fotogramma: compare sopra quella di prima, che poi va via. */
  function metti(v) {
    const [x0, y0, x1, y1] = v.riquadro;
    const el = Object.assign(document.createElement('div'), { className: 'dettaglio__quadro' });
    Object.assign(el.style, { left: `${x0 / 18}%`, top: `${y0 / 10}%`, width: `${(x1 - x0) / 18}%`, height: `${(y1 - y0) / 10}%` });
    el.append(v.tela);
    const piano = ridotto.matches;
    if (!piano) el.style.opacity = '0';
    strato.append(el);
    if (!piano) { getComputedStyle(el).opacity; el.style.opacity = ''; }
    const vecchio = quadro;
    quadro = el;
    if (vecchio) setTimeout(() => via(vecchio), piano ? 0 : COMPARE + 60);
  }
  async function apriPalco(p) {
    const mio = ++turno;
    modo = 'palco';
    preparaStrato();
    const A = G.area();
    const o = { aspetto: A.w / A.h, punti: Math.round(A.w * fitto()), vicino: false };
    const r = await V.riquadroDi(p, o);
    if (mio !== turno) return;
    if (!r) { chiudi(); return; }
    // lo zoom parte subito; la vista nitida compare quando è pronta, di solito mentre lo zoom arriva
    // (fin dove serve: il bottone si guarda più da vicino del limite degli altri zoom)
    const arrivo = G.inquadra(r, 48);
    const film = chiediFilm(p, mio);
    const v = await V.vista(p, o);
    if (mio !== turno) { butta(v?.tela); film?.lascia(); return; }
    // il film, se c'è: il polsino chiuso compare al posto della vista, lo zoom arriva, e si apre; poi la vista ferma
    const F = v && film ? await film.arriva() : null;
    if (mio !== turno) { butta(v?.tela); film?.lascia(); return; }
    if (F) {
      const tela = telaFilm(F);
      metti({ tela, riquadro: v.riquadro });
      await arrivo;
      await proietta(F, tela, mio);
      film.lascia();
      if (mio !== turno) { butta(v.tela); return; }
    } else film?.lascia();
    dovuto = false;
    if (v) metti(v);
    else if (quadro) { sfuma(quadro); quadro = null; }       // (un file non arriva: resta lo zoom sulla camicia com'è)
    await arrivo;
  }
  function chiudiPalco() {
    if (quadro) { sfuma(quadro); quadro = null; }
    G?.lascia();
  }

  // ------------------------------------------------------------ il riquadro fisso in alto (telefono, tablet)
  let scatola = null, dentro = null, nascosta = false;
  // Il riquadro non ruba il tocco che lo ha fatto comparire. Se compare sotto il dito mentre il gesto non è finito (il
  // dito è ancora giù, o il suo clic deve ancora arrivare: con la pagina indaffarata arriva anche un secondo dopo), quel
  // clic finirebbe sul riquadro: lo chiuderebbe, e la scelta toccata resterebbe senza. Finché il gesto non è finito il
  // riquadro si lascia attraversare.
  let gesto = false, fineGesto = 0;
  const finito = () => { clearTimeout(fineGesto); gesto = false; if (scatola) scatola.style.pointerEvents = ''; };
  document.addEventListener('pointerdown', () => { clearTimeout(fineGesto); gesto = true; }, true);
  for (const tipo of ['pointerup', 'pointercancel']) document.addEventListener(tipo, () => { clearTimeout(fineGesto); fineGesto = setTimeout(finito, 400); }, true);
  document.addEventListener('click', () => { clearTimeout(fineGesto); fineGesto = setTimeout(finito, 0); }, true);
  const preparaScatola = () => {
    if (scatola) return;
    scatola = Object.assign(document.createElement('div'), { className: 'dettaglio-lente' });
    scatola.setAttribute('aria-hidden', 'true');
    scatola.hidden = true;
    dentro = Object.assign(document.createElement('div'), { className: 'dettaglio-lente__foto' });
    const chiudi = Object.assign(document.createElement('span'), { className: 'dettaglio-lente__chiudi' });
    chiudi.innerHTML = '<svg viewBox="0 0 12 12" focusable="false"><path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    scatola.append(dentro, chiudi);
    // un tocco lo chiude e scopre ciò che copre; torna alla scelta dopo, o cambiando voce. Il fuoco resta dov'è
    for (const tipo of ['pointerdown', 'mousedown']) scatola.addEventListener(tipo, (e) => e.preventDefault());
    scatola.addEventListener('click', () => { nascosta = true; scatola.hidden = true; });
    document.body.append(scatola);
  };
  /** Dove comincia lo schermo libero: sotto la barra della promozione e la testata, se in quel momento si vedono. */
  function cima() {
    const vv = window.visualViewport;
    const promo = document.querySelector('[data-promo-barra]');
    const testata = document.querySelector('[data-testata]');
    const sotto = Math.max(0, promo ? promo.getBoundingClientRect().bottom : 0, testata && testata.dataset.stato !== 'via' ? testata.getBoundingClientRect().bottom : 0);
    return (vv ? vv.offsetTop : 0) + sotto + 8;
  }
  /** Il riquadro al suo posto e della sua misura (cambiano con la testata che va e viene e con la tastiera). */
  function posaScatola() {
    const vv = window.visualViewport;
    const su = cima();
    const barra = document.querySelector('[data-fondo]');
    const sopraBarra = barra && barra.getClientRects().length ? barra.getBoundingClientRect().top : Infinity;
    const giu = Math.min(vv ? vv.offsetTop + vv.height : innerHeight, sopraBarra);
    const largo = Math.round(Math.min(innerWidth - 24, 440));
    const alto = Math.round(Math.max(112, Math.min(largo * 0.6, (giu - su) * 0.36)));
    Object.assign(scatola.style, { top: `${Math.round(su)}px`, left: `${Math.round((innerWidth - largo) / 2)}px`, width: `${largo}px`, height: `${alto}px` });
    return { largo, alto, fondo: su + alto };
  }
  /** La voce che si sta scegliendo non resta sotto il riquadro: la pagina scende di quanto serve (a gesto finito). */
  let attesaVista = 0;
  function voceInVista() {
    clearTimeout(attesaVista);
    attesaVista = setTimeout(() => {
      if (!scatola || scatola.hidden || !campo?.isConnected) return;
      const fondo = scatola.getBoundingClientRect().bottom + 10;
      const su = campo.getBoundingClientRect().top;
      if (su < fondo) scorri(su - fondo);
    }, 420);
  }
  const guarda = (tela, fuoco) => { tela.style.objectPosition = `${(fuoco[0] * 100).toFixed(1)}% ${(fuoco[1] * 100).toFixed(1)}%`; };
  /** Una tela nel riquadro: compare sopra quella di prima, che poi va via; e il riquadro, se era chiuso, si apre. */
  function inScatola(tela, fuoco) {
    tela.className = 'dettaglio-lente__tela';
    guarda(tela, fuoco);
    const vecchie = [...dentro.children];
    const piano = ridotto.matches || scatola.hidden;
    if (!piano) tela.style.opacity = '0';
    dentro.append(tela);
    if (!piano) { getComputedStyle(tela).opacity; tela.style.opacity = ''; }
    setTimeout(() => { for (const c of vecchie) { c.remove(); butta(c); } }, piano ? 0 : COMPARE + 60);
    if (nascosta) return;
    if (scatola.hidden) { scatola.hidden = false; if (gesto) scatola.style.pointerEvents = 'none'; posaScatola(); }
    voceInVista();
  }
  async function apriScatola(p) {
    const mio = ++turno;
    modo = 'scatola';
    preparaScatola();
    const { largo, alto } = posaScatola();
    const film = chiediFilm(p, mio);
    const v = await V.vista(p, { aspetto: largo / alto, punti: Math.round(largo * fitto()), vicino: true });
    if (mio !== turno) { butta(v?.tela); film?.lascia(); return; }
    if (!v) { film?.lascia(); dovuto = false; chiudiScatola(); return; }
    // il film, se c'è: il polsino chiuso, che si apre e si risvolta mentre il riquadro lo segue; poi la vista ferma
    const F = film ? await film.arriva() : null;
    if (mio !== turno) { butta(v.tela); film?.lascia(); return; }
    if (F) {
      const tela = telaFilm(F);
      inScatola(tela, F.fuoco);
      await pausa(ridotto.matches ? 0 : COMPARE);
      await proietta(F, tela, mio, (t) => { const k = morbido((t - 0.12) / 0.88); guarda(tela, [F.fuoco[0] + (v.fuoco[0] - F.fuoco[0]) * k, F.fuoco[1] + (v.fuoco[1] - F.fuoco[1]) * k]); });
      film.lascia();
      if (mio !== turno) { butta(v.tela); return; }
    } else film?.lascia();
    dovuto = false;
    inScatola(v.tela, v.fuoco);
  }
  function chiudiScatola() {
    clearTimeout(attesaVista);
    if (!scatola) return;
    scatola.hidden = true;
    for (const c of [...dentro.children]) { c.remove(); butta(c); }
  }

  // ------------------------------------------------------------ quale vista, e quando
  const apri = (p) => {
    if (sulPalco()) { if (modo === 'scatola') chiudiScatola(); return apriPalco(p); }
    if (modo === 'palco') { if (quadro) { via(quadro); quadro = null; } G?.azzera(); }
    return apriScatola(p);
  };
  function chiudi() {
    turno++;
    if (modo === 'palco') chiudiPalco();
    if (modo === 'scatola') chiudiScatola();
    modo = '';
  }
  // (finché non si guarda una parte non si scarica nulla; alla prima, anche le foto degli altri primi piani: il
  // prossimo zoom è pronto subito. Non con il risparmio dati)
  let anticipate = false;
  document.addEventListener('endero:parte', (e) => {
    const p = e.detail?.parte || null;
    if (p && !anticipate && !navigator.connection?.saveData) { anticipate = true; setTimeout(() => V.anticipa?.(), 1200); }
    parte = p;
    campo = p ? e.detail.campo || null : null;
    nascosta = false;
    dovuto = !!p;                // si entra in una voce: è il momento del suo film, se ne ha uno
    if (p) apri(p); else chiudi();
  });
  // una scelta nuova mentre la parte è in vista: la vista si rifà (e lo zoom si sposta, se le iniziali cambiano posto)
  let attesa = 0;
  document.addEventListener('endero:camicia', () => {
    if (!parte) return;
    nascosta = false;
    clearTimeout(attesa);
    attesa = setTimeout(() => { if (parte) apri(parte); }, 60);
  });
  // la finestra cambia forma: sul computer lo zoom si rifà; il riquadro del telefono si rimette al suo posto (e passa
  // da un modo all'altro se la camicia ora resta, o non resta più, accanto al riquadro)
  let cambio = 0, larga = innerWidth;
  addEventListener('resize', () => {
    if (!parte) return;
    if (modo === 'scatola' && scatola && !scatola.hidden) posaScatola();
    clearTimeout(cambio);
    cambio = setTimeout(() => {
      if (!parte) return;
      const ora = sulPalco() ? 'palco' : 'scatola';
      if (ora !== modo || ora === 'palco' || innerWidth !== larga) apri(parte);
      larga = innerWidth;
    }, 220);
  });
  const riposa = () => { if (modo === 'scatola' && scatola && !scatola.hidden) posaScatola(); };
  window.visualViewport?.addEventListener('resize', riposa);
  window.visualViewport?.addEventListener('scroll', riposa);
  // la testata va e viene con lo scorrimento: il riquadro la segue
  const testata = document.querySelector('[data-testata]');
  if (testata) new MutationObserver(riposa).observe(testata, { attributes: true, attributeFilter: ['data-stato'] });
  addEventListener('scroll', () => { if (scrollY < 200) riposa(); }, { passive: true });
}
