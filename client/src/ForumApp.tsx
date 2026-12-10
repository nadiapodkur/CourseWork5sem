import { Link, Route, Routes } from 'react-router-dom';
import { useI18n } from './i18n/I18nProvider';
import { NotFoundPage } from './pages/NotFoundPage';
import { SectionPage } from './pages/SectionPage';
import { SectionsPage } from './pages/SectionsPage';
import { TopicPage } from './pages/TopicPage';
import { AlertIcon, ChartIcon, SearchIcon, UsersIcon } from './components/Icons';
import { IconLink, LangThemeButtons, UserMenu } from './components/HeaderControls';
import { ForumLoginPage, ForumRegisterPage } from './pages/ForumAuthPage';
import { canManageForum, canModerate, useMember } from './auth/MemberProvider';
import { AuditPage } from './pages/AuditPage';
import { MembersPage } from './pages/MembersPage';
import { ReportsPage } from './pages/ReportsPage';
import { SearchPage } from './pages/SearchPage';


/** Root layout of a forum site (demo.localhost): icon header, then forum pages. */
export function ForumApp({ subdomain }: { subdomain: string }) {
  const { t } = useI18n();
  const { member, logout } = useMember();

  return (
    <>
      <header className="header">
        <Link to="/" className="brand">{subdomain}</Link>
        <nav className="header-actions" aria-label={t('a11y.mainNav')}>
          <IconLink to="/search" label={t('search.nav')}><SearchIcon /></IconLink>
          {canModerate(member) && (
            <>
              <IconLink to="/reports" label={t('reports.nav')}><AlertIcon /></IconLink>
              <IconLink to="/members" label={t('members.nav')}><UsersIcon /></IconLink>
            </>
          )}
          {canManageForum(member) && <IconLink to="/audit" label={t('audit.nav')}><ChartIcon /></IconLink>}
          <LangThemeButtons />
          {member === undefined ? null : member ? (
            <UserMenu title={member.displayName} items={[{ label: t('nav.logout'), onSelect: logout }]} />
          ) : (
            <UserMenu items={[
              { label: t('nav.login'), to: '/login' },
              { label: t('nav.register'), to: '/register' },
            ]} />
          )}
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
          <Route path="/search" element={<SearchPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
