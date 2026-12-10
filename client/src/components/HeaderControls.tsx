import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider';
import { useTheme } from '../useTheme';
import { MoonIcon, SunIcon, UserIcon } from './Icons';

/** Square icon link for the header; the label is the accessible name and the hover tooltip. */
export function IconLink({ to, label, children }: { to: string; label: string; children: ReactNode }) {
  return (
    <Link to={to} className="icon-button" aria-label={label} title={label}>
      {children}
    </Link>
  );
}

/** Square icon button for actions (edit, delete, quote…); `danger` tints it for destructive actions. */
export function IconButton({ label, onClick, danger, children }: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className={danger ? 'icon-button danger' : 'icon-button'}
      onClick={onClick} aria-label={label} title={label}>
      {children}
    </button>
  );
}

/** Language and theme switches, shared by the platform and forum headers. */
export function LangThemeButtons() {
  const { t, lang, setLang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  return (
    <>
      <button type="button" className="icon-button" onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')}
        aria-label={t('a11y.switchLang')} title={t('a11y.switchLang')}>
        <span className="icon-text">{lang === 'uk' ? 'EN' : 'UA'}</span>
      </button>
      <button type="button" className="icon-button" onClick={toggleTheme}
        aria-label={t('a11y.switchTheme')} title={t('a11y.switchTheme')}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
    </>
  );
}

export interface MenuItem {
  label: string;
  /** In-app route… */
  to?: string;
  /** …or an action, e.g. sign out. */
  onSelect?: () => void;
}

/**
 * The person icon in the header: opens a small menu (sign in / sign up for guests;
 * name, own pages and sign out for signed-in users). Closes on outside click and Escape.
 */
export function UserMenu({ title, items }: { title?: string; items: MenuItem[] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="user-menu" ref={root}>
      <button type="button" className={title ? 'icon-button signed-in' : 'icon-button'}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        aria-label={title ?? t('nav.account')} title={title ?? t('nav.account')}>
        <UserIcon />
      </button>
      {open && (
        <div className="menu" role="menu">
          {title && <div className="menu-title">{title}</div>}
          {items.map((item) =>
            item.to ? (
              <Link key={item.label} to={item.to} role="menuitem" onClick={() => setOpen(false)}>
                {item.label}
              </Link>
            ) : (
              <button key={item.label} type="button" role="menuitem"
                onClick={() => { setOpen(false); item.onSelect?.(); }}>
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
