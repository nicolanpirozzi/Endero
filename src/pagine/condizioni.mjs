// Le frasi delle condizioni di vendita che dicono prezzi, sconti, promo, massimo di camicie e spedizioni
// (contenuti/it/legale.json, approvate dal consulente il 2026-11-27): qui si rifanno con i numeri in vigore, cioè con
// le impostazioni salvate dal backoffice (src/configuratore/impostazioni.mjs, worker/gestione/applica-configuratore.mjs).
// Cambiano solo i numeri e le parole che ne dipendono; le frasi restano quelle approvate. Con i numeri dei file escono
// identiche a quelle di legale.json, parola per parola: il build lo controlla (`controllaCondizioni`), così un prezzo
// cambiato nei file e non nelle condizioni ferma il build invece di restare scritto sbagliato. Prima le condizioni
// restavano quelle dei file anche con i prezzi cambiati dal backoffice (revisione del backoffice, 2026-12-09).
import { giornoRoma } from '../configuratore/impostazioni.mjs';

const LETTERE = ['zero', 'una', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici',
  'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove', 'venti'];
const lettere = (n) => LETTERE[n] || String(n);
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
/** '2027-01-06' → '6 gennaio 2027' */
const giorno = (g) => { const [a, m, d] = g.split('-').map(Number); return `${d} ${MESI[m - 1]} ${a}`; };
/** «del 30%», ma «dell'8%», «dell'11%», «dell'80%» */
const del = (n) => (/^(1|8|11|8\d)$/.test(String(n)) ? `dell'${n}%` : `del ${n}%`);
const ZONE = { italia: 'In Italia', ue: "Negli altri Paesi dell'Unione Europea" };

/** La promo vale (o varrà) in questo momento: 'in_corso', 'programmata', o '' (spenta, finita, nessuna). */
function statoPromo(promo, adesso) {
  if (!promo || promo.attiva === false || !(adesso < Date.parse(promo.fine))) return '';
  return adesso < Date.parse(promo.inizio) ? 'programmata' : 'in_corso';
}

/**
 * Le frasi, una per voce: { prezzi, sconti, promo, codice, massimo, italia, ue } (una voce vuota: la frase non c'è).
 * `testi` sono i testi del configuratore in vigore (contenuti/it/configuratore.json con le impostazioni), `promo` la
 * promo in vigore. `adesso`: null per la promo come se valesse (le frasi di partenza), o l'ora per quella vera.
 */
export function frasiVendita(testi, promo, adesso = null) {
  const S = testi.scheda;
  const p = S.prezzi;
  // le personalizzazioni accese (quelle spente dal backoffice non sono più fra i campi), e «tutte» sono quelle
  const N = S.camicia.campi.filter((c) => c.personalizzazione).length;
  const f = {};

  if (!N) f.prezzi = `Il prezzo di una camicia è ${p.base} €.`;
  else {
    const parti = [`${p.base} € senza personalizzazioni`];
    p.scaglioni.forEach((s, i) => {
      const da = s.da, a = Math.min((p.scaglioni[i + 1]?.da ?? N) - 1, N - 1);
      if (a < da) return;
      parti.push(`${s.prezzo} € ${a === da ? `con ${lettere(da)}` : a === da + 1 ? `con ${lettere(da)} o ${lettere(a)}` : `da ${lettere(da)} a ${lettere(a)}`}`);
    });
    parti.push(`${p.tutte} € con ${N === 1 ? 'una' : `tutte e ${lettere(N)}`}`);
    f.prezzi = `Il prezzo di una camicia dipende dalle personalizzazioni che scegli: ${parti.join(', ')}.`;
  }

  // gli sconti per quantità: quelli a zero non ci sono, e nemmeno quelli oltre il massimo di camicie
  const massimo = S.carrello.massimo_pezzi;
  const sconti = (p.sconti || []).filter((x) => x.sconto > 0 && x.da <= massimo);
  f.sconti = sconti.length ? `${sconti.map((x, i) => {
    const solo = sconti[i + 1]?.da === x.da + 1;
    const quante = solo ? `${x.da} camicie` : i === 0 ? `${x.da} camicie o più` : `${x.da} o più`;
    return i === 0 ? `Con ${quante} lo sconto è ${del(x.sconto)}` : `con ${quante} ${del(x.sconto)}`;
  }).join(', ')}: vale sul prezzo delle camicie, non sulla consegna.` : '';

  const stato = !promo ? '' : adesso === null ? 'in_corso' : statoPromo(promo, adesso);
  if (stato) {
    const fine = giorno(giornoRoma(Date.parse(promo.fine) - 1));
    const quando = stato === 'programmata' ? `dal ${giorno(giornoRoma(Date.parse(promo.inizio)))} al ${fine} compreso` : `fino al ${fine} compreso`;
    f.promo = `${promo.nome}: ${quando}, con ${promo.da} camicie o più nello stesso ordine lo sconto è ${del(promo.sconto)}${sconti.length ? ', al posto di quello per quantità' : ''}.`;
  } else f.promo = '';

  // il codice sconto si somma: l'esempio con lo sconto della promo o, senza, con quello per quantità più alto
  const nomePromo = stato ? (/^promo\b/i.test(promo.nome) ? promo.nome : `promo ${promo.nome}`) : '';
  const conCosa = [sconti.length ? 'quello per quantità' : '', nomePromo ? `${sconti.length ? '' : 'quello '}della ${nomePromo}` : ''].filter(Boolean).join(' o ');
  const esempio = stato ? promo.sconto : sconti.length ? sconti[sconti.length - 1].sconto : 0;
  f.codice = conCosa ? `Lo sconto in percentuale di un codice si somma a ${conCosa}: per esempio ${esempio}% e 10% fanno ${Math.min(100, esempio + 10)}%.` : '';

  f.massimo = `Online puoi ordinare fino a ${massimo === 1 ? 'una camicia' : `${massimo} camicie`} in un ordine.`;

  for (const [z, etichetta] of Object.entries(ZONE)) {
    const modi = S.spedizione.opzioni.filter((o) => o.zona === z && o.prezzo > 0);
    const gratis = S.spedizione.zone?.[z]?.gratis_da;
    if (!modi.length || gratis === undefined) { f[z] = ''; continue; }
    f[z] = gratis === 0
      ? `${etichetta}: ${modi.map((o) => `in ${o.dettaglio}`).join(', ')}, sempre gratis.`
      : `${etichetta}: ${modi.map((o) => `in ${o.dettaglio} a ${o.prezzo} €`).join(', ')}, gratis da ${gratis} € di spesa.`;
  }
  return f;
}

// Le frasi della consegna che cambiano quando il backoffice spegne un modo di consegna (proprietario, 2026-12-09:
// «Tutto quello che è presente sul sito può essere… cancellato»), e quella del bottone personalizzato, che si toglie con
// la sua personalizzazione: come stanno in legale.json (il build lo controlla, `controllaCondizioni`). Le frasi nuove
// sono nostre, da far vedere al proprietario (e al consulente, se le vuole rileggere).
const CONSEGNA = {
  oppure: 'Oppure la spediamo.',
  spesa: 'La spesa si conta sul prezzo delle camicie, dopo tutti gli sconti.',
  giorni: 'I giorni si contano da quando il sarto ha confermato le misure.',
  dove: "Spediamo in Italia e negli altri Paesi dell'Unione Europea, tranne le zone che non fanno parte del suo territorio doganale o fiscale (per esempio le isole Canarie, Ceuta e Melilla, i territori francesi d'oltremare, le isole Åland, la Groenlandia, Livigno e Campione d'Italia), San Marino e la Città del Vaticano.",
  bottone: "Per ordini più grandi e per il bottone personalizzato contattaci: ti facciamo un'offerta dedicata.",
};
const CONSEGNA_NUOVE = {
  oppure: 'La spediamo.',
  solo_italia: "Spediamo solo in Italia, tranne Livigno, Campione d'Italia, San Marino e la Città del Vaticano.",
  solo_ue: "Spediamo negli altri Paesi dell'Unione Europea, non in Italia, tranne le zone che non fanno parte del territorio doganale o fiscale dell'Unione (per esempio le isole Canarie, Ceuta e Melilla, i territori francesi d'oltremare, le isole Åland e la Groenlandia).",
  bottone: "Per ordini più grandi contattaci: ti facciamo un'offerta dedicata.",
};
// (il ritiro dice l'indirizzo della sede, che cambia con i dati dell'azienda salvati dal backoffice: si riconosce
// dall'inizio e dalla fine)
const RITIRO = /Puoi ritirare la camicia in laboratorio\b[\s\S]*?senza costi\.\s*/;

/**
 * Vero se il paragrafo `s` ha una frase che il sito riscrive da solo: prezzi, sconti, promo, codice, massimo e
 * spedizioni (`frasiVendita`, con i numeri `testi` e `promo` dei file), consegna, ritiro e bottone (CONSEGNA, RITIRO).
 * Nel backoffice questi paragrafi non si cambiano a mano (worker/gestione/sito-testi.mjs): un paragrafo cambiato a mano
 * non seguirebbe più le consegne spente o i prezzi nuovi (verifica del 2026-12-09).
 */
export function riscrittoDalSito(s, testi, promo) {
  const frasi = [...Object.values(frasiVendita(testi, promo)), ...Object.values(CONSEGNA)].filter(Boolean);
  return typeof s === 'string' && (frasi.some((f) => s.includes(f)) || RITIRO.test(s));
}

/** Toglie da un paragrafo una frase intera, con lo spazio che la separa dalla dopo (o dalla prima). */
const togli = (s, frase) => s.split(`${frase} `).join('').split(` ${frase}`).join('').split(frase).join('');

/** Le consegne accese nei testi: { ritiro, zone: Set, bottone } (bottone: la personalizzazione del bottone è accesa). */
function consegneDi(testi) {
  const S = testi.scheda;
  return {
    ritiro: S.spedizione.opzioni.some((o) => !o.zona),
    zone: new Set(S.spedizione.opzioni.filter((o) => o.zona).map((o) => o.zona)),
    bottone: S.camicia.campi.some((c) => c.nome === 'bottone'),
  };
}

/** Un paragrafo con le frasi della consegna (e del bottone) come sono ora, rispetto a quelle di partenza. */
function conConsegneInVigore(x, prima, ora) {
  let s = x;
  if (prima.bottone && !ora.bottone) s = s.split(CONSEGNA.bottone).join(CONSEGNA_NUOVE.bottone);
  const spedisce = ora.zone.size > 0;
  if (prima.ritiro && !ora.ritiro && spedisce) {
    s = s.replace(RITIRO, '');
    s = s.split(CONSEGNA.oppure).join(CONSEGNA_NUOVE.oppure);
  }
  if (!spedisce && prima.zone.size) {
    for (const f of [CONSEGNA.oppure, CONSEGNA.spesa, CONSEGNA.giorni, CONSEGNA.dove]) s = togli(s, f);
  } else if (prima.zone.has('italia') && prima.zone.has('ue') && ora.zone.size === 1) {
    s = s.split(CONSEGNA.dove).join(ora.zone.has('italia') ? CONSEGNA_NUOVE.solo_italia : CONSEGNA_NUOVE.solo_ue);
  }
  return s;
}

/**
 * I paragrafi delle condizioni con le frasi in vigore al posto di quelle di partenza. `rif`: { testi, promo } da cui
 * sono scritte le frasi di legale.json (i file); `ora`: { testi, promo } in vigore; `adesso`: l'ora. Una frase che non
 * si trova resta com'è (il build se ne accorge prima, con `controllaCondizioni`). Un paragrafo rimasto vuoto si toglie.
 */
export function conNumeriInVigore(paragrafi, rif, ora, adesso) {
  const prima = frasiVendita(rif.testi, rif.promo);
  const dopo = frasiVendita(ora.testi, ora.promo, adesso);
  const consegnePrima = consegneDi(rif.testi), consegneOra = consegneDi(ora.testi);
  return paragrafi.map((x) => {
    let s = x;
    for (const k of Object.keys(prima)) {
      if (!prima[k] || prima[k] === dopo[k] || !s.includes(prima[k])) continue;
      if (dopo[k]) s = s.split(prima[k]).join(dopo[k]);
      // (una frase che non c'è più si toglie con lo spazio che la separa dalla frase dopo, o da quella prima)
      else s = togli(s, prima[k]);
    }
    const nuovo = conConsegneInVigore(s, consegnePrima, consegneOra);
    return nuovo === x ? x : nuovo.trim();
  }).filter((s, i) => s || !paragrafi[i]);
}

/** Per il build: le frasi di partenza devono essere nelle condizioni così come sono; altrimenti un errore che dice quale. */
export function controllaCondizioni(condizioni, testi, promo) {
  const tutto = condizioni.sezioni.flatMap((s) => [...(s.paragrafi || []), ...(s.elenco || [])]).join('\n');
  for (const [k, frase] of Object.entries(frasiVendita(testi, promo))) {
    if (frase && !tutto.includes(frase)) throw new Error(`legale.json, condizioni: manca la frase «${k}» com'è con i numeri di configuratore.json e promo.json: «${frase}». Se i numeri sono cambiati, va cambiata anche la frase (e riletta dal consulente).`);
  }
  // le frasi della consegna e del bottone, che cambiano con le consegne e le personalizzazioni spente dal backoffice
  for (const [k, frase] of Object.entries(CONSEGNA)) {
    if (!tutto.includes(frase)) throw new Error(`legale.json, condizioni: manca la frase «${k}» della consegna: «${frase}». Se è cambiata, va cambiata anche in src/pagine/condizioni.mjs (CONSEGNA), che la riscrive quando il backoffice spegne un modo di consegna.`);
  }
  if (!RITIRO.test(tutto)) throw new Error('legale.json, condizioni: manca la frase del ritiro («Puoi ritirare la camicia in laboratorio… senza costi.»), che src/pagine/condizioni.mjs toglie quando il backoffice spegne il ritiro.');
}
