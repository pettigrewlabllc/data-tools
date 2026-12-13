/**
 * Scores PrivacyDiff on its labelled fixtures and writes accuracy.json. The README quotes only what this file says.
 *  1. columns.tsv: column classification, direct-identifier recall (target 0.9).
 *  2. scenarios/*: a notice plus table definitions with planted findings; precision of "not disclosed" and "contradicted" (target 0.9).
 *  3. adversarial/*: five notices written the way companies write them, held out from the original build.
 * Exits non-zero when either precision drops below 0.9 on either block, or direct-identifier recall drops below 0.9.
 * Output is deterministic so CI can `git diff --exit-code` it. Run: npm run accuracy:privacydiff
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyPersonal, needsConfirming, getCategory, parseDdl, draftPolicy, checkCollection, type FindingClass, type ColumnFact } from '@data-tools/core';

const HERE = dirname(fileURLToPath(import.meta.url));

export const ALIAS: Record<string, string> = {
  EM: 'user.contact.email', PH: 'user.contact.phone_number', NM: 'user.name', ST: 'user.contact.address.street', CT: 'user.contact.address.city',
  SA: 'user.contact.address.state', ZP: 'user.contact.address.postal_code', CO: 'user.contact.address.country', UR: 'user.contact.url',
  LP: 'user.location.precise', LI: 'user.location.imprecise', IP: 'user.device.ip_address', DV: 'user.device.device_id', CK: 'user.device.cookie_id',
  UID: 'user.unique_id', VH: 'user.vehicle_id', CR: 'user.credentials', SSN: 'user.government_id.national_identification_number',
  DL: 'user.government_id.drivers_license_number', PP: 'user.government_id.passport_number', GID: 'user.government_id', FIN: 'user.financial',
  BK: 'user.financial.bank_account', DOB: 'user.demographic.date_of_birth', AGE: 'user.demographic.age_range', GEN: 'user.demographic.gender',
  RACE: 'user.demographic.race_ethnicity', ORI: 'user.sexual_orientation', REL: 'user.religious_belief', POL: 'user.political_opinion',
  UN: 'user.union_membership', HLT: 'user.health_and_medical', MRN: 'user.health_and_medical.record_number', INS: 'user.health_and_medical.insurance_id',
  BIO: 'user.biometric', GENE: 'user.genetic', IMG: 'user.image', CHD: 'user.childrens', WK: 'user.workplace', BEH: 'user.behavior', MSG: 'user.content.message',
};

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const ratio = (a: number, b: number) => (b === 0 ? 1 : r3(a / b));

// ---------- 1. classification ----------
interface Row { table: string; column: string; type: string; label: string | null; samples?: string[] }
const rows: Row[] = readFileSync(join(HERE, 'columns.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => {
  const [table, column, type, label, samples] = l.split('|');
  if (label !== '-' && !ALIAS[label]) throw new Error(`unknown label ${label} for ${table}.${column}`);
  return { table, column, type, label: label === '-' ? null : ALIAS[label], samples: samples ? samples.split(';') : undefined };
});

function score(withValues: boolean) {
  let direct = 0, directHit = 0, directConfident = 0, personal = 0, personalHit = 0, predicted = 0, predictedRight = 0, falsePersonal = 0, negatives = 0;
  const misses: string[] = [];
  for (const r of rows) {
    const c = classifyPersonal({ name: r.column, type: r.type, table: r.table, ...(withValues && r.samples ? { samples: r.samples } : {}) });
    if (r.label === null) { negatives++; if (c.category !== null) { falsePersonal++; misses.push(`${r.table}.${r.column}: expected none, got ${c.category} (${c.confidence})`); } continue; }
    personal++;
    const hit = c.category === r.label;
    if (hit) personalHit++;
    if (c.category) { predicted++; if (hit) predictedRight++; }
    if (getCategory(r.label).kind === 'direct') {
      direct++;
      if (hit) { directHit++; if (!needsConfirming(c)) directConfident++; }
      else misses.push(`${r.table}.${r.column}: expected ${r.label}, got ${c.category ?? 'none'} (${c.confidence})`);
    } else if (!hit) misses.push(`${r.table}.${r.column}: expected ${r.label}, got ${c.category ?? 'none'} (${c.confidence})`);
  }
  return {
    columns: rows.length, personalColumns: personal, directIdentifierColumns: direct,
    directIdentifierRecall: ratio(directHit, direct), directIdentifierRecallConfident: ratio(directConfident, direct),
    allPersonalRecall: ratio(personalHit, personal), proposalPrecision: ratio(predictedRight, predicted),
    notPersonalColumns: negatives, notPersonalFlagged: falsePersonal,
    misses: misses.sort(),
  };
}

// ---------- 2 and 3. scenarios ----------
interface Label { category: string; cls: FindingClass }
interface Case { id: string; notice: string; schema: string; labels: Record<string, Label | null> }
const classes = ['disclosed', 'vague', 'conflicting', 'not_disclosed', 'contradicted'] as const;

function factsFor(schema: string): ColumnFact[] {
  const facts: ColumnFact[] = [];
  for (const t of parseDdl(schema)) {
    for (const col of t.columns) {
      const c = classifyPersonal({ name: col.name, type: col.type, table: t.name });
      if (c.category) facts.push({ table: t.name, column: col.name, type: col.type, category: c.category, confidence: c.confidence, confirmed: false });
    }
  }
  return facts;
}

/** Score the collection check on labelled cases. A null label means "not personal". */
function scoreCollection(cases: Case[]) {
  const confusion: Record<string, Record<string, number>> = {};
  for (const a of classes) { confusion[a] = {}; for (const b of classes) confusion[a][b] = 0; }
  let predND = 0, predNDRight = 0, wantND = 0, wantNDFound = 0, predC = 0, predCRight = 0, wantC = 0, wantCFound = 0;
  let provisionalSkipped = 0, total = 0, right = 0, direct = 0, directHit = 0;
  const misses: string[] = [];
  for (const k of cases) {
    const facts = factsFor(k.schema);
    const findings = checkCollection(facts, draftPolicy(k.notice));
    for (const [key, want] of Object.entries(k.labels)) {
      const f = findings.find((x) => `${x.table}.${x.column}` === key);
      if (want === null) continue; // scored below, with every other reported finding
      total++;
      if (getCategory(want.category).kind === 'direct') { direct++; if (f?.category === want.category) directHit++; }
      if (want.cls === 'not_disclosed') wantND++;
      if (want.cls === 'contradicted') wantC++;
      const got = f && !f.provisional ? f.cls : null;
      if (f && f.provisional) provisionalSkipped++;
      if (got === want.cls) right++;
      else misses.push(`${k.id}/${key}: expected ${want.cls} (${want.category}), got ${got ?? (f ? `provisional ${f.cls}` : 'no category')} (${f?.category ?? '-'})`);
      if (got) confusion[want.cls][got]++;
      if (want.cls === 'not_disclosed' && got === 'not_disclosed') wantNDFound++;
      if (want.cls === 'contradicted' && got === 'contradicted') wantCFound++;
    }
    // Every "not disclosed" or "contradicted" the tool reports, on labelled columns and on columns the fixture says are not personal or does not list.
    for (const f of findings) {
      if (f.provisional || (f.cls !== 'not_disclosed' && f.cls !== 'contradicted')) continue;
      const key = `${f.table}.${f.column}`;
      const want = k.labels[key];
      if (f.cls === 'not_disclosed') { predND++; if (want?.cls === 'not_disclosed') predNDRight++; }
      else { predC++; if (want?.cls === 'contradicted') predCRight++; }
      if (want?.cls !== f.cls) misses.push(`${k.id}/${key}: reported ${f.cls}, fixture says ${want ? want.cls : want === null ? 'not personal' : 'unlabelled'}`);
    }
  }
  return {
    cases: cases.length, labelledColumns: total, correctClass: ratio(right, total),
    notDisclosedPrecision: ratio(predNDRight, predND), notDisclosedRecall: ratio(wantNDFound, wantND),
    notDisclosedReported: predND, notDisclosedCorrect: predNDRight,
    contradictedPrecision: ratio(predCRight, predC), contradictedRecall: ratio(wantCFound, wantC),
    contradictedReported: predC, contradictedCorrect: predCRight,
    directIdentifierColumns: direct, directIdentifierRecall: ratio(directHit, direct),
    provisionalSkipped, confusion, misses: [...new Set(misses)].sort(),
  };
}

const scenarioDir = join(HERE, 'scenarios');
const scenarios: Case[] = (existsSync(scenarioDir) ? readdirSync(scenarioDir).sort() : []).map((id) => ({
  id,
  notice: readFileSync(join(scenarioDir, id, 'notice.txt'), 'utf8'),
  schema: readFileSync(join(scenarioDir, id, 'schema.sql'), 'utf8'),
  labels: JSON.parse(readFileSync(join(scenarioDir, id, 'labels.json'), 'utf8')),
}));

// Held out from the original build: five notices written the way companies write them, by an adversarial reviewer.
const advDir = join(HERE, 'adversarial');
const advLabels: Record<string, Record<string, Label | null>> = JSON.parse(readFileSync(join(advDir, 'labels.json'), 'utf8'));
const adversarial: Case[] = Object.keys(advLabels).filter((k) => !k.startsWith('_')).sort().map((id) => ({
  id: `n${id}`,
  notice: readFileSync(join(advDir, `n${id}.txt`), 'utf8'),
  schema: readFileSync(join(advDir, `s${id}.sql`), 'utf8'),
  labels: advLabels[id],
}));

const targets = { directIdentifierRecall: 0.9, notDisclosedPrecision: 0.9, contradictedPrecision: 0.9 };
const out = {
  classification: { namesOnly: score(false), withValues: score(true) },
  collection: scoreCollection(scenarios),
  adversarial: { note: 'Held out from the original build. Labels written after the review\'s first run, before the fixes.', ...scoreCollection(adversarial) },
  targets,
};
writeFileSync(join(HERE, 'accuracy.json'), JSON.stringify(out, null, 2) + '\n');
const c = out.classification;
console.log(`direct-identifier recall: names only ${c.namesOnly.directIdentifierRecall}, with values ${c.withValues.directIdentifierRecall} (target 0.9)`);
console.log(`personal-column recall: ${c.namesOnly.allPersonalRecall}; flagged by mistake: ${c.namesOnly.notPersonalFlagged} of ${c.namesOnly.notPersonalColumns}`);
const failures: string[] = [];
for (const [name, b] of [['scenarios', out.collection], ['adversarial', out.adversarial]] as const) {
  console.log(`${name}: not-disclosed precision ${b.notDisclosedPrecision} (${b.notDisclosedCorrect}/${b.notDisclosedReported}), recall ${b.notDisclosedRecall}; contradicted precision ${b.contradictedPrecision} (${b.contradictedCorrect}/${b.contradictedReported}), recall ${b.contradictedRecall}; direct-identifier recall ${b.directIdentifierRecall}; class accuracy ${b.correctClass}`);
  if (b.notDisclosedPrecision < targets.notDisclosedPrecision) failures.push(`${name} not-disclosed precision ${b.notDisclosedPrecision}`);
  if (b.contradictedPrecision < targets.contradictedPrecision) failures.push(`${name} contradicted precision ${b.contradictedPrecision}`);
  if (b.directIdentifierRecall < targets.directIdentifierRecall) failures.push(`${name} direct-identifier recall ${b.directIdentifierRecall}`);
}
if (c.namesOnly.directIdentifierRecall < targets.directIdentifierRecall) failures.push(`columns direct-identifier recall ${c.namesOnly.directIdentifierRecall}`);
if (failures.length) { console.error(`below target: ${failures.join('; ')}`); process.exit(1); }
