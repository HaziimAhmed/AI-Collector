import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { EmptyState } from '@/components/common/States';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  const { t } = useI18n();
  return <EmptyState icon={<Compass className="h-6 w-6" />} title={t('notFound.title')} description={t('notFound.body')} action={<Button asChild><Link to="/">{t('nav.dashboard')}</Link></Button>} />;
}
