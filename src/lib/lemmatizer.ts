/**
 * Lightweight English lemmatizer + standard Porter stemmer for:
 * 1. Dictionary lookup of inflected forms (e.g. bolstered -> bolster, scrutinizing -> scrutinize)
 * 2. Derivational cognate guard in Part 4 distractor semantic validation (e.g. mitigate / mitigation)
 */

const IRREGULAR_LEMMAS: Record<string, string> = {
  // Irregular verbs (high-frequency + academic/editorial)
  was: 'be',
  were: 'be',
  been: 'be',
  being: 'be',
  am: 'be',
  is: 'be',
  are: 'be',
  had: 'have',
  has: 'have',
  having: 'have',
  did: 'do',
  does: 'do',
  done: 'do',
  doing: 'do',
  went: 'go',
  gone: 'go',
  became: 'become',
  began: 'begin',
  begun: 'begin',
  beginning: 'begin',
  bound: 'bind',
  bore: 'bear',
  borne: 'bear',
  broke: 'break',
  broken: 'break',
  brought: 'bring',
  built: 'build',
  bought: 'buy',
  caught: 'catch',
  chose: 'choose',
  chosen: 'choose',
  came: 'come',
  dealt: 'deal',
  drew: 'draw',
  drawn: 'draw',
  drove: 'drive',
  driven: 'drive',
  fell: 'fall',
  fallen: 'fall',
  felt: 'feel',
  fought: 'fight',
  found: 'find',
  fled: 'flee',
  flew: 'fly',
  flown: 'fly',
  forbade: 'forbid',
  forbidden: 'forbid',
  forgot: 'forget',
  forgotten: 'forget',
  forgave: 'forgive',
  forgiven: 'forgive',
  froze: 'freeze',
  frozen: 'freeze',
  gave: 'give',
  given: 'give',
  got: 'get',
  gotten: 'get',
  grew: 'grow',
  grown: 'grow',
  held: 'hold',
  kept: 'keep',
  knew: 'know',
  known: 'know',
  laid: 'lay',
  led: 'lead',
  left: 'leave',
  lent: 'lend',
  lay: 'lie',
  lain: 'lie',
  lying: 'lie',
  dying: 'die',
  tying: 'tie',
  lost: 'lose',
  made: 'make',
  meant: 'mean',
  met: 'meet',
  overcame: 'overcome',
  paid: 'pay',
  proven: 'prove',
  ran: 'run',
  running: 'run',
  risen: 'rise',
  rose: 'rise',
  said: 'say',
  saw: 'see',
  seen: 'see',
  sought: 'seek',
  sold: 'sell',
  sent: 'send',
  shook: 'shake',
  shaken: 'shake',
  shown: 'show',
  shrank: 'shrink',
  shrunk: 'shrink',
  slept: 'sleep',
  slid: 'slide',
  spoke: 'speak',
  spoken: 'speak',
  spent: 'spend',
  stood: 'stand',
  stole: 'steal',
  stolen: 'steal',
  struck: 'strike',
  striven: 'strive',
  strove: 'strive',
  swore: 'swear',
  sworn: 'swear',
  swept: 'sweep',
  took: 'take',
  taken: 'take',
  taught: 'teach',
  tore: 'tear',
  torn: 'tear',
  told: 'tell',
  thought: 'think',
  threw: 'throw',
  thrown: 'throw',
  understood: 'understand',
  undertook: 'undertake',
  undertaken: 'undertake',
  undergone: 'undergo',
  underwent: 'undergo',
  upheld: 'uphold',
  woke: 'wake',
  woken: 'wake',
  wore: 'wear',
  worn: 'wear',
  won: 'win',
  withdrew: 'withdraw',
  withdrawn: 'withdraw',
  withstood: 'withstand',
  wrote: 'write',
  written: 'write',

  // Irregular academic & common nouns / adjectives
  analyses: 'analysis',
  axes: 'axis',
  bases: 'basis',
  children: 'child',
  crises: 'crisis',
  criteria: 'criterion',
  curricula: 'curriculum',
  data: 'datum',
  diagnoses: 'diagnosis',
  feet: 'foot',
  foci: 'focus',
  formulae: 'formula',
  hypotheses: 'hypothesis',
  indices: 'index',
  matrices: 'matrix',
  media: 'medium',
  men: 'man',
  mice: 'mouse',
  nuclei: 'nucleus',
  oases: 'oasis',
  parentheses: 'parenthesis',
  people: 'person',
  phenomena: 'phenomenon',
  radii: 'radius',
  stimuli: 'stimulus',
  strata: 'stratum',
  syllabi: 'syllabus',
  syntheses: 'synthesis',
  teeth: 'tooth',
  theses: 'thesis',
  women: 'woman',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  less: 'little',
  least: 'little',
  further: 'far',
  furthest: 'far',

  // Common silent-e verbs where -ing/-ed stripping needs explicit restoration
  bolstered: 'bolster',
  bolstering: 'bolster',
  bolsters: 'bolster',
  mitigated: 'mitigate',
  mitigating: 'mitigate',
  mitigates: 'mitigate',
  scrutinized: 'scrutinize',
  scrutinizing: 'scrutinize',
  scrutinizes: 'scrutinize',
  cited: 'cite',
  citing: 'cite',
  cites: 'cite',
  relying: 'rely',
  relied: 'rely',
  relies: 'rely',
  evaluating: 'evaluate',
  evaluated: 'evaluate',
  evaluates: 'evaluate',
  reshaping: 'reshape',
  reshaped: 'reshape',
  reshapes: 'reshape',
  introduced: 'introduce',
  introducing: 'introduce',
  introduces: 'introduce',
  announced: 'announce',
  announcing: 'announce',
  declining: 'decline',
  declined: 'decline',
  declines: 'decline',
  restructuring: 'restructure',
  restructured: 'restructure',
  praised: 'praise',
  praising: 'praise',
  noted: 'note',
  noting: 'note',
  argued: 'argue',
  arguing: 'argue',
  proved: 'prove',
  proving: 'prove',
  automated: 'automate',
  automating: 'automate',
  using: 'use',
  used: 'use',
  making: 'make',
  taking: 'take',
  giving: 'give',
  coming: 'come',
  leaving: 'leave',
  moving: 'move',
  becoming: 'become',
  believing: 'believe',
  creating: 'create',
  achieving: 'achieve',
  reducing: 'reduce',
  producing: 'produce',
  providing: 'provide',
  requiring: 'require',
  involving: 'involve',
  emerging: 'emerge',
  allocating: 'allocate',
  exacerbating: 'exacerbate',
  corroborating: 'corroborate',
  undermining: 'undermine',
};

const KEEP_S_ENDINGS = /(us|is|ss|as|os|ness|less|ous|ics)$/;

export function normalizeWordToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/['’]s$/i, '')
    .replace(/^[^a-z]+|[^a-z]+$/g, '');
}

/**
 * Returns the best lemma candidate for dictionary lookup.
 */
export function lemmatizeWord(raw: string): string {
  const clean = normalizeWordToken(raw);
  if (!clean || clean.length <= 2) return clean;

  if (IRREGULAR_LEMMAS[clean]) {
    return IRREGULAR_LEMMAS[clean];
  }

  // -ies -> -y (policies -> policy, studies -> study)
  if (clean.length > 4 && clean.endsWith('ies')) {
    return clean.slice(0, -3) + 'y';
  }
  // -ied -> -y (applied -> apply)
  if (clean.length > 4 && clean.endsWith('ied')) {
    return clean.slice(0, -3) + 'y';
  }
  // -ing
  if (clean.length > 5 && clean.endsWith('ing')) {
    const stem = clean.slice(0, -3);
    // Double consonant (stopping -> stop, planning -> plan)
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxz])\1$/.test(stem) && !/(ll|ss|zz)$/.test(stem)) {
      return stem.slice(0, -1);
    }
    // Silent-e restoration heuristic for common Latinate/CVC endings (e.g. -iz, -at, -ut, -uc, -ur, -ak, -iv, -ov, -as)
    if (/(iz|is|at|ut|uc|ur|iv|ov|ag|ang|olv|erv|ir|ar|or|id|ud|od|ad|ed|ak|ik|ok|uk|am|im|om|um|an|in|on|un|ap|ip|op|up|as|es|os|us|az|ez|oz|uz)$/.test(stem) && /[aeiou][^aeiou]$/.test(stem) && !/(er|en|el|et|it|ot|al|il|ol|on|in|an|ar|or)$/.test(stem)) {
      return stem + 'e';
    }
    return stem;
  }
  // -ed
  if (clean.length > 4 && clean.endsWith('ed')) {
    const stem = clean.slice(0, -2);
    if (stem.length >= 3 && /([bcdfghjklmnpqrstvwxz])\1$/.test(stem) && !/(ll|ss|zz)$/.test(stem)) {
      return stem.slice(0, -1);
    }
    // Common silent-e restoration after -ed (e.g. -iz, -at, -ut, -uc, -nc, -rc, -dg, -rg, -lg, -lv, -rv, -bl, -pl, -tl, -dl)
    if (/(iz|at|ut|uc|nc|rc|dg|rg|lg|lv|rv|bl|pl|tl|dl|cl|gl|fl|kl|zl|sl|v|c)$/.test(stem)) {
      return stem + 'e';
    }
    return stem;
  }
  // -es
  if (clean.length > 4 && /(ches|shes|xes|zes|ses)$/.test(clean)) {
    return clean.slice(0, -2);
  }
  // -s
  if (clean.length > 3 && clean.endsWith('s') && !KEEP_S_ENDINGS.test(clean)) {
    return clean.slice(0, -1);
  }

  return clean;
}

/**
 * Generates ordered lookup candidates for L2 dictionary queries (surface -> lemma -> silent-e fallback).
 */
export function getLookupCandidates(raw: string): string[] {
  const clean = normalizeWordToken(raw);
  if (!clean) return [];
  const candidates = new Set<string>([clean]);
  const lemma = lemmatizeWord(clean);
  if (lemma) candidates.add(lemma);

  if (clean.endsWith('ed') && clean.length > 4) {
    candidates.add(clean.slice(0, -1)); // e.g. praised -> praise
    candidates.add(clean.slice(0, -2)); // e.g. bolstered -> bolster
  }
  if (clean.endsWith('ing') && clean.length > 5) {
    candidates.add(clean.slice(0, -3) + 'e'); // e.g. scrutinizing -> scrutinize
    candidates.add(clean.slice(0, -3));
  }
  return Array.from(candidates);
}

// --- Classic Porter Stemmer (Martin Porter 1980) ---

const STEP2_MAP: Record<string, string> = {
  ational: 'ate',
  tional: 'tion',
  enci: 'ence',
  anci: 'ance',
  izer: 'ize',
  bli: 'ble',
  alli: 'al',
  entli: 'ent',
  eli: 'e',
  ousli: 'ous',
  ization: 'ize',
  ation: 'ate',
  ator: 'ate',
  alism: 'al',
  iveness: 'ive',
  fulness: 'ful',
  ousness: 'ous',
  aliti: 'al',
  iviti: 'ive',
  biliti: 'ble',
  logi: 'log',
};

const STEP3_MAP: Record<string, string> = {
  icate: 'ic',
  ative: '',
  alize: 'al',
  iciti: 'ic',
  ical: 'ic',
  ful: '',
  ness: '',
};

const C = '[^aeiou]';
const V = '[aeiouy]';
const CS = `${C}[^aeiouy]*`;
const VS = `${V}[aeiou]*`;

const MGR0 = new RegExp(`^(${CS})?${VS}${CS}`);
const MEQ1 = new RegExp(`^(${CS})?${VS}${CS}(${VS})?$`);
const MGR1 = new RegExp(`^(${CS})?${VS}${CS}${VS}${CS}`);
const S_V = new RegExp(`^(${CS})?${V}`);

export function porterStem(raw: string): string {
  let w = normalizeWordToken(raw);
  if (w.length < 3) return w;

  let firstch = w.charAt(0);
  if (firstch === 'y') {
    w = firstch.toUpperCase() + w.slice(1);
  }

  // Step 1a
  const re1a = /^(.+?)(ss|i)es$/;
  const re1a2 = /^(.+?)([^s])s$/;
  if (re1a.test(w)) {
    w = w.replace(re1a, '$1$2');
  } else if (re1a2.test(w)) {
    w = w.replace(re1a2, '$1$2');
  }

  // Step 1b
  const re1b = /^(.+?)eed$/;
  const re1b2 = /^(.+?)(ed|ing)$/;
  if (re1b.test(w)) {
    const fp = re1b.exec(w)!;
    if (MGR0.test(fp[1])) {
      w = w.slice(0, -1);
    }
  } else if (re1b2.test(w)) {
    const fp = re1b2.exec(w)!;
    const stem = fp[1];
    if (S_V.test(stem)) {
      w = stem;
      if (/(at|bl|iz)$/.test(w)) {
        w += 'e';
      } else if (/([^aeiouylsz])\1$/.test(w)) {
        w = w.slice(0, -1);
      } else if (new RegExp(`^${CS}${V}[^aeiouwxy]$`).test(w)) {
        w += 'e';
      }
    }
  }

  // Step 1c
  const re1c = /^(.+?)y$/;
  if (re1c.test(w)) {
    const fp = re1c.exec(w)!;
    if (S_V.test(fp[1])) {
      w = fp[1] + 'i';
    }
  }

  // Step 2
  const re2 =
    /^(.+?)(ational|tional|enci|anci|izer|bli|alli|entli|eli|ousli|ization|ation|ator|alism|iveness|fulness|ousness|aliti|iviti|biliti|logi)$/;
  if (re2.test(w)) {
    const fp = re2.exec(w)!;
    if (MGR0.test(fp[1])) {
      w = fp[1] + STEP2_MAP[fp[2]];
    }
  }

  // Step 3
  const re3 = /^(.+?)(icate|ative|alize|iciti|ical|ful|ness)$/;
  if (re3.test(w)) {
    const fp = re3.exec(w)!;
    if (MGR0.test(fp[1])) {
      w = fp[1] + STEP3_MAP[fp[2]];
    }
  }

  // Step 4
  const re4 =
    /^(.+?)(al|ance|ence|er|ic|able|ible|ant|ement|ment|ent|ou|ism|ate|iti|ous|ive|ize)$/;
  const re4Ion = /^(.+?)(s|t)(ion)$/;
  if (re4.test(w)) {
    const fp = re4.exec(w)!;
    if (MGR1.test(fp[1])) {
      w = fp[1];
    }
  } else if (re4Ion.test(w)) {
    const fp = re4Ion.exec(w)!;
    const stem = fp[1] + fp[2];
    if (MGR1.test(stem)) {
      w = stem;
    }
  }

  // Step 5a
  const re5a = /^(.+?)e$/;
  if (re5a.test(w)) {
    const fp = re5a.exec(w)!;
    const stem = fp[1];
    if (
      MGR1.test(stem) ||
      (MEQ1.test(stem) && !new RegExp(`^${CS}${V}[^aeiouwxy]$`).test(stem))
    ) {
      w = stem;
    }
  }

  // Step 5b
  if (/ll$/.test(w) && MGR1.test(w)) {
    w = w.slice(0, -1);
  }

  if (firstch === 'y') {
    w = firstch.toLowerCase() + w.slice(1);
  }

  return w;
}

/**
 * Checks whether two words are identical, inflectional forms of the same lemma,
 * or derivational cognates (e.g. mitigate / mitigation / mitigating).
 */
export function areCognatesOrSameWord(wordA: string, wordB: string): boolean {
  const a = normalizeWordToken(wordA);
  const b = normalizeWordToken(wordB);
  if (!a || !b) return false;
  if (a === b) return true;

  const lemmaA = lemmatizeWord(a);
  const lemmaB = lemmatizeWord(b);
  if (lemmaA === lemmaB) return true;

  const stemA = porterStem(lemmaA);
  const stemB = porterStem(lemmaB);
  if (stemA.length >= 3 && stemA === stemB) return true;

  // Catch Latinate -d(e)/-s(ive) pairs (pervade/pervasive, evade/evasive, persuade/persuasive)
  const normLatin = (s: string) => s.replace(/(de|d|s)$/, 's');
  if (stemA.length >= 4 && stemB.length >= 4 && normLatin(stemA) === normLatin(stemB)) {
    return true;
  }

  return false;
}
