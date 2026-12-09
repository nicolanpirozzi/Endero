// Pezzi comuni alle sezioni Prodotti, Camicia su misura, Promo, Azienda e Testi (revisione d'uso del 2026-12-09):
// - una frase sola quando si preme Salva senza aver cambiato niente;
// - le caselle dei titoli lunghi, che vanno a capo e crescono, così si rileggono intere anche sul telefono.

/** Salva senza cambi: la stessa frase in tutte le schermate. */
export const NIENTE = 'Niente da salvare: è tutto com\'era.';

/** Un salvataggio lasciato a metà apposta (niente da salvare, «Annulla»): modulo() e interruttore() non dicono niente. */
export const lascia = () => Object.assign(new Error('annullato'), { name: 'AbortError' });

// dove il browser sa far crescere da sé una casella (field-sizing), basta il CSS; altrove la misura lo script
const DA_SOLA = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
/** Rimisura una casella di rigaLunga() (dopo averle cambiato il testo da script). */
export function adatta(t) {
  if (DA_SOLA || !t.isConnected) return;
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + t.offsetHeight - t.clientHeight}px`;
}
const cresci = adatta;
if (!DA_SOLA && typeof addEventListener === 'function') addEventListener('resize', () => document.querySelectorAll('.g-riga-lunga').forEach(cresci));

/**
 * Fa di un <textarea> una casella di una riga sola per un titolo lungo: va a capo e cresce, ma non accetta a capo
 * («Invio» salva come in una casella normale; incollando, gli a capo diventano spazi).
 */
export function rigaLunga(t) {
  t.rows = 1;
  t.classList.add('g-riga-lunga');
  t.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    t.form?.requestSubmit();
  });
  t.addEventListener('input', () => {
    if (/[\r\n]/.test(t.value)) {
      const dove = t.selectionStart;
      t.value = t.value.replace(/\r\n|\r|\n/g, ' ');
      t.setSelectionRange(dove, dove);
    }
    cresci(t);
  });
  t.addEventListener('focus', () => cresci(t));
  requestAnimationFrame(() => cresci(t));
  return t;
}
