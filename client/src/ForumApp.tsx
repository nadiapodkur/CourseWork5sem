import { Link, Route, Routes } from 'react-router-dom';
import { useI18n } from './i18n/I18nProvider';
import { NotFoundPage } from './pages/NotFoundPage';
import { SectionsPage } from './pages/SectionsPage';
import { useTheme } from './useTheme';

/** Root layout of a forum site (demo.localhost): forum header, then forum pages. */
export function ForumApp({ subdomain }: { subdomain: string }) {
  const { t, lang, setLang } = useI18n();
  const { theme, toggleTheme } = useTheme();

  return (
    <>
      <header className="header">
        <Link to="/" className="brand">{subdomain}</Link>
        <nav className="header-actions">
          <button type="button" onClick={() => setLang(lang === 'uk' ? 'en' : 'uk')} aria-label={t('a11y.switchLang')}>
            {lang === 'uk' ? 'EN' : 'UA'}
          </button>
          <button type="button" onClick={toggleTheme} aria-label={t('a11y.switchTheme')}>
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </nav>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<SectionsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
