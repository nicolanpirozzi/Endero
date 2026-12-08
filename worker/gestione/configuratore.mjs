// Backoffice, sezione «configuratore»: le sue API (/gestione/api/configuratore/…). Vedi worker/gestione/index.mjs per `r`.
import { errore } from './base.mjs';

export async function api(r) {
  return errore('Questa parte arriva presto.', 404);
}
