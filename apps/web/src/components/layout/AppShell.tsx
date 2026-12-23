import { useState } from 'react';
import { BridgeIndicator } from '@/components/bridge/BridgeParts';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useBi, useCore } from '@/core/react';
import { FolderKanban, Languages, Lock, LogOut, Menu, Monitor, Moon, Sparkles, Sun, UserRound } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuSeparator, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SimulatedBadge } from '@/components/common/Simulated';
import { NAV } from './nav';

function Brand() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2.5 px-2">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-teal-700 text-primary-foreground shadow-sm">
        <Sparkles className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold tracking-tight" dir="ltr">AI-Collector</p>
        <p className="text-[11px] text-muted-foreground">{t('app.tagline')}</p>
      </div>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t('nav.label')} className="flex-1 space-y-5 overflow-y-auto px-3 py-4 scrollbar-thin">
      {NAV.map((group) => (
        <div key={group.key}>
          <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{t(group.key)}</p>
          <ul className="space-y-0.5">
            {group.items.map(({ to, key, icon: Icon }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) => cn(
                    'group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors',
                    isActive ? 'bg-accent font-medium text-accent-foreground' : 'text-sidebar-foreground/80 hover:bg-muted hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(key)}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter() {
  const { t } = useI18n();
  return (
    <div className="m-3 rounded-lg border bg-muted/40 p-3 text-xs">
      <p className="flex items-center gap-1.5 font-semibold"><Lock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />{t('shell.lockedTitle')}</p>
      <p className="mt-1 text-muted-foreground">{t('shell.lockedBody')}</p>
    </div>
  );
}

function ThemeMenu() {
  const { t } = useI18n();
  const { choice, setChoice, resolved } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('shell.theme')} title={t('shell.theme')}>
          {resolved === 'dark' ? <Moon /> : <Sun />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('shell.theme')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={choice} onValueChange={(v) => setChoice(v as ThemeChoice)}>
          <DropdownMenuRadioItem value="light"><Sun className="h-4 w-4" />{t('shell.light')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon className="h-4 w-4" />{t('shell.dark')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor className="h-4 w-4" />{t('shell.system')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu() {
  const core = useCore();
  const b = useBi();
  const { locale } = useI18n();
  const navigate = useNavigate();
  const client = useQueryClient();
  const user = core.currentUser();
  const project = core.activeProject();
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={b('Profile and project', 'الملف والمشروع')} data-testid="user-menu">
          <UserRound />
          <span className="hidden max-w-[10rem] truncate lg:inline">{project?.name ?? b('No project', 'لا مشروع')}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>{locale === 'ar' ? user.nameAr : user.name} · {user.role}</DropdownMenuLabel>
        <p className="px-2 pb-1 text-[11px] text-muted-foreground">{b('Simulated sign-in, not real security', 'تسجيل دخول تجريبي، ليس أمانًا حقيقيًا')}</p>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs">{b('Project', 'المشروع')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={project?.id ?? ''} onValueChange={(id) => { core.setActiveProject(id); client.resetQueries(); }}>
          {core.projects().map((p) => <DropdownMenuRadioItem key={p.id} value={p.id}><FolderKanban className="h-4 w-4" />{p.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <button type="button" className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted" onClick={() => { core.signOut(); client.resetQueries(); navigate('/signin'); }}>
          <LogOut className="h-4 w-4" />{b('Sign out', 'تسجيل الخروج')}
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  const next = locale === 'en' ? 'ar' : 'en';
  return (
    <Button variant="ghost" size="sm" onClick={() => setLocale(next)} aria-label={t('shell.language')} title={t('shell.language')}>
      <Languages />
      <span lang={next}>{next === 'ar' ? 'العربية' : 'English'}</span>
    </Button>
  );
}

export function AppShell() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const current = NAV.flatMap((g) => g.items).find((i) => (i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to)));

  return (
    <div className="min-h-screen bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        {t('shell.skip')}
      </a>

      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 flex-col border-e border-sidebar-border bg-sidebar lg:flex">
        <div className="flex h-16 items-center border-b border-sidebar-border px-3"><Brand /></div>
        <NavLinks />
        <SidebarFooter />
      </aside>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={t('shell.close')}>
          <SheetTitle className="sr-only">{t('nav.label')}</SheetTitle>
          <SheetDescription className="sr-only">{t('app.tagline')}</SheetDescription>
          <div className="flex h-16 items-center border-b px-3"><Brand /></div>
          <NavLinks onNavigate={() => setOpen(false)} />
          <SidebarFooter />
        </SheetContent>
      </Sheet>

      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/70 sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label={t('shell.openMenu')}>
            <Menu />
          </Button>
          <p className="truncate text-sm font-medium text-muted-foreground">{current ? t(current.key) : ''}</p>
          {/* Buttons keep their size; the page title on the left shrinks instead. The
              header badge repeats the badge beside every page title, so it shows only
              where there is room (Arabic labels are wider than English ones). */}
          <div className="ms-auto flex shrink-0 items-center gap-1 [&>*]:shrink-0">
            <BridgeIndicator />
            <SimulatedBadge className="hidden xl:inline-flex" />
            <UserMenu />
            <LanguageToggle />
            <ThemeMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
