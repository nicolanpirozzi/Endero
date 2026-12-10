// Controlla le regole dell'ordine del configuratore (src/configuratore/ordine.mjs), le stesse in pagina e nel Worker:
// prezzo per numero di personalizzazioni, quantità, sconti per quantità e Promo Natale (2026-11-28), più camicie in un
// ordine, spedizione, campi che dipendono da una scelta, misure, valori ostili. Solo dati inventati. I conti sono in
// centesimi.
//
//   node tools/prova-ordine.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
const cartella = mkdtempSync(join(tmpdir(), 'prova-ordine-'));
const uscita = join(cartella, 'ordine.mjs');
await build({ entryPoints: [join(RADICE, 'src/configuratore/ordine.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: uscita, logLevel: 'silent' });
const R = await import(pathToFileURL(uscita).href);
const { controllaOrdine, conti, ordinePulito, personalizzazioni, PERSONALIZZAZIONI, sconto, promoAttiva, ordineDiOggi, MASSIMO_CAMICIE, euro, PAESI, ZONE, capGiusto, paeseDi, normaleCodice, FORMA_CODICE, MINIMO_PAGAMENTO, SPEDIZIONI } = R;
// due momenti: durante la Promo Natale e dopo (fine: le 00:00 del 7 gennaio 2027 a Roma)
const PRIMA = Date.parse('2026-12-01T10:00:00Z'), DOPO = Date.parse('2027-01-07T10:00:00Z');
const dopo = (d) => conti(d, { adesso: DOPO });
const catalogo = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/tessuti.json'), 'utf8'));
const TESSUTI = new Set(catalogo.tessuti.map((t) => t.id));
const [T1, T2, T3] = catalogo.tessuti.map((t) => t.id);

let passati = 0;
const falliti = [];
const controlla = (nome, vero, dettaglio = '') => {
  if (vero) passati++; else falliti.push(nome + (dettaglio ? ` (${dettaglio})` : ''));
  console.log(`${vero ? '  ok ' : '  NO '} ${nome}${!vero && dettaglio ? ' → ' + dettaglio : ''}`);
};
const chiavi = (e) => Object.keys(e).sort().join(',');

// un ordine base, giusto in ogni campo: camicia senza personalizzazioni, ritiro in laboratorio
const BASE = {
  quantita: '1', tessuto: T1, collo: 'italiano', taschino: 'no', asola: 'no', bottone: 'tinta', filato_bottone: '', iniziali: 'no',
  interno_collo: 'standard', interno_polso: 'standard', polsino: 'standard', fintone: 'standard',
  giro_collo: '41', spalla: '46', spallina: '15', torace: '54', pancia: '50', bacino: '52', lunghezza_manica: '65',
  braccio: '18', avambraccio: '14', polso: '11', lunghezza_davanti: '76', lunghezza_dietro: '80',
  nome: 'Mario Prova', telefono: '333 000 0001', email: 'mario@esempio.it',
  spedizione: 'ritiro', privacy: 'si',
};
const SPEDIRE = { spedizione: 'cinque', destinatario: 'Mario Prova', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA' };
const TUTTE = {
  taschino: 'si', taschino_tessuto: T2, asola: 'si', asola_colore: 'rosso', bottone: 'contrasto', filato_bottone: 'blu',
  iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'mp', iniziali_colore: 'bianco', interno_collo: 'personalizzato', interno_collo_tessuto: T2,
  interno_polso: 'personalizzato', interno_polso_tessuto: T3, polsino: 'personalizzato', polsino_tessuto: T3,
  fintone: 'personalizzato', fintone_tessuto: T2,
};
const ordineCon = (...pezzi) => Object.assign({}, BASE, ...pezzi);
const errori = (d) => controllaOrdine(d, { tessuti: TESSUTI });

console.log('Un ordine giusto');
controlla('l\'ordine base non ha errori', chiavi(errori(BASE)) === '', JSON.stringify(errori(BASE)));
controlla('nemmeno con tutte le personalizzazioni e la spedizione', chiavi(errori(ordineCon(TUTTE, SPEDIRE))) === '', JSON.stringify(errori(ordineCon(TUTTE, SPEDIRE))));
controlla('le nove personalizzazioni sono quelle di configuratore.json (il fintone dal 2026-12-03)', PERSONALIZZAZIONI.join() === 'taschino,asola,bottone,filato_bottone,iniziali,interno_collo,interno_polso,polsino,fintone', PERSONALIZZAZIONI.join());

console.log('Prezzo per numero di personalizzazioni (80 · 100 · 100 · 120 … 120 · 150 con tutte e nove)');
// le personalizzazioni una alla volta, nell'ordine della pagina
const UNA = [
  { taschino: 'si', taschino_tessuto: T2 }, { asola: 'si', asola_colore: 'rosso' }, { bottone: 'contrasto' }, { filato_bottone: 'blu' },
  { iniziali: 'si', iniziali_posizione: 'cuore', iniziali_lettere: 'MP', iniziali_colore: 'bianco' }, { interno_collo: 'personalizzato', interno_collo_tessuto: T2 },
  { interno_polso: 'personalizzato', interno_polso_tessuto: T2 }, { polsino: 'personalizzato', polsino_tessuto: T2 },
  { fintone: 'personalizzato', fintone_tessuto: T2 },
];
const ATTESI = { 0: 80, 1: 100, 2: 100, 3: 120, 4: 120, 5: 120, 6: 120, 7: 120, 8: 120, 9: 150 };
for (const n of [0, 1, 2, 3, 7, 8, 9]) {
  const d = ordineCon(...UNA.slice(0, n));
  const c = conti(d);
  controlla(`${n} personalizzazioni → ${ATTESI[n]} €`, c.righe[0].prezzo === ATTESI[n] && c.righe[0].personalizzazioni.length === n && c.totale === ATTESI[n] * 100 && !chiavi(errori(d)), `${c.righe[0].prezzo} €, ${c.righe[0].personalizzazioni.length}`);
}
for (const p of UNA) controlla(`una sola: ${Object.keys(p)[0]} → 100 €`, conti(ordineCon(p)).righe[0].prezzo === 100, String(conti(ordineCon(p)).righe[0].prezzo));
controlla('con tutte e nove (TUTTE) si paga 150 €', conti(ordineCon(TUTTE)).righe[0].prezzo === 150 && conti(ordineCon(TUTTE)).righe[0].personalizzazioni.length === 9, String(conti(ordineCon(TUTTE)).righe[0].prezzo));
const OTTO = { ...TUTTE, fintone: 'standard', fintone_tessuto: '' };
controlla('otto (tutte tranne il fintone) → 120 €, non 150', conti(ordineCon(OTTO)).righe[0].prezzo === 120, String(conti(ordineCon(OTTO)).righe[0].prezzo));
controlla('otto con il fintone (senza il polsino) → 120 €', conti(ordineCon({ ...TUTTE, polsino: 'standard', polsino_tessuto: '' })).righe[0].prezzo === 120);
controlla('il fintone personalizzato è una personalizzazione', personalizzazioni(ordineCon({ fintone: 'personalizzato', fintone_tessuto: T2 })).join() === 'fintone');
controlla('un tessuto del fintone con il fintone «standard» non conta e sparisce dall\'ordine', conti(ordineCon({ fintone_tessuto: T2 })).righe[0].prezzo === 80 && !chiavi(errori(ordineCon({ fintone_tessuto: T2 }))) && ordinePulito(ordineCon({ fintone_tessuto: T2 })).camicie[0].fintone === null);
controlla('il fintone personalizzato arriva nell\'ordine pulito con il suo tessuto', ordinePulito(ordineCon({ fintone: 'personalizzato', fintone_tessuto: T3 })).camicie[0].fintone?.tessuto === T3);
controlla('bottone «tinta su tinta» non è una personalizzazione', !personalizzazioni(BASE).includes('bottone'));
controlla('bottone personalizzato sì', personalizzazioni(ordineCon({ bottone: 'personalizzato', quantita: '1' })).includes('bottone'));
controlla('un filato fatto di soli spazi non fa salire il prezzo (era un errore: contava come personalizzazione)', conti(ordineCon({ filato_bottone: '  ' })).righe[0].prezzo === 80 && !chiavi(errori(ordineCon({ filato_bottone: '  ' }))), String(conti(ordineCon({ filato_bottone: '  ' })).righe[0].prezzo));
controlla('un tessuto del taschino con il taschino «no» non conta e sparisce dall\'ordine', conti(ordineCon({ taschino_tessuto: T2 })).righe[0].prezzo === 80 && ordinePulito(ordineCon({ taschino_tessuto: T2 })).camicie[0].taschino === null);

console.log('Quantità');
for (const [q, giusto] of [['1', true], ['2', true], ['999', true], ['1000', true], ['9999', true], ['007', true], ['0', false], ['10000', false], ['-1', false], ['1.5', false], ['1e2', false], ['', false], ['due', false], [' 3 ', true], ['0x10', false]]) {
  const e = errori(ordineCon({ quantita: q }));
  controlla(`quantità «${q}» ${giusto ? 'va' : 'no'}`, giusto ? !e.quantita : !!e.quantita, JSON.stringify(e));
}
controlla('2 camicie con una personalizzazione: 200 € (sotto le 3 nessuno sconto)', dopo(ordineCon(UNA[0], { quantita: '2' })).capi === 20000);
controlla('il prezzo è a camicia, il totale per la quantità', (() => { const c = conti(ordineCon(UNA[0], { quantita: '2' }, SPEDIRE)); return c.righe[0].prezzo === 100 && c.righe[0].unitario === 10000 && c.capi === 20000 && c.spedizione === 0 && c.totale === 20000; })());

console.log('Sconti per quantità (3 −10%, 4 −15%, 10 −20%), dopo la Promo Natale');
for (const [q, pct] of [[1, 0], [2, 0], [3, 10], [4, 15], [5, 15], [9, 15], [10, 20], [50, 20], [999, 20]]) {
  const c = dopo(ordineCon({ quantita: String(q) }));
  controlla(`${q} camicie: ${pct}%`, c.sconto.percento === pct && !c.sconto.promo && c.capi === 80 * (100 - pct) * q && c.pieno === 8000 * q && c.risparmio === c.pieno - c.capi, JSON.stringify(c.sconto) + ' ' + c.capi);
}
controlla('150 € −15% = 127,50 € a camicia (centesimi esatti)', (() => { const c = dopo(ordineCon(...UNA, { quantita: '5' })); return c.righe[0].unitario === 12750 && euro(12750).replace(/\s/g, ' ') === '127,50 €' && euro(8000).replace(/\s/g, ' ') === '80 €'; })());
controlla('lo sconto conta tutte le camicie dell\'ordine, anche diverse', (() => { const c = dopo({ ...BASE, camicie: [{ ...BASE, quantita: '2' }, { ...BASE, ...UNA[0], quantita: '1' }] }); return c.quantita === 3 && c.sconto.percento === 10 && c.righe[0].unitario === 7200 && c.righe[1].unitario === 9000 && c.capi === 2 * 7200 + 9000; })());
controlla('lo sconto non tocca la spedizione', (() => { const c = dopo(ordineCon(SPEDIRE, { quantita: '1' })); return c.sconto.percento === 0 && c.spedizione === 3000; })());

console.log('Promo Natale: da 5 camicie −30%, fino al 6 gennaio 2027 compreso');
controlla('attiva il primo dicembre, spenta il 7 gennaio', promoAttiva(PRIMA) && !promoAttiva(DOPO));
controlla('spenta alle 00:00 del 7 gennaio a Roma, accesa un secondo prima', promoAttiva(Date.parse('2027-01-06T22:59:59Z')) && !promoAttiva(Date.parse('2027-01-06T23:00:00Z')));
for (const [q, pct, promo] of [[3, 10, false], [4, 15, false], [5, 30, true], [10, 30, true], [100, 30, true]]) {
  const c = conti(ordineCon({ quantita: String(q) }), { adesso: PRIMA });
  controlla(`durante la promo, ${q} camicie: ${pct}%${promo ? ' (Promo Natale)' : ''}`, c.sconto.percento === pct && c.sconto.promo === promo && c.capi === 80 * (100 - pct) * q, JSON.stringify(c.sconto));
}
// il prezzo sale sempre con le camicie, prima e durante la Promo (proprietario, 2026-11-29: con «da 5 −15%» in Promo
// 5 camicie costavano meno di 4; ha scelto «Da 3 −10%, da 4 −15%, da 10 −20%»)
for (const [quando, adesso] of [['fuori dalla promo', DOPO], ['durante la promo', PRIMA]]) {
  const totali = Array.from({ length: 40 }, (_, k) => conti({ ...BASE, quantita: String(k + 1) }, { adesso }).capi);
  controlla(`${quando}: una camicia in più (tutte uguali, da 80 €) costa sempre di più (da 1 a 40)`, totali.every((t, k) => !k || t > totali[k - 1]), totali.slice(0, 12).join(' '));
}
controlla('5 camicie da 80 € con la promo: 280 €', conti(ordineCon({ quantita: '5' }), { adesso: PRIMA }).totale === 28000);
controlla('sconto() da solo: 5 camicie dopo la promo 15%, durante 30%', sconto(5, DOPO).percento === 15 && sconto(5, PRIMA).percento === 30 && sconto(5, PRIMA).promo);

console.log('Bottone personalizzato su richiesta, e al più 100 camicie online (proprietario, 2026-11-29)');
controlla('bottone personalizzato: si ferma con qualunque quantità (1, 100, 600)', ['1', '100', '600'].every((q) => !!errori(ordineCon({ bottone: 'personalizzato', quantita: q })).bottone));
const conBottone = (q) => ({ ...BASE, bottone: 'personalizzato', quantita: String(q) });
controlla('con più camicie basta una con il bottone personalizzato: l\'avviso è sul bottone', !!errori({ ...BASE, camicie: [{ ...BASE, quantita: '2' }, conBottone(1)] }).bottone);
controlla('tinta su tinta e contrasto vanno', !errori(ordineCon({ bottone: 'tinta' })).bottone && !errori(ordineCon({ bottone: 'contrasto' })).bottone);
controlla('100 camicie: si ordinano', !errori(ordineCon({ quantita: '100' })).pezzi);
controlla('101 camicie: si ferma, con la frase del proprietario', errori(ordineCon({ quantita: '101' })).pezzi === "Contattaci per ordini superiori ai 100 pz per un'offerta dedicata.");
controlla('500 camicie: si ferma', !!errori(ordineCon({ quantita: '500' })).pezzi);
controlla('60 + 40 camicie: si ordinano; 60 + 41: si ferma (si sommano)', !errori({ ...BASE, camicie: [{ ...BASE, quantita: '60' }, { ...BASE, quantita: '40' }] }).pezzi && !!errori({ ...BASE, camicie: [{ ...BASE, quantita: '60' }, { ...BASE, quantita: '41' }] }).pezzi);
controlla('con una quantità sbagliata l\'avviso è sulla quantità, non sul massimo', (() => { const e = errori(ordineCon({ quantita: 'x' })); return !!e.quantita && !e.pezzi; })());

console.log('Spedizione: gratis da 200 € di camicie compresi, contati dopo lo sconto');
const sped = (q, p, modo = 'cinque') => dopo(ordineCon(...UNA.slice(0, p), SPEDIRE, { spedizione: modo, quantita: String(q) }));
let c = sped(2, 1);            // 2 × 100 = 200
controlla('200 € di camicie esatti: spedizione già gratis', c.capi === 20000 && c.spedizione === 0 && c.gratis && c.totale === 20000, JSON.stringify(c));
c = sped(1, 3);                // 1 × 120 = 120
controlla('120 € di camicie: la spedizione si paga (5 giorni: 30 €)', c.capi === 12000 && c.spedizione === 3000 && !c.gratis && c.totale === 15000, JSON.stringify(c));
c = sped(3, 0);                // 3 × 80 = 240, −10% = 216
controlla('3 camicie da 80 €, scontate a 216 €: spedizione gratis', c.capi === 21600 && c.spedizione === 0 && c.gratis && c.totale === 21600, JSON.stringify(c));
c = sped(1, 1, 'sette');
controlla('7 giorni a 100 €: 15 €', c.spedizione === 1500 && c.totale === 11500, JSON.stringify(c));
c = sped(2, 3, 'sette');       // 2 × 120 = 240
controlla('7 giorni a 240 €: gratis', c.spedizione === 0 && c.totale === 24000, JSON.stringify(c));
c = dopo(ordineCon({ quantita: '5' }));
controlla('ritiro: niente spedizione, anche sopra i 200', c.spedizione === 0 && !c.gratis && c.totale === 34000, JSON.stringify(c));
c = dopo({ ...BASE, ...SPEDIRE, camicie: [{ ...BASE }, { ...BASE, ...UNA[0] }] });
controlla('due camicie diverse da 80 + 100 €: 180 € di camicie, la consegna in 5 giorni si paga (21000)', c.righe.length === 2 && c.capi === 18000 && c.spedizione === 3000 && !c.gratis && c.totale === 21000, JSON.stringify(c));
controlla('senza scelta: spedizione da scegliere', conti(ordineCon({ spedizione: '' })).spedizione === null && !!errori(ordineCon({ spedizione: '' })).spedizione);
controlla('una spedizione inventata non vale', !!errori(ordineCon({ spedizione: 'gratis' })).spedizione);
controlla('ritiro: l\'indirizzo non serve e non entra nell\'ordine', !chiavi(errori(ordineCon({ spedizione: 'ritiro', cap: 'x' }))) && !ordinePulito(ordineCon({ cap: '1' })).spedizione.indirizzo);

console.log('Indirizzo (solo con la spedizione)');
const ind = (pezzo) => errori(ordineCon(SPEDIRE, pezzo));
controlla('senza indirizzo: tutti i campi segnati', chiavi(errori(ordineCon({ spedizione: 'cinque' }))) === 'cap,citta,destinatario,indirizzo,provincia', chiavi(errori(ordineCon({ spedizione: 'cinque' }))));
for (const [cap, giusto] of [['80100', true], ['00100', true], ['8010', false], ['801000', false], ['80 100', false], ['abcde', false]]) controlla(`CAP «${cap}» ${giusto ? 'va' : 'no'}`, giusto ? !ind({ cap }).cap : !!ind({ cap }).cap);
for (const [p, giusto] of [['NA', true], ['na', true], [' Na ', true], ['RM', true], ['XX', false], ['NAP', false], ['', false]]) controlla(`provincia «${p}» ${giusto ? 'va' : 'no'}`, giusto ? !ind({ provincia: p }).provincia : !!ind({ provincia: p }).provincia);
for (const [p, sigla] of [['Roma', 'RM'], ['napoli', 'NA'], ['Forlì', 'FC'], ['Reggio Emilia', 'RE'], ['Monza', 'MB'], ["L'Aquila", 'AQ'], ['Ro', 'RO']]) controlla(`provincia «${p}» → ${sigla}`, ordinePulito(ordineCon(SPEDIRE, { provincia: p })).spedizione.indirizzo.provincia === sigla && !errori(ordineCon(SPEDIRE, { provincia: p })).provincia);
controlla('provincia salvata in maiuscolo', ordinePulito(ordineCon(SPEDIRE, { provincia: 'na' })).spedizione.indirizzo.provincia === 'NA');
controlla('indirizzo con un link: no', !!ind({ indirizzo: 'Via https://truffa.example 1' }).indirizzo);
controlla('indirizzo troppo corto o senza lettere: no', !!ind({ indirizzo: 'V 1' }).indirizzo && !!ind({ indirizzo: '12345' }).indirizzo);
controlla('note per il corriere con un link: no', !!ind({ note_consegna: 'vedi www.truffa.example' }).note_consegna);
controlla('note normali: sì', !ind({ note_consegna: 'Citofono Prova, secondo piano' }).note_consegna);
controlla('destinatario con un solo nome: no', !!ind({ destinatario: 'Mario' }).destinatario);
controlla('città con cifre: no', !!ind({ citta: 'Napoli 2' }).citta);

console.log('Campi che dipendono da una scelta');
const dipende = [
  ['taschino', { taschino: 'si' }, 'taschino_tessuto'],
  ['asola', { asola: 'si' }, 'asola_colore'],
  ['iniziali (posizione)', { iniziali: 'si', iniziali_lettere: 'MP', iniziali_colore: 'blu' }, 'iniziali_posizione'],
  ['iniziali (lettere)', { iniziali: 'si', iniziali_posizione: 'collo', iniziali_colore: 'blu' }, 'iniziali_lettere'],
  // (dal 2026-11-27 il colore del filo delle iniziali lo sceglie il cliente)
  ['iniziali (colore del filo)', { iniziali: 'si', iniziali_posizione: 'collo', iniziali_lettere: 'MP' }, 'iniziali_colore'],
  ['interno collo', { interno_collo: 'personalizzato' }, 'interno_collo_tessuto'],
  ['interno polso', { interno_polso: 'personalizzato' }, 'interno_polso_tessuto'],
  ['polsino', { polsino: 'personalizzato' }, 'polsino_tessuto'],
  ['fintone', { fintone: 'personalizzato' }, 'fintone_tessuto'],
];
for (const [nome, pezzo, atteso] of dipende) controlla(`${nome}: scelto senza il suo campo → errore su ${atteso}`, chiavi(errori(ordineCon(pezzo))) === atteso, chiavi(errori(ordineCon(pezzo))));
for (const nome of ['taschino', 'asola', 'iniziali']) controlla(`${nome}: né sì né no → errore`, !!errori(ordineCon({ [nome]: 'forse' }))[nome]);
for (const nome of ['interno_collo', 'interno_polso', 'polsino']) controlla(`${nome}: né standard né personalizzato → errore`, !!errori(ordineCon({ [nome]: '' }))[nome]);
// il fintone è arrivato il 3 dicembre: una pagina rimasta aperta da prima non lo manda, e l'ordine passa lo stesso
controlla('fintone: un valore sbagliato → errore', !!errori(ordineCon({ fintone: 'altro' })).fintone);
{
  const senza = ordineCon({});
  delete senza.fintone; delete senza.fintone_tessuto;
  controlla('fintone che manca (pagina di prima del 3 dicembre) → nessun errore, standard, 80 €', !errori(senza).fintone && !errori(ordineCon({ fintone: '' })).fintone && conti(senza).righe[0].prezzo === 80 && ordinePulito(senza).camicie[0].fintone === null, JSON.stringify(errori(senza)));
}
controlla('colore dell\'asola inventato: no', !!errori(ordineCon({ asola: 'si', asola_colore: 'oro' })).asola_colore);
controlla('filato bottone inventato: no; vuoto: sì (è facoltativo)', !!errori(ordineCon({ filato_bottone: 'oro' })).filato_bottone && !errori(ordineCon({ filato_bottone: '' })).filato_bottone);
controlla('collo inventato: no', !!errori(ordineCon({ collo: 'alla coreana' })).collo);
controlla('colore del filo delle iniziali inventato: no', !!errori(ordineCon({ iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'A', iniziali_colore: 'oro' })).iniziali_colore);
controlla('il colore del filo delle iniziali arriva nell\'ordine pulito', ordinePulito(ordineCon({ iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: 'A', iniziali_colore: 'rosso' })).camicie[0].iniziali.colore === 'rosso');
controlla('posizione delle iniziali inventata: no', !!errori(ordineCon({ iniziali: 'si', iniziali_posizione: 'schiena', iniziali_lettere: 'A' })).iniziali_posizione);

console.log('Iniziali');
for (const [l, giusto, salvate] of [['MP', true, 'MP'], ['m.p.', true, 'MP'], ['a b c', true, 'ABC'], ['Ž', true, 'Ž'], ['ABCD', false], ['', false], ['M1', false], ['<b>', false], ['😀', false]]) {
  const d = ordineCon({ iniziali: 'si', iniziali_posizione: 'polso', iniziali_lettere: l, iniziali_colore: 'blu' });
  const e = errori(d);
  controlla(`iniziali «${l}» ${giusto ? `vanno, salvate «${salvate}»` : 'no'}`, giusto ? !e.iniziali_lettere && ordinePulito(d).camicie[0].iniziali.lettere === salvate : !!e.iniziali_lettere, JSON.stringify(e));
}

console.log('Tessuti');
controlla('un tessuto che non è nel catalogo: no', !!errori(ordineCon({ tessuto: 'z999' })).tessuto);
controlla('un id con caratteri strani: no', !!errori(ordineCon({ tessuto: '../../etc' })).tessuto && !!errori(ordineCon({ tessuto: 'T001' })).tessuto);
controlla('senza catalogo (in pagina) basta la forma', !chiavi(controllaOrdine(ordineCon({ tessuto: 'z999' }))));
controlla('anche i tessuti delle parti sono controllati', !!errori(ordineCon({ polsino: 'personalizzato', polsino_tessuto: 'z999' })).polsino_tessuto && !!errori(ordineCon({ fintone: 'personalizzato', fintone_tessuto: 'z999' })).fintone_tessuto);

console.log('Misure');
const MIS = R.MISURE;
controlla('dodici misure', MIS.length === 12, String(MIS.length));
for (const m of MIS) {
  const sopra = errori(ordineCon({ [m.nome]: String(m.max + 1) }))[m.nome];
  const zero = errori(ordineCon({ [m.nome]: '0' }))[m.nome];
  const ai = !errori(ordineCon({ [m.nome]: String(m.max) }))[m.nome] && !errori(ordineCon({ [m.nome]: '1' }))[m.nome] && !errori(ordineCon({ [m.nome]: '0,5' }))[m.nome];
  controlla(`${m.nome}: nessun minimo (0,5 e 1 vanno), il massimo ${m.max} va, ${m.max + 1} no`, !('min' in m) && ai && sopra === `Scrivi un numero fino a ${m.max}.`, sopra);
  controlla(`${m.nome}: zero no, con la sua frase`, zero === 'Scrivi un numero più grande di zero.', zero);
}
// I massimi dal 2026-12-10 (proprietario: «Elimina le min e le max le arrotondi per eccesso», «Alla decina sopra»): i
// massimi del foglio del 2026-12-08 arrotondati alla decina sopra; i minimi non ci sono più, basta più di zero.
const MASSIMI = { giro_collo: 50, spalla: 70, spallina: 30, torace: 100, pancia: 100, bacino: 100, lunghezza_manica: 80, braccio: 30, avambraccio: 30, polso: 20, lunghezza_davanti: 90, lunghezza_dietro: 100 };
controlla('i dodici massimi sono quelli arrotondati alla decina sopra', MIS.every((m) => m.max === MASSIMI[m.nome]), JSON.stringify(Object.fromEntries(MIS.map((m) => [m.nome, m.max]))));
for (const [nome, va, no] of [['spallina', ['30', '30,0', '29,99', '0,01'], ['30,01', '31']], ['pancia', ['100', '99,5'], ['100,01', '101']], ['polso', ['20', '18,5', '19'], ['20,5', '21']], ['giro_collo', ['50', '46', '0,5'], ['50,5', '51']], ['lunghezza_davanti', ['90', '82,5'], ['90,5']], ['lunghezza_dietro', ['100', '96,01'], ['100,01']], ['spalla', ['70', '1'], ['70,5']]]) {
  for (const v of va) controlla(`${nome} «${v}» va`, !errori(ordineCon({ [nome]: v }))[nome], errori(ordineCon({ [nome]: v }))[nome]);
  for (const v of no) controlla(`${nome} «${v}» no`, !!errori(ordineCon({ [nome]: v }))[nome]);
}
for (const v of ['0', '0,0', '0.00', '-1', '-0,5']) controlla(`spallina «${v}» no`, !!errori(ordineCon({ spallina: v })).spallina, errori(ordineCon({ spallina: v })).spallina);
controlla('l\'avviso sopra il massimo dice solo il massimo', errori(ordineCon({ spallina: '45' })).spallina === 'Scrivi un numero fino a 30.', errori(ordineCon({ spallina: '45' })).spallina);
controlla('zero con la virgola: la frase dello zero', errori(ordineCon({ polso: '0,0' })).polso === 'Scrivi un numero più grande di zero.', errori(ordineCon({ polso: '0,0' })).polso);
// ogni frase è vera per ciò che si è scritto (revisione del 2026-12-10: senza minimo, «-1» o «,5» ricevevano «fino a 30»)
for (const [v, frase] of [['-1', 'zero'], ['-0', 'zero'], ['-0,5', 'zero'], ['−3', 'zero'], ['0,', 'zero'], ['00', 'zero'],
  ['1000', 'max'], ['30,01', 'max'], ['100,001', 'max'], ['999', 'max'],
  [',5', 'numero'], ['.5', 'numero'], ['41 cm', 'numero'], ['0,001', 'numero'], ['29,999', 'numero'], ['+5', 'numero'], ['tanto', 'numero'], ['1/2', 'numero'], ['Infinity', 'numero']]) {
  const atteso = { zero: 'Scrivi un numero più grande di zero.', max: 'Scrivi un numero fino a 30.', numero: 'Scrivi solo il numero, al più con due decimali: per esempio 12,5.' }[frase];
  const avviso = errori(ordineCon({ spallina: v })).spallina;
  controlla(`spallina «${v}»: «${atteso}»`, avviso === atteso, avviso);
}
controlla('l\'esempio della frase (12,5) va in tutte e dodici le misure', MIS.every((m) => !errori(ordineCon({ [m.nome]: '12,5' }))[m.nome]));
controlla('vuota: «Scrivi questa misura.», non la frase del numero', errori(ordineCon({ spallina: '  ' })).spallina === 'Scrivi questa misura.', errori(ordineCon({ spallina: '  ' })).spallina);
for (const [v, giusto] of [['41,5', true], ['41.5', true], ['41,25', true], ['41,255', false], ['41 cm', false], ['NaN', false], ['Infinity', false], ['4e1', false], ['-41', false], ['', false], ['0x29', false]]) {
  controlla(`giro collo «${v}» ${giusto ? 'va' : 'no'}`, giusto ? !errori(ordineCon({ giro_collo: v })).giro_collo : !!errori(ordineCon({ giro_collo: v })).giro_collo);
}
controlla('misure salvate come numeri', ordinePulito(ordineCon({ giro_collo: '41,5' })).misure.giro_collo === 41.5);

console.log('Dati e consenso');
controlla('senza nome, telefono, email: tre errori', chiavi(errori(ordineCon({ nome: '', telefono: '', email: '' }))) === 'email,nome,telefono');
controlla('l\'email è obbligatoria (il pagamento e la conferma partono per email)', !!errori(ordineCon({ email: '' })).email);
controlla('email con una virgola (due destinatari): no', !!errori(ordineCon({ email: 'a@b.it,c@d.it' })).email);
controlla('senza consenso: no', !!errori(ordineCon({ privacy: '' })).privacy && !!errori(ordineCon({ privacy: 'no' })).privacy);
controlla('consenso «on» (casella senza valore) e true: sì', !errori(ordineCon({ privacy: 'on' })).privacy && !errori(ordineCon({ privacy: true })).privacy);

console.log('Passi');
controlla('il passo «camicia» guarda solo la camicia', chiavi(controllaOrdine({ ...BASE, nome: '', cap: 'x', giro_collo: '' }, { passo: 'camicia' })) === '');
controlla('il passo «misure» guarda solo le misure', chiavi(controllaOrdine({ ...BASE, tessuto: '', giro_collo: '' }, { passo: 'misure' })) === 'giro_collo');

console.log('Valori ostili');
const ostili = ordineCon({ collo: '__proto__', bottone: 'constructor', quantita: '1<script>', nome: '<img src=x onerror=alert(1)>', tessuto: 't001"><b>' });
const eo = errori(ostili);
controlla('nomi di proprietà e codice nei campi: tutti rifiutati', ['collo', 'bottone', 'quantita', 'nome', 'tessuto'].every((k) => eo[k]), chiavi(eo));
controlla('un oggetto al posto di un testo non rompe nulla', (() => { try { const e = errori(ordineCon({ collo: { toString: () => 'italiano' }, quantita: ['1'] })); return !!e.collo; } catch { return false; } })());
controlla('il prezzo scritto dal browser non conta', conti(ordineCon({ prezzo: '1', totale: '1', camicia: '1' })).totale === 8000);
const p = ordinePulito(ordineCon(TUTTE, SPEDIRE, { prezzo: '1', sconto: '100' }));
controlla('nell\'ordine pulito entrano solo i campi previsti', !('prezzo' in p) && !('sconto' in p) && !('prezzo' in p.camicie[0]) && !('sconto' in p.camicie[0]));
controlla('tutte le personalizzazioni con spedizione in 5 giorni: 150 + 30', p.conti.righe[0].prezzo === 150 && p.conti.spedizione === 3000 && p.conti.totale === 18000, JSON.stringify(p.conti));

console.log('Più camicie in un ordine');
const A = { ...BASE, quantita: '2' }, B = { ...BASE, ...UNA[0], collo: 'francese', quantita: '1' };
controlla('due camicie giuste: nessun errore', !chiavi(errori({ ...BASE, camicie: [A, B] })), JSON.stringify(errori({ ...BASE, camicie: [A, B] })));
controlla('una camicia sbagliata: l\'errore è sotto il suo numero', (() => { const e = errori({ ...BASE, camicie: [A, { ...B, tessuto: '' }] }); return Array.isArray(e.camicie) && !Object.keys(e.camicie[0]).length && !!e.camicie[1].tessuto; })());
controlla('nessuna camicia o troppe: una frase sola', typeof errori({ ...BASE, camicie: [] }).camicie === 'string' && typeof errori({ ...BASE, camicie: Array(MASSIMO_CAMICIE + 1).fill(A) }).camicie === 'string' && !errori({ ...BASE, camicie: Array(MASSIMO_CAMICIE).fill(A) }).camicie);
controlla('una camicia che non è un oggetto: errori, non un crollo', (() => { try { const e = errori({ ...BASE, camicie: [A, 'x', null, [1]] }); return Array.isArray(e.camicie) && e.camicie.slice(1).every((x) => x.tessuto); } catch { return false; } })());
controlla('con le camicie in elenco i campi piatti della camicia non contano', !chiavi(errori({ ...BASE, tessuto: '', collo: 'x', camicie: [A, B] })));
const pm = ordinePulito({ ...BASE, camicie: [A, B] }, { adesso: DOPO });
controlla('l\'ordine pulito ha le due camicie, pulite', pm.camicie.length === 2 && pm.camicie[0].quantita === 2 && pm.camicie[1].taschino?.tessuto === T2 && pm.camicie[1].collo === 'francese' && pm.camicie[0].taschino === null);
controlla('i conti delle due camicie: una riga per camicia, 3 camicie −10%', pm.conti.righe.length === 2 && pm.conti.quantita === 3 && pm.conti.sconto.percento === 10 && pm.conti.capi === 2 * 7200 + 9000, JSON.stringify(pm.conti));
controlla('senza elenco (modulo senza script): una camicia sola', ordinePulito(BASE).camicie.length === 1 && ordinePulito(BASE).conti.righe.length === 1);

console.log('Ordini salvati prima del 2026-11-28');
const vecchio = { quantita: 2, tessuto: T1, collo: 'italiano', taschino: null, asola: null, bottone: 'tinta', filato_bottone: null, iniziali: null, interno_collo: null, interno_polso: null, polsino: null, misure: { giro_collo: 41 }, cliente: { nome: 'Mario Prova' }, spedizione: { modo: 'ritiro' }, conti: { personalizzazioni: [], camicia: 90, quantita: 2, capi: 180, spedizione: 0, gratis: false, totale: 180 } };
const nuovo = ordineDiOggi(vecchio);
controlla('una camicia sola nei campi in cima diventa l\'elenco, i conti in centesimi', nuovo.camicie.length === 1 && nuovo.camicie[0].quantita === 2 && nuovo.camicie[0].tessuto === T1 && nuovo.conti.totale === 18000 && nuovo.conti.righe[0].prezzo === 90 && nuovo.conti.righe[0].unitario === 9000 && nuovo.misure.giro_collo === 41 && !('tessuto' in nuovo));
controlla('un ordine di oggi passa com\'è', ordineDiOggi(pm) === pm);
const spedito = ordineDiOggi({ ...vecchio, quantita: 1, spedizione: { modo: 'cinque', indirizzo: { destinatario: 'Mario Prova' } }, conti: { personalizzazioni: [], camicia: 90, quantita: 1, capi: 90, spedizione: 30, gratis: false, totale: 120 } });
controlla('un ordine di prima con 30 € di consegna: spedizione 3000 e totale 12000 centesimi', spedito.conti.spedizione === 3000 && spedito.conti.capi === 9000 && spedito.conti.totale === 12000 && !spedito.conti.gratis && spedito.spedizione.modo === 'cinque', JSON.stringify(spedito.conti));

console.log('Spedizioni nell\'Unione Europea (2026-12-08): 15 giorni 30 €, 7 giorni 50 €, gratis da 300 €; Italia gratis da 200 €');
const UE = { paese: 'DE', spedizione: 'ue_quindici', destinatario: 'Max Prova', indirizzo: 'Erfundene Straße 1', cap: '10115', citta: 'Berlin', provincia: '' };
controlla('27 Paesi, l\'Italia per prima, gli altri nella zona ue', PAESI.length === 27 && PAESI[0].id === 'IT' && PAESI[0].zona === 'italia' && PAESI.slice(1).every((p) => p.zona === 'ue'), PAESI.map((p) => p.id).join());
controlla('soglie: 200 € in Italia, 300 € nell\'Unione', ZONE.italia.gratis_da === 200 && ZONE.ue.gratis_da === 300);
controlla('le spedizioni: ritiro, due per l\'Italia, due per l\'Unione', SPEDIZIONI.map((s) => `${s.id}:${s.prezzo}:${s.zona || ''}`).join() === 'ritiro:0:,sette:15:italia,cinque:30:italia,ue_quindici:30:ue,ue_sette:50:ue', SPEDIZIONI.map((s) => `${s.id}:${s.prezzo}:${s.zona || ''}`).join());
controlla('Germania, 15 giorni: nessun errore, senza provincia', chiavi(errori(ordineCon(UE))) === '', JSON.stringify(errori(ordineCon(UE))));
c = dopo(ordineCon(UE));
controlla('una camicia da 80 € in Germania, 15 giorni: 30 € di spedizione', c.spedizione === 3000 && c.totale === 11000 && !c.gratis, JSON.stringify(c));
c = dopo(ordineCon(UE, { spedizione: 'ue_sette' }));
controlla('7 giorni: 50 €', c.spedizione === 5000 && c.totale === 13000, JSON.stringify(c));
c = dopo(ordineCon(UNA[0], UE, { quantita: '2' }));
controlla('200 € di camicie in Germania: la spedizione si paga ancora (soglia 300)', c.capi === 20000 && c.spedizione === 3000 && !c.gratis, JSON.stringify(c));
c = dopo(ordineCon(UNA[0], UE, { quantita: '3' }));
controlla('3 camicie da 100 € scontate a 270 €: ancora sotto i 300, si paga', c.capi === 27000 && c.spedizione === 3000, JSON.stringify(c));
c = dopo(ordineCon(...UNA.slice(0, 3), UE, { quantita: '3', spedizione: 'ue_sette' }));
controlla('3 camicie da 120 € scontate a 324 €: spedizione gratis anche in 7 giorni', c.capi === 32400 && c.spedizione === 0 && c.gratis && c.totale === 32400, JSON.stringify(c));
controlla('una spedizione per l\'Italia con un Paese dell\'Unione: errore sulla spedizione', !!errori(ordineCon(UE, { spedizione: 'cinque' })).spedizione);
controlla('una spedizione per l\'Unione con l\'Italia: errore sulla spedizione', !!errori(ordineCon(SPEDIRE, { paese: 'IT', spedizione: 'ue_sette' })).spedizione);
controlla('senza Paese (una pagina di prima): Italia', paeseDi({}).id === 'IT' && chiavi(errori(ordineCon(SPEDIRE))) === '');
controlla('un Paese fuori dall\'Unione non vale', !!errori(ordineCon(UE, { paese: 'CH', cap: '8001' })).paese && paeseDi({ paese: 'US' }) === null);
controlla('ritiro con un Paese dell\'Unione: nessun indirizzo e nessun errore', chiavi(errori(ordineCon({ paese: 'FR', spedizione: 'ritiro' }))) === '');
for (const [paese, cap] of [['AT', '1010'], ['FR', '75001'], ['NL', '1012 AB'], ['NL', '1012ab'], ['PL', '00-950'], ['PT', '1000-001'], ['IE', 'D02 X285'], ['IE', 'd02x285'], ['MT', 'VLT 1117'], ['LV', 'LV-1010'], ['LV', '1010'], ['SE', '114 55'], ['GR', '105 57'], ['CZ', '110 00'], ['LU', 'L-1009'], ['RO', '010011']]) {
  controlla(`CAP ${paese} «${cap}» va bene`, capGiusto(cap, PAESI.find((p) => p.id === paese)) === '');
}
for (const [paese, cap] of [['AT', '10100'], ['FR', '7500'], ['NL', '1012'], ['DE', 'ABCDE'], ['IT', '8010'], ['IE', '12345'], ['PT', '1000']]) {
  controlla(`CAP ${paese} «${cap}» non va`, capGiusto(cap, PAESI.find((p) => p.id === paese)) === 'forma');
}
for (const [paese, cap, dove] of [['ES', '35001', 'Canarie'], ['ES', '51001', 'Ceuta'], ['FR', '97400', 'Riunione'], ['FI', '22100', 'Åland'], ['IT', '23041', 'Livigno'], ['IT', '22061', 'Campione d\'Italia'], ['IT', '47890', 'San Marino'], ['IT', '00120', 'Vaticano'], ['DE', '78266', 'Büsingen'], ['DK', '3900', 'Groenlandia']]) {
  controlla(`CAP ${paese} ${cap} (${dove}): non ci si spedisce`, capGiusto(cap, PAESI.find((p) => p.id === paese)) === 'fuori');
}
controlla('CAP di Madrid e di Napoli: ci si spedisce', capGiusto('28001', PAESI.find((p) => p.id === 'ES')) === '' && capGiusto('80014', PAESI[0]) === '');
controlla('errore del CAP estero con l\'esempio del Paese', /\d/.test(errori(ordineCon(UE, { cap: '1' })).cap || ''), errori(ordineCon(UE, { cap: '1' })).cap);
controlla('errore del CAP in una zona esclusa', !!errori(ordineCon(UE, { paese: 'ES', cap: '35001' })).cap && errori(ordineCon(UE, { paese: 'ES', cap: '35001' })).cap !== errori(ordineCon(UE, { paese: 'ES', cap: '1' })).cap);
{
  const o = ordinePulito(ordineCon(UE, { paese: 'nl', cap: ' 1012   ab ', provincia: 'NA' }));
  controlla('ordine pulito all\'estero: Paese, CAP in maiuscolo con uno spazio, niente provincia', o.spedizione.indirizzo.paese === 'NL' && o.spedizione.indirizzo.cap === '1012 AB' && o.spedizione.indirizzo.provincia === '', JSON.stringify(o.spedizione));
  const i = ordinePulito(ordineCon(SPEDIRE));
  controlla('ordine pulito in Italia: paese IT e provincia', i.spedizione.indirizzo.paese === 'IT' && i.spedizione.indirizzo.provincia === 'NA');
}

console.log('Codici sconto (2026-12-08): percentuale, importo fisso, spedizione gratuita; si sommano agli altri sconti');
const COD = (tipo, valore, minimo = 0) => ({ codice: 'PROVA10', tipo, valore, minimo });
controlla('forma del codice: normale e controllata', normaleCodice(' prova 10 ') === 'PROVA10' && FORMA_CODICE.test('PROVA10') && FORMA_CODICE.test('NATALE-2026') && !FORMA_CODICE.test('AB') && !FORMA_CODICE.test('-ABC') && !FORMA_CODICE.test('A'.repeat(25)) && !FORMA_CODICE.test('ÀBC'));
controlla('un codice di forma sbagliata è un errore del passo Pagamento', !!errori(ordineCon({ codice: 'x!' })).codice && !errori(ordineCon({ codice: 'prova10' })).codice);
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('percento', 10) });
controlla('−10% su una camicia da 80 €: 72 €', c.percento === 10 && c.capi === 7200 && c.totale === 7200 && c.codice.importo === 800 && c.sconto.importo === 0, JSON.stringify(c));
c = conti(ordineCon({ quantita: '5' }), { adesso: PRIMA, codice: COD('percento', 10) });
controlla('Promo −30% più codice −10% = −40% (somma semplice): 5 × 48 € = 240 €', c.percento === 40 && c.capi === 24000 && c.sconto.importo === 12000 && c.codice.importo === 4000 && c.risparmio === 16000, JSON.stringify(c));
c = conti(ordineCon({ quantita: '3' }), { adesso: DOPO, codice: COD('percento', 10) });
controlla('3 camicie −10% più codice −10% = −20%', c.percento === 20 && c.capi === 19200, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('importo', 1500) });
controlla('codice di 15 € su una camicia da 80 €: 65 €', c.percento === 0 && c.capi === 6500 && c.codice.importo === 1500 && c.totale === 6500, JSON.stringify(c));
c = conti(ordineCon({ quantita: '3' }), { adesso: DOPO, codice: COD('importo', 1500) });
controlla('codice di 15 € dopo lo sconto per quantità: 216 − 15 = 201 €', c.capi === 20100 && c.sconto.importo === 2400 && c.codice.importo === 1500, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, { quantita: '1' }), { adesso: DOPO, codice: COD('spedizione', 0) });
controlla('codice di spedizione gratuita: 80 € e consegna in 5 giorni gratis', c.capi === 8000 && c.spedizione === 0 && c.gratis && c.codice.spedizione && c.totale === 8000, JSON.stringify(c));
c = conti(ordineCon(UE, { quantita: '1', spedizione: 'ue_sette' }), { adesso: DOPO, codice: COD('spedizione', 0) });
controlla('… anche nell\'Unione, in 7 giorni', c.spedizione === 0 && c.totale === 8000, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('percento', 10) });
controlla('la soglia della spedizione gratis si conta dopo il codice: 2 × 100 € −10% = 180 €, la spedizione si paga', c.capi === 18000 && c.spedizione === 1500 && !c.gratis, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('percento', 10, 25000) });
controlla('spesa minima non raggiunta: il codice non vale e lo dice', c.codice.applicato === false && c.codice.motivo === 'minimo' && c.codice.minimo === 25000 && c.percento === 0 && c.capi === 20000, JSON.stringify(c));
c = conti(ordineCon({ quantita: '3' }), { adesso: DOPO, codice: COD('percento', 10, 21600) });
controlla('la spesa minima si guarda sulle camicie scontate prima del codice (216 € esatti: vale)', c.codice.applicato !== false && c.percento === 20, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('importo', 10000) });
controlla('un codice che porta il totale a 0 € (ritiro) non vale: motivo «totale»', c.codice.applicato === false && c.codice.motivo === 'totale' && c.totale === 8000 && MINIMO_PAGAMENTO === 50, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, { quantita: '1', spedizione: 'sette' }), { adesso: DOPO, codice: COD('importo', 10000) });
controlla('… con la spedizione da pagare il totale resta sopra: vale, camicie a 0 e 15 € di consegna', c.codice.applicato !== false && c.capi === 0 && c.spedizione === 1500 && c.totale === 1500, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('importo', 500) });
controlla('un codice che fa perdere la spedizione gratis e fa pagare di più non vale: motivo «aumenta»', c.codice.applicato === false && c.codice.motivo === 'aumenta' && c.totale === 20000 && c.spedizione === 0, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('importo', 1500) });
controlla('… se il codice vale quanto la spedizione persa, non fa risparmiare: motivo «inutile»', c.codice.applicato === false && c.codice.motivo === 'inutile' && c.totale === 20000, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('importo', 2000) });
controlla('… se il codice vale più della spedizione persa, vale: 195 € + 15 € di consegna', c.codice.applicato !== false && c.capi === 18000 && c.spedizione === 1500 && c.totale === 19500, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('spedizione', 0) });
controlla('codice di spedizione gratuita con il ritiro: non fa risparmiare, motivo «inutile»', c.codice.applicato === false && c.codice.motivo === 'inutile' && c.totale === 8000, JSON.stringify(c));
c = conti(ordineCon(SPEDIRE, UNA[0], { quantita: '2', spedizione: 'sette' }), { adesso: DOPO, codice: COD('spedizione', 0) });
controlla('… e con la spedizione già gratis da 200 €: «inutile»', c.codice.applicato === false && c.codice.motivo === 'inutile' && c.totale === 20000, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: { codice: 'X', tipo: 'inventato', valore: 50 } });
controlla('un tipo inventato non tocca i conti', c.codice === null && c.totale === 8000, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('percento', 250) });
controlla('una percentuale oltre 100 si ferma al totale minimo pagabile (non vale)', c.codice.applicato === false && c.totale === 8000, JSON.stringify(c));
c = conti(ordineCon({ quantita: '1' }), { adesso: DOPO, codice: COD('importo', -500) });
controlla('un importo negativo non aggiunge niente', c.capi === 8000, JSON.stringify(c));
{
  const o = ordinePulito(ordineCon(SPEDIRE, { quantita: '2', codice: 'prova10' }), { adesso: DOPO, codice: COD('percento', 10) });
  controlla('ordine pulito: i conti con il codice', o.conti.codice.codice === 'PROVA10' && o.conti.percento === 10 && o.conti.capi === 14400, JSON.stringify(o.conti));
  const n = ordinePulito(ordineCon(SPEDIRE, { quantita: '2', codice: 'prova10' }), { adesso: DOPO });
  controlla('senza codice letto dal Worker, il codice scritto non sconta niente', n.conti.codice === null && n.conti.capi === 16000);
}

console.log('Impostazioni del backoffice (2026-12-08): prezzi, scelte spente, tessuti spenti, promo');
{
  await build({ entryPoints: [join(RADICE, 'src/configuratore/impostazioni.mjs')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(cartella, 'imp.mjs'), logLevel: 'silent' });
  const I = await import(pathToFileURL(join(cartella, 'imp.mjs')).href);
  const testiFile = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8'));
  const { usaImpostazioni } = R;
  const PREZZI = { base: 85, scaglioni: [105, 125], tutte: 155, sconti: [{ da: 3, sconto: 10 }, { da: 5, sconto: 15 }, { da: 10, sconto: 25 }],
    spedizioni: { sette: 16, cinque: 31, ue_quindici: 32, ue_sette: 52 }, gratis: { italia: 250, ue: 350 }, massimo_pezzi: 50 };
  usaImpostazioni({ [I.CHIAVI.prezzi]: PREZZI });
  controlla('prezzi: la base nuova', dopo(BASE).totale === 8500, String(dopo(BASE).totale));
  controlla('… una personalizzazione 105 €, tre 125 €, tutte e nove 155 €', dopo(ordineCon(UNA[0])).totale === 10500 && dopo(ordineCon(UNA[0], UNA[1], UNA[2])).totale === 12500 && dopo(ordineCon(TUTTE)).totale === 15500);
  controlla('… 4 camicie: −10% (il −15% ora è da 5)', dopo(ordineCon({ quantita: '4' })).sconto.percento === 10 && dopo(ordineCon({ quantita: '5' })).sconto.percento === 15 && dopo(ordineCon({ quantita: '10' })).sconto.percento === 25);
  let c = dopo(ordineCon(SPEDIRE, { quantita: '2', spedizione: 'sette' }));
  controlla('… spedizione 16 €, gratis solo da 250 € (170 € di camicie)', c.spedizione === 1600 && c.totale === 18600, JSON.stringify(c));
  c = dopo(ordineCon(SPEDIRE, { quantita: '3', spedizione: 'sette' }));
  controlla('… 3 camicie da 85 € −10% = 229,50 €: sotto i 250 €, si paga', c.capi === 22950 && c.spedizione === 1600, JSON.stringify(c));
  c = dopo(ordineCon(SPEDIRE, { quantita: '4', spedizione: 'cinque' }));
  controlla('… 4 camicie da 85 € −10% = 306 €: gratis', c.capi === 30600 && c.spedizione === 0, JSON.stringify(c));
  controlla('… la frase della spedizione gratuita dice 250 € e 350 €', /da 250 €/.test(R.TESTI.scheda.spedizione.gratis_nota) && /da 350 €/.test(R.TESTI.scheda.spedizione.gratis_nota) && !/200|300/.test(R.TESTI.scheda.spedizione.gratis_nota), R.TESTI.scheda.spedizione.gratis_nota);
  controlla('… oltre 50 camicie l\'offerta dedicata, con la frase che dice 50', R.MASSIMO_PEZZI === 50 && errori(ordineCon({ quantita: '51' })).pezzi?.includes('50') && !errori(ordineCon({ quantita: '50' })).pezzi, JSON.stringify(errori(ordineCon({ quantita: '51' }))));
  controlla('… e i file non sono cambiati', testiFile.scheda.prezzi.base === 80 && JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8')).scheda.prezzi.base === 80);

  usaImpostazioni({ [I.CHIAVI.prezzi]: { base: -5, scaglioni: ['x', 1.5], sconti: 'no', spedizioni: null, massimo_pezzi: 0 } });
  controlla('valori salvati che non vanno: restano quelli dei file', dopo(BASE).totale === 8000 && dopo(ordineCon(UNA[0])).totale === 10000 && R.MASSIMO_PEZZI === 100);

  usaImpostazioni({ [I.CHIAVI.scelte]: { personalizzazioni_spente: ['taschino', 'fintone', 'inventata'], colli_spenti: ['club'] } });
  controlla('scelte spente: le personalizzazioni accese sono sette', R.PERSONALIZZAZIONI.join() === 'asola,bottone,filato_bottone,iniziali,interno_collo,interno_polso,polsino', R.PERSONALIZZAZIONI.join());
  const senza = { ...BASE }; delete senza.taschino; delete senza.fintone;
  controlla('… un ordine senza le voci spente va bene', chiavi(errori(senza)) === '', JSON.stringify(errori(senza)));
  controlla('… e anche con «no» e «Standard» (una pagina di prima)', chiavi(errori(BASE)) === '');
  let e = errori(ordineCon({ taschino: 'si', taschino_tessuto: T2 }));
  controlla('… il taschino scelto da una pagina aperta prima: l\'ordine si ferma, con la frase', e.taschino === I.FRASI.scelta_spenta, JSON.stringify(e));
  e = errori(ordineCon({ fintone: 'personalizzato', fintone_tessuto: T2 }));
  controlla('… e così il fintone personalizzato', e.fintone === I.FRASI.scelta_spenta, JSON.stringify(e));
  const sette = { ...TUTTE, taschino: 'no', fintone: 'standard' };
  controlla('… con tutte e sette quelle accese si paga «tutte» (150 €)', dopo(ordineCon(sette)).totale === 15000 && dopo(ordineCon(UNA[1], UNA[2], UNA[3])).totale === 12000, String(dopo(ordineCon(sette)).totale));
  e = errori(ordineCon({ collo: 'club' }));
  controlla('… il collo spento si ferma, gli altri no', e.collo === I.FRASI.scelta_spenta && !errori(ordineCon({ collo: 'francese' })).collo, JSON.stringify(e));
  controlla('… il collo spento non è tra le opzioni della pagina', !R.TESTI.scheda.camicia.campi.find((x) => x.nome === 'collo').opzioni.some((o) => o.id === 'club') && !R.TESTI.scheda.camicia.campi.some((x) => x.nome === 'taschino'));
  controlla('… una camicia ripulita senza le voci spente è senza taschino e con il bottone di partenza', JSON.stringify(ordinePulito(senza, { adesso: DOPO }).camicie[0].taschino) === 'null' && ordinePulito({ ...senza, bottone: undefined }, { adesso: DOPO }).camicie[0].bottone === 'tinta');
  usaImpostazioni({ [I.CHIAVI.scelte]: { personalizzazioni_spente: ['bottone', 'filato_bottone', 'iniziali'] } });
  const senzaBottone = { ...BASE }; delete senzaBottone.bottone; delete senzaBottone.filato_bottone; delete senzaBottone.iniziali;
  controlla('bottone, filato e iniziali spenti: un ordine senza va bene, con il bottone a contrasto no', chiavi(errori(senzaBottone)) === '' && errori(ordineCon({ bottone: 'contrasto' })).bottone === I.FRASI.scelta_spenta && errori(ordineCon({ filato_bottone: 'blu' })).filato_bottone === I.FRASI.scelta_spenta && errori(ordineCon({ iniziali: 'si', iniziali_lettere: 'AB' })).iniziali === I.FRASI.scelta_spenta, JSON.stringify(errori(senzaBottone)));
  usaImpostazioni({ [I.CHIAVI.scelte]: { colli_spenti: testiFile.scheda.camicia.campi.find((x) => x.nome === 'collo').opzioni.map((o) => o.id) } });
  controlla('tutti i colli spenti non si può: restano tutti', R.TESTI.scheda.camicia.campi.find((x) => x.nome === 'collo').opzioni.length === 9);
  usaImpostazioni({ [I.CHIAVI.scelte]: { colli_spenti: ['italiano'] } });
  controlla('il collo di partenza spento: si parte dal primo acceso', R.TESTI.scheda.camicia.campi.find((x) => x.nome === 'collo').predefinita === 'francese');

  usaImpostazioni({ [I.CHIAVI.tessuti]: { spenti: [T1] } });
  e = errori(BASE);
  controlla('tessuto spento: l\'ordine si ferma, con la frase', e.tessuto === I.FRASI.tessuto_spento, JSON.stringify(e));
  e = errori(ordineCon({ tessuto: T2, polsino: 'personalizzato', polsino_tessuto: T1 }));
  controlla('… anche come tessuto del polsino', e.polsino_tessuto === I.FRASI.tessuto_spento && !e.tessuto, JSON.stringify(e));

  const PROMO = { attiva: true, nome: 'Promo Prova', da: 3, sconto: 20, inizio: '2027-02-01T23:00:00Z', fine: '2027-02-10T23:00:00Z', barra: { accesa: false } };
  usaImpostazioni({ [I.CHIAVI.promo]: PROMO });
  const FEB = Date.parse('2027-02-05T10:00:00Z');
  controlla('promo nuova: non vale prima dell\'inizio, vale dentro, non vale dopo', !promoAttiva(PRIMA) && promoAttiva(FEB) && !promoAttiva(Date.parse('2027-02-11T10:00:00Z')) && !promoAttiva(Date.parse('2027-02-01T22:59:00Z')) && promoAttiva(Date.parse('2027-02-01T23:00:00Z')));
  const s = sconto(3, FEB);
  controlla('… da 3 camicie −20%, con il suo nome', s.percento === 20 && s.promo === true && s.nome === 'Promo Prova', JSON.stringify(s));
  controlla('… prima dell\'inizio valgono gli sconti per quantità', sconto(3, PRIMA).percento === 10 && sconto(3, PRIMA).promo === false);
  controlla('… le frasi del riquadro dicono il nome nuovo', R.TESTI.scheda.carrello.con_promo.startsWith('Promo Prova') && !JSON.stringify(R.TESTI.scheda.carrello).includes('Promo Natale') && R.TESTI.scheda.pagamento.cambiato_promo.includes('Promo Prova'));
  controlla('… barra spenta: niente barra', R.PROMO.barra === null && R.PROMO.nome === 'Promo Prova');
  usaImpostazioni({ [I.CHIAVI.promo]: { ...PROMO, attiva: false } });
  controlla('promo spenta: nessuno sconto della promo', !promoAttiva(FEB) && sconto(5, FEB).percento === 15);

  usaImpostazioni({});
  controlla('senza impostazioni si torna ai file', R.TESTI === R.TESTI && dopo(BASE).totale === 8000 && R.PERSONALIZZAZIONI.length === 9 && promoAttiva(PRIMA) && R.PROMO.nome === 'Promo Natale' && R.MASSIMO_PEZZI === 100);

  // i controlli del modulo del backoffice (worker/gestione/configuratore.mjs)
  const giusti = I.prezziPiatti(I.prezziDi(testiFile));
  let m = I.prezziDaModulo(giusti, testiFile);
  controlla('modulo dei prezzi: quelli di oggi vanno bene', !!m.prezzi && JSON.stringify(m.prezzi) === JSON.stringify(I.prezziDi(testiFile)), JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, base: '85' }, testiFile);
  controlla('… «85» scritto nella casella', m.prezzi?.base === 85);
  for (const [nome, v, campo] of [['vuoto', { base: '' }, 'base'], ['zero', { base: '0' }, 'base'], ['negativo', { base: '-5' }, 'base'], ['con i centesimi', { base: '85,50' }, 'base'], ['lettere', { tutte: 'tanti' }, 'tutte'],
    ['assurdo', { base: '999999' }, 'base'], ['meno della base', { scaglione_0: '70' }, 'scaglione_0'], ['tutte meno di tre', { tutte: '110' }, 'tutte'],
    ['sconti non in ordine', { sconto_da_1: '3' }, 'sconto_da_1'], ['sconto che scende', { sconto_2: '5' }, 'sconto_2'], ['sconto oltre 90', { sconto_0: '95' }, 'sconto_0'],
    ['spedizione a zero', { spedizione_sette: '0' }, 'spedizione_sette'], ['massimo a zero', { massimo_pezzi: 0 }, 'massimo_pezzi'], ['massimo con la virgola', { massimo_pezzi: 2.5 }, 'massimo_pezzi']]) {
    m = I.prezziDaModulo({ ...giusti, ...v }, testiFile);
    controlla(`… ${nome}: errore sotto «${campo}»`, !m.prezzi && m.campo === campo && !!m.errore, JSON.stringify(m));
  }
  m = I.prezziDaModulo({ ...giusti, gratis_italia: '0' }, testiFile);
  controlla('… spedizione gratis da 0 € (sempre gratis) va bene', m.prezzi?.gratis.italia === 0);
  controlla('le voci del modulo hanno nomi che si capiscono', I.vociPrezzi(testiFile).map((v) => v.etichetta).slice(0, 4).join(' | ') === 'Prezzo di partenza | Con 1 o 2 personalizzazioni | Da 3 personalizzazioni | Con tutte le personalizzazioni accese', I.vociPrezzi(testiFile).map((v) => v.etichetta).join(' | '));
  controlla('mezzanotte a Roma: d\'inverno e d\'estate', I.mezzanotteRoma('2027-01-07') === '2027-01-06T23:00:00Z' && I.mezzanotteRoma('2027-07-01') === '2027-06-30T22:00:00Z' && I.mezzanotteRoma('2027-02-30') === '' && I.mezzanotteRoma('ieri') === '');
}

console.log('Backoffice (2026-12-09): sconti a zero, consegne spente, nomi sul sito');
{
  const I = await import(pathToFileURL(join(cartella, 'imp.mjs')).href);
  const testiFile = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/configuratore.json'), 'utf8'));
  const promoFile = JSON.parse(readFileSync(join(RADICE, 'contenuti/it/promo.json'), 'utf8'));
  const { usaImpostazioni, SPEDIZIONI_TUTTE, PAESI_TUTTI, controllaIndirizzo } = R;
  const giusti = I.prezziPiatti(I.prezziDi(testiFile));

  // ---- uno sconto in mezzo si spegne con lo 0, e non conta nel confronto con quello sopra
  let m = I.prezziDaModulo({ ...giusti, sconto_1: '0' }, testiFile);
  controlla('sconto 2 a 0: si salva', m.prezzi?.sconti?.[1]?.sconto === 0, JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, sconto_1: '0', sconto_da_1: '2' }, testiFile);
  controlla('… e il suo «da quante camicie» non si confronta con quello sopra', !!m.prezzi, JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, sconto_1: '0', sconto_2: '12' }, testiFile);
  controlla('… lo sconto 3 si confronta con l\'1 (10%), non con il 2 spento', !!m.prezzi, JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, sconto_1: '0', sconto_2: '8' }, testiFile);
  controlla(`… lo sconto 3 sotto l'1 acceso: «${m.errore}» sotto lo sconto 3`, !m.prezzi && m.campo === 'sconto_2' && /\(10%\)/.test(m.errore), JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, sconto_1: '0', sconto_da_2: '3' }, testiFile);
  controlla(`… e il «da» dello sconto 3 dopo quello dell'1: «${m.errore}»`, !m.prezzi && m.campo === 'sconto_da_2' && /più di 3/.test(m.errore), JSON.stringify(m));
  m = I.prezziDaModulo({ ...giusti, sconto_0: '0', sconto_1: '0', sconto_2: '0' }, testiFile);
  controlla('… tutti a 0 si può: nessuno sconto per quantità', !!m.prezzi && m.prezzi.sconti.every((x) => x.sconto === 0), JSON.stringify(m));
  usaImpostazioni({ [I.CHIAVI.prezzi]: I.prezziDaModulo({ ...giusti, sconto_1: '0' }, testiFile).prezzi });
  controlla('con lo sconto 2 spento: 4 camicie −10% (quello di 3), 10 camicie −20%', R.sconto(4, DOPO).percento === 10 && R.sconto(10, DOPO).percento === 20 && R.sconto(2, DOPO).percento === 0);
  usaImpostazioni({ [I.CHIAVI.prezzi]: I.prezziDaModulo({ ...giusti, sconto_0: '0', sconto_1: '0', sconto_2: '0' }, testiFile).prezzi });
  controlla('… tutti spenti: nessuno sconto, nemmeno con 50 camicie', R.sconto(50, DOPO).percento === 0);
  usaImpostazioni({});

  // ---- consegne spente
  const ue = { spedizione: 'ue_sette', destinatario: 'Marie Essai', indirizzo: 'Rue Inventée 1', cap: '75001', citta: 'Parigi', provincia: '', paese: 'FR' };
  usaImpostazioni({ [I.CHIAVI.scelte]: { consegne_spente: ['ritiro'] } });
  let e = errori(BASE);
  controlla(`ritiro spento: l'ordine con il ritiro si ferma, «${e.spedizione}»`, e.spedizione === I.FRASI.consegna_spenta, JSON.stringify(e));
  controlla('… la spedizione va', chiavi(errori(ordineCon(SPEDIRE))) === '' && chiavi(errori(ordineCon(ue))) === '', JSON.stringify(errori(ordineCon(SPEDIRE))));
  let sp = R.TESTI.scheda.spedizione, passo = R.TESTI.scheda.passi.find((p) => p.id === 'spedizione');
  controlla('… il ritiro non è tra le opzioni, i Paesi ci sono tutti', !sp.opzioni.some((o) => o.id === 'ritiro') && R.PAESI.length === PAESI_TUTTI.length);
  controlla(`… nessuna frase offre il ritiro: «${JSON.stringify(passo).match(/Ritiro|ritiro/g) || 'nessuna'}»`, !/ritir/i.test(JSON.stringify(passo)) && !/ritiro o spedizione/i.test(JSON.stringify(R.TESTI.scheda.errori)) && !/scegli il ritiro/i.test(JSON.stringify(R.TESTI.scheda.errori)), JSON.stringify(passo));
  controlla('… ma gli ordini già fatti con il ritiro si leggono (SPEDIZIONI_TUTTE)', SPEDIZIONI_TUTTE.some((o) => o.id === 'ritiro') && !R.SPEDIZIONI.some((o) => o.id === 'ritiro'));

  usaImpostazioni({ [I.CHIAVI.scelte]: { consegne_spente: ['ue_quindici', 'ue_sette'] } });
  controlla('UE spenta: si sceglie solo l\'Italia', R.PAESI.length === 1 && R.PAESI[0].id === 'IT', R.PAESI.map((p) => p.id).join());
  e = errori(ordineCon(ue));
  controlla(`… un ordine per la Francia si ferma: «${e.spedizione || e.paese}»`, !!(e.spedizione || e.paese), JSON.stringify(e));
  controlla(`… la frase della spedizione gratuita dice solo l'Italia: «${R.TESTI.scheda.spedizione.gratis_nota}»`, /200 €/.test(R.TESTI.scheda.spedizione.gratis_nota) && !/Unione Europea|300/.test(R.TESTI.scheda.spedizione.gratis_nota));
  controlla('… ritiro e Italia vanno', chiavi(errori(BASE)) === '' && chiavi(errori(ordineCon(SPEDIRE))) === '');

  usaImpostazioni({ [I.CHIAVI.scelte]: { consegne_spente: ['sette', 'cinque'] } });
  controlla('Italia spenta: l\'Italia non si sceglie, il ritiro e l\'UE sì', !R.PAESI.some((p) => p.id === 'IT') && R.PAESI.length === PAESI_TUTTI.length - 1 && chiavi(errori(BASE)) === '' && chiavi(errori(ordineCon(ue))) === '');
  e = errori(ordineCon(SPEDIRE));
  controlla(`… un ordine per Napoli si ferma: «${e.spedizione}»`, e.spedizione === I.FRASI.consegna_spenta, JSON.stringify(e));
  controlla(`… la frase della spedizione gratuita dice solo l'UE: «${R.TESTI.scheda.spedizione.gratis_nota}»`, /300 €/.test(R.TESTI.scheda.spedizione.gratis_nota) && !/200 €|in Italia/.test(R.TESTI.scheda.spedizione.gratis_nota));
  controlla('… una camicia ripulita con il ritiro ha un Paese (non si rompe)', !!ordinePulito(BASE, { adesso: DOPO }).spedizione);

  usaImpostazioni({ [I.CHIAVI.scelte]: { consegne_spente: ['sette', 'cinque', 'ue_quindici', 'ue_sette'] } });
  sp = R.TESTI.scheda.spedizione; passo = R.TESTI.scheda.passi.find((p) => p.id === 'spedizione');
  controlla(`solo il ritiro: nessun Paese, nessuna frase sulla spedizione gratuita, passo «${passo.nome}»`, !R.PAESI.length && sp.gratis_nota === '' && sp.opzioni.length === 1 && passo.nome === 'Ritiro', JSON.stringify({ nota: sp.gratis_nota, passo: passo.nome }));
  controlla('… il ritiro va, la spedizione no', chiavi(errori(BASE)) === '' && errori(ordineCon(SPEDIRE)).spedizione === I.FRASI.consegna_spenta);
  controlla('… una camicia ripulita con il ritiro non si rompe', ordinePulito(BASE, { adesso: DOPO }).spedizione?.modo === 'ritiro');

  usaImpostazioni({ [I.CHIAVI.scelte]: { consegne_spente: ['ritiro', 'sette', 'cinque', 'ue_quindici', 'ue_sette'] } });
  controlla('tutte spente non si può: restano tutte', R.TESTI.scheda.spedizione.opzioni.length === 5 && chiavi(errori(BASE)) === '');
  usaImpostazioni({});
  controlla('… e senza impostazioni tornano tutte, con i Paesi', R.TESTI.scheda.spedizione.opzioni.length === 5 && R.PAESI.length === PAESI_TUTTI.length);
  e = controllaIndirizzo({ destinatario: '', indirizzo: '', cap: '1', citta: '', provincia: 'XX' }, PAESI_TUTTI.find((p) => p.id === 'IT'));
  controlla(`controllaIndirizzo (la correzione dal backoffice): ${chiavi(e)}`, chiavi(e) === 'cap,citta,destinatario,indirizzo,provincia', JSON.stringify(e));
  controlla('… e un indirizzo giusto va', chiavi(controllaIndirizzo({ destinatario: 'Mario Rossi', indirizzo: 'Via Inventata 1', cap: '80100', citta: 'Napoli', provincia: 'NA' }, PAESI_TUTTI.find((p) => p.id === 'IT'))) === '');

  // ---- nomi sul sito
  const NOMI = { [I.CHIAVI.scelte]: { nomi: { personalizzazioni: { taschino: 'Tasca sul petto' }, colli: { francese: 'Francese classico' } } }, [I.CHIAVI.tessuti]: { nomi: { [T1]: 'Popeline di prova' } } };
  const x = I.conImpostazioni(testiFile, promoFile, NOMI);
  const campo = (n) => x.testi.scheda.camicia.campi.find((c) => c.nome === n);
  controlla('nomi: l\'etichetta della personalizzazione e il nome del collo cambiano nei testi', campo('taschino').etichetta === 'Tasca sul petto' && campo('collo').opzioni.find((o) => o.id === 'francese').nome === 'Francese classico');
  controlla('… il nome del tessuto arriva a chi scrive le pagine', x.nomiTessuti.get(T1) === 'Popeline di prova' && x.nomiTessuti.size === 1);
  controlla('… e i file non cambiano', testiFile.scheda.camicia.campi.find((c) => c.nome === 'taschino').etichetta === 'Taschino');
  // le voci e gli avvisi della personalizzazione seguono il nome nuovo (revisione del 2026-12-09: «Tasca sul petto» e
  // subito sotto «Tessuto del taschino»)
  {
    const nomiTutti = { taschino: 'Tasca sul petto', asola: 'Asola a contrasto', iniziali: 'Monogramma', interno_collo: 'Fascetta interna', fintone: 'Abbottonatura' };
    const y = I.conImpostazioni(testiFile, promoFile, { [I.CHIAVI.scelte]: { nomi: { personalizzazioni: nomiTutti, colli: {} } } });
    const S = y.testi.scheda;
    const voce = (n) => S.camicia.campi.flatMap((c) => c.se_si || []).find((v) => v.nome === n)?.etichetta;
    const attese = [
      ['taschino_tessuto', 'Tessuto · Tasca sul petto', 'Scegli il tessuto.'],
      ['asola_colore', 'Colore · Asola a contrasto', 'Scegli il colore.'],
      ['iniziali_posizione', 'Posizione', 'Scegli dove ricamare.'],
      ['iniziali_lettere', 'Monogramma', 'Scrivi da 1 a 3 lettere.'],
      ['iniziali_colore', 'Colore del filo', 'Scegli il colore del filo.'],
      ['interno_collo_tessuto', 'Tessuto · Fascetta interna', 'Scegli il tessuto.'],
      ['fintone_tessuto', 'Tessuto · Abbottonatura', 'Scegli il tessuto.'],
      // (le personalizzazioni con il nome di partenza restano come sono)
      ['polsino_tessuto', 'Tessuto del polsino', 'Scegli il tessuto del polsino.'],
    ];
    const sbagliate = attese.filter(([n, e, a]) => voce(n) !== e || S.errori[n] !== a).map(([n]) => `${n}: «${voce(n)}» «${S.errori[n]}»`);
    controlla('nomi: le voci e gli avvisi della personalizzazione rinominata seguono il nome nuovo', !sbagliate.length, sbagliate.join(' | '));
    controlla('… gli altri avvisi non cambiano', S.errori.tessuto === testiFile.scheda.errori.tessuto && S.errori.bottone_richiesta === testiFile.scheda.errori.bottone_richiesta);
    controlla('… e i file non cambiano', testiFile.scheda.errori.taschino_tessuto === 'Scegli il tessuto del taschino.' && testiFile.scheda.camicia.campi.find((c) => c.nome === 'taschino').se_si[0].etichetta === 'Tessuto del taschino');
  }
  usaImpostazioni(NOMI);
  controlla('… nella pagina il campo si chiama come il nome nuovo, e l\'ordine va come prima', R.TESTI.scheda.camicia.campi.find((c) => c.nome === 'taschino').etichetta === 'Tasca sul petto' && chiavi(errori(ordineCon({ taschino: 'si', taschino_tessuto: T2 }))) === '');
  controlla('… senza il tessuto del taschino l\'avviso è «Scegli il tessuto.»', errori(ordineCon({ taschino: 'si', taschino_tessuto: '' })).taschino_tessuto === 'Scegli il tessuto.');
  usaImpostazioni({});
  const sl = I.scelteLette({ nomi: { personalizzazioni: { taschino: 'Taschino', inventata: 'X', asola: '<b>' }, colli: { francese: 7, coreano: 'Coreano moderno' } } }, testiFile);
  controlla('nomi letti: via quelli uguali a quello di partenza, delle voci che non esistono e quelli sbagliati', JSON.stringify(sl.nomi) === JSON.stringify({ personalizzazioni: {}, colli: { coreano: 'Coreano moderno' } }), JSON.stringify(sl.nomi));
  for (const [nome, v, altri, frase] of [['vuoto', '', [], /Scrivi un nome/], ['con < >', 'Tasca <b>', [], /Non usare i segni/], ['con [[ ]]', '[[Tasca]]', [], /Non usare i segni/],
    ['troppo lungo', 'x'.repeat(I.NOME_MASSIMO + 1), [], new RegExp(`Al massimo ${I.NOME_MASSIMO}`)], ['uguale a un altro (maiuscole a parte)', 'asola colorata', ['Asola colorata'], /C'è già/]]) {
    const err = I.erroreNome(I.nomePulito(v), altri);
    controlla(`nome ${nome}: «${err}»`, frase.test(err || ''), err);
  }
  controlla('nome giusto: nessun errore, spazi tolti', I.erroreNome(I.nomePulito('  Tasca   sul petto '), ['Asola colorata']) === '' && I.nomePulito('  Tasca   sul petto ') === 'Tasca sul petto', `«${I.nomePulito('  Tasca   sul petto ')}» ${I.erroreNome(I.nomePulito('  Tasca   sul petto '), [])}`);
}

rmSync(cartella, { recursive: true, force: true });
console.log(`\n${passati} controlli passati, ${falliti.length} falliti`);
if (falliti.length) { console.log(falliti.map((x) => ' - ' + x).join('\n')); process.exit(1); }
