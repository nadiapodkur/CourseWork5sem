import { Link, Route, Routes } from 'react-router-dom';
import { useI18n } from './i18n/I18nProvider';
import { NotFoundPage } from './pages/NotFoundPage';
import { SectionPage } from './pages/SectionPage';
import { SectionsPage } from './pages/SectionsPage';
import { TopicPage } from './pages/TopicPage';
import { useTheme } from './useTheme';
import { ForumLoginPage, ForumRegisterPage } from './pages/ForumAuthPage';
import { canModerate, useMember } from './auth/MemberProvider';
import { MembersPage } from './pages/MembersPage';
import { ReportsPage } from './pages/ReportsPage';


/** Root layout of a forum site (demo.localhost): forum header, then forum pages. */
export function ForumApp({ subdomain }: { subdomain: string }) {
  const { t, lang, setLang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { member, logout } = useMember();

  return (
    <>
      <header className="header">
        <Link to="/" className="brand">{subdomain}</Link>
        <nav className="header-actions">
          {member === undefined ? null : member ? (
            <>
              {canModerate(member) && (
                <>
                  <Link to="/reports">{t('reports.nav')}</Link>
                  <Link to="/members">{t('members.nav')}</Link>
                </>
              )}
              <span className="muted">{member.displayName}</span>
              <button type="button" onClick={logout}>{t('nav.logout')}</button>
            </>
          ) : (
              <Link to="/login">{t('nav.login')}</Link>
          )}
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
          <Route path="/login" element={<ForumLoginPage />} />
          <Route path="/register" element={<ForumRegisterPage />} />
          <Route path="/" element={<SectionsPage />} />
          <Route path="/sections/:id" element={<SectionPage />} />
          <Route path="/topics/:id" element={<TopicPage />} />
          <Route path="/members" element={<MembersPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
