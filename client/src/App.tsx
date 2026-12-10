import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { RequireAuth } from './auth/RequireAuth';
import { useI18n } from './i18n/I18nProvider';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { CatalogPage } from './pages/CatalogPage';
import { DashboardPage } from './pages/DashboardPage';
import { ForumStatsPage } from './pages/ForumStatsPage';
import { LandingPage } from './pages/LandingPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { BookIcon } from './components/Icons';
import { IconLink, LangThemeButtons, UserMenu } from './components/HeaderControls';
import { SiteFooter } from './components/SiteFooter';
import { InfoPage } from './pages/InfoPage';

/** Root layout of the platform: icon header, routed pages, footer. */
export function App() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <>
      <header className="header">
        <Link to="/" className="brand">{t('app.name')}</Link>
        <nav className="header-actions" aria-label={t('a11y.mainNav')}>
          <IconLink to="/forums" label={t('catalog.nav')}><BookIcon /></IconLink>
          <LangThemeButtons />
          {user === undefined ? null : user ? (
            <UserMenu title={user.displayName} items={[
              { label: t('nav.dashboard'), to: '/dashboard' },
              { label: t('nav.logout'), onSelect: () => void logout().then(() => navigate('/')) },
            ]} />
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
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/dashboard" element={<RequireAuth><DashboardPage /></RequireAuth>} />
          <Route path="/forums" element={<CatalogPage />} />
          <Route path="/forums/:id/stats" element={<RequireAuth><ForumStatsPage /></RequireAuth>} />
          <Route path="/about" element={<InfoPage page="about" />} />
          <Route path="/terms" element={<InfoPage page="terms" />} />
          <Route path="/plans" element={<InfoPage page="plans" />} />
          <Route path="/author" element={<InfoPage page="author" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <SiteFooter />
    </>
  );
}
