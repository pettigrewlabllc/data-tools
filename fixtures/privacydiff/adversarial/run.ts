import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classifyPersonal, parseDdl, draftPolicy, checkCollection, evaluateRules, type ColumnFact } from '../../../packages/core/src/index.ts';
const dir = fileURLToPath(new URL('./', import.meta.url));
for (const n of process.argv.slice(2)) {
  const policy = draftPolicy(readFileSync(dir + `n${n}.txt`, 'utf8'));
  console.log(`\n================ SCENARIO ${n} ================\n-- policy lines`);
  for (const l of policy.categories) console.log(`  ${l.status.padEnd(13)} ${l.category.padEnd(52)} [${l.sentence}] ${(l.quote ?? '').slice(0, 110)}`);
  console.log('  purposes:', policy.purposes.map((p) => p.purpose).join(','));
  const facts: ColumnFact[] = []; const none: string[] = [];
  for (const t of parseDdl(readFileSync(dir + `s${n}.sql`, 'utf8'))) for (const col of t.columns) {
    const c = classifyPersonal({ name: col.name, type: col.type, table: t.name });
    if (c.category) facts.push({ table: t.name, column: col.name, type: col.type, category: c.category, confidence: c.confidence, confirmed: false });
    else none.push(`${t.name}.${col.name}`);
  }
  console.log('-- findings');
  for (const f of checkCollection(facts, policy)) {
    const fact = facts.find((x) => x.table === f.table && x.column === f.column)!;
    console.log(`  ${(f.provisional ? '(prov) ' : '') + f.cls.padEnd(14)} ${(f.table + '.' + f.column).padEnd(36)} ${f.category.replace('user.', '').padEnd(46)} ${fact.confidence} why=${f.why}${f.line ? ' line=' + f.line.category.replace('user.', '') + '[' + f.line.sentence + ']' : ''}`);
  }
  console.log('-- no category:', none.join(', '));
  console.log('-- rules:', evaluateRules(facts.filter((f) => f.confidence >= 0.75).map((f) => f.category)).map((h) => h.rule.id + '<=' + h.matched.map((m) => m.replace('user.', '')).join('/')).join(' | '));
}
