import type { ReactNode } from 'react';
import { Sun, Settings, Building2, Users, CalendarDays, Handshake, Sparkles } from 'lucide-react';
import type { Permission, Role } from '@estate/shared';

export type NavItem = { to: string; label: string; icon: ReactNode; permission?: Permission; mobile?: boolean; accent?: boolean };

/** One menu for everyone; each role sees only what its permissions allow. */
export const NAV: NavItem[] = [
  { to: '/', label: 'Today', icon: <Sun className="h-[1.2rem] w-[1.2rem]" />, mobile: true },
  { to: '/leads', label: 'Leads', icon: <Users className="h-[1.2rem] w-[1.2rem]" />, mobile: true },
  { to: '/properties', label: 'Properties', icon: <Building2 className="h-[1.2rem] w-[1.2rem]" />, mobile: true },
  { to: '/calendar', label: 'Calendar', icon: <CalendarDays className="h-[1.2rem] w-[1.2rem]" />, mobile: true },
  { to: '/deals', label: 'Deals', icon: <Handshake className="h-[1.2rem] w-[1.2rem]" />, permission: 'deal.create' },
  { to: '/assistant', label: 'AI Assistant', icon: <Sparkles className="h-[1.2rem] w-[1.2rem]" />, accent: true },
  { to: '/settings', label: 'Settings', icon: <Settings className="h-[1.2rem] w-[1.2rem]" />, permission: 'settings.manage' },
];

/** Roles that get a top navbar instead of the sidebar on desktop (fewer sections, quicker to scan). Admin keeps the sidebar. */
export const TOP_NAV_ROLES: Role[] = ['executive', 'manager'];
