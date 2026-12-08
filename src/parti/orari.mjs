// Orari e chiusure della sede (backoffice, «Azienda e orari»: proprietario, 2026-12-08). Funzioni pure, senza file né
// orologio: le usano il Worker (worker/pagine.mjs, worker/gestione/applica-sito.mjs), i pezzi delle pagine
// (src/parti/sede.mjs, src/parti/sezioni.mjs) e il backoffice (worker/gestione/sito.mjs, src/gestione/sezioni/sito.js).
//
// La settimana: { lun: [{ apre: '09:00', chiude: '13:00' }, { apre: '15:00', chiude: '19:00' }], …, dom: [] }
// (un giorno senza fasce è chiuso; al più due fasce, per la pausa pranzo). Le chiusure: [{ id, dal, al, frase }],
// date AAAA-MM-GG, ora di Roma, `al` compreso.

export const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const SCHEMA = { lun: 'Monday', mar: 'Tuesday', mer: 'Wednesday', gio: 'Thursday', ven: 'Friday', sab: 'Saturday', dom: 'Sunday' };
const NOMI = { lun: 'lunedì', mar: 'martedì', mer: 'mercoledì', gio: 'giovedì', ven: 'venerdì', sab: 'sabato', dom: 'domenica' };
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export const NOMI_GIORNI = NOMI;

/** Il giorno di oggi a Roma, AAAA-MM-GG (`adesso` in millisecondi). */
export function giornoInItalia(adesso = Date.now()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(adesso));
  } catch {
    return new Date(adesso).toISOString().slice(0, 10);
  }
}

/** La settimana dagli orari del sito (contenuti/it/sito.json, "orari": [{ giorni: ['Monday', …], apre, chiude }]). */
export function settimanaDa(orari = []) {
  const s = Object.fromEntries(GIORNI.map((g) => [g, []]));
  for (const o of orari || []) {
    for (const nome of o.giorni || []) {
      const g = GIORNI.find((x) => SCHEMA[x] === nome);
      if (g) s[g].push({ apre: o.apre, chiude: o.chiude });
    }
  }
  for (const g of GIORNI) s[g].sort((a, b) => a.apre.localeCompare(b.apre));
  return s;
}

const fasceUguali = (a, b) => a.length === b.length && a.every((f, i) => f.apre === b[i].apre && f.chiude === b[i].chiude);

/** I gruppi di giorni con le stesse fasce, nell'ordine della settimana: [{ giorni: ['lun', …], fasce }]. Senza i giorni chiusi. */
export function gruppi(settimana) {
  const out = [];
  for (const g of GIORNI) {
    const fasce = settimana?.[g] || [];
    if (!fasce.length) continue;
    const gruppo = out.find((x) => fasceUguali(x.fasce, fasce));
    if (gruppo) gruppo.giorni.push(g); else out.push({ giorni: [g], fasce });
  }
  return out;
}

/** Gli orari come li vuole il sito (e schema.org): [{ giorni: ['Monday', …], apre, chiude }], una voce per fascia. */
export function orariPerSito(settimana) {
  return gruppi(settimana).flatMap((x) => x.fasce.map((f) => ({ giorni: x.giorni.map((g) => SCHEMA[g]), apre: f.apre, chiude: f.chiude })));
}

const ora = (hhmm) => String(hhmm).replace(/^0(\d)/, '$1');
const fascia = (f) => `${ora(f.apre)}–${ora(f.chiude)}`;

/** I giorni di un gruppo in parole: consecutivi da tre in su come intervallo, se no in elenco. */
function scriviGiorni(giorni, breve) {
  const i = giorni.map((g) => GIORNI.indexOf(g));
  const consecutivi = i.every((x, k) => k === 0 || x === i[k - 1] + 1);
  if (breve) {
    if (consecutivi && giorni.length >= 3) return `${giorni[0]}–${giorni.at(-1)}`;
    return giorni.join(', ');
  }
  const nomi = giorni.map((g) => NOMI[g]);
  let s;
  if (consecutivi && giorni.length >= 3) s = `dal ${nomi[0]} al ${nomi.at(-1)}`;
  else if (nomi.length === 1) s = nomi[0];
  else s = `${nomi.slice(0, -1).join(', ')} e ${nomi.at(-1)}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Gli orari scritti per chi legge. Lunghi (Dove siamo): «Dal lunedì al venerdì, 9:00–18:00»; brevi (piè di pagina):
 * «lun–ven 9:00–18:00». Più gruppi separati da « · »; con la pausa: «9:00–13:00 e 15:00–19:00».
 */
export function scriviOrari(settimana, { breve = false } = {}) {
  return gruppi(settimana).map((x) => breve
    ? `${scriviGiorni(x.giorni, true)} ${x.fasce.map(fascia).join(', ')}`
    : `${scriviGiorni(x.giorni, false)}, ${x.fasce.map(fascia).join(' e ')}`).join(' · ');
}

/** Le chiusure che valgono ancora (finiscono oggi o dopo), dalla più vicina. */
export function chiusureDa(chiusure, oggi) {
  return (Array.isArray(chiusure) ? chiusure : [])
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c?.dal || '') && /^\d{4}-\d{2}-\d{2}$/.test(c?.al || '') && c.al >= oggi)
    .sort((a, b) => a.dal.localeCompare(b.dal) || a.al.localeCompare(b.al));
}

/** Un giorno in parole: «24 dicembre» (con l'anno se non è quello di `oggi`, o se `anno`). */
export function scriviGiorno(iso, oggi = '', { anno = false } = {}) {
  const [a, m, g] = iso.split('-').map(Number);
  return `${g} ${MESI[m - 1]}${anno || (oggi && String(a) !== oggi.slice(0, 4)) ? ` ${a}` : ''}`;
}

/** «dal 8» → «dall'8», «al 11» → «all'11», «il 8» → «l'8». */
const elidi = (s) => s.replace(/\b(dal|al|il) (8|11)\b/g, (_, p, n) => `${p === 'il' ? 'l' : p + 'l'}'${n}`);

/**
 * Una chiusura in parole, con le frasi dei testi (contenuti/it/dove-siamo.json, sede.pannello.chiusure):
 * «Chiusi il 25 dicembre», «Chiusi dal 24 al 26 dicembre», «Chiusi fino al 26 dicembre» (già cominciata), «Oggi siamo
 * chiusi» (l'ultimo giorno è oggi).
 */
export function scriviChiusura(c, oggi, frasi) {
  const anni = c.dal.slice(0, 4) !== c.al.slice(0, 4);
  const al = scriviGiorno(c.al, oggi, { anno: anni });
  if (c.dal <= oggi) return c.al === oggi ? frasi.oggi : elidi(frasi.fino.replace('{al}', al));
  if (c.dal === c.al) return elidi(frasi.giorno.replace('{giorno}', al));
  const stessoMese = c.dal.slice(0, 7) === c.al.slice(0, 7);
  const dal = stessoMese ? String(Number(c.dal.slice(8))) : scriviGiorno(c.dal, oggi, { anno: anni });
  return elidi(frasi.periodo.replace('{dal}', dal).replace('{al}', al));
}

/** Le chiusure per Google (specialOpeningHoursSpecification): chiuso tutto il giorno, dal primo all'ultimo. */
export const chiusurePerGoogle = (chiusure) => chiusure.map((c) => ({ '@type': 'OpeningHoursSpecification', validFrom: c.dal, validThrough: c.al, opens: '00:00', closes: '00:00' }));
