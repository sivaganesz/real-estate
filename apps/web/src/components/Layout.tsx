import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Suspense, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowLeftRight, LogOut, PanelLeftClose, PanelLeftOpen, Search, Sparkles } from 'lucide-react';
import { ROLE_LABEL } from '@estate/shared';
import { useAuth, useSwitchOptions } from '../lib/auth';
import { NAV, TOP_NAV_ROLES, type NavItem } from '../nav';
import { Avatar, Modal, PageLoader } from './ui';
import { RoleList } from './RoleSwitcher';
import { AssistantPanel } from '../ai/AssistantPanel';
import { useAssistant } from '../ai/assistant';
import { Reminders } from '../features/activities';

/** Page and top-bar width: wide, with a small gutter, so big screens are not mostly margin. */
const PAGE_WIDTH = 'max-w-[106.6667rem]';

/** Admin sidebar: open or folded to an icon rail. Remembered on this device (a view setting only). */
function useSidebarCollapsed() {
  const [collapsed, set] = useState(() => {
    try {
      return localStorage.getItem('sidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const setCollapsed = (v: boolean) => {
    set(v);
    try {
      localStorage.setItem('sidebarCollapsed', v ? '1' : '0');
    } catch {
      /* storage blocked: the choice lasts until reload */
    }
  };
  return [collapsed, setCollapsed] as const;
}

/**
 * Two shells, same pages:
 * - executives and managers (six menu items) get a slim top navbar;
 * - admins (more sections, incl. Settings) get a sidebar.
 * On phones everyone gets the bottom tab bar.
 */
export function Layout() {
  const { user, can } = useAuth();
  const assistant = useAssistant();
  // The full Assistant page takes the place of the side panel.
  const onAssistantPage = useLocation().pathname === '/assistant';
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  if (!user) return null;
  const items = NAV.filter((n) => !n.permission || can(n.permission));
  const topNav = TOP_NAV_ROLES.includes(user.role);

  return (
    <div className={clsx('min-h-screen transition-[padding]', assistant.open && !onAssistantPage && 'lg:pr-[28rem]')}>
      {!topNav && <Sidebar items={items} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />}

      <div className={clsx('transition-[padding]', !topNav && (collapsed ? 'lg:pl-16' : 'lg:pl-60'))}>
        {topNav ? <TopNavbar items={items} /> : <TopBar />}
        <main className={clsx('mx-auto px-4 pb-28 pt-5 sm:px-6 lg:pb-10', PAGE_WIDTH)}>
          {/* The menu stays put while a page loads. */}
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <BottomBar items={items} />
      {!onAssistantPage && <AssistantPanel />}
    </div>
  );
}

/** Executives and managers on desktop: a light bar — menu words, one "Ask anything" pill, bell and avatar. */
function TopNavbar({ items }: { items: NavItem[] }) {
  const assistant = useAssistant();
  return (
    <header className="sticky top-0 z-30 bg-slate-50/80 backdrop-blur">
      {/* Desktop: logo left, menu centred, actions right. */}
      <div className={clsx('mx-auto hidden h-16 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 lg:grid', PAGE_WIDTH)}>
        <div className="justify-self-start">
          <Brand />
        </div>
        <nav className="flex items-center gap-0.5 rounded-full bg-slate-100/80 p-1" aria-label="Main">
          {items.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm transition',
                  n.accent
                    ? isActive
                      ? 'bg-gradient-to-r from-ai-600 to-brand-600 font-semibold text-white shadow-sm'
                      : 'bg-white font-medium text-ai-700 ring-1 ring-ai-200 hover:ring-ai-300'
                    : isActive
                      ? 'bg-white font-semibold text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900',
                )
              }
            >
              {n.accent && <Sparkles className="h-3.5 w-3.5" />}
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center justify-self-end gap-1.5">
          <button
            onClick={() => assistant.setOpen(true)}
            className="flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-sm text-slate-500 shadow-sm ring-1 ring-slate-200/70 transition hover:text-slate-800"
          >
            <Sparkles className="h-4 w-4 text-ai-600" />
            <span className="hidden xl:inline">Ask anything</span>
          </button>
          <Reminders plain />
          <UserMenu />
        </div>
      </div>
      {/* Phones and tablets: logo, ask box, bell, assistant. */}
      <div className="mx-auto flex h-16 items-center gap-2 px-4 sm:px-6 lg:hidden">
        <Brand />
        <div className="flex min-w-0 flex-1 justify-end">
          <AskBox />
        </div>
        <Reminders />
        <AssistantButton labelFrom="xl" />
      </div>
    </header>
  );
}

/** Admins: the sticky bar above the page, next to the sidebar. */
function TopBar() {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-slate-50/85 backdrop-blur">
      <div className={clsx('mx-auto flex items-center gap-3 px-4 py-2.5 sm:px-6', PAGE_WIDTH)}>
        <img src="/favicon.svg" className="h-7 w-7 lg:hidden" alt="" />
        <AskBox />
        <Reminders />
        <AssistantButton labelFrom="sm" />
      </div>
    </header>
  );
}

/** Shown beside a folded sidebar's icon on hover or keyboard focus; it is also the link's name for screen readers. */
function RailTip({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs font-medium text-white opacity-0 shadow-pop transition group-hover:opacity-100 group-focus-visible:opacity-100">
      {children}
    </span>
  );
}

function Sidebar({ items, collapsed, onToggle }: { items: NavItem[]; collapsed: boolean; onToggle: () => void }) {
  const { user, ai, signOut } = useAuth();
  const assistant = useAssistant();
  const navigate = useNavigate();
  if (!user) return null;
  const toggle = (
    <button
      onClick={onToggle}
      aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
      aria-expanded={!collapsed}
      title={collapsed ? 'Expand menu' : 'Collapse menu'}
      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
    >
      {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
    </button>
  );
  return (
    <aside className={clsx('fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200 bg-white transition-[width] lg:flex', collapsed ? 'w-16' : 'w-60')}>
      {collapsed ? (
        <div className="flex flex-col items-center gap-2 py-4">
          <NavLink to="/" aria-label="EstateOS, Today">
            <img src="/favicon.svg" className="h-8 w-8" alt="" />
          </NavLink>
          {toggle}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 py-5 pl-5 pr-3">
          <Brand withTagline />
          {toggle}
        </div>
      )}
      <nav className={clsx('flex-1 space-y-0.5', collapsed ? 'px-2' : 'px-3')} aria-label="Main">
        {items.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              clsx(
                'group relative flex items-center gap-3 rounded-xl py-2 text-sm font-medium transition',
                collapsed ? 'justify-center px-0' : 'px-3',
                n.accent ? (isActive ? 'bg-gradient-to-r from-ai-50 to-brand-50 text-ai-700' : 'text-ai-700 hover:bg-ai-50') : isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )
            }
          >
            {n.icon}
            {collapsed ? <RailTip>{n.label}</RailTip> : n.label}
          </NavLink>
        ))}
      </nav>
      {collapsed ? (
        <div className="flex justify-center py-2">
          <button onClick={() => assistant.setOpen(true)} className="group relative rounded-xl bg-gradient-to-br from-ai-50 to-brand-50 p-2.5 text-ai-700 transition hover:from-ai-100 hover:to-brand-100">
            <Sparkles className="h-4 w-4" />
            <RailTip>Assistant{ai?.mode === 'offline' ? ' (offline)' : ''}</RailTip>
          </button>
        </div>
      ) : (
        <div className="m-3 rounded-2xl bg-gradient-to-br from-ai-50 to-brand-50 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-ai-700">
            <Sparkles className="h-3.5 w-3.5" /> Assistant {ai?.mode === 'offline' && <span className="font-normal text-slate-500">(offline)</span>}
          </p>
          <p className="mt-1 text-xs text-slate-600">Ask about leads, properties or your day. Press Ctrl/⌘ K.</p>
        </div>
      )}
      <div className={clsx('relative flex border-t border-slate-100', collapsed ? 'flex-col items-center gap-1 py-3' : 'items-center gap-2 px-4 py-3')}>
        <span title={collapsed ? `${user.name} · ${ROLE_LABEL[user.role]}` : undefined}>
          <Avatar name={user.name} />
        </span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
            <p className="text-xs text-slate-400">{ROLE_LABEL[user.role]}</p>
          </div>
        )}
        <SidebarSwitch wide={collapsed} />
        <button onClick={() => signOut().then(() => navigate('/login'))} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Sign out" aria-label="Sign out">
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}

function Brand({ withTagline }: { withTagline?: boolean }) {
  return (
    <NavLink to="/" className="flex shrink-0 items-center gap-2">
      <img src="/favicon.svg" className={withTagline ? 'h-8 w-8' : 'h-7 w-7'} alt="" />
      <span className={clsx(!withTagline && 'hidden sm:block')}>
        <span className="block text-sm font-bold tracking-tight text-slate-900">EstateOS</span>
        {withTagline && <span className="block text-[0.7333rem] text-slate-400">Sales & inventory</span>}
      </span>
    </NavLink>
  );
}

/** One box to ask the assistant or search anything. */
function AskBox({ short }: { short?: boolean }) {
  const assistant = useAssistant();
  const [q, setQ] = useState('');
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm focus-within:border-ai-500 focus-within:ring-2 focus-within:ring-ai-100"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) assistant.ask(q);
        else assistant.setOpen(true);
        setQ('');
      }}
    >
      <Search className="h-4 w-4 shrink-0 text-slate-400" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={short ? 'Ask or search…' : 'Ask or search — "2 BHK under 70 L in Porur", "leads without follow-ups"'}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
      />
      {!short && <kbd className="hidden rounded-md border border-slate-200 px-1.5 text-[0.6667rem] text-slate-400 sm:block">Ctrl K</kbd>}
    </form>
  );
}

function AssistantButton({ labelFrom }: { labelFrom: 'sm' | 'xl' }) {
  const assistant = useAssistant();
  const { ai } = useAuth();
  return (
    <button
      onClick={() => assistant.setOpen(!assistant.open)}
      aria-label="Assistant"
      title={ai?.mode === 'offline' ? 'Assistant (offline mode)' : 'Assistant'}
      className="flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-ai-600 to-brand-600 px-3 py-2 text-sm font-medium text-white shadow-sm"
    >
      <Sparkles className="h-4 w-4" />
      <span className={labelFrom === 'xl' ? 'hidden xl:inline' : 'hidden sm:inline'}>Assistant</span>
    </button>
  );
}

/** Avatar with a small menu: who you are, switch role (demo accounts), and sign out. */
function UserMenu() {
  const { user, ai, signOut } = useAuth();
  const switchable = useSwitchOptions();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!user) return null;
  return (
    <div ref={ref} className="relative hidden shrink-0 lg:block">
      <button onClick={() => setOpen(!open)} className="rounded-full p-0.5 transition hover:ring-2 hover:ring-slate-200" aria-label="Account" aria-expanded={open}>
        <Avatar name={user.name} />
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-60 rounded-2xl border border-slate-200 bg-white p-2 shadow-pop">
          <div className="flex items-center gap-2 px-2 py-2">
            <Avatar name={user.name} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-800">{user.name}</p>
              <p className="text-xs text-slate-400">{ROLE_LABEL[user.role]}</p>
            </div>
          </div>
          {ai?.mode === 'offline' && <p className="mx-2 mb-1 rounded-lg bg-amber-50 px-2 py-1 text-[0.7333rem] text-amber-800">Assistant is in offline mode</p>}
          {!!switchable.data?.length && (
            <div className="my-1 border-y border-slate-100 py-1">
              <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-500">
                <ArrowLeftRight className="h-3.5 w-3.5" /> Switch role
              </p>
              <RoleList onDone={() => setOpen(false)} />
            </div>
          )}
          <button onClick={() => signOut().then(() => navigate('/login'))} className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
            <LogOut className="h-4 w-4 text-slate-400" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Phones: the main sections as a bottom tab bar, for every role. */
function BottomBar({ items }: { items: NavItem[] }) {
  const { signOut } = useAuth();
  const switchable = useSwitchOptions();
  const [switching, setSwitching] = useState(false);
  const navigate = useNavigate();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden" aria-label="Main">
      {items
        .filter((n) => n.mobile)
        .map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => clsx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.7333rem] font-medium', isActive ? 'text-brand-700' : 'text-slate-500')}>
            {n.icon}
            {n.label}
          </NavLink>
        ))}
      {!!switchable.data?.length && (
        <button onClick={() => setSwitching(true)} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.7333rem] font-medium text-slate-500">
          <ArrowLeftRight className="h-[1.2rem] w-[1.2rem]" />
          Role
        </button>
      )}
      <button onClick={() => signOut().then(() => navigate('/login'))} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.7333rem] font-medium text-slate-500">
        <LogOut className="h-[1.2rem] w-[1.2rem]" />
        Sign out
      </button>
      <Modal open={switching} onClose={() => setSwitching(false)} title="Switch role">
        <RoleList onDone={() => setSwitching(false)} />
      </Modal>
    </nav>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Sidebar: a switch button beside sign-out; its list opens above the profile row (menu width when the sidebar is folded). Demo accounts only. */
function SidebarSwitch({ wide }: { wide?: boolean }) {
  const switchable = useSwitchOptions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (!switchable.data?.length) return null;
  return (
    <div ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog" className={clsx('rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700', open && 'bg-slate-100 text-slate-700')} title="Switch role">
        <ArrowLeftRight className="h-4 w-4" />
        <span className="sr-only">Switch role</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Switch role" className={clsx('absolute bottom-full z-40 mb-2 max-h-[70vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-pop', wide ? 'left-2 w-60' : 'left-3 right-3')}>
          <p className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-slate-500">
            <ArrowLeftRight className="h-3.5 w-3.5" /> Switch role
          </p>
          <RoleList onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
