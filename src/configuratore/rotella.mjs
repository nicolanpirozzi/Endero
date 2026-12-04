// La rotella «filo che cuce» (proprietario, 2026-11-26: «ruota caricamento come filo che cuce con scritto sotto "Dacci
// un minuto, stiamo cucendo le ultime parti"»): il disegno, uguale dovunque compaia, e il conto delle attese.
// Dal 2026-12-04 vale per tutto il configuratore: «quando il software ha bisogno di tempo per completare delle
// operazione (ad esempio, girare la camicia), voglio un caricatore altrimenti l'utente non sa se aspettarsi qualcosa o
// meno». La frase sta sul palco (data-cucitura, la scrive il build), gli stili in vesti.css.

/** Il disegno: un giro di punti di cucitura con l'ago che ci passa, e sotto il posto della frase. */
export const ROTELLA = '<svg class="cucitura__filo" viewBox="0 0 56 56" aria-hidden="true" focusable="false"><circle class="cucitura__giro" cx="28" cy="28" r="21"/><g class="cucitura__ago"><path d="M39.5 6.5 29 31"/><circle cx="37.6" cy="11" r="1.1"/></g></svg><p></p>';

/**
 * Il conto delle attese di un posto (il palco, il riquadro del telefono). La rotella compare se si sta aspettando da
 * più di `dopo` millisecondi, e se ne va quando l'ultima attesa è finita.
 *
 * @param {() => (boolean|void)} mostra   fa comparire la rotella; se risponde `false` (adesso no: sullo schermo si sta
 *   già muovendo qualcosa) si riprova fra poco, finché c'è da aspettare
 * @param {() => void} nascondi
 * @param {number} dopo
 * @returns {{ da: () => (() => void), via: () => void }} `da()` comincia un'attesa e restituisce chi la finisce
 *   (chiamarlo più volte non fa danni); `via()` le chiude tutte: il posto è passato ad altro, e chi finisce dopo
 *   un'attesa di prima non tocca quelle nuove.
 */
export function attese(mostra, nascondi, dopo = 350) {
  let quante = 0, giro = 0, timer = 0;
  const prova = () => { timer = 0; if (quante && mostra() === false) timer = setTimeout(prova, 150); };
  const spegni = () => { clearTimeout(timer); timer = 0; nascondi(); };
  return {
    da() {
      const mio = giro;
      let finita = false;
      if (quante++ === 0) timer = setTimeout(prova, dopo);
      return () => {
        if (finita || mio !== giro) return;
        finita = true;
        if (--quante === 0) spegni();
      };
    },
    via() { giro++; quante = 0; spegni(); },
  };
}
