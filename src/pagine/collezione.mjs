// Pagina /collezione/: il lookbook, cioè le foto vere dei capi divise per tipo, e sotto (quando arriveranno con
// nome e prezzo in contenuti/it/prodotti.json) i capi, ognuno con la sua pagina. Niente carrello: si chiede su WhatsApp.
import { esc, t, piano, attesa, fotoIntera, fotoGrande, icona, euro, indirizzoCapo, indirizzoCategoria, nascosta } from '../parti/base.mjs';
import { accorcia } from '../catalogo.mjs';
import { pagina, briciola } from '../parti/telaio.mjs';
import { eroePagina, intesta, datiBase, datiLook, datiVisore, visore, larga } from '../parti/sezioni.mjs';

export { euro, indirizzoCapo, indirizzoCategoria };

function foto(src, alt, classe = '') {
  return `<img class="${classe}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
}

function schedaCapo(capo, sito) {
  const immagine = capo.foto?.[0] ? foto(capo.foto[0], capo.nome) : attesa({ nota: capo.nome, etichetta: sito.foto_in_arrivo });
  return `<li class="capo"><a class="capo__link" href="${esc(indirizzoCapo(capo))}">
        <div class="capo__foto">${immagine}${capo.categoria ? `<span class="etichetta">${esc(capo.categoria)}</span>` : ''}</div>
        <p class="capo__nome">${esc(capo.nome)}</p>
        <p class="capo__prezzo">${esc(euro(capo.prezzo))}</p>
      </a></li>`;
}

/**
 * Una foto del lookbook: un riquadro due per tre (quattro riquadri se è "grande"). Ogni foto è un prodotto
 * (proprietario, 2026-12-08): senza script il riquadro porta alla pagina del prodotto; con lo script si apre grande
 * nel visore, che ha il tasto per la pagina del prodotto. Un look senza prodotto porta alla sua versione grande.
 */
function voceLook(k, archivio, attributi = '', pigra = true) {
  // la foto grande occupa due colonne: le serve una grandezza in più
  const w = (riquadro) => `${larga(k, archivio, riquadro)}vw`;
  const sizes = k.grande ? `(max-width: 699px) ${w(100)}, (max-width: 959px) ${w(67)}, (max-width: 1299px) ${w(50)}, ${w(40)}` : `(max-width: 699px) ${w(50)}, (max-width: 959px) ${w(34)}, (max-width: 1299px) ${w(25)}, ${w(20)}`;
  const grande = fotoGrande(k, archivio);
  return `<li class="look${k.grande ? ' look--grande' : ''}" id="${esc(k.file)}">
          <a class="look__link" href="${esc(k.capo || grande)}" ${datiLook(k, archivio)} data-grande="${esc(grande)}"${attributi}>${fotoIntera(k, archivio, { sizes, pigra })}</a>
        </li>`;
}

/**
 * Il lookbook. Senza script è già tutto lì: i tasti del filtro sono link alle quattro parti della pagina e ogni foto
 * è un link alla sua versione grande. Lo script (src/sito.js, "lookbook") fa del filtro un filtro vero e apre le
 * foto a tutto schermo nel visore in fondo, con le frecce, il dito e il tasto «Richiedi disponibilità».
 * Ogni foto ha per id il proprio nome: /collezione/#<nome> porta lì e, con lo script, la apre grande.
 */
function lookbook(c, sito) {
  const l = c.lookbook, archivio = sito.foto?.collezione;
  const look = c.look.filter((k) => archivio?.indice?.[k.file]);
  if (!look.length) return '';
  const gruppi = l.tipi.map((tipo) => ({ ...tipo, look: look.filter((k) => k.tipo === tipo.id) })).filter((g) => g.look.length);
  // Ogni tipo ha anche la sua pagina (paginaCategoria): il tasto del filtro ne porta l'indirizzo, così Google la trova e
  // chi non ha gli script ci arriva; con gli script il clic filtra qui, senza cambiare pagina
  const versoIlTipo = (id) => (c.categorie?.[id] ? indirizzoCategoria(id) : `#${id}`);
  // il numero delle foto sta in un attributo e lo scrive il foglio di stile: il testo del link, per Google e per chi
  // ascolta la pagina, resta il nome della categoria e non «Maglieria20»
  const tasto = (href, filtro, nome, quanti, attivo) => `<li><a class="lookbook__tasto" href="${esc(href)}" data-filtro="${esc(filtro)}" data-quanti="${quanti}"${attivo ? ' aria-current="true"' : ''}>${esc(nome)}</a></li>`;
  const voce = (k) => voceLook(k, archivio);
  const v = l.visore;
  return `<section class="sezione lookbook" id="lookbook" data-lookbook ${datiVisore(v, sito)}>
      ${intesta({ titolo: l.titolo, testo: l.testo })}
      <nav class="lookbook__filtro" aria-label="${esc(l.filtro)}">
        <ul>
          ${tasto('#lookbook', '', l.tutti, look.length, true)}
          ${gruppi.map((g) => tasto(versoIlTipo(g.id), g.id, g.nome, g.look.length, false)).join('\n          ')}
        </ul>
      </nav>
      ${gruppi.map((g) => `<section class="lookbook__tipo" id="${esc(g.id)}" data-tipo="${esc(g.id)}" data-nome="${esc(g.nome)}" aria-labelledby="tipo-${esc(g.id)}">
        <h2 class="lookbook__nome" id="tipo-${esc(g.id)}">${esc(g.nome)}</h2>
        <ul class="lookbook__griglia">
        ${g.look.map(voce).join('\n        ')}
        </ul>
      </section>`).join('\n      ')}
    </section>
    ${visore(v, sito, look.length)}`;
}

export default function paginaCollezione({ sito, testi: c, prodotti, risorse, anteprima }) {
  const corpo = `<main>
  ${eroePagina(c.eroe, sito, { archivio: sito.foto?.collezione })}
  <div class="corpo">
    ${lookbook(c, sito)}
    ${prodotti.length ? `<section class="sezione" id="capi">
      ${intesta(c.elenco)}
      <ul class="capi">
      ${prodotti.map((p) => schedaCapo(p, sito)).join('\n      ')}
      </ul>
    </section>` : ''}
    ${nascosta(sito, 'collezione:invito') ? '' : `<section class="sezione">
      ${intesta(c.invito)}
    </section>`}
  </div>
</main>`;
  const d = sito.dominio;
  const archivio = sito.foto?.collezione;
  const dati = [
    ...datiBase(sito, c.meta),
    {
      '@context': 'https://schema.org', '@type': 'CollectionPage', name: piano(c.eroe.titolo), url: `${d}/collezione/`, isPartOf: { '@id': `${d}/#sito` },
      ...(prodotti.length ? { mainEntity: { '@type': 'ItemList', itemListElement: prodotti.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: d + indirizzoCapo(p), name: p.nome })) } } : {}),
      // le foto del lookbook, per la ricerca per immagini: ognuna con la sua descrizione
      ...(archivio ? { image: c.look.filter((k) => archivio.indice[k.file]).map((k) => ({ '@type': 'ImageObject', contentUrl: d + fotoGrande(k, archivio), caption: k.alt })) } : {}),
    },
  ];
  return pagina({ sito, meta: c.meta, percorso: '/collezione/', corpo, risorse, anteprima, dati, classe: 'pagina-collezione', briciole: [briciola(sito, '/collezione/')] });
}

/**
 * La pagina di una categoria della collezione, per esempio /collezione/maglieria/: una ricerca, una pagina.
 * In cima il percorso, il titolo e due righe; poi la stessa barra del lookbook, qui fatta di link alle altre
 * categorie, e le foto di quel tipo, che si aprono grandi come nella collezione. Testi in collezione.json, "categorie".
 */
export function paginaCategoria({ sito, testi: c, tipo, risorse, anteprima }) {
  const l = c.lookbook, k = c.categorie[tipo.id], archivio = sito.foto.collezione;
  const tutti = c.look.filter((x) => archivio.indice[x.file]);
  const look = tutti.filter((x) => x.tipo === tipo.id);
  const percorso = indirizzoCategoria(tipo.id);
  const altre = l.tipi.filter((x) => c.categorie[x.id] && tutti.some((y) => y.tipo === x.id));
  const tasto = (href, nome, quanti, qui) => `<li><a class="lookbook__tasto" href="${esc(href)}" data-quanti="${quanti}"${qui ? ' aria-current="page"' : ''}>${esc(nome)}</a></li>`;
  const corpo = `<main>
  <header class="categoria" id="contenuto" tabindex="-1">
    <nav class="briciole" aria-label="${esc(l.percorso)}"><ol><li><a href="/">${esc(sito.nome)}</a></li><li><a href="/collezione/">${esc(l.collezione)}</a></li><li aria-current="page">${esc(tipo.nome)}</li></ol></nav>
    <h1 class="titolo categoria__titolo">${t(k.titolo)}</h1>
    <p class="testo categoria__testo">${t(k.testo)}</p>
  </header>
  <div class="corpo">
    <section class="sezione lookbook lookbook--categoria" id="lookbook" data-look-elenco data-pagina="/collezione/" ${datiVisore(l.visore, sito)}>
      <nav class="lookbook__filtro" aria-label="${esc(l.filtro)}">
        <ul>
          ${tasto('/collezione/', l.tutti, tutti.length, false)}
          ${altre.map((x) => tasto(indirizzoCategoria(x.id), x.nome, tutti.filter((y) => y.tipo === x.id).length, x.id === tipo.id)).join('\n          ')}
        </ul>
      </nav>
      <ul class="lookbook__griglia">
        ${look.map((x, i) => voceLook(x, archivio, ` data-nome-tipo="${esc(tipo.nome)}"`, i > 0)).join('\n        ')}
      </ul>
    </section>
    ${visore(l.visore, sito, look.length)}
    ${nascosta(sito, 'collezione:invito') ? '' : `<section class="sezione">
      ${intesta(c.invito)}
    </section>`}
  </div>
</main>`;
  const d = sito.dominio;
  const dati = [
    ...datiBase(sito, k.meta),
    {
      '@context': 'https://schema.org', '@type': 'CollectionPage', name: piano(k.titolo), url: d + percorso,
      image: look.map((x) => ({ '@type': 'ImageObject', contentUrl: d + fotoGrande(x, archivio), caption: x.alt })),
    },
  ];
  return pagina({
    sito, meta: k.meta, percorso, corpo, risorse, anteprima, dati, classe: 'pagina-chiara pagina-categoria',
    briciole: [briciola(sito, '/collezione/'), briciola(sito, percorso, tipo.nome)],
  });
}

/** La pagina di un capo: foto a sinistra, nome, prezzo, colori e taglie a destra. */
export function paginaCapo({ sito, testi: c, capo, risorse, anteprima }) {
  const s = c.scheda;
  const immagini = capo.foto?.length
    ? capo.foto.map((f, i) => `<div class="prodotto__immagine">${foto(f, `${capo.nome}, foto ${i + 1}`)}</div>`).join('')
    : [1, 2].map(() => `<div class="prodotto__immagine">${attesa({ nota: capo.nome, etichetta: sito.foto_in_arrivo })}</div>`).join('');
  const whatsapp = `${sito.contatti.whatsapp_link}?text=${encodeURIComponent(s.messaggio + capo.nome)}`;
  const elenco = (titolo, voci) => (voci?.length ? `<div class="prodotto__voce"><h2 class="vetro__sezione">${esc(titolo)}</h2><ul class="prodotto__scelte">${voci.map((v) => `<li class="chip">${esc(v)}</li>`).join('')}</ul></div>` : '');
  const corpo = `<main class="prodotto" id="contenuto" tabindex="-1">
  <div class="prodotto__foto">${immagini}</div>
  <div class="prodotto__testo">
    <a class="collegamento collegamento--indietro" href="/collezione/">${icona.sinistra}${esc(s.torna)}</a>
    ${capo.categoria ? `<p class="prodotto__categoria">${esc(capo.categoria)}</p>` : ''}
    <h1 class="titolo">${esc(capo.nome)}</h1>
    <p class="prodotto__prezzo">${esc(euro(capo.prezzo))}</p>
    ${capo.descrizione ? `<p class="testo">${esc(capo.descrizione)}</p>` : ''}
    ${elenco(s.colori, capo.colori)}
    ${elenco(s.taglie, capo.taglie)}
    ${capo.su_misura ? `<a class="collegamento" href="/camicie-su-misura/">${esc(s.su_misura)}${icona.freccia}</a>` : ''}
    <a class="pillola pillola--blu pillola--grande prodotto__chiedi" href="${esc(whatsapp)}" target="_blank" rel="noopener">${esc(s.chiedi)}</a>
  </div>
</main>`;
  const d = sito.dominio;
  const meta = {
    titolo: `${capo.nome} · Endero`,
    descrizione: capo.descrizione ? capo.descrizione.slice(0, 155) : `${capo.nome}, ${capo.categoria || 'collezione'} Endero, fatto in Italia.`,
    immagine: capo.foto?.[0] || '/anteprime/home.jpg',
    immagine_alt: capo.nome,
  };
  // Il prezzo che si legge nella pagina va anche nei dati: senza un'offerta Google segna la scheda del capo come
  // incompleta. Niente disponibilità: non c'è carrello, si chiede su WhatsApp.
  // Un capo senza prezzo non si dichiara come prodotto: Google lo segnerebbe come scheda non valida.
  const dati = [
    ...datiBase(sito, c.meta),
    ...(typeof capo.prezzo !== 'number' ? [] : [{
      '@context': 'https://schema.org', '@type': 'Product', name: capo.nome, url: d + indirizzoCapo(capo),
      ...(capo.descrizione ? { description: capo.descrizione } : {}),
      ...(capo.foto?.length ? { image: capo.foto.map((f) => d + f) } : {}),
      ...(capo.categoria ? { category: capo.categoria } : {}),
      brand: { '@type': 'Brand', name: sito.nome },
      offers: { '@type': 'Offer', price: capo.prezzo.toFixed(2), priceCurrency: 'EUR', url: d + indirizzoCapo(capo) },
    }]),
  ];
  return pagina({
    sito, meta, percorso: indirizzoCapo(capo), corpo, risorse, anteprima, dati, classe: 'pagina-chiara pagina-capo',
    briciole: [briciola(sito, '/collezione/'), briciola(sito, indirizzoCapo(capo), capo.nome)],
  });
}

/**
 * La pagina di un prodotto della collezione (proprietario, 2026-12-08: «Ogni foto è un prodotto», con una pagina sua):
 * /collezione/<categoria>/<prodotto>/. Le foto a sinistra (sul telefono si scorrono di lato), a destra il percorso,
 * il titolo, il prezzo se c'è (vuoto: non si vede), la descrizione, colori e taglie, e «Richiedi disponibilità» su
 * WhatsApp con il nome e l'indirizzo del prodotto. Niente carrello.
 * @param {object} o.testi     i testi della collezione rifatti dal catalogo (src/catalogo.mjs, collezioneDalCatalogo)
 * @param {object} o.prodotto  uno di `testi.prodotti`: { id, titolo, descrizione, categoria, nomeCategoria, prezzo, taglie, colori, foto, indirizzo }
 */
export function paginaProdotto({ sito, testi: c, prodotto: p, risorse, anteprima }) {
  const s = c.scheda, l = c.lookbook, v = l.visore, archivio = sito.foto.collezione;
  const categoria = c.categorie[p.categoria];
  const dove = indirizzoCategoria(p.categoria);
  const d = sito.dominio;
  const immagini = p.foto.map((f, i) => `<div class="prodotto__immagine">${fotoIntera(f, archivio, { sizes: '(max-width: 959px) 86vw, 52vw', pigra: i > 0 })}</div>`).join('\n    ');
  const whatsapp = `${sito.contatti.whatsapp_link}?text=${encodeURIComponent(`${v.messaggio}${p.titolo}\n${d}${p.indirizzo}`)}`;
  const elenco = (titolo, voci) => (voci?.length ? `<div class="prodotto__voce"><h2 class="vetro__sezione">${esc(titolo)}</h2><ul class="prodotto__scelte">${voci.map((x) => `<li class="chip">${esc(x)}</li>`).join('')}</ul></div>` : '');
  const prezzo = typeof p.prezzo === 'number' && p.prezzo > 0 ? euro(p.prezzo / 100) : '';
  const corpo = `<main class="prodotto" id="contenuto" tabindex="-1">
  <div class="prodotto__foto">
    ${immagini}
  </div>
  <div class="prodotto__testo">
    <nav class="briciole prodotto__briciole" aria-label="${esc(l.percorso)}"><ol><li><a href="/">${esc(sito.nome)}</a></li><li><a href="/collezione/">${esc(l.collezione)}</a></li><li><a href="${esc(dove)}">${esc(p.nomeCategoria)}</a></li></ol></nav>
    <h1 class="titolo prodotto__titolo">${esc(p.titolo)}</h1>
    ${prezzo ? `<p class="prodotto__prezzo">${esc(prezzo)}</p>` : ''}
    ${p.descrizione ? p.descrizione.split(/\n+/).filter(Boolean).map((x) => `<p class="testo">${esc(x)}</p>`).join('\n    ') : ''}
    ${elenco(s.colori, p.colori)}
    ${elenco(s.taglie, p.taglie)}
    <a class="pillola pillola--blu pillola--grande prodotto__chiedi" href="${esc(whatsapp)}" target="_blank" rel="noopener">${esc(v.chiedi)}</a>
    <a class="collegamento collegamento--indietro" href="${esc(dove)}">${icona.sinistra}${esc(p.nomeCategoria)}</a>
  </div>
</main>`;
  const meta = {
    titolo: `${accorcia(p.titolo, 51)} · ${sito.nome}`,
    descrizione: accorcia(p.descrizione ? p.descrizione.replace(/\s+/g, ' ') : s.descrizione.replace('{titolo}', p.titolo.replace(/[.\s]+$/, '')), 160),
    // l'anteprima per i social è quella della categoria (1200 x 630): le foto dei capi sono in verticale
    immagine: categoria?.meta?.immagine || c.meta.immagine,
    immagine_alt: categoria?.meta?.immagine_alt || c.meta.immagine_alt,
  };
  // Scelta prudente per Google: un prodotto senza prezzo non si dichiara come Product (lo segnerebbe come scheda
  // incompleta) ma come pagina con le sue foto; con il prezzo, Product con l'offerta in euro. Niente disponibilità:
  // non c'è carrello, si chiede su WhatsApp.
  const foto = p.foto.map((f) => ({ '@type': 'ImageObject', contentUrl: d + fotoGrande(f, archivio), caption: f.alt }));
  const dati = [
    ...datiBase(sito, meta),
    prezzo ? {
      '@context': 'https://schema.org', '@type': 'Product', name: p.titolo, url: d + p.indirizzo,
      ...(p.descrizione ? { description: p.descrizione } : {}),
      image: foto.map((x) => x.contentUrl), category: p.nomeCategoria,
      brand: { '@type': 'Brand', name: sito.nome },
      offers: { '@type': 'Offer', price: (p.prezzo / 100).toFixed(2), priceCurrency: 'EUR', url: d + p.indirizzo },
    } : { '@context': 'https://schema.org', '@type': 'ItemPage', url: d + p.indirizzo, image: foto },
  ];
  return pagina({
    sito, meta, percorso: p.indirizzo, corpo, risorse, anteprima, dati, classe: 'pagina-chiara pagina-capo pagina-prodotto',
    briciole: [briciola(sito, '/collezione/'), briciola(sito, dove, p.nomeCategoria), briciola(sito, p.indirizzo, p.titolo)],
  });
}
