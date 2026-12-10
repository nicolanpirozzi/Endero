"""I dati per l'avviso morbido sul CAP italiano nel passo Spedizione del configuratore (proprietario, 2026-12-10:
«80073» con «Milano MI» passava senza dire niente). Scarica, riduce e scrive public/dati/cap-it.json, che la pagina
carica solo quando serve (Italia, passo Spedizione: src/configuratore/indirizzo.js e `avvisoCap` in src/controlli.mjs).

    SSL_CERT_FILE=/root/.ccr/ca-bundle.crt python3 -I tools/dati-cap.py

(SSL_CERT_FILE solo dove la rete passa da un proxy con il suo certificato, come nell'ambiente di lavoro.) Si rilancia
una volta l'anno: il file nuovo si confronta con il vecchio (git diff --stat) e si prova con tools/prova-indirizzo.mjs.

Due fonti, tutte e due con licenza Creative Commons Attribution 4.0 (si cita l'autore e si dice cosa è cambiato: la
nota sta in public/dati/LICENZA.txt e nella voce «_fonti» del file, e sul sito c'è la riga dei crediti in «Consegna»
delle condizioni di vendita):
  1. i prefissi del CAP per provincia, dai dati d'indirizzo di Google (libaddressinput,
     https://chromium-i18n.appspot.com/ssl-address/data/IT: «sub_zips», con le eccezioni scritte lì, come Biella 138
     e 139 contro Vercelli 130 e 131, o Cuneo che ha anche 18025). In Sardegna le province sono cambiate più volte e
     le sigle non coincidono fra le fonti (Google ha GA, OG, VS, SD; il sito accetta CA, SS, NU, OR, SU): lì si guarda
     solo che il CAP sia dell'isola (07, 08, 09).
  2. i CAP per località, da GeoNames (https://download.geonames.org/export/zip/IT.zip): località e frazioni, non solo
     comuni, e non tutti i comuni nati da fusioni recenti. Per questo la pagina avvisa solo quando la città scritta c'è
     nel file: una città che manca non è un errore.
Le due fonti non sono sempre d'accordo, e la pagina dà la provincia di un CAP con il prefisso che lo prende più da
vicino (src/controlli.mjs). Perché nessuna coppia CAP–provincia vera riceva l'avviso, al prefisso di ogni provincia si
aggiungono i CAP che GeoNames le dà e che il suo prefisso non prende (oggi 33061 Rivignano Teor UD, 12071 Bagnasco CN,
18025 Mendatica IM), e quelli dei comuni passati di provincia dopo i dati di GeoNames (SPOSTATI qui sotto).
Il file scritto: { _fonti: {…}, province: { sigla: prefisso (espressione regolare) }, cap: { "80073": "Capri",
"80010": ["Quarto", "Villaricca", …] } }. I nomi di GeoNames hanno le maiuscole a caso («Giugliano In Campania»): qui
le particelle tornano minuscole («Giugliano in Campania»).
"""
import csv
import io
import json
import os
import re
import sys
import urllib.request
import zipfile

RADICE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USCITA = os.path.join(RADICE, 'public', 'dati', 'cap-it.json')
LIBADDRESS = 'https://chromium-i18n.appspot.com/ssl-address/data/IT'
GEONAMES = 'https://download.geonames.org/export/zip/IT.zip'
SARDEGNA = {'CA', 'SS', 'NU', 'OR', 'SU', 'GA', 'OG', 'VS', 'SD', 'CI', 'OT', 'OT'}
# comuni passati di provincia che GeoNames ha ancora con la vecchia: Sappada da Belluno a Udine (2017), Sassofeltrio e
# Montecopiolo da Pesaro e Urbino a Rimini (2021; 61013 è anche di Mercatino Conca, rimasto PU). La vecchia resta buona.
SPOSTATI = {'32047': 'UD', '61013': 'RN', '61014': 'RN'}
FONTI = {
    'licenza': 'Creative Commons Attribution 4.0 International, https://creativecommons.org/licenses/by/4.0/',
    'province': 'libaddressinput di Google (https://github.com/google/libaddressinput), campo sub_zips di ' + 'https://chromium-i18n.appspot.com/ssl-address/data/IT. Modifiche: in Sardegna il prefisso dell\'isola (07, 08, 09); aggiunti i CAP che GeoNames dà alla provincia e il prefisso non prende, e quelli dei comuni passati di provincia (Sappada UD, Sassofeltrio e Montecopiolo RN).',
    'cap': 'GeoNames (https://www.geonames.org), https://download.geonames.org/export/zip/IT.zip. Modifiche: tenuti solo CAP e nome della località, particelle in minuscolo, doppioni tolti.',
    'garanzia': 'Dati forniti così come sono, senza garanzia di completezza. Note in public/dati/LICENZA.txt; il file lo fa tools/dati-cap.py.',
}
PARTICELLE = {'di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'in', 'sul', 'sulla', 'sullo', 'sui', 'al', 'alla',
              'allo', 'ai', 'agli', 'alle', 'e', 'ed', 'da', 'dal', 'dalla', 'de', 'd', 'nel', 'nella', 'con', 'sotto',
              'sopra', 'a', 'la', 'le', 'lo', 'il', 'i', 'gli'}


def scarica(indirizzo):
    richiesta = urllib.request.Request(indirizzo, headers={'User-Agent': 'dati-cap/1 (script di preparazione dati)'})
    with urllib.request.urlopen(richiesta, timeout=60) as r:
        return r.read()


def bel_nome(nome):
    """«Giugliano In Campania» → «Giugliano in Campania», «Sant'Agata De' Goti» → «Sant'Agata de' Goti»."""
    parole = nome.strip().split(' ')
    fuori = []
    for i, p in enumerate(parole):
        nuda = re.sub(r"[’']$", '', p).lower()
        fuori.append(p.lower() if i > 0 and nuda in PARTICELLE else p)
    return ' '.join(fuori)


def province():
    dati = json.loads(scarica(LIBADDRESS).decode('utf-8'))
    sigle = dati['sub_keys'].split('~')
    prefissi = dati['sub_zips'].split('~')
    if len(sigle) != len(prefissi) or len(sigle) < 100:
        sys.exit('libaddressinput: sigle e prefissi non tornano (%d e %d)' % (len(sigle), len(prefissi)))
    fuori = {}
    for sigla, prefisso in zip(sigle, prefissi):
        if not re.fullmatch(r'[A-Z]{2}', sigla) or not re.fullmatch(r'[0-9\[\]|\-]+', prefisso):
            sys.exit('libaddressinput: voce inattesa %r %r' % (sigla, prefisso))
        fuori[sigla] = '0[789]' if sigla in SARDEGNA else prefisso
    for sigla in ('CA', 'SS', 'NU', 'OR', 'SU'):
        fuori[sigla] = '0[789]'
    return fuori


def luoghi():
    """I nomi di ogni CAP, e le coppie (CAP, sigla della provincia) che GeoNames dà."""
    archivio = zipfile.ZipFile(io.BytesIO(scarica(GEONAMES)))
    testo = archivio.read('IT.txt').decode('utf-8')
    per_cap, coppie = {}, set()
    for riga in csv.reader(io.StringIO(testo), delimiter='\t'):
        if len(riga) < 7 or riga[0] != 'IT':
            continue
        cap, nome = riga[1].strip(), bel_nome(riga[2])
        if not re.fullmatch(r'\d{5}', cap) or not nome or len(nome) > 80:
            continue
        if re.fullmatch(r'[A-Z]{2}', riga[6].strip()):
            coppie.add((cap, riga[6].strip()))
        nomi = per_cap.setdefault(cap, [])
        if nome not in nomi:
            nomi.append(nome)
    if len(per_cap) < 4000:
        sys.exit('GeoNames: solo %d CAP, il file sembra incompleto' % len(per_cap))
    return {cap: (n[0] if len(n) == 1 else n) for cap, n in sorted(per_cap.items())}, coppie


def presa(cap, prefisso):
    """Quanti caratteri del CAP prende il prefisso (una classe [..] vale uno), 0 se non lo prende: come in src/controlli.mjs."""
    n = 0
    for alt in prefisso.split('|'):
        if re.match(alt, cap):
            n = max(n, len(re.sub(r'\[[^\]]*\]', 'x', alt)))
    return n


def province_del(cap, prov):
    meglio, fuori = 0, set()
    for sigla, prefisso in prov.items():
        n = presa(cap, prefisso)
        if n > meglio:
            meglio, fuori = n, set()
        if n and n == meglio:
            fuori.add(sigla)
    return fuori


def allarga(prov, coppie):
    """Ogni coppia vera (di GeoNames o di SPOSTATI) deve dare la sua provincia fra quelle del CAP."""
    aggiunti = []
    for cap, sigla in sorted(SPOSTATI.items()) + sorted(coppie):
        if sigla in SARDEGNA or sigla not in prov or sigla in province_del(cap, prov):
            continue
        prov[sigla] += '|' + cap
        aggiunti.append('%s %s' % (cap, sigla))
    for cap, sigla in list(SPOSTATI.items()) + sorted(coppie):
        if sigla in prov and sigla not in SARDEGNA and sigla not in province_del(cap, prov):
            sys.exit('coppia %s %s ancora fuori provincia' % (cap, sigla))
    return aggiunti


def main():
    prov = province()
    cap, coppie = luoghi()
    aggiunti = allarga(prov, coppie)
    dati = {'_fonti': FONTI, 'province': prov, 'cap': cap}
    os.makedirs(os.path.dirname(USCITA), exist_ok=True)
    with open(USCITA, 'w', encoding='utf-8') as f:
        json.dump(dati, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
        f.write('\n')
    print('%s: %d province, %d CAP, %d byte; aggiunti ai prefissi: %s' % (os.path.relpath(USCITA, RADICE), len(prov), len(cap), os.path.getsize(USCITA), ', '.join(aggiunti) or 'nessuno'))


if __name__ == '__main__':
    main()
