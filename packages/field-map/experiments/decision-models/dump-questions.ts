/**
 * Dumps one decision question per labelled field (tuned set, cold trial 1, cold trial 2) with the scorer's own
 * answer, for the decision-model experiment (README.md beside this file). Run: npx tsx experiments/decision-models/dump-questions.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TASKS } from '../../fixtures/tasks';
import { UNSEEN_TASKS } from '../../fixtures/tasks-unseen';
import { TRIAL2_TASKS } from '../../fixtures/tasks-trial2';
import { targetFor } from '../../fixtures/accuracy';
import { loadText } from '../../src/engine/json';
import { profileRecords } from '../../src/engine/profile';
import { recommend } from '../../src/engine/recommend';

const sets = { tuned: TASKS, trial1: UNSEEN_TASKS, trial2: TRIAL2_TASKS };
const out: unknown[] = [];
for (const [set, tasks] of Object.entries(sets)) {
  for (const t of tasks) {
    const file = loadText(t.sample, readFileSync(join(import.meta.dirname, '../../fixtures/samples', t.sample), 'utf8'), t.recordRoot);
    const profile = profileRecords(file.records, file.bigIntPaths);
    const r = await recommend(targetFor(t, 'schema'), profile, file.records);
    for (const [fieldId, label] of Object.entries(t.labels)) {
      const rec = r.fields.find((x) => x.field.id === fieldId)!;
      const f = rec.field;
      const raw = label === null ? null : [label].flat().map((l) => l.replace(/^\?/, ''));
      out.push({
        set, task: t.id, field: fieldId, label: raw, mustAsk: typeof label === 'string' && label.startsWith('?'),
        target: { name: f.path[f.path.length - 1], path: f.id, parent: f.context?.join('.') ?? null, type: f.type ?? f.itemType ?? null, kind: f.kind, format: f.format ?? null, enum: f.enum ?? null, description: f.description ?? null },
        scorer: { status: rec.status, chosen: rec.chosen?.sourceId ?? null, suggested: rec.suggested?.sourceId ?? null, top: rec.candidates[0]?.sourceId ?? null, question: rec.question?.kind ?? null },
        candidates: rec.candidates.slice(0, 5).map((c) => ({ id: c.sourceId, score: c.score, before: c.examples.map((e) => e.before).slice(0, 4), after: c.examples.map((e) => e.after).slice(0, 4) })),
      });
    }
  }
}
writeFileSync(join(import.meta.dirname, 'questions.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.length} questions`);
