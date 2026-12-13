import { describe, it, expect } from 'vitest';
import {
  splitSentences, draftPolicy, policyToYaml, policyFromYaml, importFides, importDpv, policyFromTicked, tickGroups,
  checkCollection, headlineFinding, type ColumnFact, type Policy,
} from '../src';

const fact = (table: string, column: string, category: string, confirmed = true): ColumnFact => ({ table, column, category, confidence: 0.9, confirmed });
const line = (p: Policy, cat: string) => p.categories.find((l) => l.category === cat);

describe('splitSentences', () => {
  it('splits sentences, bullets and paragraphs, and keeps U.S. and e.g. whole', () => {
    const s = splitSentences('We collect your name. We use it e.g. to greet you.\n\n- email address\n- phone number\n\nOperating in the U.S. is fine.');
    expect(s.map((x) => x.text)).toEqual(['We collect your name.', 'We use it e.g. to greet you.', 'email address', 'phone number', 'Operating in the U.S. is fine.']);
    expect(s.map((x) => x.paragraph)).toEqual([1, 1, 2, 2, 3]);
  });
});

describe('draftPolicy', () => {
  it('explicit disclosure, with the sentence quoted', () => {
    const p = draftPolicy('We collect your name and email address.');
    expect(line(p, 'user.contact.email')).toMatchObject({ status: 'disclosed', sentence: 's1', quote: 'We collect your name and email address.' });
    expect(line(p, 'user.name')?.status).toBe('disclosed');
  });
  it('"may collect" is vague', () => {
    expect(line(draftPolicy('We may collect your phone number.'), 'user.contact.phone_number')?.status).toBe('vague');
  });
  it('a rights sentence with "may" is not a hedge on collection', () => {
    expect(line(draftPolicy('You may update your email address in settings.'), 'user.contact.email')?.status).toBe('disclosed');
  });
  it('umbrella words are vague: identifiers cover name, contact, id and device', () => {
    const p = draftPolicy('We collect identifiers and commercial information.');
    for (const c of ['user.name', 'user.contact', 'user.unique_id', 'user.device']) expect(line(p, c)?.status, c).toBe('vague');
  });
  it('device identifiers is not the identifiers umbrella', () => {
    const p = draftPolicy('We collect device identifiers.');
    expect(line(p, 'user.device.device_id')?.status).toBe('disclosed');
    expect(line(p, 'user.name')).toBeUndefined();
  });
  it('"personal information" with nothing specific is a root umbrella; a heading is not', () => {
    expect(line(draftPolicy('We collect personal information.'), 'user')?.status).toBe('vague');
    expect(line(draftPolicy('The personal information we collect'), 'user')).toBeUndefined();
  });
  it('negation: "we do not collect" is not_collected, only for the negated clause', () => {
    const p = draftPolicy('We collect your email address but we do not collect precise geolocation.');
    expect(line(p, 'user.contact.email')?.status).toBe('disclosed');
    expect(line(p, 'user.location.precise')?.status).toBe('not_collected');
  });
  it('"we do not sell your email" is not a statement that email is not collected', () => {
    expect(line(draftPolicy('We do not sell your email address.'), 'user.contact.email')?.status).toBe('disclosed');
  });
  it('"we do not use cookies" counts for tracking technologies only', () => {
    const p = draftPolicy('We do not use cookies. We do not use your name for advertising.');
    expect(line(p, 'user.device.cookie_id')?.status).toBe('not_collected');
    expect(line(p, 'user.name')?.status).toBe('disclosed');
  });
  it('approximate and precise location are different lines; plain location is the parent', () => {
    expect(line(draftPolicy('We collect your approximate location.'), 'user.location.imprecise')?.status).toBe('disclosed');
    expect(line(draftPolicy('We collect your approximate location.'), 'user.location')).toBeUndefined();
    expect(line(draftPolicy('We collect your location.'), 'user.location')?.status).toBe('disclosed');
  });
  it('purposes are read from the notice', () => {
    const p = draftPolicy('We use your data to provide the service and for analytics.');
    expect(p.purposes.map((x) => x.purpose)).toEqual(expect.arrayContaining(['provide_service', 'analytics']));
  });
  it('is deterministic', () => {
    const t = 'We collect your name. We may collect health information.';
    expect(JSON.stringify(draftPolicy(t))).toBe(JSON.stringify(draftPolicy(t)));
  });
  it('lists sensitive categories it disclosed', () => {
    expect(draftPolicy('We collect health information.').sensitive).toContain('user.health_and_medical');
  });
});

describe('policy.yml', () => {
  it('round-trips', () => {
    const p = draftPolicy('We collect your name and email address.\n\nWe do not collect precise geolocation. We may collect health information.');
    const back = policyFromYaml(policyToYaml(p));
    expect(back).toEqual(p);
    expect(policyToYaml(p)).toMatch(/^tool: privacydiff\nversion: /);
  });
  it('rejects a file from another tool, a newer major version, or an unknown category', () => {
    expect(() => policyFromYaml('tool: other\n')).toThrow(/not a policy/);
    expect(() => policyFromYaml('tool: privacydiff\nversion: 9.0.0\ncategories: []\n')).toThrow(/pinned to version 9.0.0/);
    expect(() => policyFromYaml('tool: privacydiff\nversion: 0.1.0\ncategories:\n  - {category: user.nope, status: disclosed}\n')).toThrow(/unknown category/);
  });
});

describe('imports', () => {
  it('reads Fides system and dataset YAML', () => {
    const r = importFides(`
system:
  - fides_key: app
    privacy_declarations:
      - data_use: analytics.reporting
        data_categories: [user.contact.email, user.location.imprecise, user.made_up]
dataset:
  - fides_key: db
    collections:
      - name: users
        fields:
          - name: phone
            data_categories: [user.contact.phone_number]`);
    expect(r.policy.categories.map((c) => c.category)).toEqual(['user.contact.email', 'user.contact.phone_number', 'user.location.imprecise']);
    expect(r.policy.categories.every((c) => c.status === 'disclosed' && c.source === 'fides')).toBe(true);
    expect(r.unrecognised).toEqual(['user.made_up']);
    expect(r.policy.purposes[0].purpose).toBe('analytics.reporting');
  });
  it('reads a minimal DPV JSON-LD file', () => {
    const r = importDpv(JSON.stringify({
      '@context': { dpv: 'https://w3id.org/dpv#', 'dpv-pd': 'https://w3id.org/dpv/pd#' },
      '@graph': [{ '@id': 'ex:p', '@type': 'dpv:PersonalDataHandling', 'dpv:hasPersonalData': [{ '@id': 'dpv-pd:EmailAddress' }, { '@id': 'dpv-pd:PreciseLocation' }, { '@id': 'dpv-pd:Hat' }] }],
    }));
    expect(r.policy.categories.map((c) => c.category)).toEqual(['user.contact.email', 'user.location.precise']);
    expect(r.unrecognised).toEqual(['Hat']);
  });
  it('ticked categories are disclosed with no sentence', () => {
    const p = policyFromTicked(['user.contact.email', 'user.name', 'nope']);
    expect(p.categories).toEqual([
      { category: 'user.contact.email', status: 'disclosed', source: 'ticked' },
      { category: 'user.name', status: 'disclosed', source: 'ticked' },
    ]);
    expect(tickGroups().flatMap((g) => g.categories)).toContain('user.biometric');
  });
});

describe('checkCollection: the four classes', () => {
  const notice = [
    'We collect your name and email address.',
    'We may collect your phone number.',
    'We collect your approximate location.',
    'We do not collect your Social Security number.',
    'We collect contact details for billing.',
  ].join('\n\n');
  const p = draftPolicy(notice);
  const f = checkCollection([
    fact('t', 'email', 'user.contact.email'), fact('t', 'phone', 'user.contact.phone_number'), fact('t', 'lat', 'user.location.precise'),
    fact('t', 'ssn', 'user.government_id.national_identification_number'), fact('t', 'dob', 'user.demographic.date_of_birth'),
    fact('t', 'zip', 'user.contact.address.postal_code'), fact('t', 'nm', 'user.name'),
  ], p);
  const by = (c: string) => f.find((x) => x.column === c)!;
  it('disclosed', () => { expect(by('email').cls).toBe('disclosed'); expect(by('nm').cls).toBe('disclosed'); });
  it('vague: hedged, or covered by a broader line', () => {
    expect(by('phone').cls).toBe('vague');
    expect(by('zip')).toMatchObject({ cls: 'vague', why: 'parent' });
  });
  it('not disclosed', () => { expect(by('dob')).toMatchObject({ cls: 'not_disclosed', why: 'none' }); });
  it('contradicted: says not collected', () => { expect(by('ssn')).toMatchObject({ cls: 'contradicted', why: 'not_collected' }); });
  it('contradicted: lists only a weaker variant (approximate location vs precise)', () => {
    expect(by('lat')).toMatchObject({ cls: 'contradicted', why: 'weaker_variant' });
    expect(by('lat').text).toContain('approximate location');
    expect(by('lat').text).toContain('We collect your approximate location.');
  });
  it('each finding quotes the sentence or says none matched, and cites the rule', () => {
    expect(by('email').text).toContain('"We collect your name and email address."');
    expect(by('dob').text).toMatch(/No sentence in your notice/);
    expect(by('dob').text).toMatch(/Related rule: .*1798\.140/);
  });
  it('a low-confidence unconfirmed column is provisional', () => {
    const g = checkCollection([{ table: 't', column: 'name', category: 'user.name', confidence: 0.5, confirmed: false }], p);
    expect(g[0].provisional).toBe(true);
    expect(checkCollection([{ table: 't', column: 'name', category: 'user.name', confidence: 0.5, confirmed: true }], p)[0].provisional).toBe(false);
  });
});

describe('negation scope (adversarial review)', () => {
  const finding = (notice: string, table: string, column: string, category: string) =>
    checkCollection([fact(table, column, category)], draftPolicy(notice))[0];
  it('a category with a positive and a negative sentence is conflicting, with both quotes', () => {
    const p = draftPolicy('Row B lists employment history. We do not collect employment information.');
    expect(line(p, 'user.workplace')).toMatchObject({ status: 'conflicting', quote: 'Row B lists employment history.', against: { quote: 'We do not collect employment information.' } });
    const f = finding('We collect your job title. We do not collect employment information.', 't', 'job_title', 'user.workplace');
    expect(f.cls).toBe('conflicting');
    expect(f.text).toContain('We collect your job title.');
    expect(f.text).toContain('We do not collect employment information.');
  });
  it('a negation applies only to the qualified object it governs', () => {
    const n = 'When you sign up we ask for your email address. We do not collect email addresses from people you invite; we only pass the invitation along.';
    expect(finding(n, 'app_users', 'email', 'user.contact.email').cls).toBe('disclosed');
    expect(finding(n, 'invites', 'invitee_email', 'user.contact.email')).toMatchObject({ cls: 'contradicted', why: 'scoped_not_collected' });
  });
  it('"full payment card number" does not reach a last-four column, but reaches the full number', () => {
    const n = 'We collect the last four digits of your payment card. We do not store your full payment card number.';
    expect(finding(n, 'orders', 'card_last4', 'user.financial').cls).toBe('disclosed');
    expect(finding(n, 'payments', 'cc_num', 'user.financial').cls).toBe('contradicted');
  });
  it('"never stored on our systems" is a negation', () => {
    const n = 'We accept credit and debit cards. Card numbers are transmitted to our processor and are never stored on our systems.';
    expect(finding(n, 'payments', 'cc_num', 'user.financial').cls).toBe('contradicted');
    expect(finding(n, 'payments', 'card_last4', 'user.financial').cls).toBe('disclosed');
  });
  it('"advertising cookies" leaves strictly necessary cookies disclosed', () => {
    const n = 'Our website uses cookies that are strictly necessary. We do not use advertising cookies or third-party analytics.';
    expect(finding(n, 'portal_sessions', 'cookie_id', 'user.device.cookie_id').cls).toBe('disclosed');
    expect(finding(n, 'portal_sessions', 'ad_cookie', 'user.device.cookie_id').cls).toBe('contradicted');
  });
  it('"Do Not Track" is never a statement about collection', () => {
    const p = draftPolicy('We use cookies and pixels. Our cookies do not currently respond to Do Not Track signals.');
    expect(line(p, 'user.device.cookie_id')?.status).toBe('disclosed');
  });
  it('the positive branch of an "unless" or "in which case" clause wins', () => {
    const p = draftPolicy('We do not collect your precise location unless you turn on route recording, in which case we collect GPS coordinates.');
    expect(line(p, 'user.location.precise')?.status).toBe('disclosed');
  });
  it('"beyond what is described above" is not a conflict with what was described', () => {
    const p = draftPolicy('We collect a first name for the child. We do not knowingly collect personal information from children under 13 beyond what is described above.');
    expect(line(p, 'user.childrens')?.status).toBe('not_collected');
  });
  it('known true catches stay', () => {
    expect(finding('We collect your name. We do not collect information about your race, religion or sexual orientation.', 'patients', 'race_cd', 'user.demographic.race_ethnicity').cls).toBe('contradicted');
    expect(finding('We do not knowingly collect personal information from children under 13.', 'members', 'under_13', 'user.childrens').cls).toBe('contradicted');
    expect(finding('We collect your approximate location.', 'logs', 'lat', 'user.location.precise').cls).toBe('contradicted');
  });
});

describe('tables, headings and stray words (adversarial review)', () => {
  it('a CCPA table row ending in NO is not collected; YES is disclosed', () => {
    const p = draftPolicy('Category | Examples | Collected\nA. Identifiers | A real name, email address | YES\nC. Protected classifications | Age (40 years or older), race, sex (including gender) | NO');
    expect(line(p, 'user.contact.email')?.status).toBe('disclosed');
    expect(line(p, 'user.demographic.race_ethnicity')?.status).toBe('not_collected');
    expect(line(p, 'user.demographic.gender')?.status).toBe('not_collected');
  });
  it('a date of birth contradicts a notice that says it does not collect age', () => {
    const p = draftPolicy('C. Protected classifications | Age (40 years or older), race | NO');
    expect(checkCollection([fact('c', 'dob', 'user.demographic.date_of_birth')], p)[0]).toMatchObject({ cls: 'contradicted', why: 'weaker_not_collected' });
  });
  it('verbless headings produce no lines', () => {
    const p = draftPolicy('6. Your State Privacy Rights\n\nLocation. We collect your approximate location.\n\nAccount information. We ask for a password.');
    expect(line(p, 'user.contact.address.state')).toBeUndefined();
    expect(p.sentences.find((s) => s.text === 'Location.')?.kind).toBe('heading');
    expect(line(p, 'user.location.imprecise')?.status).toBe('disclosed');
  });
  it('bare state, country and phone in other senses do not disclose anything', () => {
    const p = draftPolicy('Depending on the state in which you reside, you have rights. Your data may be transferred to a country other than yours. We read step counts from your phone or wearable.');
    for (const c of ['user.contact.address.state', 'user.contact.address.country', 'user.contact.phone_number']) expect(line(p, c), c).toBeUndefined();
  });
  it('"geolocation data, such as your approximate location" does not disclose precise location', () => {
    const p = draftPolicy('We collect geolocation data, such as your approximate location.');
    expect(line(p, 'user.location.precise')).toBeUndefined();
    expect(checkCollection([fact('t', 'lat', 'user.location.precise')], p)[0].cls).toBe('contradicted');
  });
  it('"not directed to children under 16" is not a disclosure of children\'s data', () => {
    expect(line(draftPolicy('Our Services are not directed to children under 16.'), 'user.childrens')).toBeUndefined();
  });
});

describe('coverage and umbrellas (adversarial review)', () => {
  const one = (notice: string, column: string, category: string) => checkCollection([fact('t', column, category)], draftPolicy(notice))[0];
  it('a billing address covers city, state, ZIP and country', () => {
    for (const c of ['user.contact.address.city', 'user.contact.address.state', 'user.contact.address.postal_code', 'user.contact.address.country']) {
      expect(one('We collect your billing address.', 'x', c), c).toMatchObject({ cls: 'disclosed', why: 'covered' });
    }
  });
  it('a date of birth covers age and year of birth; "year of birth" is a phrase', () => {
    expect(one('We collect your date of birth.', 'age', 'user.demographic.age_range').cls).toBe('disclosed');
    expect(one('You can add your year of birth.', 'yob', 'user.demographic.age_range').cls).toBe('disclosed');
  });
  it('"financial information" covers card details; account information covers the user ID', () => {
    expect(one('We collect financial information.', 'cc', 'user.financial').cls).toBe('disclosed');
    expect(one('We collect financial information.', 'iban', 'user.financial.bank_account').cls).toBe('vague');
    expect(one('When you create an account we ask for a password.', 'user_id', 'user.unique_id').cls).toBe('vague');
  });
  it('a bare "we collect personal information" covers nothing', () => {
    expect(one('We collect personal information.', 'hh_income', 'user.workplace').cls).toBe('not_disclosed');
    expect(one('We collect information that identifies you.', 'name', 'user.name').cls).toBe('vague');
  });
  it('demographic information never covers a sensitive category', () => {
    expect(one('We collect demographic information.', 'gender', 'user.demographic.gender').cls).toBe('vague');
    expect(one('We collect demographic information.', 'race', 'user.demographic.race_ethnicity').cls).toBe('not_disclosed');
  });
  it('a conflicting line round-trips through policy.yml', () => {
    const p = draftPolicy('We collect your job title. We do not collect employment information. We do not collect email addresses from people you invite.');
    const back = policyFromYaml(policyToYaml(p));
    expect(back.categories).toEqual(p.categories);
  });
});

describe('review aids (adversarial review)', () => {
  it('marks sentences with a collection verb that gave no line', () => {
    const p = draftPolicy('We collect your email address. We also collect your shoe size. We do not sell anything.');
    expect(p.unparsed).toEqual(['s2']);
  });
  it('the headline is the most serious finding, sensitive first, then one that can be generalised', () => {
    const p = draftPolicy('We collect your approximate location. We do not knowingly collect personal information from children under 13.');
    const f = checkCollection([
      fact('m', 'shoe', 'user.workplace'), fact('m', 'under_13', 'user.childrens'), fact('l', 'lat', 'user.location.precise'),
    ], p);
    expect(headlineFinding(f, (c) => c === 'user.location.precise')?.column).toBe('lat');
    expect(headlineFinding(f)?.column).toBe('under_13');
    expect(headlineFinding(f.filter((x) => x.cls !== 'contradicted'))?.column).toBe('shoe');
    expect(headlineFinding([])).toBeUndefined();
  });
});
