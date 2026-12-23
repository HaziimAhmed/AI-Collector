import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/lib/theme';
import { I18nProvider, type Locale } from '@/lib/i18n';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppShell } from '@/components/layout/AppShell';
import { LoadingState } from '@/components/common/States';
import { CoreProvider, RequireSignIn } from '@/core/react';
import type { Core } from '@/core/core';

// Each screen loads on demand, so the first page opens quickly.
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Research = lazy(() => import('@/pages/Research'));
const Audience = lazy(() => import('@/pages/Audience'));
const Competitors = lazy(() => import('@/pages/Competitors'));
const Leads = lazy(() => import('@/pages/Leads'));
const Planning = lazy(() => import('@/pages/Planning'));
const Performance = lazy(() => import('@/pages/Performance'));
const Recommendations = lazy(() => import('@/pages/Recommendations'));
const Skills = lazy(() => import('@/pages/Skills'));
const AgentDirectory = lazy(() => import('@/pages/AgentDirectory'));
const SignIn = lazy(() => import('@/pages/SignIn'));
const Workspace = lazy(() => import('@/pages/Workspace'));
const Orchestrator = lazy(() => import('@/pages/Orchestrator'));
const Creative = lazy(() => import('@/pages/Creative'));
const Integrations = lazy(() => import('@/pages/Integrations'));
const Audit = lazy(() => import('@/pages/Audit'));
const History = lazy(() => import('@/pages/History'));
const Settings = lazy(() => import('@/pages/Settings'));
const Engine = lazy(() => import('@/pages/Engine'));
const Connector = lazy(() => import('@/pages/Connector'));
const Campaigns = lazy(() => import('@/pages/Campaigns'));
const Hub = lazy(() => import('@/pages/Hub'));
const EngineAnalysis = lazy(() => import('@/pages/EngineAnalysis'));
const NotFound = lazy(() => import('@/pages/NotFound'));

export function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 } } });
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="signin" element={<Suspense fallback={<LoadingState />}><SignIn /></Suspense>} />
      <Route element={<RequireSignIn><AppShell /></RequireSignIn>}>
        <Route index element={<Suspense fallback={<LoadingState />}><Dashboard /></Suspense>} />
        {([
          ['research', Research], ['audience', Audience], ['competitors', Competitors], ['leads', Leads],
          ['planning', Planning], ['campaigns', Campaigns], ['hub', Hub], ['performance', Performance], ['recommendations', Recommendations],
          ['agents', AgentDirectory], ['workspace', Workspace], ['orchestrator', Orchestrator], ['creative', Creative], ['integrations', Integrations], ['audit', Audit], ['skills', Skills], ['history', History], ['history/:id', History], ['settings', Settings], ['engine', Engine], ['connector', Connector], ['analysis', EngineAnalysis],
        ] as const).map(([path, Page]) => (
          <Route key={path} path={path} element={<Suspense fallback={<LoadingState />}><Page /></Suspense>} />
        ))}
        <Route path="copywriting" element={<Navigate to="/creative" replace />} />
        <Route path="*" element={<Suspense fallback={<LoadingState />}><NotFound /></Suspense>} />
      </Route>
    </Routes>
  );
}

export function Providers({ children, client, locale, core }: { children: React.ReactNode; client: QueryClient; locale?: Locale; core?: Core }) {
  return (
    <CoreProvider core={core}>
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <I18nProvider initial={locale}>
          <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
    </CoreProvider>
  );
}

const queryClient = makeQueryClient();

export default function App() {
  return (
    <Providers client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </Providers>
  );
}
