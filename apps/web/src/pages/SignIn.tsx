import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, PenLine, ShieldAlert, UserRound } from 'lucide-react';
import { useBi, useCore } from '@/core/react';
import { ROLE_LEVELS } from '@/core/permissions';
import { useI18n } from '@/lib/i18n';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export default function SignIn() {
  const core = useCore();
  const b = useBi();
  const { locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const choose = (id: string) => {
    core.signIn(id);
    client.resetQueries();
    navigate(from === '/signin' ? '/' : from, { replace: true });
  };

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{b('Choose a demo profile', 'اختر ملفًا تجريبيًا')}</h1>
        <Button variant="ghost" size="sm" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>{locale === 'en' ? 'العربية' : 'English'}</Button>
      </div>
      <div role="note" className="flex gap-3 rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm" data-testid="simulated-signin">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">{b('Simulated sign-in: this is not real security.', 'تسجيل دخول تجريبي: هذا ليس أمانًا حقيقيًا.')}</p>
          <p className="text-muted-foreground">{b(
            'There are no passwords. Anyone using this browser can pick any profile. Profiles only show how permissions will work. Real accounts need a backend server with proper authentication, which does not exist yet. All data stays in this browser on this device.',
            'لا توجد كلمات مرور. أي شخص يستخدم هذا المتصفح يمكنه اختيار أي ملف. الملفات توضّح فقط كيف ستعمل الصلاحيات. الحسابات الحقيقية تحتاج خادمًا خلفيًا بمصادقة صحيحة، وهو غير موجود بعد. كل البيانات تبقى في هذا المتصفح على هذا الجهاز.')}</p>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {core.accounts().map((a) => {
          const Icon = a.role === 'owner' ? UserRound : a.role === 'editor' ? PenLine : Eye;
          return (
            <Card key={a.id} className="flex flex-col">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" aria-hidden="true" />{locale === 'ar' ? a.nameAr : a.name}</CardTitle>
                <CardDescription>
                  {a.role === 'owner' && b('Can edit, run sandboxes, enable skills and record approval decisions.', 'يمكنه التعديل وتشغيل صناديق التجربة وتفعيل المهارات وتسجيل قرارات الموافقة.')}
                  {a.role === 'editor' && b('Can edit and run sandboxes. Cannot decide approvals or enable skills.', 'يمكنه التعديل وتشغيل صناديق التجربة، ولا يمكنه البت في الموافقات أو تفعيل المهارات.')}
                  {a.role === 'viewer' && b('Read only.', 'قراءة فقط.')}
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto space-y-3">
                <div className="flex flex-wrap gap-1">{ROLE_LEVELS[a.role].map((l) => <Badge key={l} variant="outline" dir="ltr">{l}</Badge>)}</div>
                <Button className="w-full" onClick={() => choose(a.id)} data-testid={`signin-${a.role}`}>{b('Continue', 'متابعة')}</Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </main>
  );
}
