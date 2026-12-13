import { parse, stringify } from 'yaml';
import { BY_ID, CATEGORIES, getCategory, isCategory } from './taxonomy';

export const POLICY_VERSION = '0.1.0';

export interface Sentence {
  id: string; paragraph: number; text: string;
  /** How the unit was written. Headings never produce lines; table rows end in a YES or NO cell. */
  kind?: 'heading' | 'row' | 'bullet';
}
/** `conflicting`: the notice has a sentence that says it collects the category and another that says it does not. */
export type Status = 'disclosed' | 'vague' | 'not_collected' | 'conflicting';
/** `model`: a line a model proposed that passed the checks in ai.ts. `model-suggestion`: a "not collected" line a model
 * proposed that the person accepted by hand. `ai` is the older name for `model`, kept so old policy files still open. */
export type LineSource = 'notice' | 'model' | 'model-suggestion' | 'ai' | 'fides' | 'dpv' | 'ticked';
export interface PolicyLine {
  category: string; status: Status; sentence?: string; quote?: string; source?: LineSource;
  /** For a conflicting line: the sentence that says the opposite of `quote`. */
  against?: { sentence: string; quote: string };
  /**
   * A not_collected line about only part of the category ("email addresses from people you invite", "your full card
   * number"). It applies to a column only when a word of the column or table name starts with one of these stems.
   */
  scope?: string[];
}
export interface PolicyPurpose { purpose: string; sentence?: string }
export interface Policy {
  tool: 'privacydiff';
  version: string;
  categories: PolicyLine[];
  purposes: PolicyPurpose[];
  /** Categories the policy discloses that are sensitive under CPRA or GDPR Art. 9 (derived). */
  sensitive: string[];
  sentences: Sentence[];
  /**
   * Sentence ids that use a collection verb but gave no line, so a person confirming the draft knows what it skipped.
   * Set by draftPolicy.
   */
  unparsed?: string[];
}

export const emptyPolicy = (): Policy => ({ tool: 'privacydiff', version: POLICY_VERSION, categories: [], purposes: [], sensitive: [], sentences: [] });

// ---------- sentences ----------

const ABBR = /\b(e\.g|i\.e|etc|vs|inc|ltd|co|u\.s|u\.k|no|approx|esp|incl)\./gi;

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  let paragraph = 0;
  for (const block of blocks) {
    if (!block.trim()) continue;
    paragraph++;
    const units: { text: string; kind?: Sentence['kind'] }[] = [];
    let buf: string[] = [];
    const flush = () => { if (buf.length) units.push({ text: buf.join(' ') }); buf = []; };
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (line.includes('|')) { flush(); units.push({ text: line, kind: 'row' }); }
      else if (/^([-*•]|\d+[.)])\s+/.test(line)) {
        flush();
        const text = line.replace(/^([-*•]|\d+[.)])\s+/, '');
        // A numbered line alone in its block ("4. Do Not Track") is a section title, not a list item.
        if (lines.length === 1 && /^\d/.test(line) && isHeading(text)) units.push({ text, kind: 'heading' });
        else units.push({ text, kind: 'bullet' });
      } else buf.push(line);
    }
    flush();
    for (const u of units) {
      if (u.kind === 'row' || u.kind === 'heading') { out.push({ id: `s${out.length + 1}`, paragraph, text: u.text, kind: u.kind }); continue; }
      const guarded = u.text.replace(ABBR, (m) => m.replace(/\./g, '\u0001'));
      const parts = guarded.split(/(?<=[.!?])["')\]]?\s+(?=[A-Z0-9"'(\[])/).map((x) => x.replace(/\u0001/g, '.').trim()).filter(Boolean);
      parts.forEach((t, i) => {
        // A one-line block with no verb is a title; so is a short verbless first sentence that runs into a paragraph ("Location. We do not ...").
        const heading = u.kind !== 'bullet' && isHeading(t) && ((lines.length === 1 && parts.length === 1) || (i === 0 && parts.length > 1 && /\.$/.test(t) && t.split(/\s+/).length <= 4));
        const kind = heading ? 'heading' as const : u.kind;
        out.push({ id: `s${out.length + 1}`, paragraph, text: t, ...(kind ? { kind } : {}) });
      });
    }
  }
  return out;
}

const VERB = /\b(?:we|you|they|it|is|are|was|were|be|been|has|have|had|may|might|will|can|could|should|must|do|does|did|don't|collect\w*|use[sd]?|using|receiv\w*|obtain\w*|gather\w*|process\w*|stor\w+|shar\w+|ask\w*|includ\w+|provid\w+|keep\w*|kept|retain\w*|record\w*|track\w*|sell\w*|need\w*|get|gets|read\w*|send\w*|infer\w*|list\w*|contain\w*|cover\w*|show\w*|appl\w*|mean\w*)\b/i;
/** Short and verbless: "Your State Privacy Rights", "Account information.", "Location." */
export function isHeading(text: string): boolean {
  const words = text.replace(/[^\w\s'-]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 8 && !VERB.test(text);
}

// ---------- the drafter ----------

const L = (s: string) => new RegExp(s, 'i');
export interface Phrase { cat: string; re: RegExp; /** Tracking technology: "we do not use cookies" counts as a statement that it is not collected. */ tracking?: boolean; /** A broader category that goes quiet when this one matched in the same clause. */ suppresses?: string[] }

/** The drafter's phrase table: which words name which category. Exported so the model checks use the same words. */
export const PHRASES: readonly Phrase[] = [
  { cat: 'user.name', re: L(String.raw`(?<!\b(?:file|domain|user|company|product|brand|business|device|display|screen|host) )\b(?:your |full |first |last |legal )?names?\b(?! of (?:the|our|this))`) },
  { cat: 'user.contact.email', re: L(String.raw`\be-?mail(?: address(?:es)?)?\b`) },
  // "phone" alone only in a list ("name, phone and email"), never "from your phone or wearable".
  { cat: 'user.contact.phone_number', re: L(String.raw`\b(?:phone|telephone|mobile|cell)(?: ?numbers?)\b|\btelephone\b|\bfax\b|(?<=(?:, |\band |\bor ))phone\b(?! or (?:wearable|tablet|computer|device|watch))`) },
  { cat: 'user.contact.address.street', re: L(String.raw`\b(?:street|mailing|postal|home|billing|shipping|physical|delivery) address(?:es)?\b`) },
  { cat: 'user.contact.address', re: L(String.raw`(?<!e-?mail |ip |web |street |mailing |postal |home |billing |shipping |physical |delivery )\baddress(?:es)?\b`), suppresses: [] },
  { cat: 'user.contact.address.postal_code', re: L(String.raw`\b(?:zip ?codes?|postal ?codes?|postcodes?)\b`) },
  { cat: 'user.contact.address.city', re: L(String.raw`\bcity\b`) },
  // Bare "state" and "country" are usually about law or transfers ("state privacy rights", "a country other than"). Only an address list counts.
  { cat: 'user.contact.address.state', re: L(String.raw`\b(?:city|town),? (?:and |or )?state\b|\bstate,? (?:and |or )?(?:zip|postal)|\bstate or province\b|\bprovince\b|\bstate of residence\b`) },
  { cat: 'user.contact.address.country', re: L(String.raw`\bcountry of (?:residence|origin)\b|\b(?:your|home) country\b|\b(?:zip|postal) code,? (?:and |or )?country\b|\bstate,? (?:and |or )?country\b`) },
  { cat: 'user.contact', re: L(String.raw`\bcontact (?:information|details|data)\b`) },
  { cat: 'user.location.precise', re: L(String.raw`\b(?:precise|exact|specific|real-?time|fine) (?:geo)?location\b|\bprecise geolocation\b|\bgps\b|\bgeolocation coordinates\b|\blatitude\b`), suppresses: ['user.location'] },
  { cat: 'user.location.imprecise', re: L(String.raw`\b(?:approximate|general|coarse|city-level|imprecise|rough|inferred|regional) (?:geo)?location\b|\blocation (?:at )?(?:the )?(?:city|region|country|zip) level\b`), suppresses: ['user.location'] },
  { cat: 'user.location', re: L(String.raw`\b(?:geo)?location(?: data| information)?\b`) },
  { cat: 'user.device.ip_address', re: L(String.raw`\bip address(?:es)?\b|\binternet protocol address(?:es)?\b`) },
  { cat: 'user.device.device_id', re: L(String.raw`\b(?:device|advertising|mobile|hardware) (?:ids?|identifiers?)\b|\bidfa\b|\baaid\b|\bimei\b|\bmac address(?:es)?\b`) },
  { cat: 'user.device', re: L(String.raw`\bdevice (?:information|data|details|type|model)s?\b|\bbrowser (?:type|information)\b|\b(?:information|data|details) about your device\b|\buser agents?\b|\boperating system\b`) },
  { cat: 'user.device.cookie_id', re: L(String.raw`\bcookies?\b|\bweb beacons?\b|\bpixels?\b|\btracking (?:technologies|identifiers?)\b`), tracking: true },
  { cat: 'user.unique_id', re: L(String.raw`\buser ?ids?\b|\baccount (?:ids?|identifiers?|numbers?)\b|\bunique (?:user |personal )?(?:identifiers?|ids?)\b|\b(?:customer|member|employee|student|user|account) (?:id|number|identifier)s?\b|\busernames?\b|\blogin (?:name|id)s?\b`) },
  { cat: 'user.credentials', re: L(String.raw`\bpasswords?\b|\bsecurity (?:questions?|answers?)\b|\blog-?in credentials\b`) },
  { cat: 'user.government_id.national_identification_number', re: L(String.raw`\bsocial security numbers?\b|\bssn\b|\btax identification numbers?\b|\bnational (?:id|identification)\w*\b`) },
  { cat: 'user.government_id.drivers_license_number', re: L(String.raw`\bdriver'?s? licen[sc]es?(?: numbers?)?\b`) },
  { cat: 'user.government_id.passport_number', re: L(String.raw`\bpassports?(?: numbers?)?\b`) },
  { cat: 'user.government_id', re: L(String.raw`\bgovernment[- ]issued (?:id|identification)\b`) },
  { cat: 'user.financial', re: L(String.raw`\b(?:credit|debit|payment) cards?(?: (?:numbers?|information|details))?\b|\bcard numbers?\b|\bpayment (?:information|details)\b|\bbilling information\b|\bfinancial (?:information|data|details)\b`) },
  { cat: 'user.financial.bank_account', re: L(String.raw`\bbank account(?: numbers?| information)?\b`) },
  { cat: 'user.demographic.date_of_birth', re: L(String.raw`\bdate of birth\b|\bbirth ?dates?\b|\bbirthdays?\b|\bdob\b`) },
  { cat: 'user.demographic.age_range', re: L(String.raw`(?<!years of )(?<!the )(?<!minimum )\bage(?: range| group| bracket)?\b(?! of| under| 13)|\byear of birth\b|\bbirth ?year\b`) },
  { cat: 'user.demographic', re: L(String.raw`\bdemographic (?:information|data|details)\b`) },
  { cat: 'user.demographic.gender', re: L(String.raw`\bgender\b|\bsex\b(?! life)`) },
  { cat: 'user.demographic.race_ethnicity', re: L(String.raw`\brace\b|\bracial\b|\bethnic(?:ity| origin)?\b`) },
  { cat: 'user.sexual_orientation', re: L(String.raw`\bsexual orientation\b|\bsex life\b`) },
  { cat: 'user.religious_belief', re: L(String.raw`\breligio(?:n|us)(?: beliefs?)?\b`) },
  { cat: 'user.political_opinion', re: L(String.raw`\bpolitical (?:opinions?|views?|affiliation|beliefs?)\b`) },
  { cat: 'user.union_membership', re: L(String.raw`\b(?:trade )?union membership\b`) },
  { cat: 'user.health_and_medical.record_number', re: L(String.raw`\bmedical record numbers?\b|\bpatient (?:id|number)s?\b|\brecord numbers?\b`) },
  { cat: 'user.health_and_medical.insurance_id', re: L(String.raw`\b(?:health )?insurance (?:id|number|information|details|policy)s?\b`) },
  { cat: 'user.health_and_medical', re: L(String.raw`\bhealth (?:information|data|conditions?|records?)\b|\bmedical (?:information|data|history|records?|conditions?)\b|\bdiagnos(?:is|es)\b|\bmedications?\b|\bprescriptions?\b|\bsymptoms?\b|\btreatments?\b|\bheart rate\b|\bhealth\b`) },
  { cat: 'user.biometric', re: L(String.raw`\bbiometric\w*\b|\bfingerprints?\b|\bface ?prints?\b|\bfacial recognition\b|\bvoice ?prints?\b|\biris scans?\b`) },
  { cat: 'user.genetic', re: L(String.raw`\bgenetic\b|\bdna\b|\bgenome\b`) },
  { cat: 'user.image', re: L(String.raw`\bphotos?\b|\bphotographs?\b|\bselfies?\b|\bprofile (?:pictures?|photos?|images?)\b|\bavatars?\b`) },
  { cat: 'user.childrens', re: L(String.raw`\bchildren\b|\bchild\b|\bminors?\b|\bunder (?:the age of )?1[3-8]\b|\bparent or (?:legal )?guardian\b`) },
  { cat: 'user.workplace', re: L(String.raw`\bemployer\b|\bjob (?:titles?|history)\b|\boccupation\b|\bprofession(?:al)?\b|\bemployment(?:[- ]related)?(?: (?:information|history))?\b`) },
  { cat: 'user.behavior', re: L(String.raw`\bbrowsing history\b|\bsearch (?:history|queries)\b|\bclickstream\b|\bpurchase history\b|\border history\b|\busage (?:data|information)\b|\bhow you (?:use|interact)\b|\bpages? (?:you )?(?:view|visit)\w*\b`) },
  { cat: 'user.content.message', re: L(String.raw`\bcontents? of (?:your )?(?:messages|communications|emails)\b|\bmessages? you (?:send|write|post)\b`) },
  { cat: 'user.vehicle_id', re: L(String.raw`\blicen[sc]e plates?\b|\bvehicle identification numbers?\b`) },
  { cat: 'user.contact.url', re: L(String.raw`\bsocial media (?:profiles?|handles?|accounts?)\b|\bprofile url\b`) },
];

/** Words that make a whole sentence stand for several categories at once: vague on purpose. */
export const UMBRELLAS: readonly { re: RegExp; cats: string[] }[] = [
  { re: L(String.raw`\bonline identifiers?\b`), cats: ['user.device', 'user.unique_id'] },
  { re: L(String.raw`(?<!device |advertising |mobile |hardware |unique |online |tracking )\b(?:personal )?identifiers\b|\bidentifying information\b|\binformation that identifies you\b`), cats: ['user.name', 'user.contact', 'user.unique_id', 'user.device'] },
  // Having an account means an account ID and a login, even when the notice does not name them.
  { re: L(String.raw`\baccount information\b|\blogin details\b|\blog-?in credentials\b|\b(?:create|creating|open|opening|register for) (?:an |your )?account\b|\bwhen you sign up\b`), cats: ['user.unique_id', 'user.credentials'] },
  { re: L(String.raw`\blog data\b|\bserver logs\b`), cats: ['user.unique_id', 'user.device', 'user.behavior'] },
];
/**
 * "We collect personal information" with nothing more specific: a statement that covers everything and says nothing.
 * It is kept as a root line for the record, but the check never lets it cover a column.
 */
const GENERIC = L(String.raw`\b(?:collect|gather|obtain|receive|process|use)\b[^.:]{0,40}\b(?:personal (?:information|data)|information (?:about|that identifies) you)\b`);

const NEGATE_USE = L(String.raw`\b(?:do|does|will|did|would|shall)(?: not|n't)(?: currently)? (?:use|employ|deploy|set)\b|\bno (?:cookies|tracking)\b`);
const NEGATION = L(String.raw`\b(?:do|does|will|did|would|shall)(?: not|n't)(?: knowingly| intentionally| ever| currently)? (?:collect|gather|obtain|store|track|record|ask for|request|receive)\b|\bnever (?:knowingly )?(?:collect|gather|obtain|store|track|record|ask for|request|receive)\b|\b(?:dont|don't) (?:collect|gather|obtain|store|track|record|ask for)\b|\bno (?:\w+ ){0,3}(?:is|are) (?:collected|gathered|stored|recorded)\b|\bnot (?:be )?(?:collected|gathered|stored|kept|retained|saved)\b|\b(?:is|are|will be) never (?:collected|stored|kept|retained|saved|recorded)\b|\bnever (?:stored|kept|retained|saved)\b`);
/** "unless you turn on route recording, in which case we collect GPS": the positive branch wins. */
const UNLESS = L(String.raw`\bunless\b|\bexcept (?:when|if|where|that|as)\b|\bin which case\b|\bother than when\b|\bonly (?:if|when)\b`);
/** "We do not collect X beyond what is described above": the stated exceptions are the only ones, so this negation is not a conflict. */
const ONLY_AS_DESCRIBED = L(String.raw`\b(?:beyond|other than|except) (?:as |what (?:is |we )?|the information )?(?:described|set out|listed|stated)\b`);
/** "Not directed to children" says who the service is for, not what it collects. */
const NOT_DIRECTED = L(String.raw`\bnot (?:directed|targeted|intended|aimed) (?:to|at|for)\b`);
/** "Do Not Track" is the name of a browser signal, never a statement about collection. */
const DNT = /\bdo[- ]not[- ]track\b/gi;
/** A table row: the last cell says whether the category is collected. */
/** A sentence about collecting something. One of these that gives no line is worth a second look. */
const COLLECT_VERB = L(String.raw`\b(?:collect|gather|obtain|receiv|record|stor|log|ask(?:s)? (?:for|you)|process|track|captur|read|retain|keep|access)\w*`);
const ROW_NO = /\|\s*(?:no|n|false|not collected)\s*\.?\s*$/i;

/**
 * A negated object with a qualifier is about part of a category only: "your full payment card number", "advertising
 * cookies", "email addresses from people you invite". Returns the stems a column name must carry for the negation to
 * reach it, or undefined when the object is not qualified.
 */
function negationScope(cat: string, clause: string, at: number, matched: string): string[] | undefined {
  const before = clause.slice(Math.max(0, at - 30), at).toLowerCase();
  const after = clause.slice(at + matched.length, at + matched.length + 60).toLowerCase();
  // A card number is the full number: a last-four or card-type column is something else.
  if (cat === 'user.financial' && /number/i.test(matched)) return ['num', 'pan', 'ccn', 'cc_n', 'full'];
  const pre = /\b(full|complete|advertising|marketing|ad|third[- ]party|social media|partner)\s+(?:\w+\s+)?$/.exec(before);
  if (pre) {
    const q = pre[1];
    if (/advertising|marketing|^ad$/.test(q)) return ['ad', 'advert', 'marketing', 'mkt'];
    if (/third|partner/.test(q)) return ['third', 'partner', 'vendor', 'external'];
    if (/social/.test(q)) return ['social', 'facebook', 'twitter', 'linkedin', 'instagram'];
    return ['full'];
  }
  const suf = /^\s*(?:from|of|belonging to|about|for) (?:the )?(?:people|persons|others|other people|friends|contacts|individuals|anyone|users|third parties)\b(?: (?:you|who|that) (\w+))?/.exec(after);
  if (suf) return suf[1] ? [suf[1].replace(/e?s?$/, '').slice(0, 5)] : ['other', 'third', 'friend', 'contact'];
  return undefined;
}
const HEDGE = L(String.raw`\b(?:may|might|could|from time to time|occasionally|sometimes|possibly|potentially)\b(?:\s+\w+){0,3}?\s+(?:collect|receive|obtain|gather|use|process|store|learn|infer|log|record|capture|track|ask)`);

export const PURPOSES: { id: string; re: RegExp }[] = [
  { id: 'provide_service', re: L(String.raw`\b(?:provide|operate|deliver|maintain|run) (?:and \w+ )?(?:our |the )?(?:services?|app|site|website|platform)\b|\bto provide\b|\bfulfil+ (?:your )?orders?\b`) },
  { id: 'analytics', re: L(String.raw`\banalytics\b|\banaly[sz]e (?:how|usage)\b|\bunderstand how (?:you|people)\b`) },
  { id: 'advertising', re: L(String.raw`\badvertis\w+\b|\bmarketing\b|\bpromotional\b|\bpersonali[sz]ed ads\b`) },
  { id: 'security_fraud', re: L(String.raw`\bfraud\b|\bsecurity\b|\babuse\b|\bprevent\b.*\bmisuse\b`) },
  { id: 'legal', re: L(String.raw`\blegal obligations?\b|\bcomply with\b|\blaw enforcement\b|\bapplicable law\b`) },
  { id: 'research', re: L(String.raw`\bresearch\b|\bimprove (?:our )?(?:services?|products?|app)\b`) },
  { id: 'communications', re: L(String.raw`\bcommunicate with you\b|\bsend you (?:emails?|messages|notifications|updates)\b|\bcustomer support\b|\brespond to\b`) },
  { id: 'personalisation', re: L(String.raw`\bpersonali[sz]\w+\b|\btailor\b`) },
];

/** How the drafter cuts a sentence into clauses: a table row stays whole; prose splits at "but", "however", ";" and the like. */
const clausesOf = (body: string, kind?: Sentence['kind']) => (kind === 'row' ? [body] : body.split(/\b(?:but|however|although|while|whereas)\b|;/i));

/**
 * The clauses of a sentence the drafter reads as "we do not collect": the same test draftPolicy uses, so a model's
 * not_collected line can be checked against it without a second copy of the pattern.
 */
export function negatedClauses(s: Pick<Sentence, 'text' | 'kind'>): string[] {
  const body = s.text.replace(DNT, 'DNT');
  const rowNo = s.kind === 'row' && ROW_NO.test(body);
  const conditional = NEGATION.test(body) && UNLESS.test(body);
  return clausesOf(body, s.kind).filter((c) => rowNo || (!conditional && NEGATION.test(c)));
}

/** The drafter's hedge test ("may collect", "from time to time we receive"). */
export const isHedged = (text: string) => HEDGE.test(text);

const clip = (s: string) => (s.length > 320 ? s.slice(0, 317) + '...' : s);
const RANK: Record<string, number> = { disclosed: 2, vague: 1 };

/** Turn a notice into a draft policy. Deterministic: the same text always gives the same draft. */
export function draftPolicy(text: string): Policy {
  const sentences = splitSentences(text);
  const purposes = new Map<string, PolicyPurpose>();
  // Every category keeps its clearest positive sentence and its first negative one; a category with both is conflicting.
  const pos = new Map<string, PolicyLine & { umbrella?: boolean }>();
  const neg = new Map<string, PolicyLine & { authoritative?: boolean }>();
  const scoped = new Map<string, PolicyLine>();
  const putPos = (category: string, status: 'disclosed' | 'vague', s: Sentence, umbrella = false) => {
    const cur = pos.get(category);
    if (cur && (RANK[cur.status] > RANK[status] || (RANK[cur.status] === RANK[status] && (!cur.umbrella || umbrella)))) return;
    pos.set(category, { category, status, sentence: s.id, quote: clip(s.text), source: 'notice', umbrella });
  };
  const putNeg = (category: string, s: Sentence, scope?: string[]) => {
    const line: PolicyLine = { category, status: 'not_collected', sentence: s.id, quote: clip(s.text), source: 'notice', ...(scope ? { scope } : {}) };
    if (scope) { const k = `${category}|${scope.join(',')}`; if (!scoped.has(k)) scoped.set(k, line); }
    else if (!neg.has(category)) neg.set(category, { ...line, authoritative: ONLY_AS_DESCRIBED.test(s.text) });
  };
  const unparsed: string[] = [];
  for (const s of sentences) {
    if (s.kind === 'heading') continue;
    let produced = false;
    const body = s.text.replace(DNT, 'DNT');
    for (const p of PURPOSES) if (p.re.test(body) && !purposes.has(p.id)) purposes.set(p.id, { purpose: p.id, sentence: s.id });
    const rowNo = s.kind === 'row' && ROW_NO.test(body);
    const conditional = NEGATION.test(body) && UNLESS.test(body);
    const clauses = clausesOf(body, s.kind);
    for (const clause of clauses) {
      const negated = rowNo || (!conditional && NEGATION.test(clause));
      const negateUse = !negated && !conditional && NEGATE_USE.test(clause);
      const notDirected = !negated && NOT_DIRECTED.test(clause);
      const hedged = !negated && HEDGE.test(clause);
      const hits = PHRASES.map((p) => ({ p, m: p.re.exec(clause) })).filter((h): h is { p: Phrase; m: RegExpExecArray } => h.m !== null);
      const drop = new Set(hits.flatMap((h) => h.p.suppresses ?? []));
      let any = false;
      for (const { p: h, m } of hits) {
        if (drop.has(h.cat)) continue;
        if (notDirected && h.cat === 'user.childrens') continue;
        any = true;
        if (negated || (negateUse && h.tracking)) putNeg(h.cat, s, rowNo ? undefined : negationScope(h.cat, clause, m.index, m[0]));
        else putPos(h.cat, negateUse ? 'disclosed' : hedged ? 'vague' : 'disclosed', s);
      }
      if (any) produced = true;
      if (negated) continue;
      for (const u of UMBRELLAS) if (u.re.test(clause)) { any = produced = true; for (const c of u.cats) putPos(c, 'vague', s, true); }
      if (!any && GENERIC.test(clause)) { produced = true; putPos('user', 'vague', s, true); }
    }
    if (!produced && COLLECT_VERB.test(body)) unparsed.push(s.id);
  }
  const lines: PolicyLine[] = [];
  for (const category of new Set([...pos.keys(), ...neg.keys()])) {
    const p = pos.get(category), n = neg.get(category);
    if (p && n && !p.umbrella && !n.authoritative) lines.push({ category, status: 'conflicting', sentence: p.sentence, quote: p.quote, source: 'notice', against: { sentence: n.sentence!, quote: n.quote! } });
    else if (n) { const { authoritative: _a, ...line } = n; lines.push(line); }
    else { const { umbrella: _u, ...line } = p!; lines.push(line); }
  }
  return finishPolicy({ ...emptyPolicy(), categories: [...lines, ...scoped.values()], purposes: [...purposes.values()], sentences, ...(unparsed.length ? { unparsed } : {}) });
}

/** Fill the derived fields and put the lines in a stable order. */
export function finishPolicy(p: Policy): Policy {
  const categories = [...p.categories].sort((a, b) => a.category.localeCompare(b.category) || (a.scope ? 1 : 0) - (b.scope ? 1 : 0) || (a.scope ?? []).join().localeCompare((b.scope ?? []).join()));
  const sensitive = [...new Set(categories
    .filter((l) => l.status !== 'not_collected' && !l.scope && BY_ID.has(l.category) && (getCategory(l.category).cpraSensitive || getCategory(l.category).gdpr9))
    .map((l) => l.category))];
  return { ...p, categories, sensitive };
}

// ---------- yaml ----------

export function policyToYaml(p: Policy): string {
  const f = finishPolicy(p);
  return stringify({
    tool: f.tool, version: f.version, taxonomy: 'fideslang-compatible',
    categories: f.categories.map((l) => ({
      category: l.category, status: l.status, ...(l.sentence ? { sentence: l.sentence } : {}), ...(l.quote ? { quote: l.quote } : {}), ...(l.source ? { source: l.source } : {}),
      ...(l.against ? { against_sentence: l.against.sentence, against_quote: l.against.quote } : {}), ...(l.scope ? { scope: l.scope } : {}),
    })),
    purposes: f.purposes.map((u) => ({ purpose: u.purpose, ...(u.sentence ? { sentence: u.sentence } : {}) })),
    sensitive: f.sensitive,
    sentences: f.sentences.map((s) => ({ id: s.id, paragraph: s.paragraph, text: s.text, ...(s.kind ? { kind: s.kind } : {}) })),
    ...(f.unparsed?.length ? { unparsed: f.unparsed } : {}),
  }, { lineWidth: 0 });
}

export function policyFromYaml(text: string): Policy {
  const d = parse(text) as Record<string, unknown> | null;
  if (!d || d.tool !== 'privacydiff') throw new Error('not a policy.yml written by this tool');
  const major = String(d.version ?? '').split('.')[0];
  if (major !== POLICY_VERSION.split('.')[0]) throw new Error(`policy.yml is pinned to version ${String(d.version)}, this is ${POLICY_VERSION}`);
  const cats = (Array.isArray(d.categories) ? d.categories : []) as Record<string, unknown>[];
  const categories: PolicyLine[] = cats.map((c) => {
    const category = String(c.category), status = String(c.status) as Status;
    if (!isCategory(category)) throw new Error(`unknown category ${category}`);
    if (!['disclosed', 'vague', 'not_collected', 'conflicting'].includes(status)) throw new Error(`unknown status ${status} for ${category}`);
    return {
      category, status, ...(c.sentence ? { sentence: String(c.sentence) } : {}), ...(c.quote ? { quote: String(c.quote) } : {}), ...(c.source ? { source: String(c.source) as LineSource } : {}),
      ...(c.against_quote ? { against: { sentence: String(c.against_sentence ?? ''), quote: String(c.against_quote) } } : {}),
      ...(Array.isArray(c.scope) ? { scope: c.scope.map(String) } : {}),
    };
  });
  const purposes = ((Array.isArray(d.purposes) ? d.purposes : []) as Record<string, unknown>[]).map((u) => ({ purpose: String(u.purpose), ...(u.sentence ? { sentence: String(u.sentence) } : {}) }));
  const KINDS = ['heading', 'row', 'bullet'];
  const sentences = ((Array.isArray(d.sentences) ? d.sentences : []) as Record<string, unknown>[]).map((s) => ({
    id: String(s.id), paragraph: Number(s.paragraph ?? 1), text: String(s.text), ...(KINDS.includes(String(s.kind)) ? { kind: s.kind as Sentence['kind'] } : {}),
  }));
  const unparsed = Array.isArray(d.unparsed) ? d.unparsed.map(String) : undefined;
  return finishPolicy({ tool: 'privacydiff', version: String(d.version), categories, purposes, sensitive: [], sentences, ...(unparsed ? { unparsed } : {}) });
}

// ---------- imports ----------

export interface ImportResult { policy: Policy; /** Ids or names in the file that this taxonomy does not have. */ unrecognised: string[] }

function walk(x: unknown, visit: (key: string, value: unknown) => void) {
  if (Array.isArray(x)) { for (const v of x) walk(v, visit); return; }
  if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { visit(k, v); walk(v, visit); }
}

/** Fides system or dataset YAML: every data_categories list, and data_use as purposes. */
export function importFides(text: string): ImportResult {
  const doc = parse(text);
  const found = new Set<string>(), unrecognised = new Set<string>(), uses = new Set<string>();
  walk(doc, (k, v) => {
    if (k === 'data_categories' && Array.isArray(v)) for (const id of v) (isCategory(String(id)) ? found : unrecognised).add(String(id));
    if (k === 'data_use' && typeof v === 'string') uses.add(v);
  });
  return {
    policy: finishPolicy({ ...emptyPolicy(), categories: [...found].map((category) => ({ category, status: 'disclosed' as const, source: 'fides' as const })), purposes: [...uses].map((purpose) => ({ purpose })) }),
    unrecognised: [...unrecognised].sort(),
  };
}

/** DPV personal data class names (local part) → this taxonomy. */
export const DPV_MAP: Record<string, string> = {
  emailaddress: 'user.contact.email', email: 'user.contact.email', telephonenumber: 'user.contact.phone_number', phonenumber: 'user.contact.phone_number',
  name: 'user.name', fullname: 'user.name', firstname: 'user.name', lastname: 'user.name', givenname: 'user.name', familyname: 'user.name',
  homeaddress: 'user.contact.address.street', address: 'user.contact.address', postaladdress: 'user.contact.address.street', postalcode: 'user.contact.address.postal_code', zipcode: 'user.contact.address.postal_code',
  location: 'user.location', preciselocation: 'user.location.precise', geolocation: 'user.location', approximatelocation: 'user.location.imprecise', coarselocation: 'user.location.imprecise',
  ipaddress: 'user.device.ip_address', deviceidentifier: 'user.device.device_id', cookie: 'user.device.cookie_id', onlineidentifier: 'user.device',
  useraccountidentifier: 'user.unique_id', uniqueidentifier: 'user.unique_id', useridentifier: 'user.unique_id', accountidentifier: 'user.unique_id',
  socialsecuritynumber: 'user.government_id.national_identification_number', nationalidentificationnumber: 'user.government_id.national_identification_number',
  passportnumber: 'user.government_id.passport_number', driverlicensenumber: 'user.government_id.drivers_license_number', driverslicensenumber: 'user.government_id.drivers_license_number',
  creditcardnumber: 'user.financial', paymentcard: 'user.financial', bankaccount: 'user.financial.bank_account', bankaccountnumber: 'user.financial.bank_account',
  dateofbirth: 'user.demographic.date_of_birth', birthdate: 'user.demographic.date_of_birth', age: 'user.demographic.age_range', gender: 'user.demographic.gender', sex: 'user.demographic.gender',
  racialorethnicorigin: 'user.demographic.race_ethnicity', ethnicorigin: 'user.demographic.race_ethnicity', racialorigin: 'user.demographic.race_ethnicity',
  sexualorientation: 'user.sexual_orientation', religiousbelief: 'user.religious_belief', religion: 'user.religious_belief', politicalopinion: 'user.political_opinion',
  tradeunionmembership: 'user.union_membership', healthrecord: 'user.health_and_medical', healthdata: 'user.health_and_medical', medicalhistory: 'user.health_and_medical', health: 'user.health_and_medical',
  biometric: 'user.biometric', biometricdata: 'user.biometric', genetic: 'user.genetic', geneticdata: 'user.genetic', photograph: 'user.image', photo: 'user.image',
  occupation: 'user.workplace', employer: 'user.workplace', browsinghistory: 'user.behavior', purchasehistory: 'user.behavior', childrendata: 'user.childrens', childdata: 'user.childrens',
};

/** A minimal DPV JSON-LD reader: any @id or string like dpv-pd:EmailAddress or https://w3id.org/dpv/pd#EmailAddress. */
export function importDpv(text: string): ImportResult {
  const doc = JSON.parse(text);
  const found = new Set<string>(), unrecognised = new Set<string>(), purposes = new Set<string>();
  const re = /(?:dpv(?:-pd)?:|https?:\/\/w3id\.org\/dpv(?:\/pd)?#)([A-Za-z0-9]+)/;
  const see = (s: string) => {
    const m = re.exec(s);
    if (!m) return;
    const local = m[1].toLowerCase();
    if (/purpose$/.test(local) || /^(service|analytics|marketing|advertising|research|security)/.test(local)) { purposes.add(local); return; }
    if (DPV_MAP[local]) found.add(DPV_MAP[local]);
    else if (!/^(personaldata|processing|collect|controller|processor|legalbasis|consent)/.test(local) && !/(handling|processing|process)$/.test(local)) unrecognised.add(m[1]);
  };
  walk(doc, (k, v) => { if (typeof v === 'string' && (k === '@id' || k === '@type' || /^dpv/.test(k) || k.includes(':'))) see(v); });
  walk(doc, (_k, v) => { if (typeof v === 'string') see(v); });
  return {
    policy: finishPolicy({ ...emptyPolicy(), categories: [...found].map((category) => ({ category, status: 'disclosed' as const, source: 'dpv' as const })), purposes: [...purposes].map((purpose) => ({ purpose })) }),
    unrecognised: [...unrecognised].sort(),
  };
}

/** Ticked categories: disclosed, no sentence behind them. */
export function policyFromTicked(ids: string[]): Policy {
  return finishPolicy({ ...emptyPolicy(), categories: ids.filter(isCategory).map((category) => ({ category, status: 'disclosed' as const, source: 'ticked' as const })) });
}

/** The tick list, grouped under the first CPRA category each belongs to. */
export function tickGroups(): { group: string; categories: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const c of CATEGORIES) {
    if (c.id === 'user') continue;
    const g = c.cpra[0] ?? 'Other';
    groups.set(g, [...(groups.get(g) ?? []), c.id]);
  }
  return [...groups.entries()].map(([group, categories]) => ({ group, categories }));
}
