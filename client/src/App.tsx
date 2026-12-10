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
import { useTheme } from './useTheme';

/** Root layout: header with account links, language and theme switches, then routed pages. */
export function App() {
  const { t, lang, setLang } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <>
      <header className="header">
        <Link to="/" className="brand">{t('app.name')}</Link>
        <nav className="header-actions">
          <Link to="/forums">{t('catalog.nav')}</Link>
          {user ? (
            <>
              <Link to="/dashboard">{t('nav.dashboard')}</Link>
              <button type="button" onClick={() => void logout().then(() => navigate('/'))}>
                {t('nav.logout')}
              </button>
            </>
          ) : user === null ? (
            <>
              <Link to="/login">{t('nav.login')}</Link>
              <Link to="/register" className="button-link">{t('nav.register')}</Link>
            </>
          ) : null}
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
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/dashboard" element={<RequireAuth><DashboardPage /></RequireAuth>} />
          <Route path="/forums" element={<CatalogPage />} />
          <Route path="/forums/:id/stats" element={<RequireAuth><ForumStatsPage /></RequireAuth>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
