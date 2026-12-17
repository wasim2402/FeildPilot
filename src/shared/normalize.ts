/** Cleans visible label text: whitespace, required markers, trailing colons. */
export function cleanQuestion(raw: string): string {
  return raw
    .replace(/[​﻿]/g, '')
    .replace(/\((?:required|optional|mandatory)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s*:：]+|[\s*:：]+$/g, '');
}

/** Question numbering such as "1.", "Q3)", "(a)", "2.1:". Needs punctuation so "5 years" survives. */
const NUMBERING = /^(?:\(?(?:q(?:uestion)?\s*\.?\s*)?\d+(?:\.\d+)*\s*[.):-]+\s+|q(?:uestion)?\s*\.?\s*\d+\s+|\(?[a-z]\)\s*|\([ivx]+\)\s*)/i;

/**
 * Canonical form used for exact matching. Keeps letters, combining marks (needed for
 * Hindi and other Indic scripts) and numbers. Comparison signs become words so that
 * "< 5 years" and "> 5 years" never collapse into each other.
 */
export function normalizeQuestion(raw: string): string {
  let s = cleanQuestion(raw).normalize('NFKC').toLowerCase();
  const stripped = s.replace(NUMBERING, '');
  if (/\p{L}/u.test(stripped)) s = stripped;
  return s
    .replace(/[‌‍'’`]/g, '')
    .replace(/<=|≤/g, ' lte ').replace(/>=|≥/g, ' gte ')
    .replace(/</g, ' lt ').replace(/>/g, ' gt ')
    .replace(/%/g, ' percent ').replace(/&/g, ' and ').replace(/\+/g, ' plus ')
    .replace(/\bnos?\.?\s+of\b/g, 'number of')
    .replace(/\bnos?\.?\s*$/g, 'number')
    .replace(/(\d)\.(?=\d)/g, '$1')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(//g, '.')
    .trim();
}

/** Words that never change what is being asked. Negations and quantifiers are deliberately absent. */
const FILLERS = new Set(['a', 'an', 'the', 'of', 'please', 'enter', 'select', 'choose', 'your', 'kindly', 'provide', 'specify', 'mention']);

/**
 * Order-independent key: "Name of the village" equals "Village name". There is no
 * similarity scoring on purpose: "male members" and "female members" are very similar
 * strings and very different questions.
 */
export function looseKey(normalized: string): string {
  const words = normalized.split(' ').filter((w) => w && !FILLERS.has(w));
  // Word order carries meaning in ranges and comparisons ("from 2 to 5", "more than").
  if (words.length < 2 || words.some((w) => /^(?:from|to|than|before|after|lt|gt|lte|gte|between|per)$/.test(w))) return words.join(' ');
  return words.sort().join(' ');
}

/** Comparison form for option labels and values. */
export function normalizeValue(raw: string): string {
  return raw.normalize('NFKC').replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** "-- Select --", "Choose…", "Please select an option": an unanswered dropdown. */
export function isPlaceholderText(raw: string): boolean {
  const s = normalizeValue(raw).replace(/^[\s\-–—_.…*<[(]+|[\s\-–—_.…*>\])]+$/g, '');
  return s === '' || /^loading\b/.test(s) || /^(?:please )?(?:select|choose|pick)(?: [\p{L}\p{M}]+){0,4}$/u.test(s) || /^(?:कृपया )?(?:चुनें|चुने|चयन करें)$/.test(s);
}
