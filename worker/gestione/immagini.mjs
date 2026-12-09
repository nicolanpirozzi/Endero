// Controllo dei file delle foto caricate dal backoffice, comune a prodotti (catalogo.mjs) e sezioni (sezioni.mjs):
// il formato e le misure si leggono dentro il file, non dal nome né da ciò che dice la pagina.

const ascii = (b, da, a) => String.fromCharCode(...b.subarray(da, a));

/** Il formato vero di un file, dai suoi primi byte (non dal nome): 'jpg', 'webp', 'avif' o ''. */
export function formatoVero(b) {
  if (b.length < 16) return '';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (ascii(b, 4, 8) === 'ftyp' && /^(avif|avis|mif1|miaf)$/.test(ascii(b, 8, 12))) return 'avif';
  return '';
}

/** Larghezza e altezza scritte dentro il file, o null se non si leggono. */
export function misureVere(b, formato) {
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const u32 = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  if (formato === 'jpg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [u16(i + 7), u16(i + 5)];
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (formato === 'webp') {
    const pezzo = ascii(b, 12, 16);
    if (pezzo === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return [((b[27] << 8) | b[26]) & 0x3fff, ((b[29] << 8) | b[28]) & 0x3fff];
    if (pezzo === 'VP8L' && b[20] === 0x2f) return [1 + (((b[22] & 0x3f) << 8) | b[21]), 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))];
    if (pezzo === 'VP8X') return [1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16))];
    return null;
  }
  if (formato === 'avif') {
    const fine = Math.min(b.length - 16, 65536);
    for (let i = 4; i < fine; i++) if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) return [u32(i + 8), u32(i + 12)];
    return null;
  }
  return null;
}
