// Le impostazioni del configuratore che il proprietario cambia dal backoffice (endero.men/gestione, «Camicia su misura»
// e «Promo e barra»; 2026-12-08, punto 19 della direzione creativa: «Subito, appena premi Salva»). Stanno nella
// tabella `impostazioni` del database, una voce per parte (prezzi in euro interi):
//   configuratore.prezzi   { base, scaglioni: [prezzo, …], tutte, sconti: [{ da, sconto }, …], spedizioni: { id: euro },
//                            gratis: { italia, ue }, massimo_pezzi }
//   configuratore.scelte   { personalizzazioni_spente: [nome, …], colli_spenti: [id, …], consegne_spente: [id, …],
//                            nomi: { personalizzazioni: { nome: «nome sul sito» }, colli: { id: «nome sul sito» } } }
//   configuratore.tessuti  { spenti: [id, …], nomi: { id: «nome sul sito» } }
//   configuratore.promo    { attiva, nome, da, sconto, inizio, fine, barra: { accesa, etichetta, testo, breve, scadenza,
//                            invito, invito_breve } }
// Qui si applicano ai testi del configuratore (contenuti/it/configuratore.json) e alla promo (contenuti/it/promo.json):
// ne escono quelli «in vigore», uguali in pagina (src/configuratore/ordine.mjs li legge dal blocco
// #impostazioni-configuratore della pagina), nel Worker che riceve l'ordine (worker/ordine.mjs, dal database a ogni
// ordine) e nelle pagine che il Worker rifà (worker/gestione/applica-configuratore.mjs). Senza impostazioni esce tutto
// com'è nei file: il sito resta quello di prima.
// Chi legge è tollerante (un valore che non va si salta e resta quello dei file); chi salva (worker/gestione/
// configuratore.mjs, con `prezziDaModulo` e gli altri controlli qui sotto) controlla tutto e dice cosa non va.

export const CHIAVI = { prezzi: 'configuratore.prezzi', scelte: 'configuratore.scelte', tessuti: 'configuratore.tessuti', promo: 'configuratore.promo' };

// Le frasi per chi ordina da una pagina rimasta aperta mentre una scelta veniva spenta (frasi nostre, da far vedere al
// proprietario: in configuratore.json non c'erano).
export const FRASI = {
  scelta_spenta: 'Questa scelta non è più disponibile: ricarica la pagina.',
  tessuto_spento: 'Questo tessuto non è più disponibile: ricarica la pagina e scegline un altro.',
  consegna_spenta: 'Questo modo di consegna non c\'è più: ricarica la pagina e scegline un altro.',
};

const oggetto = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const intero = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const parola = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const ISTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const istante = (v) => (typeof v === 'string' && ISTANTE.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
const ID = /^[a-z0-9_-]{1,32}$/;
const copia = (x) => JSON.parse(JSON.stringify(x));

// ------------------------------------------------------------------ prezzi

/** I prezzi dei file (euro interi): { base, scaglioni, tutte, sconti, spedizioni, gratis, massimo_pezzi }. */
export function prezziDi(testi) {
  const S = testi.scheda;
  return {
    base: S.prezzi.base,
    scaglioni: S.prezzi.scaglioni.map((s) => s.prezzo),
    tutte: S.prezzi.tutte,
    sconti: (S.prezzi.sconti || []).map((x) => ({ da: x.da, sconto: x.sconto })),
    spedizioni: Object.fromEntries(S.spedizione.opzioni.filter((o) => o.prezzo > 0).map((o) => [o.id, o.prezzo])),
    gratis: Object.fromEntries(Object.entries(S.spedizione.zone).map(([z, v]) => [z, v.gratis_da])),
    massimo_pezzi: S.carrello.massimo_pezzi,
  };
}

const ZONA = { italia: 'in Italia', ue: "nell'Unione Europea" };
/**
 * Le voci dei prezzi, nell'ordine del modulo del backoffice: [{ nome, etichetta, tipo: 'euro'|'numero'|'percento',
 * gruppo }]. `nome` è il nome piatto della casella (base, scaglione_0, sconto_da_0, spedizione_sette, gratis_italia…).
 */
export function vociPrezzi(testi) {
  const S = testi.scheda;
  const sc = S.prezzi.scaglioni;
  const voci = [{ nome: 'base', etichetta: 'Prezzo di partenza', tipo: 'euro', gruppo: 'camicia' }];
  sc.forEach((s, i) => {
    const fino = sc[i + 1] ? sc[i + 1].da - 1 : null;
    const etichetta = fino === null ? `Da ${s.da} personalizzazioni`
      : fino === s.da ? `Con ${s.da} personalizzazion${s.da === 1 ? 'e' : 'i'}`
        : fino === s.da + 1 ? `Con ${s.da} o ${fino} personalizzazioni` : `Da ${s.da} a ${fino} personalizzazioni`;
    voci.push({ nome: `scaglione_${i}`, etichetta, tipo: 'euro', gruppo: 'camicia' });
  });
  voci.push({ nome: 'tutte', etichetta: 'Con tutte le personalizzazioni accese', tipo: 'euro', gruppo: 'camicia' });
  (S.prezzi.sconti || []).forEach((_, i) => {
    voci.push({ nome: `sconto_da_${i}`, etichetta: `Sconto ${i + 1}: da quante camicie`, tipo: 'numero', gruppo: 'sconti' });
    voci.push({ nome: `sconto_${i}`, etichetta: `Sconto ${i + 1}: quanto (%)`, tipo: 'percento', gruppo: 'sconti' });
  });
  for (const z of Object.keys(S.spedizione.zone)) {
    for (const o of S.spedizione.opzioni.filter((x) => x.prezzo > 0 && x.zona === z)) {
      voci.push({ nome: `spedizione_${o.id}`, etichetta: `${o.nome}, ${o.dettaglio.toLowerCase()}`, tipo: 'euro', gruppo: z });
    }
    voci.push({ nome: `gratis_${z}`, etichetta: `Spedizione gratis ${ZONA[z] || z} da`, tipo: 'euro', gruppo: z });
  }
  voci.push({ nome: 'massimo_pezzi', etichetta: 'Camicie al massimo in un ordine online', tipo: 'numero', gruppo: 'ordine' });
  return voci;
}

/** I prezzi come caselle piatte del modulo: { base: 80, scaglione_0: 100, …, sconto_da_0: 3, sconto_0: 10, … }. */
export function prezziPiatti(p) {
  const v = { base: p.base, tutte: p.tutte, massimo_pezzi: p.massimo_pezzi };
  p.scaglioni.forEach((x, i) => { v[`scaglione_${i}`] = x; });
  p.sconti.forEach((x, i) => { v[`sconto_da_${i}`] = x.da; v[`sconto_${i}`] = x.sconto; });
  for (const [id, x] of Object.entries(p.spedizioni)) v[`spedizione_${id}`] = x;
  for (const [z, x] of Object.entries(p.gratis)) v[`gratis_${z}`] = x;
  return v;
}

/** Un importo scritto in una casella («85», «85,00», 85) in euro interi; NaN se non è un numero, -1 se ha i centesimi. */
function euroInteri(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? v : -1) : NaN;
  const s = String(v ?? '').trim().replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isInteger(n) ? n : -1;
}

/**
 * I prezzi scritti nel modulo del backoffice (caselle piatte), controllati: { prezzi } se vanno bene, o { errore, campo }
 * con la prima cosa che non va (la frase va sotto la sua casella).
 */
export function prezziDaModulo(v, testi) {
  const voci = vociPrezzi(testi);
  const p = prezziDi(testi);
  const leggi = (nome) => (oggetto(v) ? v[nome] : undefined);
  const no = (campo, errore) => ({ errore, campo });
  const valori = {};
  for (const x of voci) {
    const grezzo = leggi(x.nome);
    if (grezzo === undefined || grezzo === null || String(grezzo).trim() === '') return no(x.nome, 'Da riempire.');
    if (x.tipo === 'euro') {
      const n = euroInteri(grezzo);
      if (n === -1) return no(x.nome, 'Scrivi un prezzo in euro interi, senza centesimi.');
      if (Number.isNaN(n)) return no(x.nome, 'Scrivi un numero, per esempio 85.');
      const minimo = x.nome.startsWith('gratis_') ? 0 : 1;
      if (n < minimo) return no(x.nome, 'Il prezzo deve essere più di zero.');
      if (n > (x.nome.startsWith('gratis_') ? 99999 : 9999)) return no(x.nome, 'È troppo alto: controlla il numero.');
      valori[x.nome] = n;
    } else {
      const n = typeof grezzo === 'number' ? grezzo : Number(String(grezzo).trim().replace(',', '.'));
      if (!Number.isInteger(n)) return no(x.nome, 'Scrivi un numero intero.');
      if (x.tipo === 'percento' && (n < 0 || n > 90)) return no(x.nome, 'Scrivi uno sconto tra 0 e 90.');
      if (x.nome.startsWith('sconto_da_') && (n < 2 || n > 9999)) return no(x.nome, 'Scrivi un numero di camicie da 2 in su.');
      if (x.nome === 'massimo_pezzi' && (n < 1 || n > 9999)) return no(x.nome, 'Scrivi un numero tra 1 e 9999.');
      valori[x.nome] = n;
    }
  }
  // i prezzi della camicia salgono con le personalizzazioni (uguali vanno bene)
  const scala = ['base', ...p.scaglioni.map((_, i) => `scaglione_${i}`), 'tutte'];
  for (let i = 1; i < scala.length; i++) {
    if (valori[scala[i]] < valori[scala[i - 1]]) return no(scala[i], `Non può costare meno del prezzo sopra (${valori[scala[i - 1]]} €).`);
  }
  // gli sconti: ognuno da più camicie del precedente, e mai più piccolo. Uno sconto a 0 è spento (proprietario,
  // 2026-12-09: «Tutto quello che è presente sul sito può essere… cancellato»): non conta nel confronto, che si fa con
  // lo sconto acceso sopra; pagina, Worker e condizioni lo saltano (ordine.mjs, sconto; src/pagine/condizioni.mjs)
  let sopra = -1;
  for (let i = 0; i < p.sconti.length; i++) {
    if (valori[`sconto_${i}`] === 0) continue;
    if (sopra >= 0) {
      if (valori[`sconto_da_${i}`] <= valori[`sconto_da_${sopra}`]) return no(`sconto_da_${i}`, `Deve essere più di ${valori[`sconto_da_${sopra}`]}, come nello sconto sopra.`);
      if (valori[`sconto_${i}`] < valori[`sconto_${sopra}`]) return no(`sconto_${i}`, `Non può essere meno dello sconto sopra (${valori[`sconto_${sopra}`]}%).`);
    }
    sopra = i;
  }
  return {
    prezzi: {
      base: valori.base,
      scaglioni: p.scaglioni.map((_, i) => valori[`scaglione_${i}`]),
      tutte: valori.tutte,
      sconti: p.sconti.map((_, i) => ({ da: valori[`sconto_da_${i}`], sconto: valori[`sconto_${i}`] })),
      spedizioni: Object.fromEntries(Object.keys(p.spedizioni).map((id) => [id, valori[`spedizione_${id}`]])),
      gratis: Object.fromEntries(Object.keys(p.gratis).map((z) => [z, valori[`gratis_${z}`]])),
      massimo_pezzi: valori.massimo_pezzi,
    },
  };
}

/** I prezzi salvati, letti con tolleranza: ogni valore che non va resta quello dei file. */
export function prezziLetti(x, testi) {
  const p = prezziDi(testi);
  const o = oggetto(x);
  if (!o) return null;
  const e = (v, min = 1, max = 9999) => intero(v, min, max);
  return {
    base: e(o.base) ?? p.base,
    scaglioni: p.scaglioni.map((d, i) => e(o.scaglioni?.[i]) ?? d),
    tutte: e(o.tutte) ?? p.tutte,
    sconti: p.sconti.map((d, i) => ({ da: e(o.sconti?.[i]?.da, 2) ?? d.da, sconto: e(o.sconti?.[i]?.sconto, 0, 90) ?? d.sconto })),
    spedizioni: Object.fromEntries(Object.entries(p.spedizioni).map(([id, d]) => [id, e(oggetto(o.spedizioni)?.[id]) ?? d])),
    gratis: Object.fromEntries(Object.entries(p.gratis).map(([z, d]) => [z, e(oggetto(o.gratis)?.[z], 0, 99999) ?? d])),
    massimo_pezzi: e(o.massimo_pezzi) ?? p.massimo_pezzi,
  };
}

// ------------------------------------------------------------------ scelte, consegne e tessuti

/**
 * Le voci che si spengono o si rinominano: { personalizzazioni: [{ nome, etichetta }], colli: [{ id, nome }],
 * consegne: [{ id, nome, dettaglio, zona }] } (il ritiro non ha zona).
 */
/** Il nome di una consegna nel backoffice: «Spedizione in Italia, 7 giorni lavorativi» (le spedizioni hanno lo stesso nome). */
export const nomeConsegna = (c) => (c.zona ? `${c.nome}, ${String(c.dettaglio || '').toLowerCase()}` : c.nome);

export function scelteDi(testi) {
  const campi = testi.scheda.camicia.campi;
  return {
    personalizzazioni: campi.filter((c) => c.personalizzazione).map((c) => ({ nome: c.nome, etichetta: c.etichetta })),
    colli: (campi.find((c) => c.nome === 'collo')?.opzioni || []).map((o) => ({ id: o.id, nome: o.nome })),
    consegne: testi.scheda.spedizione.opzioni.map((o) => ({ id: o.id, nome: o.nome, dettaglio: o.dettaglio, zona: o.zona || '' })),
  };
}

// ------------------------------------------------------------------ nomi sul sito

// I nomi sul sito di tessuti, colli e personalizzazioni (proprietario, 2026-12-09: «Tutto quello che è presente sul
// sito può essere… aggiornato, modificato»): il nome nuovo vale nel configuratore, nella scheda del su misura in pagina
// iniziale, nelle condizioni, nell'email al cliente e nella scheda dell'ordine; a Endero arriva anche quello di
// partenza, fra parentesi (worker/email.mjs, worker/gestione/ordini.mjs). I nomi veri delle cartelle dei tessuti non
// c'entrano: restano nell'archivio riservato.
/** Le lettere al più di un nome sul sito (il nome di partenza più lungo, fra i tessuti, ne ha 35). */
export const NOME_MASSIMO = 40;
// (nessun segno di HTML né di segnaposto: i nomi finiscono in pagine ed email, e «[[ ]]» in giallo nelle anteprime)
const SEGNI = /[<>{}[\]]/;
/** Un nome scritto nel backoffice, ripulito (spazi semplici, niente a capo). */
export const nomePulito = (v) => parola(v, 1000);

/**
 * Controlla un nome sul sito (già ripulito): '' se va bene, o la frase da mostrare sotto la casella. `altri`: i nomi in
 * vigore delle altre voci dello stesso gruppo (due tessuti con lo stesso nome nel configuratore non si distinguono).
 */
export function erroreNome(nome, altri = []) {
  if (!nome) return 'Scrivi un nome.';
  if (nome.length > NOME_MASSIMO) return `Al massimo ${NOME_MASSIMO} lettere.`;
  if (SEGNI.test(nome)) return 'Non usare i segni < > { } [ ].';
  const k = nome.toLocaleLowerCase('it');
  if (altri.some((a) => String(a).toLocaleLowerCase('it') === k)) return 'C\'è già un\'altra voce con questo nome.';
  return '';
}

/**
 * I nomi salvati ({ id: nome }), letti con tolleranza: solo voci che esistono (`partenza`: Map id → nome di partenza;
 * senza, basta la forma dell'id) e nomi che vanno, diversi da quello di partenza.
 */
function nomiLetti(x, partenza = null) {
  const o = oggetto(x);
  const out = {};
  if (!o) return out;
  for (const [id, v] of Object.entries(o)) {
    if (partenza ? !partenza.has(id) : !ID.test(id)) continue;
    const n = parola(v, NOME_MASSIMO);
    if (n && !SEGNI.test(n) && n !== partenza?.get(id)) out[id] = n;
  }
  return out;
}

/**
 * Le scelte salvate, ripulite: solo voci che esistono, almeno un collo e una consegna accesi, i nomi sul sito che vanno.
 * { personalizzazioni_spente, colli_spenti, consegne_spente, nomi: { personalizzazioni, colli } }.
 */
export function scelteLette(x, testi) {
  const o = oggetto(x) || {};
  const { personalizzazioni, colli, consegne } = scelteDi(testi);
  const tra = (v, quali) => [...new Set(Array.isArray(v) ? v : [])].filter((n) => quali.has(n));
  const pers = tra(o.personalizzazioni_spente, new Set(personalizzazioni.map((p) => p.nome)));
  let col = tra(o.colli_spenti, new Set(colli.map((c) => c.id)));
  if (col.length >= colli.length) col = [];
  let con = tra(o.consegne_spente, new Set(consegne.map((c) => c.id)));
  if (con.length >= consegne.length) con = [];
  const nomi = oggetto(o.nomi) || {};
  return {
    personalizzazioni_spente: pers, colli_spenti: col, consegne_spente: con,
    nomi: {
      personalizzazioni: nomiLetti(nomi.personalizzazioni, new Map(personalizzazioni.map((p) => [p.nome, p.etichetta]))),
      colli: nomiLetti(nomi.colli, new Map(colli.map((c) => [c.id, c.nome]))),
    },
  };
}

/** I tessuti spenti e rinominati, ripuliti (solo la forma: un id che non c'è nel catalogo non fa niente). */
export function tessutiLetti(x) {
  const o = oggetto(x);
  const v = Array.isArray(o?.spenti) ? o.spenti : [];
  return { spenti: [...new Set(v.filter((t) => typeof t === 'string' && ID.test(t)))].slice(0, 5000), nomi: nomiLetti(o?.nomi) };
}

// ------------------------------------------------------------------ promo

/** I campi della promo che si cambiano, con il loro massimo di lettere. */
export const TESTI_BARRA = { etichetta: 30, testo: 90, breve: 30, scadenza: 30, invito: 40, invito_breve: 20 };

/** La promo come la vuole il modulo, dai file: { attiva, nome, da, sconto, inizio, fine, barra: { accesa, … } }. */
export function promoDi(promo) {
  return {
    attiva: promo.attiva !== false,
    nome: promo.nome,
    da: promo.da,
    sconto: promo.sconto,
    inizio: istante(promo.inizio),
    fine: promo.fine,
    barra: { accesa: !!promo.barra, ...Object.fromEntries(Object.keys(TESTI_BARRA).map((k) => [k, promo.barra?.[k] || ''])) },
  };
}

/** La promo salvata, letta con tolleranza: ciò che non va resta come nei file. */
export function promoLetta(x, promoFile) {
  const o = oggetto(x);
  if (!o) return null;
  const d = promoDi(promoFile);
  const b = oggetto(o.barra) || {};
  return {
    attiva: typeof o.attiva === 'boolean' ? o.attiva : d.attiva,
    nome: parola(o.nome, 40) || d.nome,
    da: intero(o.da, 1, 9999) ?? d.da,
    sconto: intero(o.sconto, 1, 90) ?? d.sconto,
    inizio: istante(o.inizio),
    fine: istante(o.fine) || d.fine,
    barra: {
      accesa: typeof b.accesa === 'boolean' ? b.accesa : d.barra.accesa,
      // la frase breve si può lasciare vuota (la barra del telefono mostra allora la frase intera): vuota resta vuota,
      // non torna quella dei file, che dice i numeri della promo di partenza (revisione del backoffice, 2026-12-09)
      ...Object.fromEntries(Object.entries(TESTI_BARRA).map(([k, max]) => [k, k === 'breve' && typeof b[k] === 'string' ? parola(b[k], max) : parola(b[k], max) || d.barra[k]])),
    },
  };
}

// ------------------------------------------------------------------ tutto insieme

/** Cambia in una frase dei pezzi di testo, tutti insieme (così un 200 che diventa 300 non si confonde con il 300 di prima). */
function sostituisci(s, coppie) {
  if (typeof s !== 'string') return s;
  const segni = coppie.map((_, i) => `\u0000${i}\u0000`);
  coppie.forEach(([v], i) => { if (v) s = s.split(v).join(segni[i]); });
  coppie.forEach(([, n], i) => { s = s.split(segni[i]).join(n); });
  return s;
}
/** Applica `f` a tutte le frasi di un oggetto (non alle note, che cominciano con «_»). */
function ogniFrase(o, f) {
  for (const [k, v] of Object.entries(o)) {
    if (k.startsWith('_')) continue;
    if (typeof v === 'string') o[k] = f(v);
    else if (v && typeof v === 'object') ogniFrase(v, f);
  }
}

// Le consegne spente (proprietario, 2026-12-09): una consegna spenta sparisce dal passo Spedizione, dalle condizioni e
// da ogni frase che la elenca; i Paesi di una zona senza consegne accese non si scelgono. Senza il ritiro, le frasi
// che lo offrono diventano frasi della sola spedizione; senza spedizioni, il passo è il solo ritiro. Frasi nostre, da
// far vedere al proprietario. (Gli ordini già fatti con una consegna spenta restano com'erano: la scheda dell'ordine e le
// email li leggono con i modi dei file, src/configuratore/ordine.mjs, SPEDIZIONI_TUTTE.)
const NOTA_ZONA = { italia: 'in Italia', ue: "negli altri Paesi dell'Unione Europea" };
const SENZA_RITIRO = [[/^Ritiro o spedizione$/, 'Spedizione'], [/^Scegli ritiro o spedizione\.$/, 'Scegli la spedizione.'], [/scegli il ritiro o scrivici/, 'scrivici']];
const SOLO_RITIRO = [[/^Ritiro o spedizione$/, 'Ritiro in laboratorio'], [/^Scegli ritiro o spedizione\.$/, 'Scegli il ritiro in laboratorio.']];
const cambiaFrasi = (o, regole) => { if (o) ogniFrase(o, (f) => regole.reduce((x, [da, a]) => x.replace(da, a), f)); };

function conConsegne(S, spente) {
  const sp = S.spedizione;
  const via = new Set(spente);
  const tutteLeZone = Object.keys(sp.zone || {});
  sp.opzioni = sp.opzioni.filter((o) => !via.has(o.id));
  const zone = new Set(sp.opzioni.filter((o) => o.zona).map((o) => o.zona));
  sp.paesi = sp.paesi.filter((p) => zone.has(p.zona));
  // la spedizione gratuita: solo le zone dove si spedisce ancora
  if (tutteLeZone.some((z) => !zone.has(z))) {
    const parti = tutteLeZone.filter((z) => zone.has(z)).map((z) => (sp.zone[z].gratis_da === 0 ? `sempre ${NOTA_ZONA[z] || z}` : `da ${sp.zone[z].gratis_da} € ${NOTA_ZONA[z] || z}`));
    sp.gratis_nota = parti.length ? `Spedizione gratuita ${parti.join(' e ')}.`.replace('gratuita sempre', 'sempre gratuita') : '';
  }
  const ritiro = sp.opzioni.some((o) => !o.zona);
  const quali = [S.passi.find((p) => p.id === 'spedizione'), S.pagamento?.voci, S.errori];
  if (!ritiro) for (const o of quali) cambiaFrasi(o, SENZA_RITIRO);
  if (!zone.size) {
    for (const o of quali) cambiaFrasi(o, SOLO_RITIRO);
    const passo = S.passi.find((p) => p.id === 'spedizione');
    if (passo?.nome === 'Spedizione') passo.nome = 'Ritiro';
    if (S.pagamento?.voci?.spedizione === 'Ritiro in laboratorio') S.pagamento.voci.spedizione = 'Ritiro';
  }
}

// Il nome sul sito di una personalizzazione vale anche per le sue voci e i suoi avvisi (verifica del 2026-12-09:
// «Tasca sul petto» e subito sotto «Tessuto del taschino»). Nelle voci, «Tessuto del taschino» diventa «Tessuto · Tasca
// sul petto» e «Iniziali lettere» «Lettere · Monogramma»; negli avvisi, che stanno sotto la voce, il nome si toglie:
// «Scegli il tessuto del taschino.» diventa «Scegli il tessuto.». Il nome si riconosce intero («interno collo») o dalla
// sua prima parola, se è lunga («Asola colorata» → «dell'asola»).
const PRIMA_DI = "(?:\\s+(?:d(?:el|ello|ella|ei|egli|elle|i)|il|lo|la|i|gli|le)\\s+|\\s+(?:dell|l)['’]\\s*)";
const DI = "(?:\\s+d(?:el|ello|ella|ei|egli|elle|i)\\s+|\\s+dell['’]\\s*)";
const FINE = '(?![\\p{L}\\p{N}])';
const scappa = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const maiuscola = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function comeSiChiama(vecchio) {
  const intero = vecchio.trim().toLowerCase();
  const prima = intero.split(/\s+/)[0];
  return [...new Set([intero, ...(prima.length >= 4 ? [prima] : [])])].map(scappa);
}

/** L'etichetta di una voce con il nome nuovo della sua personalizzazione (com'era, se non la nomina). */
function voceRinominata(etichetta, vecchio, nuovo) {
  if (typeof etichetta !== 'string') return etichetta;
  for (const n of comeSiChiama(vecchio)) {
    const dopo = new RegExp(`^(.+?)${DI}${n}${FINE}(.*)$`, 'iu').exec(etichetta);
    if (dopo) return `${dopo[1]}${dopo[2]} · ${nuovo}`;
    const inizio = new RegExp(`^${n}${FINE}\\s*(.*)$`, 'iu').exec(etichetta);
    if (inizio) return inizio[1] ? `${maiuscola(inizio[1])} · ${nuovo}` : nuovo;
    const dentro = new RegExp(`${PRIMA_DI}?${n}${FINE}`, 'iu');
    if (dentro.test(etichetta)) return etichetta.replace(dentro, (m) => (/^\s/.test(m) ? ` ${nuovo}` : nuovo));
  }
  return etichetta;
}

/** Un avviso senza il nome di prima: sta sotto la voce, che dice già di cosa si parla. */
function avvisoRinominato(frase, vecchio) {
  if (typeof frase !== 'string') return frase;
  for (const n of comeSiChiama(vecchio)) {
    const via = new RegExp(`${PRIMA_DI}${n}${FINE}`, 'iu');
    if (via.test(frase)) return frase.replace(via, '');
  }
  return frase;
}

/**
 * Le impostazioni salvate (`grezze`: { chiave: valore } come nel database, o il blocco della pagina) applicate ai testi
 * del configuratore e alla promo dei file. Restituisce { testi, promo, tessutiSpenti, personalizzazioniSpente,
 * colliSpenti, consegneSpente } (quattro Set) e nomiTessuti (Map id → nome sul sito, solo i cambiati; i nomi dei
 * tessuti non sono nei testi: li cambia chi scrive le pagine, worker/gestione/applica-configuratore.mjs). Senza
 * impostazioni, i file come sono.
 */
export function conImpostazioni(testiFile, promoFile, grezze = {}) {
  const g = oggetto(grezze) || {};
  const prezzi = prezziLetti(g[CHIAVI.prezzi], testiFile);
  const scelte = scelteLette(g[CHIAVI.scelte], testiFile);
  const tessuti = tessutiLetti(g[CHIAVI.tessuti]);
  const pr = promoLetta(g[CHIAVI.promo], promoFile);
  const nomiP = Object.entries(scelte.nomi.personalizzazioni), nomiC = Object.entries(scelte.nomi.colli);
  const uscita = {
    testi: testiFile, promo: promoFile,
    tessutiSpenti: new Set(tessuti.spenti), personalizzazioniSpente: new Set(scelte.personalizzazioni_spente), colliSpenti: new Set(scelte.colli_spenti),
    consegneSpente: new Set(scelte.consegne_spente), nomiTessuti: new Map(Object.entries(tessuti.nomi)),
  };
  if (!prezzi && !scelte.personalizzazioni_spente.length && !scelte.colli_spenti.length && !scelte.consegne_spente.length && !nomiP.length && !nomiC.length && !pr) return uscita;
  const testi = copia(testiFile);
  const S = testi.scheda;
  if (prezzi) {
    const prima = prezziDi(testiFile);
    S.prezzi.base = prezzi.base;
    S.prezzi.scaglioni.forEach((s, i) => { s.prezzo = prezzi.scaglioni[i]; });
    S.prezzi.tutte = prezzi.tutte;
    S.prezzi.sconti = prezzi.sconti.map((x) => ({ ...x }));
    for (const o of S.spedizione.opzioni) if (o.id in prezzi.spedizioni) o.prezzo = prezzi.spedizioni[o.id];
    for (const [z, v] of Object.entries(prezzi.gratis)) S.spedizione.zone[z].gratis_da = v;
    S.carrello.massimo_pezzi = prezzi.massimo_pezzi;
    // le frasi con le soglie della spedizione gratuita e con il massimo di camicie
    S.spedizione.gratis_nota = sostituisci(S.spedizione.gratis_nota, Object.keys(prima.gratis).map((z) => [`da ${prima.gratis[z]} €`, `da ${prezzi.gratis[z]} €`]));
    if (prezzi.massimo_pezzi !== prima.massimo_pezzi) {
      const vecchio = new RegExp(`\\b${prima.massimo_pezzi}\\b`, 'g');
      for (const [o, k] of [[S.errori, 'quantita'], [S.errori, 'pezzi_troppi'], [S.richiesta, 'pezzi']]) if (typeof o?.[k] === 'string') o[k] = o[k].replace(vecchio, String(prezzi.massimo_pezzi));
    }
  }
  // i nomi sul sito: l'etichetta della personalizzazione, con le sue voci e i suoi avvisi; il nome del collo
  for (const [nome, nuovo] of nomiP) {
    const c = S.camicia.campi.find((x) => x.nome === nome);
    if (!c) continue;
    const vecchio = c.etichetta;
    c.etichetta = nuovo;
    if (!vecchio || vecchio === nuovo) continue;
    for (const v of c.se_si || []) {
      v.etichetta = voceRinominata(v.etichetta, vecchio, nuovo);
      if (S.errori && typeof S.errori[v.nome] === 'string') S.errori[v.nome] = avvisoRinominato(S.errori[v.nome], vecchio);
    }
  }
  if (nomiC.length) {
    const collo = S.camicia.campi.find((c) => c.nome === 'collo');
    for (const o of collo?.opzioni || []) if (scelte.nomi.colli[o.id]) o.nome = scelte.nomi.colli[o.id];
  }
  if (scelte.personalizzazioni_spente.length) {
    const via = new Set(scelte.personalizzazioni_spente);
    S.camicia.campi = S.camicia.campi.filter((c) => !(c.personalizzazione && via.has(c.nome)));
  }
  if (scelte.colli_spenti.length) {
    const collo = S.camicia.campi.find((c) => c.nome === 'collo');
    const via = new Set(scelte.colli_spenti);
    collo.opzioni = collo.opzioni.filter((o) => !via.has(o.id));
    if (via.has(collo.predefinita)) collo.predefinita = collo.opzioni[0].id;
  }
  if (scelte.consegne_spente.length) conConsegne(S, scelte.consegne_spente);
  let promo = promoFile;
  if (pr) {
    promo = {
      ...copia(promoFile), attiva: pr.attiva, nome: pr.nome, da: pr.da, sconto: pr.sconto, fine: pr.fine,
      barra: pr.barra.accesa ? { ...copia(promoFile.barra || {}), ...Object.fromEntries(Object.keys(TESTI_BARRA).map((k) => [k, pr.barra[k]])) } : null,
    };
    if (pr.inizio) promo.inizio = pr.inizio; else delete promo.inizio;
    // il nome della promo nelle frasi del riquadro («Promo Natale: ancora 2 camicie…»)
    if (pr.nome !== promoFile.nome) for (const parte of [S.carrello, S.pagamento]) if (parte) ogniFrase(parte, (s) => sostituisci(s, [[promoFile.nome, pr.nome]]));
  }
  return { ...uscita, testi, promo };
}

/**
 * Il primo istante di un giorno a Roma ('2027-01-06' → '2027-01-05T23:00:00Z'), per le date della promo: il giorno
 * scritto nel backoffice è un giorno italiano. Vuoto se il giorno non va.
 */
export function mezzanotteRoma(giorno) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(giorno || ''));
  if (!m) return '';
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(utc) || new Date(utc).toISOString().slice(0, 10) !== giorno) return '';
  for (const ore of [1, 2, 0, 3]) {
    const t = utc - ore * 3600e3;
    if (giornoRoma(t) === giorno && oraRoma(t) === '00:00') return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  return '';
}
const ROMA_GIORNO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });
const ROMA_ORA = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Il giorno a Roma di un istante (millisecondi): 'AAAA-MM-GG'. */
export const giornoRoma = (t) => ROMA_GIORNO.format(new Date(t));
const oraRoma = (t) => ROMA_ORA.format(new Date(t));
