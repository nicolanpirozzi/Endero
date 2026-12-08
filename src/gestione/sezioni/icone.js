// Le icone del menu del backoffice: tratto da 1,6 su 24 punti, come le icone del sito.
const s = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICONE = {
  numeri: s('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  ordini: s('<path d="M8.5 4.5a3.5 3.5 0 0 1 7 0"/><path d="M4.5 7.5h15l-1.2 12.1a1.6 1.6 0 0 1-1.6 1.4H7.3a1.6 1.6 0 0 1-1.6-1.4z"/>'),
  richieste: s('<path d="M4 5h16v11H9l-5 4z"/>'),
  prodotti: s('<path d="M10.3 4.3a1.9 1.9 0 1 1 2.9 1.6c-.7.4-1.2.8-1.2 1.6v.4M12 8l-8.6 6.3c-.8.6-.4 1.7.6 1.7h16c1 0 1.4-1.1.6-1.7z"/>'),
  codici: s('<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.7 6.7a1.4 1.4 0 0 1-2 0z"/><circle cx="8" cy="8" r="1.4"/>'),
  configuratore: s('<path d="M8 3l4 3 4-3 5 3-2 5-3-1v11H8V10l-3 1-2-5z"/>'),
  promo: s('<path d="M4 9v6h3l7 4V5L7 9z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5"/>'),
  sito: s('<path d="M4 21V9l8-5 8 5v12"/><path d="M10 21v-6h4v6"/>'),
  testi: s('<path d="M5 4h14M5 9h14M5 14h9M5 19h6"/>'),
  utenti: s('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4M18 14.3c1.8.9 3 2.9 3 5.7"/>'),
  registro: s('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
};
