// L'avviso morbido sul CAP italiano nel passo Spedizione (proprietario, 2026-12-10: «80073» con «Milano MI» passava
// senza dire niente). Non è un errore: la frase sta sotto la riga di CAP e città, e «Continua» si ferma una volta sola
// (scheda.js, come «Forse intendevi…» dell'email); chi è sicuro va avanti con il secondo tocco.
//
// La regola è `avvisoCap` (src/controlli.mjs), le frasi in contenuti/it/controlli.json («cap»). I dati (i prefissi del
// CAP per provincia e le località di ogni CAP, public/dati/cap-it.json, fatti con tools/dati-cap.py) pesano circa 100 KB
// compressi: si scaricano solo quando servono, cioè con l'Italia, entrando in un campo dell'indirizzo. Se non arrivano
// non succede niente: il CAP resta controllato nella forma (ordine.mjs), come prima.
//
// Per le prove: la nota ha `data-avviso-cap`, il modulo `data-cap-pronti` quando i dati sono arrivati.

import { avvisoCap } from '../controlli.mjs';
import { provincia, nomeProvincia, capGiusto, paeseDi } from './ordine.mjs';

/**
 * @param {HTMLFormElement} form
 * @returns {{ carica(): Promise|null, mostra(): boolean, aggiorna(): void, nascondi(): void }}
 */
export function avvisoCapPagina(form) {
  const url = form.dataset.capDati || '';
  const el = (n) => form.elements[n];
  const casella = el('cap');
  let dati = null;
  let promessa = null;
  let nota = null;

  /** Scarica i dati, una volta sola. */
  function carica() {
    if (!url || !casella || dati || promessa) return promessa;
    promessa = fetch(url, { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j?.cap || !j?.province) return;
        dati = j;
        form.dataset.capPronti = '';
        // (arrivati dopo che si è già usciti dai campi dell'indirizzo: l'avviso compare subito; con il fuoco in uno di
        // loro, uscendo)
        if (form.querySelector('.indirizzo input:focus')) aggiorna(); else mostra();
      })
      // (senza rete, o con un file rotto: nessun avviso, e al prossimo ingresso in un campo si riprova)
      .catch(() => { promessa = null; });
    return promessa;
  }

  /** La frase per i valori scritti ora, o ''. */
  function frase() {
    if (!dati || !casella || casella.closest('[hidden]')) return '';
    const paese = paeseDi({ paese: el('paese')?.value });
    if (paese?.id !== 'IT') return '';
    // un CAP sbagliato nella forma, o in una zona dove non si spedisce, ha già il suo avviso rosso
    if (casella.getAttribute('aria-invalid') === 'true' || capGiusto(casella.value, paese)) return '';
    const sigla = provincia(el('provincia')?.value || '');
    return avvisoCap({ cap: casella.value, citta: el('citta')?.value || '', sigla, provincia: nomeProvincia(sigla) }, dati);
  }

  function scrivi(testo) {
    if (!testo) {
      if (nota) {
        nota.remove();
        nota = null;
        legaA(casella, false);
      }
      return;
    }
    if (!nota) {
      nota = document.createElement('p');
      nota.className = 'campo__forse campo__forse--cap';
      nota.id = 'campo-cap-avviso';
      nota.dataset.avvisoCap = '';
      // sotto la riga con CAP e città (il CAP da solo è una colonna stretta: la frase andava a capo quattro volte)
      const dopo = el('citta')?.closest('.misura') || casella.closest('.misura');
      dopo.after(nota);
      legaA(casella, true);
    }
    if (nota.textContent !== testo) nota.textContent = testo;
  }
  /** La nota fa parte della descrizione del CAP: chi usa un lettore di schermo la sente tornando sul campo. */
  function legaA(input, si) {
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== 'campo-cap-avviso');
    if (si) ids.push('campo-cap-avviso');
    if (ids.length) input.setAttribute('aria-describedby', ids.join(' ')); else input.removeAttribute('aria-describedby');
  }

  /** Mostra l'avviso, se c'è qualcosa da dire; vero se è in vista. */
  function mostra() {
    const f = frase();
    scrivi(f);
    return !!f;
  }
  /** Mentre si corregge: l'avviso già in vista cambia o sparisce, uno nuovo non compare (lo fa uscire dal campo). */
  function aggiorna() {
    if (nota) mostra();
  }
  return { carica, mostra, aggiorna, nascondi: () => scrivi('') };
}
