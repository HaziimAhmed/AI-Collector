import {
  Bot, BookOpenCheck, Building2, ClipboardList, FileSearch, FlaskConical, FolderKanban, GitBranch, History, KeyRound, LayoutDashboard,
  Lightbulb, LineChart, Megaphone, Network, Palette, Plug, PlugZap, Settings, ShieldCheck, Target, Users } from 'lucide-react';
import type { TKey } from '@/lib/i18n';

export interface NavItem { to: string; key: TKey; icon: typeof Bot }
export interface NavGroup { key: TKey; items: NavItem[] }

// The six product modules (Home and Projects share the first group), then the
// owner's System group. Engine infrastructure stays out of the main modules.
export const NAV: NavGroup[] = [
  {
    key: 'nav.groups.overview',
    items: [
      { to: '/', key: 'nav.dashboard', icon: LayoutDashboard },
      { to: '/workspace', key: 'nav.workspace', icon: FolderKanban },
      { to: '/hub', key: 'nav.hub', icon: Network },
    ],
  },
  {
    key: 'nav.groups.market',
    items: [
      { to: '/research', key: 'nav.research', icon: FlaskConical },
      { to: '/audience', key: 'nav.audience', icon: Target },
      { to: '/competitors', key: 'nav.competitors', icon: Building2 },
    ],
  },
  {
    key: 'nav.groups.ads',
    items: [
      { to: '/analysis', key: 'nav.analysis', icon: FileSearch },
      { to: '/performance', key: 'nav.performance', icon: LineChart },
      { to: '/leads', key: 'nav.leads', icon: Users },
      { to: '/recommendations', key: 'nav.recommendations', icon: Lightbulb },
      { to: '/planning', key: 'nav.planning', icon: ClipboardList },
      { to: '/campaigns', key: 'nav.campaigns', icon: Megaphone },
    ],
  },
  {
    key: 'nav.groups.creative',
    items: [{ to: '/creative', key: 'nav.creative', icon: Palette }],
  },
  {
    key: 'nav.groups.control',
    items: [
      { to: '/audit', key: 'nav.audit', icon: ShieldCheck },
      { to: '/history', key: 'nav.history', icon: History },
    ],
  },
  {
    key: 'nav.groups.system',
    items: [
      { to: '/engine', key: 'nav.engine', icon: PlugZap },
      { to: '/connector', key: 'nav.connector', icon: KeyRound },
      { to: '/orchestrator', key: 'nav.orchestrator', icon: GitBranch },
      { to: '/agents', key: 'nav.agents', icon: Bot },
      { to: '/skills', key: 'nav.skills', icon: BookOpenCheck },
      { to: '/integrations', key: 'nav.integrations', icon: Plug },
      { to: '/settings', key: 'nav.settings', icon: Settings },
    ],
  },
];
