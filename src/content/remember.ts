import { normalizeQuestion } from '../shared/normalize';
import { profileFor } from '../shared/profiles';
import type { CapturedField, ReportItem, SiteConfig } from '../shared/types';
import { scan } from './detect';
import { isLocked, isMultiDropdown, isPageDefault, isTouched, readOptions, readValue, isChecked } from './values';

export interface Capture { fields: CapturedField[]; skipped: ReportItem[]; sensitive: number; unlabeled: number; unanswered: number; perRecord: number; peoplePage?: boolean }

/** Reads every answered question on the page. Nothing is written here. */
export function capture(config?: SiteConfig): Capture {
  if (profileFor(location.hostname)?.peoplePages.test(location.pathname)) return { fields: [], skipped: [], sensitive: 0, unlabeled: 0, unanswered: 0, perRecord: 0, peoplePage: true };
  const { fields, sensitive, unlabeled, perRecord } = scan(config);
  const out: Capture = { fields: [], skipped: [], sensitive, unlabeled, unanswered: 0, perRecord };
  const norm = (f: { question: string }) => normalizeQuestion(f.question);
  const sec = (f: { section?: string }) => normalizeQuestion(f.section ?? '');
  const groupsWithAnswer = new Set(fields.filter((f) => f.group && isChecked(f.el)).map((f) => `${f.group}|${sec(f)}`));

  for (const f of fields) {
    if (isLocked(f)) continue;
    if (f.type === 'combobox' && isMultiDropdown(f)) {
      out.skipped.push({ question: f.question, status: 'skipped', detail: 'Multi-choice custom dropdowns are not supported' });
      continue;
    }
    const v = readValue(f);
    // An unticked box is only an answer if the user unticked it, or ticked others in the same list.
    const blankCheckbox = f.type === 'checkbox' && v?.value === 'false' && !isTouched(f) && !groupsWithAnswer.has(`${f.group}|${sec(f)}`);
    if (!v || blankCheckbox) { out.unanswered++; continue; }

    const twins = fields.filter((o) => norm(o) === norm(f));
    const scoped = twins.length > 1 || !!f.strict;
    if (scoped && (!f.section || twins.filter((o) => sec(o) === sec(f)).length > 1)) {
      out.skipped.push({ question: f.question, status: 'skipped', detail: 'Repeated on this page with nothing to tell the copies apart' });
      continue;
    }
    const options = readOptions(f);
    out.fields.push({
      question: f.question, type: f.type, value: v.value, displayValue: v.display,
      ...(f.section ? { section: f.section } : {}), ...(scoped ? { scoped } : {}), ...(options ? { options } : {}),
      ...(isPageDefault(f) ? { isDefault: true } : {}),
    });
  }
  return out;
}
