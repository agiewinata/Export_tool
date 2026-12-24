// Screen language: English or Bahasa Indonesia.
// t(text) gives the English text in the chosen language. {name} marks a value
// that is filled in, like t("{n} of {total} ready", { n, total }) with double quotes in this note only.
// Every English text used with t() must have an Indonesian line in id.ts;
// `npm run check:i18n` lists any that are missing.

// The Bahasa Indonesia texts are loaded only when they are needed (see loadLang)
let ID: Record<string, string> = {};

export type Lang = 'en' | 'id';

function initial(): Lang {
  try {
    const s = localStorage.getItem('muara.lang');
    if (s === 'en' || s === 'id') return s;
  } catch {
    /* private mode */
  }
  return typeof navigator !== 'undefined' && /^id\b/i.test(navigator.language) ? 'id' : 'en';
}

let current: Lang = initial();
if (typeof document !== 'undefined') document.documentElement.lang = current;

export const lang = (): Lang => current;

/** Loads the Indonesian texts before the first screen is drawn, when that is the chosen language */
export async function loadLang(): Promise<void> {
  if (current === 'id') ID = (await import('./id')).ID;
}

/** Locale for numbers and dates: 1,234.5 in English, 1.234,5 in Indonesian */
export const locale = (): string => (current === 'id' ? 'id-ID' : 'en-GB');
export const numLocale = (): string => (current === 'id' ? 'id-ID' : 'en-US');

export function setLang(l: Lang): void {
  try {
    localStorage.setItem('muara.lang', l);
  } catch {
    /* ignore */
  }
  // Reload so every screen, number and date switches at once
  window.location.reload();
}

export function t(s: string, vars?: Record<string, string | number>): string {
  const text = current === 'id' ? (ID[s] ?? s) : s;
  return vars ? text.replace(/\{(\w+)\}/g, (_: string, k: string) => (vars[k] === undefined ? `{${k}}` : String(vars[k]))) : text;
}

/** Picks the singular or plural text: tn(n, '{n} day', '{n} days') */
/** Marks a text in a list for translation. It is translated where it is shown, with t(). */
export const k = (s: string): string => s;

export function tn(n: number, one: string, many: string, vars: Record<string, string | number> = {}): string {
  return t(n === 1 ? one : many, { n, ...vars });
}
