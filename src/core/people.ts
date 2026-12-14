import type { ClipAnalysis } from './types';
type Cand = ClipAnalysis['candidates'][number];
/** a clip cut-out that is a person/animal (new analyses mark faces; older ones fall back to skin share) */
export const isPerson = (c: Cand) => c.person ?? (c.kind !== 'prop' && (c.skin ?? 0) >= 0.1);
