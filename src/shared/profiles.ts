import { normalizeQuestion } from './normalize';

/** What FieldPilot knows about a specific website, learned from its published front-end code. */
export interface SiteProfile {
  /** Answers that belong to one record (a household, a person). Never saved and never filled. */
  perRecord: RegExp;
  /** Same, but only for typed answers: "Village name" may also be a dropdown, which is fine. */
  perRecordText: RegExp;
  /** Choices that decide which record is open. Filled when empty, never changed. */
  keepExisting: RegExp;
  /** Headings that are part of a question's meaning: the same wording under another one is another question. */
  strictSection: RegExp;
  /** Pages that list individual people. Nothing is saved from them. */
  peoplePages: RegExp;
}

const PM_AJAY: SiteProfile = {
  perRecord: /^(?:household id|category|domain|monitorable indicator|house no address|.*\bper page)$|\b(?:head of (?:the )?(?:household|family)|beneficiary name|number of persons in the household|mobile|email|population|latitude|longitude)\b/,
  perRecordText: /\bnames?\b|^reason \d+$|\baddress\b/,
  keepExisting: /^(?:state|district|area type|block|town|gram panchayat|village|village name)$/,
  strictSection: /^\d+(?:\.\d+)*\s*[–—-]\s*\S/, // "1.2 – Households with a toilet"
  peoplePages: /\/format-3b(?:\/|$)/,
};

const PROFILES: Record<string, SiteProfile> = { 'pm-ajay.dosje.gov.in': PM_AJAY };

export const profileFor = (hostname: string): SiteProfile | undefined => PROFILES[hostname];

export function isPerRecord(profile: SiteProfile | undefined, question: string, freeText: boolean): boolean {
  if (!profile) return false;
  const q = normalizeQuestion(question);
  return profile.perRecord.test(q) || (freeText && profile.perRecordText.test(q));
}
