import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import './styles/index.css';
import '@/i18n';
import { Providers } from './app/Providers';
import { router } from './app/router';
import { reportUnhandledApiErrors } from './app/apiErrors';

reportUnhandledApiErrors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
