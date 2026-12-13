/**
 * Prints the tool's raw answer for every field of a cold trial, under all three target kinds, next to the
 * expected source. This is the run record kept in docs/reviews/field-map-cold-trials/trial-N-run.txt.
 *
 *   npx tsx fixtures/trial-run.ts --trial3 > ../../docs/reviews/field-map-cold-trials/trial-3-run.txt
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadText } from '../src/engine/json';
import { profileRecords } from '../src/engine/profile';
import { recommend, G, T } from '../src/engine/recommend';
import { targetFor } from './accuracy';
import type { Task } from './tasks';
import { TRIAL3_TASKS } from './tasks-trial3';

const sets: Record<string, Task[]> = { '--trial3': TRIAL3_TASKS };
const flag = process.argv.find((a) => a in sets) ?? '--trial3';
const kinds = ['schema', 'example', 'columns'] as const;

console.log(`Field Map ${flag.slice(2)} raw run. Thresholds T=${T} G=${G}. "want" is the expected source written before the run.\n`);
for (const task of sets[flag]) {
  const text = readFileSync(join(import.meta.dirname, 'samples', task.sample), 'utf8');
  const file = loadText(task.sample, text, task.recordRoot);
  const profile = profileRecords(file.records, file.bigIntPaths);
  console.log(`===== ${task.id}: ${file.records.length} records`);
  for (const kind of kinds) {
    if (task.kinds && !task.kinds.includes(kind)) continue;
    console.log(`--- ${kind}`);
    const rec = await recommend(targetFor(task, kind), profile, file.records);
    for (const r of rec.fields) {
      const label = task.labels[r.field.id];
      const want = label === undefined ? '(unlabelled)' : label === null ? 'none' : [label].flat().join(' or ');
      const head = `${r.field.id.padEnd(24)} ${r.status.padEnd(9)}`;
      if (r.status === 'confident') console.log(`${head} ${r.chosen!.sourceId} (${r.chosen!.score})  want: ${want}`);
      else if (r.status === 'question') {
        const opts = r.question!.options.map((o) => `${o.candidate.sourceId}(${o.candidate.score})`).join(', ');
        console.log(`${head} [${r.question!.kind}] opts: ${opts} | suggested: ${r.suggested?.sourceId ?? '-'}  want: ${want}`);
      } else console.log(`${head} closest: ${r.candidates.slice(0, 3).map((c) => `${c.sourceId}(${c.score})`).join(', ')}  want: ${want}`);
      if (r.note) console.log(`   note: ${r.note}`);
    }
  }
  console.log('');
}
