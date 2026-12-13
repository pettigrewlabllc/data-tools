/**
 * Shared shapes for the held-out comparison. Every method writes one JSON line per held-out sentence to
 * runs/<method>.jsonl in the Prediction shape below; score.ts reads only those files and the labels.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const RUNS = join(HERE, 'runs');

export type Polarity = 'collects' | 'collects_maybe' | 'collects_if' | 'not_collected' | 'not_collected_part';
export const POLARITIES: Polarity[] = ['collects', 'collects_maybe', 'collects_if', 'not_collected', 'not_collected_part'];

export interface GoldClaim { category: string; polarity: Polarity; note?: string }
export interface Row {
  id: string; company: string; text: string; about_collection: boolean; claims: GoldClaim[];
  difficulty: 'easy' | 'hard'; ambiguous?: boolean; why?: string;
}

export interface PredClaim {
  category: string; polarity: Polarity;
  /** Method's probability that this claim (category + collapsed polarity) is right. Absent for the rules. */
  p?: number;
  /** Rules only: the drafter called this category conflicting inside the sentence. Scored apart. */
  conflicting?: boolean;
  /** Below the method's default operating point: kept so the precision-vs-coverage table can scan it. */
  below_threshold?: boolean;
}
export interface Prediction {
  id: string;
  about_collection: boolean;
  p_about?: number;
  claims: PredClaim[];
  latency_ms: number;
  /** Which branch produced the line (combined method only). */
  source?: string;
  error?: string;
}

export const loadRows = (): Row[] => readFileSync(join(HERE, 'sentences.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

export const loadCategories = (): { id: string; label: string }[] => readFileSync(join(HERE, 'categories.tsv'), 'utf8')
  .split('\n').filter(Boolean).map((l) => { const [id, label] = l.split('\t'); return { id, label }; });

export function writeRun(method: string, preds: Prediction[]) {
  mkdirSync(RUNS, { recursive: true });
  writeFileSync(join(RUNS, `${method}.jsonl`), preds.map((p) => JSON.stringify(p)).join('\n') + '\n');
}

export function readRun(method: string): Prediction[] {
  return readFileSync(join(RUNS, `${method}.jsonl`), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

/** Collapse to the three polarity groups used for polarity accuracy. */
export const group = (p: Polarity): 'collects' | 'negative' => (p.startsWith('not_') ? 'negative' : 'collects');
