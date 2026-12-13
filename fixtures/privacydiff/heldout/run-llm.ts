/**
 * Method 3, a general local LLM as a baseline: Ollama's OpenAI-compatible endpoint, JSON output, temperature 0,
 * one sentence per call with no notice context. Categories or polarities outside the lists are dropped (counted in
 * `error` when that happens). No probabilities: the model is not asked for a confidence.
 * --round2 adds three rules written AFTER reading round-1 held-out errors (list items collapsed to the parent id;
 * negations about selling/sharing/purpose read as not_collected). Its numbers are therefore not a clean held-out result.
 * Prompt revised once on the adversarial dev notices (it expanded "address" into every address child and misread
 * YES/NO table rows); frozen before the held-out run.
 * Run: npx tsx fixtures/privacydiff/heldout/run-llm.ts [--dev] [--model NAME] [--name RUN_NAME]
 *   --dev reads the adversarial notices n1-n5 instead and prints, writing nothing.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitSentences } from '@data-tools/core';
import { HERE, loadRows, loadCategories, writeRun, POLARITIES, type Prediction, type PredClaim, type Polarity } from './lib';

const args = process.argv.slice(2);
const DEV = args.includes('--dev');
const MODEL = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'qwen3:30b-a3b-instruct-2507-q4_K_M';
const NAME = args.includes('--name') ? args[args.indexOf('--name') + 1] : 'qwen3-30b';
const URL_ = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';

const CATS = loadCategories();
const IDS = new Set(CATS.map((c) => c.id));

const ROUND2 = args.includes('--round2');
export const SYSTEM = `You read one sentence from a company's privacy notice and say what it states about the company collecting personal information.
Use ONLY these category ids (id: meaning). Prefer the most specific id the sentence supports; use a parent id when the sentence is only that general.
${CATS.map((c) => `${c.id}: ${c.label}`).join('\n')}

For each category the sentence states something about, give one polarity:
- collects: the company says it collects, receives or is given it.
- collects_if: it is collected only when a condition is met (the person chooses to provide it, turns on a feature, connects an account, uses a certain service).
- collects_maybe: hedged or vague ("may collect", "such as", a broad heading like "identifiers" that only might include it).
- not_collected: the company says it does not collect it at all.
- not_collected_part: the company says it does not collect or keep a narrower part of it (for example "we do not store your full card number"), or deletes it right after use.
${ROUND2 ? `Name only categories the sentence itself mentions, and do not expand a general word into its children: "address" is user.contact.address only (not street, city, state...), "payment card" is user.financial only, "heart rate" is user.health_and_medical.
When the sentence lists examples ("Identifiers (e.g., name, email address, phone number, device ID)"), give one claim per named example at that example's own id; do not collapse the list into its heading's parent id.
not_collected and not_collected_part are only for statements that the company does not collect, receive, store or keep the data. "We do not sell / share / rent / publish / use it for advertising / show it to other users" is NOT a not_collected claim: if such a sentence presupposes the company has the data, the claim is collects; otherwise give no claim. A negation about "sensitive personal information" in general, or limited to one purpose, names no category: give no claim.` : `Name only categories the sentence itself mentions, and do not expand a general word into its children: "address" is user.contact.address only (not street, city, state...), "payment card" is user.financial only, "heart rate" is user.health_and_medical.`}
A table row whose last column is YES or NO: YES means collects, NO means not_collected for the categories the row names.
A category can appear twice only if the sentence states two different polarities for it.
Set about_collection to true when the sentence says anything about what personal information is or is not collected; false for sentences about rights, sharing or selling, retention, legal bases, contact details of the company, and the like, even if they name a category.
Do not add categories the sentence does not mention. Reply with JSON only:
{"about_collection": true, "claims": [{"category": "user.contact.email", "polarity": "collects"}]}`;

async function read(text: string): Promise<Omit<Prediction, 'id'>> {
  const t0 = performance.now();
  const res = await fetch(`${URL_}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, temperature: 0, seed: 1, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Sentence: ${text}` }] }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const body = (await res.json()) as { choices: { message: { content: string } }[] };
  const latency_ms = Math.round(performance.now() - t0);
  const raw = JSON.parse(body.choices[0].message.content) as { about_collection?: unknown; claims?: { category?: string; polarity?: string }[] };
  const claims: PredClaim[] = [];
  const dropped: string[] = [];
  for (const c of Array.isArray(raw.claims) ? raw.claims : []) {
    const category = String(c.category ?? ''), polarity = String(c.polarity ?? '') as Polarity;
    if (!IDS.has(category) || !POLARITIES.includes(polarity)) { dropped.push(`${category}:${polarity}`); continue; }
    if (!claims.some((x) => x.category === category && x.polarity === polarity)) claims.push({ category, polarity });
  }
  return { about_collection: raw.about_collection === true, claims, latency_ms, ...(dropped.length ? { error: `dropped ${dropped.join(', ')}` } : {}) };
}

if (DEV) {
  for (const n of [1, 2, 3, 4, 5]) {
    const notice = readFileSync(join(HERE, '..', 'adversarial', `n${n}.txt`), 'utf8');
    for (const s of splitSentences(notice).filter((x) => x.kind !== 'heading').slice(0, 14)) {
      const r = await read(s.text);
      console.log(`n${n} ${r.latency_ms}ms about=${r.about_collection} | ${s.text.slice(0, 110)}\n    ${r.claims.map((c) => `${c.category}:${c.polarity}`).join('  ')}${r.error ? ` [${r.error}]` : ''}`);
    }
  }
} else {
  await read('We collect your email address.');
  const preds: Prediction[] = [];
  for (const r of loadRows()) {
    try { preds.push({ id: r.id, ...(await read(r.text)) }); }
    catch (e) { preds.push({ id: r.id, about_collection: false, claims: [], latency_ms: 0, error: String(e).slice(0, 200) }); }
    process.stdout.write('.');
  }
  writeRun(NAME, preds);
  console.log(`\n${NAME}: ${preds.length} sentences`);
}
