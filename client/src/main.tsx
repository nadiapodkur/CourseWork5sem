import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ForumApp } from './ForumApp';
import { forumSubdomain } from './forum';
import { AuthProvider } from './auth/AuthProvider';
import { I18nProvider } from './i18n/I18nProvider';
import './styles.css';
import { MemberProvider } from './auth/MemberProvider';

const subdomain = forumSubdomain();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <BrowserRouter>
        {subdomain ? (
          <MemberProvider>
            <ForumApp subdomain={subdomain} />
          </MemberProvider>
        ) : (
          <AuthProvider>
            <App />
          </AuthProvider>
        )}
      </BrowserRouter>
    </I18nProvider>
  </StrictMode>,
);
