import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { ApiError } from '../api';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toMessage = useErrorMessage();
  const run = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Labelled input with an optional hint/error line, wired up for screen readers. */
export function Field({
  label,
  hint,
  error,
  id,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; hint?: ReactNode; error?: string }) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      {error ? (
        <p id={`${id}-error`} className="field-error">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

/** Multi-line version of `Field`, for post bodies. */
export function TextAreaField({
  label,
  hint,
  id,
  ...area
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; id: string; hint?: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...area} />
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
    </div>
  );
}

/** Turns an API error code into a translated message, with a generic fallback. */
export function useErrorMessage() {
  const { t } = useI18n();
  return (err: unknown): string => {
    if (err instanceof ApiError) {
      const key = `error.${err.code}` as MessageKey;
      const msg = t(key);
      return msg === key ? t('error.generic') : msg;
    }
    return t('error.network');
  };
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="form-error" role="alert">{message}</p>;
}
