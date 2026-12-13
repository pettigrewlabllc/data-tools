import { ancestors, crosswalk, getCategory, isCategory } from './taxonomy';
import type { Policy, PolicyLine } from './policy';
import { M, labelOf } from './messages';
import { tokenize } from './classify';

/** `conflicting`: the notice says both that it collects this and that it does not. Never counted as contradicted or not disclosed. */
export type FindingClass = 'disclosed' | 'vague' | 'conflicting' | 'not_disclosed' | 'contradicted';
export type Why = 'exact' | 'hedged' | 'covered' | 'parent' | 'child' | 'umbrella' | 'conflicting' | 'not_collected' | 'scoped_not_collected'
  | 'parent_not_collected' | 'weaker_variant' | 'weaker_not_collected' | 'none';

/** A column with the category a person confirmed (or the classifier proposed). */
export interface ColumnFact {
  table: string; column: string; type?: string;
  category: string; confidence: number;
  /** A person confirmed or changed the category. Unconfirmed low-confidence columns give provisional findings. */
  confirmed: boolean;
  /** The classifier's reasons, passed through to the finding. */
  reasons?: string[];
}

export interface Finding {
  table: string; column: string; category: string;
  cls: FindingClass; why: Why;
  /** True when the column's category is a low-confidence guess nobody has confirmed. */
  provisional: boolean;
  line?: PolicyLine;
  /** Why the classifier proposed the category (from step 2), so a finding can show it next to the column. */
  reasons?: string[];
  text: string;
  citations: ReturnType<typeof crosswalk>;
}

const MIN_CONFIDENT = 0.75;

function lineFor(policy: Policy, cat: string): PolicyLine | undefined {
  return policy.categories.find((l) => l.category === cat && !l.scope);
}

/**
 * A disclosed line that names the whole of something covers its parts: an address covers the street, city, state, ZIP
 * and country; a date of birth covers age and birth year.
 */
export const COVERS: Record<string, string[]> = {
  'user.contact.address': ['user.contact.address.street', 'user.contact.address.city', 'user.contact.address.state', 'user.contact.address.postal_code', 'user.contact.address.country'],
  'user.contact.address.street': ['user.contact.address.city', 'user.contact.address.state', 'user.contact.address.postal_code', 'user.contact.address.country'],
  'user.demographic.date_of_birth': ['user.demographic.age_range'],
};

/** Broad parents that never cover a sensitive category, a government ID, health, biometric or children's data. */
const GENERIC_PARENTS = new Set(['user', 'user.demographic', 'user.contact']);
const isSensitive = (cat: string) => {
  const c = getCategory(cat);
  return !!(c.cpraSensitive || c.gdpr9 || c.coppa) || /^user\.(government_id|health_and_medical|biometric|genetic|childrens)/.test(cat);
};

/** A scoped not_collected line reaches a column when a word in the column or table name starts with one of its stems. */
function scopeHits(line: PolicyLine, col?: { table: string; column: string }): boolean {
  if (!line.scope || !col) return false;
  const words = [...tokenize(col.column), ...tokenize(col.table)];
  return line.scope.some((stem) => words.some((w) => (stem.length >= 4 ? w.startsWith(stem) : w === stem || (stem === 'num' && w.startsWith('num')))));
}

export function classifyFinding(category: string, policy: Policy, col?: { table: string; column: string }): { cls: FindingClass; why: Why; line?: PolicyLine } {
  const self = [category, ...ancestors(category).filter((x) => x !== 'user')];
  const scoped = policy.categories.find((l) => l.scope && l.status === 'not_collected' && self.includes(l.category) && scopeHits(l, col));
  if (scoped) return { cls: 'contradicted', why: 'scoped_not_collected', line: scoped };
  const exact = lineFor(policy, category);
  if (exact) {
    if (exact.status === 'not_collected') return { cls: 'contradicted', why: 'not_collected', line: exact };
    if (exact.status === 'conflicting') return { cls: 'conflicting', why: 'conflicting', line: exact };
    if (exact.status === 'vague') return { cls: 'vague', why: 'hedged', line: exact };
    return { cls: 'disclosed', why: 'exact', line: exact };
  }
  for (const [whole, parts] of Object.entries(COVERS)) {
    if (!parts.includes(category)) continue;
    const l = lineFor(policy, whole);
    if (l && l.status === 'disclosed') return { cls: 'disclosed', why: 'covered', line: l };
  }
  const ups = ancestors(category);
  for (const a of ups.filter((x) => x !== 'user')) {
    const l = lineFor(policy, a);
    if (!l) continue;
    if (l.status === 'not_collected') return { cls: 'contradicted', why: 'parent_not_collected', line: l };
    if (GENERIC_PARENTS.has(a) && isSensitive(category)) continue;
    if (l.status === 'conflicting') return { cls: 'conflicting', why: 'conflicting', line: l };
    return { cls: 'vague', why: 'parent', line: l };
  }
  const variants = (getCategory(category).weakerVariants ?? []).map((w) => lineFor(policy, w)).filter((l): l is PolicyLine => !!l);
  const weaker = variants.find((l) => l.status === 'disclosed' || l.status === 'vague');
  if (weaker) return { cls: 'contradicted', why: 'weaker_variant', line: weaker };
  // A date of birth gives the age; a notice that says it does not collect age does not cover one.
  const denied = variants.find((l) => l.status === 'not_collected');
  if (denied) return { cls: 'contradicted', why: 'weaker_not_collected', line: denied };
  const root = lineFor(policy, 'user');
  // "We do not collect personal information" still reaches every column; "we collect personal information" covers none.
  if (root && root.status === 'not_collected') return { cls: 'contradicted', why: 'parent_not_collected', line: root };
  const child = policy.categories.find((l) => !l.scope && l.category.startsWith(category + '.') && (l.status === 'disclosed' || l.status === 'vague'));
  if (child) return { cls: 'vague', why: 'child', line: child };
  return { cls: 'not_disclosed', why: 'none' };
}

const SEVERITY: Record<FindingClass, number> = { contradicted: 0, conflicting: 1, not_disclosed: 2, vague: 3, disclosed: 4 };

/**
 * The one finding to lead with: the most serious class (contradicted, then conflicting, then not disclosed), sensitive
 * categories first, then one a person can act on in a click (it can be generalised), then the most certain column.
 * Provisional findings never lead. Returns undefined when nothing is worse than vague.
 */
export function headlineFinding(findings: Finding[], canGeneralise: (category: string) => boolean = () => false): Finding | undefined {
  const ranked = findings
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => !f.provisional && SEVERITY[f.cls] <= SEVERITY.not_disclosed)
    .sort((a, b) => SEVERITY[a.f.cls] - SEVERITY[b.f.cls]
      || Number(isSensitive(b.f.category)) - Number(isSensitive(a.f.category))
      || Number(canGeneralise(b.f.category)) - Number(canGeneralise(a.f.category))
      || a.i - b.i);
  return ranked[0]?.f;
}

export function describe(category: string, c: { cls: FindingClass; why: Why; line?: PolicyLine }): string {
  const label = labelOf(category);
  const l = c.line;
  const quote = l?.quote ?? '';
  let body: string;
  switch (c.why) {
    case 'exact': body = quote ? M.disclosed(label, quote) : M.discloseSource(label, l?.source ?? 'policy'); break;
    case 'covered': body = M.disclosedCovered(label, labelOf(l!.category), quote); break;
    case 'conflicting': body = M.conflicting(label, quote, l?.against?.quote ?? ''); break;
    case 'scoped_not_collected': body = M.contradictedScoped(label, quote); break;
    case 'weaker_not_collected': body = M.contradictedReveals(label, labelOf(l!.category), quote); break;
    case 'hedged': body = quote ? M.vagueHedged(label, quote) : M.discloseSource(label, l?.source ?? 'policy'); break;
    case 'parent': body = M.vagueParent(label, labelOf(l!.category), quote); break;
    case 'child': body = M.vagueChild(label, labelOf(l!.category), quote); break;
    case 'umbrella': body = M.vagueUmbrella(label, quote); break;
    case 'not_collected': body = M.contradictedSaid(label, quote); break;
    case 'parent_not_collected': body = M.contradictedParent(label, labelOf(l!.category), quote); break;
    case 'weaker_variant': body = M.contradictedWeaker(label, labelOf(l!.category), quote); break;
    default: body = M.notDisclosed(label);
  }
  return body;
}

/** Compare every classified column to the confirmed policy. Columns with no category are skipped. */
export function checkCollection(cols: ColumnFact[], policy: Policy): Finding[] {
  const out: Finding[] = [];
  for (const col of cols) {
    if (!col.category || !isCategory(col.category)) continue;
    const c = classifyFinding(col.category, policy, col);
    const cites = crosswalk(col.category);
    const text = describe(col.category, c) + (c.cls === 'disclosed' || !cites.length ? '' : ' ' + M.related([...new Set(cites.map((x) => x.cite))].slice(0, 3).join('; ')));
    out.push({
      table: col.table, column: col.column, category: col.category, cls: c.cls, why: c.why,
      provisional: !col.confirmed && col.confidence < MIN_CONFIDENT, line: c.line, text, citations: cites, ...(col.reasons ? { reasons: col.reasons } : {}),
    });
  }
  return out;
}
