import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/reddit-mono/400.css';
import '@fontsource/reddit-mono/500.css';
import '@fontsource/reddit-mono/600.css';
import '@fontsource/reddit-mono/700.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

window.addEventListener('error', (event) => {
  void window.mydasWindow?.reportCrash({
    source: 'renderer:error',
    message: event.message || 'Unhandled window error',
    stack: event.error instanceof Error ? event.error.stack : `${event.filename}:${event.lineno}:${event.colno}`,
  });
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  void window.mydasWindow?.reportCrash({
    source: 'renderer:unhandledrejection',
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

createRoot(container).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
