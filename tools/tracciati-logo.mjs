// Scrive brand/logo/tracciati.mjs dai tre disegni del logo (brand/logo/endero-*.svg): la vista e il tracciato, con le
// cifre arrotondate. Il foglio di simboli delle pagine (src/parti/base.mjs) li prende da lì, senza leggere file: così
// le pagine si fanno anche nel Worker (worker/pagine.mjs), dove i file non ci sono. Il build controlla che il modulo
// corrisponda ai disegni e, se no, dice di rilanciare questo comando:
//   node tools/tracciati-logo.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RADICE = join(dirname(fileURLToPath(import.meta.url)), '..');
export function tracciati() {
  return Object.fromEntries(['scritta', 'completo', 'simbolo'].map((nome) => {
    const svg = readFileSync(join(RADICE, `brand/logo/endero-${nome}.svg`), 'utf8');
    return [nome, { vista: svg.match(/viewBox="([^"]+)"/)[1], d: svg.match(/ d="([^"]+)"/)[1].replace(/(\d+\.\d)\d+/g, '$1') }];
  }));
}
export const modulo = () => `// Fatto da tools/tracciati-logo.mjs dai disegni in brand/logo/: non si modifica a mano.\nexport default ${JSON.stringify(tracciati(), null, 2)};\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(RADICE, 'brand/logo/tracciati.mjs'), modulo());
  console.log('scritto brand/logo/tracciati.mjs');
}
