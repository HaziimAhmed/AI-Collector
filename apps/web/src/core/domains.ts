// Domain workspaces are CONFIGURATIONS of one generic workspace module, not
// separate page sets: each names its director, departments, templates and rules.

import type { DomainId } from './core';
import type { DepartmentId } from './agents';

export interface DomainConfig {
  id: DomainId;
  name: string;
  nameAr: string;
  director: string;
  departments: DepartmentId[];
  templates: { id: string; title: string; titleAr: string; objective: string }[];
  rule?: string;
  ruleAr?: string;
  lab?: '/creative' | '/research';
}

export const DOMAINS: DomainConfig[] = [
  {
    id: 'marketing', name: 'Marketing and growth', nameAr: 'التسويق والنمو', director: 'marketing-director', departments: ['marketing', 'research', 'creative'], lab: '/research',
    templates: [
      { id: 'mk-audience', title: 'Audience plan for a new offer', titleAr: 'خطة جمهور لعرض جديد', objective: 'Plan audience research and Meta test proposals for a new offer' },
      { id: 'mk-performance', title: 'Campaign performance review', titleAr: 'مراجعة أداء الحملة', objective: 'Review campaign performance and lead quality from exported data' },
    ],
    rule: 'No ad is published, changed or paid for from this app. Every ad action needs the owner\'s explicit approval for that exact action.',
    ruleAr: 'لا يُنشر أي إعلان ولا يُعدَّل ولا يُدفع له من هذا التطبيق. كل إجراء إعلاني يحتاج موافقة صريحة من المالك على ذلك الإجراء نفسه.',
  },
  {
    id: 'business', name: 'Business and entrepreneurship', nameAr: 'الأعمال وريادة الأعمال', director: 'business-strategy', departments: ['executive', 'finance', 'research'],
    templates: [
      { id: 'bz-idea', title: 'Test a business idea', titleAr: 'اختبار فكرة مشروع', objective: 'Evaluate a business idea and plan cheap validation tests' },
      { id: 'bz-budget', title: 'Budget estimate', titleAr: 'تقدير الميزانية', objective: 'Build a budget estimate with labelled assumptions' },
    ],
    rule: 'Financial agents analyse and estimate only. They cannot pay, invest or transfer money.',
    ruleAr: 'الوكلاء الماليون يحللون ويقدّرون فقط، ولا يمكنهم الدفع أو الاستثمار أو تحويل الأموال.',
  },
  {
    id: 'creative', name: 'Creative and media', nameAr: 'الإبداع والإعلام', director: 'brand-identity', departments: ['creative', 'marketing'], lab: '/creative',
    templates: [{ id: 'cr-video', title: 'Short video series plan', titleAr: 'خطة سلسلة فيديوهات قصيرة', objective: 'Plan a short video series with scripts and hooks' }],
  },
  {
    id: 'research', name: 'Research and knowledge', nameAr: 'البحث والمعرفة', director: 'research-synthesis', departments: ['research'],
    templates: [{ id: 'rs-brief', title: 'Research brief with sources', titleAr: 'ملخص بحثي مع المصادر', objective: 'Research a topic from official sources and synthesise the findings' }],
    rule: 'Web search needs a connected provider. Until then, research uses only the material you add to this project.',
    ruleAr: 'البحث على الويب يحتاج مزوّدًا متصلًا. حتى ذلك الحين يعتمد البحث فقط على ما تضيفه إلى هذا المشروع.',
  },
];

export const domainById = (id: string) => DOMAINS.find((d) => d.id === id);
