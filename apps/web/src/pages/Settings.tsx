import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import { useBi, useCore } from '@/core/react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Languages, Lock, Monitor, Moon, PlugZap, Sun, TestTube2, UserCog } from 'lucide-react';
import { ROLES } from '@/api/registry';
import { ROLE_IDS, type Permissions } from '@/api/types';
import { readScenario, SCENARIO_KEY, type MockScenario } from '@/api/mock/mockClient';
import { apiMode } from '@/api';
import { useSystemStatus, useUsers } from '@/hooks/useApi';
import { useI18n, type Locale } from '@/lib/i18n';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { PageHeader } from '@/components/common/PageHeader';
import { QueryView } from '@/components/common/States';
import { ApprovalNote } from '@/components/common/Banners';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: React.ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-md border bg-muted/40 p-1">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4', value === o.value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

function LocalDataCard() {
  const core = useCore();
  const b = useBi();
  const client = useQueryClient();
  const navigate = useNavigate();
  const user = core.currentUser();
  return (
    <Card className="mb-6">
      <CardHeader><CardTitle>{b('Profile and local data', 'الملف والبيانات المحلية')}</CardTitle>
        <CardDescription>{b('Signed in as', 'مسجّل الدخول باسم')} {user?.name} ({user?.role}). {b('Sign-in is simulated and is not security. All projects, chats, knowledge and logs are stored only in this browser.', 'تسجيل الدخول تجريبي وليس أمانًا. كل المشاريع والمحادثات والمعرفة والسجلات محفوظة في هذا المتصفح فقط.')}</CardDescription></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => { core.signOut(); client.resetQueries(); navigate('/signin'); }}>{b('Sign out', 'تسجيل الخروج')}</Button>
        <Button variant="outline" className="text-bad" onClick={() => { if (window.confirm(b('Delete all local data of this app from this browser? This cannot be undone.', 'حذف كل البيانات المحلية لهذا التطبيق من هذا المتصفح؟ لا يمكن التراجع.'))) { core.resetAll(); client.resetQueries(); navigate('/signin'); } }}>{b('Reset local data', 'امسح البيانات المحلية')}</Button>
      </CardContent>
    </Card>
  );
}

export default function Settings() {
  const { t, tx, locale, setLocale } = useI18n();
  const { choice, setChoice } = useTheme();
  const status = useSystemStatus();
  const users = useUsers();
  const client = useQueryClient();
  const [scenario, setScenarioState] = useState<MockScenario>(readScenario);

  const setScenario = (s: MockScenario) => {
    setScenarioState(s);
    try { if (s === 'normal') localStorage.removeItem(SCENARIO_KEY); else localStorage.setItem(SCENARIO_KEY, s); } catch { /* ignore */ }
    client.resetQueries();
  };

  const permKeys: (keyof Permissions)[] = ['web', 'spend', 'publish', 'external'];

  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.subtitle')} simulated={false} />
      <LocalDataCard />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('settings.appearance')}</CardTitle><CardDescription>{t('settings.appearanceBody')}</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2"><p className="text-sm font-medium">{t('shell.theme')}</p>
              <Choice<ThemeChoice> label={t('shell.theme')} value={choice} onChange={setChoice} options={[
                { value: 'light', label: t('shell.light'), icon: <Sun /> }, { value: 'dark', label: t('shell.dark'), icon: <Moon /> }, { value: 'system', label: t('shell.system'), icon: <Monitor /> },
              ]} />
            </div>
            <div className="space-y-2"><p className="text-sm font-medium">{t('shell.language')}</p>
              <Choice<Locale> label={t('shell.language')} value={locale} onChange={setLocale} options={[
                { value: 'en', label: 'English', icon: <Languages /> }, { value: 'ar', label: 'العربية', icon: <Languages /> },
              ]} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><PlugZap className="h-4 w-4" />{t('settings.connection')}</CardTitle><CardDescription>{t('settings.connectionBody')}</CardDescription></CardHeader>
          <CardContent>
            <QueryView query={status} loadingRows={0}>
              {(s) => (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('settings.mode')}</dt><dd className="font-medium">{tx('settings.modes', apiMode())}</dd></div>
                  <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('settings.engine')}</dt><dd className="font-medium">{s.engineConnected ? t('settings.connected') : t('settings.notConnected')}</dd></div>
                  <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('settings.stage')}</dt><dd className="font-medium">{t('settings.stageValue', { n: s.approvedStage })}</dd></div>
                  <div className="rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('settings.locked')}</dt><dd className="flex flex-wrap gap-1">{s.lockedStages.map((n) => <Badge key={n} variant="warn"><Lock />{n}</Badge>)}</dd></div>
                  <div className="col-span-2 rounded-lg bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t('settings.providers')}</dt><dd className="font-medium">{s.liveProviders}</dd></div>
                </dl>
              )}
            </QueryView>
            <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground"><KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />{t('settings.noKeys')}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>{t('settings.permissions')}</CardTitle><CardDescription>{t('settings.permissionsBody')}</CardDescription></CardHeader>
        <Table>
          <TableHeader><TableRow><TableHead>{t('settings.role')}</TableHead>{permKeys.map((k) => <TableHead key={k} className="text-center">{t(`permissions.${k}`)}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {ROLE_IDS.map((id) => (
              <TableRow key={id}>
                <TableCell className="font-medium" dir="ltr">{id}</TableCell>
                {permKeys.map((k) => (
                  <TableCell key={k} className="text-center">
                    <span className="inline-flex items-center gap-1.5">
                      <Switch checked={ROLES[id].permissions[k]} disabled aria-label={`${id} ${t(`permissions.${k}`)}: ${t('common.off')}`} />
                      <span className="text-xs text-muted-foreground">{t('common.off')}</span>
                    </span>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t p-3 text-xs text-muted-foreground">{t('settings.permissionsNote')}</p>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><UserCog className="h-4 w-4" />{t('settings.users')}</CardTitle><CardDescription>{t('settings.usersBody')}</CardDescription></CardHeader>
          <CardContent>
            <QueryView query={users} loadingRows={0}>
              {(list) => (
                <ul className="divide-y rounded-lg border text-sm">
                  {list.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center gap-2 p-3">
                      <span className="flex-1 font-medium" dir="auto">{u.displayName}</span>
                      <Badge variant="secondary">{tx('settings.roles', u.role)}</Badge>
                      <Badge variant={u.canApprove ? 'good' : 'muted'}>{u.canApprove ? t('settings.canApprove') : t('settings.viewOnly')}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </QueryView>
            <p className="mt-3 text-xs text-muted-foreground">{t('settings.usersNote')}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><TestTube2 className="h-4 w-4" />{t('settings.demo')}</CardTitle><CardDescription>{t('settings.demoBody')}</CardDescription></CardHeader>
          <CardContent>
            <Choice<MockScenario> label={t('settings.demo')} value={scenario} onChange={setScenario} options={(['normal', 'slow', 'empty', 'error'] as const).map((v) => ({ value: v, label: tx('settings.scenarios', v) }))} />
          </CardContent>
        </Card>
      </div>

      <ApprovalNote className="mt-6" />
    </>
  );
}
