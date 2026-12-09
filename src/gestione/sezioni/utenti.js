// Backoffice, «Utenti»: chi può entrare con la sua email (proprietario, 2026-12-08: «altri utenti»).
import { h, api, attesa, testa, tasto, pillola, elenco, scheda, modulo, finestra, conferma, avviso, errore, interruttore, data, metti } from '../kit.js';
import { ICONE } from './icone.js';

export default {
  id: 'utenti',
  nome: 'Utenti',
  icona: ICONE.utenti,
  async mostra(dove, { segnale }) {
    const corpo = h('div');
    const aggiungi = () => {
      const m = modulo([
        { nome: 'email', etichetta: 'Email', tipo: 'email', obbligatorio: true, max: 160, largo: true },
        { nome: 'nome', etichetta: 'Nome', tipo: 'testo', max: 60, aiuto: 'Compare nel registro delle modifiche.', largo: true },
      ], {}, {
        scritta: 'Aggiungi', dopo: 'Aggiunto',
        salva: async (v) => { await api('utenti', { corpo: v }); f.chiudi(); carica(); },
      });
      const f = finestra('Nuovo utente', m.el);
      m.caselle.get('email').casella.focus();
    };
    dove.append(testa('Utenti', { sotto: 'Chi può entrare qui con un codice via email.', tasti: [tasto('Aggiungi', aggiungi)] }), corpo);
    async function carica() {
      try {
        const { utenti } = await attesa(corpo, api('utenti', { segnale }));
        metti(corpo, scheda('', elenco(utenti.map((u) => ({
          titolo: u.nome || u.email,
          sotto: [u.nome ? u.email : '', !u.attivo ? 'Non può entrare' : u.ultimo_accesso ? `Ultimo accesso: ${data(u.ultimo_accesso)}` : 'Non è ancora entrato'].filter(Boolean).join(' · '),
          spenta: !u.attivo,
          pillola: u.io ? pillola('Tu', 'blu') : null,
          destra: u.io ? null : h('span', { class: 'g-riga-tasti' },
            // (la scritta accanto dice a cosa serve l'interruttore; toccarla lo cambia)
            h('label', { class: 'g-scritta-interruttore' }, h('span', { 'aria-hidden': 'true' }, 'Può entrare'),
              interruttore(u.attivo, async (si) => { await api(`utenti/${encodeURIComponent(u.email)}`, { metodo: 'PATCH', corpo: { attivo: si } }); avviso(si ? 'Può di nuovo entrare' : 'Non può più entrare'); carica(); }, `Può entrare: ${u.email}`)),
            tasto('Togli', async () => {
              if (!(await conferma(`Togliere ${u.email}?`, { si: 'Togli', dettaglio: 'Non potrà più entrare.' }))) return;
              try { await api(`utenti/${encodeURIComponent(u.email)}`, { metodo: 'DELETE' }); avviso('Tolto'); carica(); } catch (e) { errore(e); }
            }, { tipo: 'chiaro piccolo' })),
        })))));
      } catch (e) { errore(e); }
    }
    await carica();
  },
};
