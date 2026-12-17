// "new-password" is missing on purpose: sites and libraries (Ant Design) put it on ordinary fields to
// switch off browser autofill. Real password inputs are caught by their type.
const AUTOCOMPLETE = /\b(?:cc-[a-z-]+|current-password|one-time-code)\b/i;

/** Credentials, payment and identity numbers. "PIN code" (postal) is allowed. */
const PATTERNS: RegExp[] = [
  /\bpass\s?(?:word|code|phrase)\b|\bpasswd\b|\bpwd\b/i,
  /\botp\b|\bone[\s-]?time (?:password|code|pin)\b/i,
  /\b(?:captcha|security code|verification code)\b/i,
  /\b(?:mpin|(?:atm|upi|card)[\s-]?pin)\b|^(?:enter )?(?:your )?pin$/i,
  /\b(?:cvv|cvc|card (?:number|no)|(?:credit|debit) card)\b/i,
  /\b(?:user\s?name|user\s?id|login(?: id| name)?)\b/i,
  /\baa?dh?aa?r\b|आधार (?:संख्या|नंबर)/i,
  /\b(?:account|a\/c) (?:number|no)\b|\bifsc\b|\bupi id\b/i,
  /पासवर्ड|ओटीपी/,
];

/** Survey counts ("Number of households with Aadhaar") are statistics, not secrets. */
const STATISTIC = /^(?:total|count|percent|percentage|how many|whether|(?:nos?|number)\.? of)\b/i;

export interface SensitiveInfo { question?: string; name?: string; autocomplete?: string; inputType?: string; freeText: boolean }

export function isSensitive(info: SensitiveInfo): boolean {
  if (info.inputType === 'password' || AUTOCOMPLETE.test(info.autocomplete ?? '')) return true;
  // A dropdown or Yes/No answer about these topics is not itself a secret.
  if (!info.freeText) return false;
  const q = (info.question ?? '').replace(/^[^\p{L}]+/u, '');
  if (STATISTIC.test(q)) return false;
  const name = (info.name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.$:[\]]+/g, ' ');
  return PATTERNS.some((p) => p.test(q) || p.test(name));
}
