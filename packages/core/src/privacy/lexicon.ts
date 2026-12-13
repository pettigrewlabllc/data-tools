/**
 * The words that name each category, in one place. A model's line is only kept when its quote contains words for the
 * category it claims (see ai.ts). Two sources, both checked:
 *  - the drafter's own phrase table and umbrella table (PHRASES, UMBRELLAS in policy.ts), reused, not copied;
 *  - the short word lists below: the category's own name plus a few plain synonyms the drafter does not need
 *    (it reads whole notices, a quote is often a fragment).
 * `umbrella` words name the category only loosely ("technical information" for device details). A line grounded only
 * by them is kept as vague, never as disclosed, and never as "not collected".
 */
import { CATEGORIES } from './taxonomy';
import { PHRASES, UMBRELLAS } from './policy';

interface Words { words: string[]; umbrella?: string[] }

export const LEXICON: Record<string, Words> = {
  user: { words: [], umbrella: ['personal information', 'personal data', 'information about you', 'personal details'] },
  'user.name': { words: ['name', 'full name', 'first name', 'last name', 'surname'] },
  'user.contact': { words: ['contact information', 'contact details', 'contact info', 'contact data'] },
  'user.contact.email': { words: ['email', 'e-mail', 'email address'] },
  'user.contact.phone_number': { words: ['phone', 'phone number', 'telephone', 'mobile number', 'cell number'] },
  'user.contact.address': { words: ['address', 'mailing address'] },
  'user.contact.address.street': { words: ['street address', 'home address', 'mailing address', 'postal address', 'shipping address', 'billing address'] },
  'user.contact.address.city': { words: ['city', 'town'] },
  'user.contact.address.state': { words: ['state or province', 'province'] },
  'user.contact.address.postal_code': { words: ['zip', 'zip code', 'postal code', 'postcode'] },
  'user.contact.address.country': { words: ['country'] },
  'user.contact.url': { words: ['url', 'website', 'web address', 'social media profile', 'profile link'] },
  'user.location': { words: ['location', 'geolocation', 'where you are'] },
  'user.location.precise': { words: ['precise location', 'exact location', 'gps', 'geolocation', 'latitude', 'longitude', 'coordinates'] },
  'user.location.imprecise': { words: ['approximate location', 'general location', 'coarse location', 'city-level location', 'region'] },
  'user.device': { words: ['device', 'browser', 'operating system', 'user agent'], umbrella: ['technical information', 'technical data'] },
  'user.device.ip_address': { words: ['ip address', 'internet protocol address'] },
  'user.device.device_id': { words: ['device id', 'device identifier', 'advertising id', 'advertising identifier', 'idfa', 'aaid', 'imei', 'mac address'] },
  'user.device.cookie_id': { words: ['cookie', 'pixel', 'web beacon', 'tracking technology', 'tracking technologies', 'sdk'] },
  'user.unique_id': { words: ['user id', 'account id', 'account number', 'username', 'customer number', 'member id', 'unique identifier'], umbrella: ['account details'] },
  'user.vehicle_id': { words: ['vehicle', 'license plate', 'vin'] },
  'user.credentials': { words: ['password', 'credentials', 'login', 'log-in', 'sign-in details'] },
  'user.government_id': { words: ['government id', 'government-issued', 'identity document', 'id card'] },
  'user.government_id.national_identification_number': { words: ['social security', 'ssn', 'national id', 'national identification', 'tax id', 'tax identification'] },
  'user.government_id.drivers_license_number': { words: ["driver's license", 'drivers license', 'driving licence', "driver's licence"] },
  'user.government_id.passport_number': { words: ['passport'] },
  'user.financial': { words: ['payment card', 'credit card', 'debit card', 'card number', 'payment information', 'payment details', 'billing information', 'financial information'] },
  'user.financial.bank_account': { words: ['bank account', 'bank details', 'routing number', 'iban'] },
  'user.demographic': { words: ['demographic', 'demographics'], umbrella: ['protected classification', 'protected classifications', 'characteristics'] },
  'user.demographic.date_of_birth': { words: ['date of birth', 'birth', 'birthday', 'birthdate', 'dob', 'age'] },
  'user.demographic.age_range': { words: ['age', 'age range', 'age group', 'year of birth', 'birth year'] },
  'user.demographic.gender': { words: ['gender', 'sex'] },
  'user.demographic.race_ethnicity': { words: ['race', 'racial', 'ethnic', 'ethnicity', 'ethnic origin'] },
  'user.sexual_orientation': { words: ['sexual orientation', 'sex life', 'sexuality'] },
  'user.religious_belief': { words: ['religion', 'religious', 'religious belief', 'faith'] },
  'user.political_opinion': { words: ['political', 'political opinion', 'political views'] },
  'user.union_membership': { words: ['union membership', 'trade union', 'labor union', 'labour union'] },
  'user.health_and_medical': { words: ['health', 'medical', 'diagnosis', 'diagnoses', 'health condition', 'medical condition', 'fitness', 'heart rate', 'weight', 'symptom', 'medication', 'prescription', 'treatment'] },
  'user.health_and_medical.record_number': { words: ['medical record', 'patient id', 'patient number', 'record number'] },
  'user.health_and_medical.insurance_id': { words: ['insurance', 'health plan'] },
  'user.biometric': { words: ['biometric', 'fingerprint', 'faceprint', 'face scan', 'facial', 'voiceprint', 'iris'] },
  'user.genetic': { words: ['genetic', 'dna', 'genome'] },
  'user.image': { words: ['photo', 'photograph', 'picture', 'image', 'selfie', 'avatar'] },
  'user.childrens': { words: ['child', 'children', "children's", 'minor', 'minors', 'kid', 'kids'] },
  'user.workplace': { words: ['employer', 'employment', 'job', 'job title', 'occupation', 'professional', 'workplace'] },
  'user.behavior': { words: ['browsing', 'browsing history', 'search history', 'purchase history', 'order history', 'usage', 'clickstream', 'pages you visit'], umbrella: ['activity', 'online activity', 'interactions', 'network activity'] },
  'user.content': { words: ['content', 'posts', 'uploads', 'comments', 'reviews', 'files', 'messages'] },
  'user.content.message': { words: ['message', 'messages', 'communications', 'chat', 'chats'] },
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
const wordsRe = (ws: string[]) => (ws.length ? new RegExp(String.raw`(?<![\w-])(?:${ws.map(esc).join('|')})(?:e?s)?(?![\w])`, 'i') : null);
const RE = new Map(Object.entries(LEXICON).map(([id, w]) => [id, { words: wordsRe(w.words), umbrella: wordsRe(w.umbrella ?? []) }]));

/** Broader ids, nearest first: user.contact.address.city -> user.contact.address, user.contact, user. */
const ancestors = (id: string) => { const parts = id.split('.'); return parts.slice(1).map((_, i) => parts.slice(0, parts.length - 1 - i).join('.')); };
const descendants = (id: string) => CATEGORIES.map((c) => c.id).filter((c) => c.startsWith(id + '.'));

/** Does this text use the category's own words (its phrase-table entry or its word list)? */
function ownWords(id: string, text: string): boolean {
  if (PHRASES.some((p) => p.cat === id && p.re.test(text))) return true;
  return !!RE.get(id)?.words?.test(text);
}
function ownUmbrella(id: string, text: string): boolean {
  if (UMBRELLAS.some((u) => u.cats.includes(id) && u.re.test(text))) return true;
  return !!RE.get(id)?.umbrella?.test(text);
}

/**
 * How a piece of text names a category:
 *  - `specific`: its own words, or a narrower category's words ("email address" names contact details);
 *  - `umbrella`: only loose words for it ("technical information", "identifiers");
 *  - null: nothing in the text names it.
 * With `forNegation`, the narrower categories' words do not count (not collecting GPS says nothing about all location),
 * but a broader category's own words do (not collecting location covers precise location). Umbrella words never count
 * for a negation, and neither does the root "personal information".
 */
export function namesCategory(id: string, text: string, opts: { forNegation?: boolean } = {}): 'specific' | 'umbrella' | null {
  if (opts.forNegation) {
    return [id, ...ancestors(id).filter((a) => a !== 'user')].some((c) => ownWords(c, text)) ? 'specific' : null;
  }
  if ([id, ...descendants(id)].some((c) => ownWords(c, text))) return 'specific';
  if (ownUmbrella(id, text)) return 'umbrella';
  return null;
}
