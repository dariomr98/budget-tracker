// One parser per store. To add a store: write { id, detect(text), parse(text) } next to these,
// add it to this array, to STORES in util.js and to the stores table in supabase/schema.sql.
import { soriana } from './soriana.js';
import { carnemart } from './carnemart.js';
import { round2 } from '../util.js';

export const PARSERS = [soriana, carnemart];

export function parseTicket(text, storeId = null) {
  const parser = PARSERS.find(p => storeId ? p.id === storeId : p.detect(text));
  if (!parser) return null;
  const t = parser.parse(text);
  t.sum = round2(t.lines.reduce((s, l) => s + l.total, 0));
  return t;
}
