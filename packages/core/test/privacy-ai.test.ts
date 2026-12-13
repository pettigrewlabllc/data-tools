import { describe, it, expect } from 'vitest';
import { noticeRequest, noticePayload, proposeLines, suggestionLine, draftWithModel, draftPolicy, namesCategory, DEFAULTS, type ModelConfig } from '../src';

const cfg: ModelConfig = { kind: 'anthropic', ...DEFAULTS.anthropic, apiKey: 'k' };
const NOTICE = 'We collect your email address. We do not collect precise geolocation.';
const reasons = (r: ReturnType<typeof proposeLines>) => r.rejected.map((x) => [x.category, x.reason]);

describe('privacy model proposer', () => {
  it('the only data in the request is the notice text', () => {
    expect(noticePayload(NOTICE)).toEqual({ notice: NOTICE });
    const req = noticeRequest(cfg, NOTICE);
    const body = req.body as { messages: { content: string }[]; system: string };
    expect(JSON.parse(body.messages[0].content)).toEqual({ notice: NOTICE });
    expect(body.system).toMatch(/Use ONLY these category ids/);
  });

  it('starts from the rules draft: a category the rules already have is never touched by the model', () => {
    const r = proposeLines({ lines: [
      { category: 'user.contact.email', status: 'not_collected', quote: 'your email address' },
      { category: 'user.location.precise', status: 'collects', quote: 'precise geolocation' },
    ] }, NOTICE);
    expect(r.policy.categories.map((c) => [c.category, c.status, c.source])).toEqual(draftPolicy(NOTICE).categories.map((c) => [c.category, c.status, c.source]));
    expect(reasons(r)).toEqual([['user.contact.email', 'rules_already_cover'], ['user.location.precise', 'rules_already_cover']]);
  });

  it('fills a gap the rules left, marked as a model line', () => {
    const n = 'We collect your email address. We also keep your coordinates while a workout is running.';
    const r = proposeLines({ lines: [{ category: 'user.location.precise', status: 'collects', quote: 'your coordinates' }] }, n);
    const line = r.policy.categories.find((c) => c.category === 'user.location.precise')!;
    expect([line.status, line.source, line.sentence]).toEqual(['disclosed', 'model', 's2']);
    expect(r.added).toHaveLength(1);
  });

  it('drops unknown categories, unknown statuses and quotes that are not in the notice', () => {
    const r = proposeLines({ lines: [
      { category: 'user.made_up', status: 'collects', quote: 'email' },
      { category: 'user.biometric', status: 'collects', quote: 'we scan your face' },
      { category: 'user.image', status: 'sometimes', quote: 'your email address' },
    ] }, NOTICE);
    expect(reasons(r)).toEqual([['user.made_up', 'unknown_category'], ['user.biometric', 'quote_not_in_notice'], ['user.image', 'unknown_status']]);
  });

  it('drops a line whose quote never names the category', () => {
    const r = proposeLines({ lines: [{ category: 'user.contact.phone_number', status: 'collects', quote: 'We collect your email address.' }] }, NOTICE);
    expect(reasons(r)).toEqual([['user.contact.phone_number', 'quote_lacks_category_words']]);
    expect(r.added).toEqual([]);
  });

  it('a parent category named only by umbrella words is kept as vague', () => {
    const n = 'We also receive technical information from partners.';
    const r = proposeLines({ lines: [{ category: 'user.device', status: 'collects', quote: 'technical information' }] }, n);
    expect(r.added.map((l) => [l.category, l.status, l.source])).toEqual([['user.device', 'vague', 'model']]);
  });

  it('hedged wording turns a model line vague', () => {
    const n = 'We may collect your coordinates.';
    const r = proposeLines({ lines: [{ category: 'user.location.precise', status: 'collects', quote: 'your coordinates' }] }, n);
    expect(r.added.map((l) => l.status)).toEqual(['vague']);
  });

  it('Target\'s purpose sentence gives no "not collected" line and no suggestion', () => {
    const t = 'We do not collect or process sensitive personal information (as defined by California law) for the purpose of inferring characteristics about individuals.';
    const cats = ['user.health_and_medical', 'user.biometric', 'user.genetic', 'user.religious_belief', 'user.political_opinion', 'user.union_membership', 'user.sexual_orientation'];
    const r = proposeLines({ lines: cats.map((category) => ({ category, status: 'not_collected', quote: t })) }, t);
    expect(r.policy.categories.filter((l) => l.status === 'not_collected')).toEqual([]);
    expect(r.suggestions).toEqual([]);
    expect(r.rejected).toHaveLength(7);
  });

  it('a model "not collected" line the drafter\'s negation also reads becomes a suggestion, never a policy line', () => {
    const n = 'We collect your email address. We do not collect your coordinates.';
    const r = proposeLines({ lines: [{ category: 'user.location.precise', status: 'not_collected', quote: 'We do not collect your coordinates.' }] }, n);
    expect(r.policy.categories.some((l) => l.category === 'user.location.precise')).toBe(false);
    expect(r.suggestions).toEqual([{ category: 'user.location.precise', sentence: 's2', quote: 'We do not collect your coordinates.' }]);
    expect(suggestionLine(r.suggestions[0])).toMatchObject({ status: 'not_collected', source: 'model-suggestion', sentence: 's2' });
  });

  it('a model "not collected" line the drafter does not read as a negation is dropped', () => {
    const n = 'We collect your email address. We never sell your coordinates.';
    const r = proposeLines({ lines: [{ category: 'user.location.precise', status: 'not_collected', quote: 'We never sell your coordinates.' }] }, n);
    expect(r.suggestions).toEqual([]);
    expect(reasons(r)).toEqual([['user.location.precise', 'negation_not_confirmed_by_rules']]);
  });

  it('a negation counts only the category\'s own words, never a narrower or broader one\'s', () => {
    expect(namesCategory('user.location', 'we do not collect gps', { forNegation: true })).toBeNull();
    expect(namesCategory('user.financial.bank_account', 'we do not store your payment card number', { forNegation: true })).toBeNull();
    expect(namesCategory('user.location.precise', 'we do not collect your gps position', { forNegation: true })).toBe('specific');
    expect(namesCategory('user.location', 'we collect gps')).toBe('specific');
  });

  it('calls the model through the shared provider and checks the answer', async () => {
    const seen: string[] = [];
    const n = 'We collect your email address. We also keep your coordinates.';
    const f = async (_u: string, init: RequestInit) => {
      seen.push(String(init.body));
      return new Response(JSON.stringify({ content: [{ type: 'text', text: '{"lines":[{"category":"user.location.precise","status":"collects","quote":"your coordinates"}]}' }] }), { status: 200 });
    };
    const r = await draftWithModel(cfg, n, f);
    expect(r.added[0].category).toBe('user.location.precise');
    expect(r.policy.categories.find((c) => c.category === 'user.contact.email')?.source).toBe('notice');
    expect(seen[0]).toContain(JSON.stringify(JSON.stringify({ notice: n })).slice(1, -1));
    expect(seen[0]).not.toContain('"k"'); // the key goes in a header, not the body
  });
});
