/**
 * LanguageSelector — Dropdown for selecting the programming language.
 */

import { useState, useRef, useEffect } from 'react';
import type { SupportedLanguage } from '@kodepad/shared';
import { SUPPORTED_LANGUAGES, LANGUAGE_DISPLAY_NAMES } from '@kodepad/shared';

interface LanguageSelectorProps {
  value: SupportedLanguage;
  onChange: (lang: SupportedLanguage) => void;
  disabled?: boolean;
}

export default function LanguageSelector({ value, onChange, disabled }: LanguageSelectorProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedLabel = LANGUAGE_DISPLAY_NAMES[value] ?? value;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        disabled={disabled}
        className="flex items-center gap-1.5 rounded bg-surface-800 px-2 py-1 text-xs text-surface-300 hover:bg-surface-700 hover:text-white transition-colors disabled:opacity-50"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span>{selectedLabel}</span>
        <svg className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 12 12" fill="none">
          <path d="M3 5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-56 rounded border border-surface-700 bg-surface-900 py-1 shadow-lg" role="listbox">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <button
              key={lang}
              type="button"
              role="option"
              aria-selected={lang === value}
              onClick={() => {
                onChange(lang);
                setOpen(false);
              }}
              className={`flex w-full items-center px-3 py-1.5 text-left text-xs transition-colors ${
                lang === value
                  ? 'bg-brand-900/30 text-brand-300'
                  : 'text-surface-400 hover:bg-surface-800 hover:text-white'
              }`}
            >
              {LANGUAGE_DISPLAY_NAMES[lang]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
