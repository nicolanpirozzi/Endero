// Backoffice, «Utenti»: chi può entrare con la sua email (proprietario, 2026-12-08: «altri utenti»). Toccando una riga
// si apre la persona: il nome (per il registro) e «Togli». Si toglie o si spegne chiunque, anche sé stessi, purché resti
// un'altra persona accesa e già entrata almeno una volta (lo controlla il Worker, worker/gestione/utenti.mjs; dal
// 2026-12-09). Togliendo sé stessi la conferma dice chi resta (revisione del 2026-12-09: con un'email scritta male
// rimasta sola, nessuno entrava più).
import { h, api, attesa, testa, tasto, pillola, scheda, modulo, finestra, conferma, avviso, errore, interruttore, data, metti, vuoto, lasciare } from '../kit.js';
import { ICONE } from './icone.js';

const enc = encodeURIComponent;
const SE_STESSI = 'Uscirai subito e non potrai più entrare.';
const NESSUNO = 'Deve restare almeno un\'altra persona che può entrare.';
const MAI_ENTRATI = 'Prima un\'altra persona deve entrare qui almeno una volta: così si è sicuri che la sua email è giusta.';
const chi = (u) => (u.nome ? `${u.nome} (${u.email})` : u.email);
/** La frase della conferma per sé stessi: chi resta, e chi di loro non è ancora entrato. */
function restano(altri) {
  const nomi = altri.map((u) => `${chi(u)}${u.ultimo_accesso ? '' : ', che non è ancora entrato'}`);
  return `${SE_STESSI} ${altri.length === 1 ? 'Resta' : 'Restano'}: ${nomi.join('; ')}.`;
}
/** Dopo essersi tolti o spenti da soli: la sessione non c'è più, si torna all'accesso. */
const esci = () => { setTimeout(() => location.replace('/gestione/'), 900); };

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

    let tutti = [];
    async function carica() {
      try {
        const { utenti } = await attesa(corpo, api('utenti', { segnale }));
        tutti = utenti;
        if (!utenti.length) { metti(corpo, vuoto('Nessuno.')); return; }
        metti(corpo, scheda('', h('ul', { class: 'g-elenco' }, utenti.map(riga))));
      } catch (e) { errore(e); }
    }
    // la riga si apre toccandola; l'interruttore «Può entrare» sta fuori dal tasto (un interruttore dentro un tasto non
    // si può toccare da solo). Il proprio non c'è: ci si spegne da «Togli», nella finestra
    function riga(u) {
      return h('li', { class: `g-elenco__voce${u.attivo ? '' : ' g-elenco__voce--spenta'}` },
        h('div', { class: 'g-riga-utente' },
          h('button', { type: 'button', class: 'g-elenco__tocca', onclick: () => apri(u) },
            h('span', { class: 'g-elenco__testo' },
              h('span', { class: 'g-elenco__titolo' }, u.nome || u.email),
              h('span', { class: 'g-elenco__sotto' }, [u.nome ? u.email : '', !u.attivo ? 'Non può entrare' : u.ultimo_accesso ? `Ultimo accesso: ${data(u.ultimo_accesso)}` : 'Non è ancora entrato'].filter(Boolean).join(' · '))),
            u.io ? h('span', { class: 'g-elenco__destra' }, pillola('Tu', 'blu')) : null),
          u.io ? null : h('span', { class: 'g-riga-tasti' },
            // (la scritta accanto dice a cosa serve l'interruttore; toccarla lo cambia)
            h('label', { class: 'g-scritta-interruttore' }, h('span', { 'aria-hidden': 'true' }, 'Può entrare'),
              interruttore(u.attivo, async (si) => {
                await api(`utenti/${enc(u.email)}`, { metodo: 'PATCH', corpo: { attivo: si } });
                avviso(si ? 'Può di nuovo entrare' : 'Non può più entrare');
                carica();
              }, `Può entrare: ${u.email}`)))));
    }
    // la persona: il nome si cambia, «Togli» la toglie (anche sé stessi)
    function apri(u) {
      const m = modulo([
        { nome: 'nome', etichetta: 'Nome', tipo: 'testo', max: 60, aiuto: 'Compare nel registro delle modifiche.', largo: true },
      ], { nome: u.nome }, {
        tastiExtra: [tasto('Togli', () => togli(u, f), { tipo: 'chiaro' })],
        salva: async (v) => {
          await api(`utenti/${enc(u.email)}`, { metodo: 'PATCH', corpo: { nome: v.nome } });
          f.chiudi();
          carica();
        },
      });
      const f = finestra(u.nome || u.email, h('div', {},
        h('p', { class: 'g-utente__email' }, u.email, u.io ? pillola('Tu', 'blu') : null),
        m.el));
    }
    async function togli(u, f) {
      // (con il nome cambiato e non salvato, prima la stessa domanda della X)
      if (!(await lasciare(f.dialogo))) return;
      // sé stessi: chi resta acceso, e se nessuno di loro è mai entrato lo si dice subito (il Worker lo rifiuterebbe).
      // L'elenco si rilegge: intanto un'altra persona può essere entrata, o essere stata tolta
      if (u.io) { try { tutti = (await api('utenti', { segnale })).utenti || tutti; } catch { /* l'elenco di prima */ } }
      const altri = tutti.filter((x) => !x.io && x.attivo);
      // (in una finestra con «Ho capito»: un avviso che passa si leggeva male, e sul telefono restava dietro la finestra)
      if (u.io && !altri.length) { await conferma(NESSUNO, { si: 'Ho capito', no: null, pericolo: false }); return; }
      if (u.io && !altri.some((x) => x.ultimo_accesso)) { await conferma(MAI_ENTRATI, { si: 'Ho capito', no: null, pericolo: false }); return; }
      if (!(await conferma(u.io ? 'Toglierti dal backoffice?' : `Togliere ${u.email}?`, { si: 'Togli', dettaglio: u.io ? restano(altri) : 'Non potrà più entrare.' }))) return;
      try {
        const r = await api(`utenti/${enc(u.email)}`, { metodo: 'DELETE' });
        f.chiudi();
        avviso('Tolto');
        if (r.uscito) esci(); else carica();
      } catch (e) { errore(e); }
    }
    await carica();
  },
};
