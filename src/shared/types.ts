export type FieldType =
  | 'text' | 'number' | 'textarea' | 'email' | 'tel' | 'url'
  | 'date' | 'datetime-local' | 'time' | 'month' | 'week'
  | 'select' | 'multiselect' | 'combobox' | 'checkbox' | 'radio';

export interface FieldOption { value: string; label: string }

/** A remembered question and its answer. */
export interface FieldRecord {
  id: string;
  siteKey: string;
  question: string;
  normalizedQuestion: string;
  /** Nearest heading or legend. Only used to tell repeated questions apart. */
  section?: string;
  /** True when the question was repeated on the page, so `section` is part of its identity. */
  scoped?: boolean;
  type: FieldType;
  /** Multi-selects join values with "\n"; checkboxes use "true" / "false". */
  value: string;
  displayValue: string;
  options?: FieldOption[];
  aliases?: string[];
  updatedAt: number;
}

/** Per-site overrides for markup the generic detection cannot understand. All are CSS selectors. */
export interface SiteConfig {
  dropdownSelector?: string;
  optionSelector?: string;
  questionSelector?: string;
  ignoreSelector?: string;
}

export interface SiteMemory { siteKey: string; fields: FieldRecord[]; config?: SiteConfig }

export interface Prefs {
  theme: 'system' | 'light' | 'dark';
  /** Replace values already present in a field when filling. */
  overwrite: boolean;
  toolbar?: { x: number; y: number };
}

export interface Store { schemaVersion: number; sites: Record<string, SiteMemory>; prefs: Prefs }

/** What Remember reads off the page for one field. */
export interface CapturedField {
  question: string;
  section?: string;
  scoped?: boolean;
  type: FieldType;
  value: string;
  displayValue: string;
  options?: FieldOption[];
  /** The value looks like the page's own default, so it must not replace a different saved answer. */
  isDefault?: boolean;
}

export interface MergeResult { added: string[]; updated: string[]; unchanged: string[]; kept: string[] }

export interface ReportItem { question: string; status: 'ok' | 'same' | 'skipped' | 'failed'; detail: string }
