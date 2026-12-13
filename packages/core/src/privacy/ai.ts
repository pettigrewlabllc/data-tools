import { buildRequest, callModel, type Fetcher, type ModelConfig } from '../ai/providers';
import { CATEGORIES, isCategory } from './taxonomy';
import { draftPolicy, finishPolicy, isHedged, negatedClauses, splitSentences, type Policy, type PolicyLine, type Sentence, type Status } from './policy';
import { namesCategory } from './lexicon';

/**
 * The model as a proposer. It never writes the policy: the deterministic drafter does, and a model line is only
 * considered for a category the drafter left out. Every check below is code, not prompt:
 *  1. gap-filling only: a category the rules' draft already has an (unscoped) line for is never touched;
 *  2. additions only: a model line can become "disclosed" or "vague"; a "not collected" line never enters the policy
 *     on its own. It becomes a suggestion the person can accept, and only when the drafter's own negation test also
 *     fires on a clause of that sentence that names the category; otherwise it is dropped;
 *  3. grounded quotes: the category must exist, the quote must be in the notice word for word, and the quote must
 *     contain the category's own words (lexicon.ts).
 */

/** The only text a model sees besides this fixed instruction. Revised once (2026-12-13), not tuned on held-out text. */
export const NOTICE_PROMPT = `You read a privacy notice and list which personal information categories it says the company collects.
Use ONLY these category ids: ${CATEGORIES.filter((c) => c.id !== 'user').map((c) => c.id).join(', ')}.
Give one line per category. Use the most specific id the notice supports.
For each line give a status:
"collects" if the notice plainly says it collects the category,
"may" if it says so only in a hedged or general way ("may collect", "such as", "identifiers"),
"not_collected" only if the notice plainly says it does not collect that category. Not selling, not sharing or not using data for one purpose is not "not_collected".
Each line needs a "quote": the shortest run of words from the notice that names the category, copied exactly, character for character. Do not paraphrase, shorten with "...", or join words from two places.
Never add a category the notice does not name. Reply with JSON only, in this shape:
{"lines":[{"category":"user.contact.email","status":"collects","quote":"your email address"}]}`;

export const noticePayload = (notice: string) => ({ notice });

/** The exact request the panel shows before anything is sent. */
export const noticeRequest = (cfg: ModelConfig, notice: string) => buildRequest(cfg, noticePayload(notice), NOTICE_PROMPT);

export type RejectReason =
  | 'unknown_category' | 'unknown_status' | 'quote_not_in_notice' | 'quote_lacks_category_words'
  | 'rules_already_cover' | 'negation_not_confirmed_by_rules';
export const REJECT_REASONS: RejectReason[] = ['unknown_category', 'unknown_status', 'quote_not_in_notice', 'quote_lacks_category_words', 'rules_already_cover', 'negation_not_confirmed_by_rules'];

export interface Rejection { category: string; status: string; quote: string; reason: RejectReason }
/** A "not collected" line the model proposed and the drafter's negation test agrees with. Not in the policy until accepted. */
export interface Suggestion { category: string; sentence: string; quote: string }
export interface ProposerResult {
  /** The rules' draft plus the model lines that passed. */
  policy: Policy;
  added: PolicyLine[];
  suggestions: Suggestion[];
  rejected: Rejection[];
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

const STATUS: Record<string, 'disclosed' | 'vague' | 'not_collected'> = {
  collects: 'disclosed', disclosed: 'disclosed', collects_if: 'disclosed',
  may: 'vague', vague: 'vague', collects_maybe: 'vague',
  not_collected: 'not_collected', not_collected_part: 'not_collected',
};

/** The notice sentences a quote sits in, or null when the quote is not in the notice word for word. */
function locate(quote: string, notice: string, sentences: Sentence[]): Sentence[] | null {
  const q = squash(quote);
  if (q.length < 2 || !squash(notice).includes(q)) return null;
  const inOne = sentences.find((s) => squash(s.text).includes(q));
  if (inOne) return [inOne];
  // A quote that runs across a sentence break: the sentences it covers, or the one it starts in.
  const covered = sentences.filter((s) => q.includes(squash(s.text)));
  if (covered.length) return covered;
  const head = q.slice(0, 30);
  const start = sentences.find((s) => squash(s.text).includes(head));
  return start ? [start] : null;
}

/** Check a model's answer against the notice and the rules' draft (drafted here unless passed in). */
export function proposeLines(raw: unknown, notice: string, rules: Policy = draftPolicy(notice)): ProposerResult {
  const sentences = rules.sentences.length ? rules.sentences : splitSentences(notice);
  const ruled = new Set(rules.categories.filter((l) => !l.scope).map((l) => l.category));
  const added: PolicyLine[] = [];
  const suggestions: Suggestion[] = [];
  const rejected: Rejection[] = [];
  const arr = (raw as { lines?: unknown })?.lines;
  for (const l of Array.isArray(arr) ? arr : []) {
    const o = (l ?? {}) as Record<string, unknown>;
    const category = String(o.category ?? ''), rawStatus = String(o.status ?? ''), quote = String(o.quote ?? '');
    const reject = (reason: RejectReason) => rejected.push({ category, status: rawStatus, quote, reason });
    if (!isCategory(category) || category === 'user') { reject('unknown_category'); continue; }
    const status = STATUS[rawStatus];
    if (!status) { reject('unknown_status'); continue; }
    const where = locate(quote, notice, sentences);
    if (!where) { reject('quote_not_in_notice'); continue; }
    if (ruled.has(category)) { reject('rules_already_cover'); continue; }
    if (added.some((x) => x.category === category) || suggestions.some((x) => x.category === category)) continue;
    const shown = where.length === 1 ? where[0].text : quote.trim();
    if (status === 'not_collected') {
      if (!namesCategory(category, quote, { forNegation: true })) { reject('quote_lacks_category_words'); continue; }
      const confirmed = where.some((s) => negatedClauses(s).some((c) => namesCategory(category, c, { forNegation: true })));
      if (!confirmed) { reject('negation_not_confirmed_by_rules'); continue; }
      suggestions.push({ category, sentence: where[0].id, quote: shown });
      continue;
    }
    const named = namesCategory(category, quote);
    if (!named) { reject('quote_lacks_category_words'); continue; }
    const vague = status === 'vague' || named === 'umbrella' || where.some((s) => isHedged(s.text));
    added.push({ category, status: (vague ? 'vague' : 'disclosed') as Status, sentence: where[0].id, quote: shown, source: 'model' });
  }
  const policy = finishPolicy({ ...rules, categories: [...rules.categories, ...added] });
  return { policy, added, suggestions, rejected };
}

/** A suggestion the person accepted, as a policy line. It still needs the usual confirm. */
export const suggestionLine = (s: Suggestion): PolicyLine => ({ category: s.category, status: 'not_collected', sentence: s.sentence, quote: s.quote, source: 'model-suggestion' });

export async function draftWithModel(cfg: ModelConfig, notice: string, f?: Fetcher): Promise<ProposerResult> {
  const raw = await callModel(cfg, noticePayload(notice), f, NOTICE_PROMPT);
  return proposeLines(raw, notice);
}
