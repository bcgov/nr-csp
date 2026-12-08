import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { createBrowserRouter, Navigate, Route, RouterProvider, Routes } from 'react-router';

import { LoadingScreen } from '@/components/core/LoadingScreen';
import Layout from '@/components/Layout';
import { queryClient } from '@/config/react-query/config';
import { AuthProvider } from '@/context/auth/AuthProvider';
import { IdleTimeoutWatcher } from '@/context/auth/IdleTimeoutWatcher';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import { ThemeProvider } from '@/context/theme/ThemeProvider';
import { useReleaseReloadOnPageChange } from '@/hooks/useReleaseReloadOnPageChange';
import { WelcomePage } from '@/pages/Welcome';
import { ROUTE_PAGES } from '@/routes/access';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { RouteErrorPage } from '@/routes/RouteErrorPage';
import { ROUTES } from '@/routes/routePaths';
import { lazyPage } from '@/utils/lazyPage';

// Route-level code splitting: each page becomes its own chunk, loaded on
// first navigation instead of shipping in the initial bundle. lazyPage keeps the
// loading screen up while stale-chunk recovery reloads the tab.
const FlatPriceConversionPage = lazyPage(
  () => import('@/pages/FlatPriceConversion'),
  (m) => m.FlatPriceConversionPage,
);
const InvoicePage = lazyPage(
  () => import('@/pages/Invoice'),
  (m) => m.InvoicePage,
);
const InboxPage = lazyPage(
  () => import('@/pages/Inbox'),
  (m) => m.InboxPage,
);
const SearchPage = lazyPage(
  () => import('@/pages/Search'),
  (m) => m.SearchPage,
);
const SubmissionHistoryPage = lazyPage(
  () => import('@/pages/SubmissionHistory'),
  (m) => m.SubmissionHistoryPage,
);
const ViewSubmissionPage = lazyPage(
  () => import('@/pages/ViewSubmission'),
  (m) => m.ViewSubmissionPage,
);
const UploadSubmissionPage = lazyPage(
  () => import('@/pages/UploadSubmission'),
  (m) => m.UploadSubmissionPage,
);
const NotFoundPage = lazyPage(
  () => import('@/pages/NotFound'),
  (m) => m.NotFoundPage,
);
const SortCodePage = lazyPage(
  () => import('@/pages/SortCode'),
  (m) => m.SortCodePage,
);
const R06InvoicePrintOutPage = lazyPage(
  () => import('@/pages/R06InvoicePrintOut'),
  (m) => m.R06InvoicePrintOutPage,
);
const R07ReconciliationPage = lazyPage(
  () => import('@/pages/R07Reconciliation'),
  (m) => m.R07ReconciliationPage,
);
const R08InvoiceAuditPage = lazyPage(
  () => import('@/pages/R08InvoiceAudit'),
  (m) => m.R08InvoiceAuditPage,
);
const R10LogSalesSpeciesPage = lazyPage(
  () => import('@/pages/R10LogSalesSpecies'),
  (m) => m.R10LogSalesSpeciesPage,
);
const R11AverageMarketValuesPage = lazyPage(
  () => import('@/pages/R11AverageMarketValues'),
  (m) => m.R11AverageMarketValuesPage,
);
const R12CfpaExtractPage = lazyPage(
  () => import('@/pages/R12CfpaExtract'),
  (m) => m.R12CfpaExtractPage,
);
const R13AdHocReportingPage = lazyPage(
  () => import('@/pages/R13AdHocReporting'),
  (m) => m.R13AdHocReportingPage,
);

const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() =>
      import('@tanstack/react-query-devtools').then((module) => ({
        default: module.ReactQueryDevtools,
      })),
    )
  : () => null;

// A change of page is where a waiting release loads (config/releaseUpdate). Outside the Suspense
// boundary, so it stays mounted while a page chunk loads.
function ReleaseReloadOnPageChange() {
  useReleaseReloadOnPageChange();
  return null;
}

// The app's routes, rendered under one catch-all route of a data router (see App) so that pages
// can use data router hooks such as useBlocker.
const appRoutes = (
  <>
    <ReleaseReloadOnPageChange />
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        {/* The welcome screen — accessible without authentication, and
            rendered outside the app shell (it has no header or side nav
            of the shell's kind) */}
        <Route path={ROUTES.LANDING} element={<WelcomePage />} />

        {/* Older /logout bookmarks return to the welcome screen. CSS logout returns directly to root. */}
        <Route path={ROUTES.LOGOUT} element={<Navigate to={ROUTES.LANDING} replace />} />

        {/* All other routes share the shell layout and require authentication */}
        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route
            path={ROUTES.SEARCH}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.SEARCH]}>
                <SearchPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.SUBMISSION_HISTORY}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.SUBMISSION_HISTORY]}>
                <SubmissionHistoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={`${ROUTES.SUBMISSION_HISTORY}/:submissionId`}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.SUBMISSION_HISTORY]}>
                <ViewSubmissionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.UPLOAD_SUBMISSION}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.UPLOAD_SUBMISSION]}>
                <UploadSubmissionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.INBOX}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.INBOX]}>
                <InboxPage />
              </ProtectedRoute>
            }
          />
          {/* New invoice (no id) and existing invoice (/:id) both
            render InvoicePage; it branches on the presence of the
            route param. */}
          <Route
            path={ROUTES.INVOICE}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.INVOICE]}>
                <InvoicePage />
              </ProtectedRoute>
            }
          />
          <Route
            path={`${ROUTES.INVOICE}/:id`}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.INVOICE]}>
                <InvoicePage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.SORT_CODE}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.SORT_CODE]}>
                <SortCodePage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.FLAT_PRICE_CONVERSION}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.FLAT_PRICE_CONVERSION]}>
                <FlatPriceConversionPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R06_INVOICE_PRINT_OUT}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R06_INVOICE_PRINT_OUT]}>
                <R06InvoicePrintOutPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R07_RECONCILIATION}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R07_RECONCILIATION]}>
                <R07ReconciliationPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R08_INVOICE_AUDIT}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R08_INVOICE_AUDIT]}>
                <R08InvoiceAuditPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R10_LOG_SALES_SPECIES}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R10_LOG_SALES_SPECIES]}>
                <R10LogSalesSpeciesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R11_AMV}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R11_AMV]}>
                <R11AverageMarketValuesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R12_CFPA_EXTRACT}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R12_CFPA_EXTRACT]}>
                <R12CfpaExtractPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTES.R13_AD_HOC}
            element={
              <ProtectedRoute page={ROUTE_PAGES[ROUTES.R13_AD_HOC]}>
                <R13AdHocReportingPage />
              </ProtectedRoute>
            }
          />
          <Route path={ROUTES.NOT_FOUND} element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  </>
);

export default function App() {
  // Made once per mount, after tests set the starting URL. A page that fails to render, such as a chunk gone after
  // a deploy, shows LEXIS's route error page instead of React Router's default error screen.
  const [router] = useState(() =>
    createBrowserRouter([{ path: '*', element: appRoutes, errorElement: <RouteErrorPage /> }]),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <IdleTimeoutWatcher />
          <PageTitleProvider>
            <RouterProvider router={router} />
          </PageTitleProvider>
        </AuthProvider>
      </ThemeProvider>
      {import.meta.env.DEV && (
        <Suspense fallback={null}>
          <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}
