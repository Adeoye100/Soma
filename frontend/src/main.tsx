import { injectSelfXSSWarning } from './security/consoleWarning';
injectSelfXSSWarning();

import '@fontsource-variable/geist-mono';

import React from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { ClerkProvider } from '@clerk/react';
import { Analytics } from '@vercel/analytics/react';
import App from '../App';
import '../index.css';
import { ThemeProvider } from '../context/ThemeContext';
import { AuthProvider } from '../context/AuthContext';

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

function resolveClerkProxyUrl(): string | undefined {
  const configured = import.meta.env.VITE_CLERK_PROXY_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  // Live Clerk keys on *.vercel.app cannot bind a custom clerk.<domain> CNAME,
  // so route Frontend API traffic through the same-origin /__clerk proxy.
  if (
    typeof window !== 'undefined' &&
    PUBLISHABLE_KEY?.startsWith('pk_live_') &&
    window.location.hostname.endsWith('.vercel.app')
  ) {
    return `${window.location.origin}/__clerk`;
  }
  return undefined;
}

const CLERK_PROXY_URL = resolveClerkProxyUrl();

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(
  <React.StrictMode>
    <ClerkProvider
      publishableKey={PUBLISHABLE_KEY}
      {...(CLERK_PROXY_URL ? { proxyUrl: CLERK_PROXY_URL } : {})}
      afterSignOutUrl="/"
    >
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <App />
          </AuthProvider>
          <Analytics />
        </MotionConfig>
      </ThemeProvider>
    </ClerkProvider>
  </React.StrictMode>
);
