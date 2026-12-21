import React from 'react';
import { 
  LayoutDashboard, 
  FileText, 
  Users, 
  CreditCard, 
  Landmark, 
  Bell, 
  Mail,
  Settings, 
  Shield, 
  X,
  UserCheck,
  Sparkles,
  Megaphone,
  KeyRound,
  Trophy
} from 'lucide-react';
import { SavingsWalletIcon } from '../icons/SavingsWalletIcon';
import { AdminSection } from './types';
import { APP_VERSION_DISPLAY } from '../../config/appVersion';

interface AdminSidebarProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  pendingRequestsCount: number;
  savingsQueueCount?: number;
  activeDebtsCount?: number;
  unreadNotificationsCount: number;
  failedEmailsCount?: number;
  activeAdsCount?: number;
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  adminName?: string;
  adminRole?: string;
  adminPhoto?: string;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeSection,
  onSelectSection,
  pendingRequestsCount,
  savingsQueueCount = 0,
  activeDebtsCount = 0,
  unreadNotificationsCount,
  failedEmailsCount = 0,
  activeAdsCount = 0,
  mobileMenuOpen,
  onCloseMobileMenu,
  adminName = 'Tahsin Ullah',
  adminRole = 'Founder & Chairman',
  adminPhoto
}) => {
  const navItems = [
    { id: 'dashboard' as AdminSection, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'requests' as AdminSection, label: 'Requests Queue', icon: FileText, badge: pendingRequestsCount },
    { id: 'savings' as AdminSection, label: 'Amanah Savings', icon: SavingsWalletIcon, badge: savingsQueueCount },
    { id: 'active_debts' as AdminSection, label: 'Active Debts', icon: UserCheck, badge: activeDebtsCount },
    { id: 'members' as AdminSection, label: 'Members', icon: Users },
    { id: 'transactions' as AdminSection, label: 'Transactions', icon: CreditCard },
    { id: 'reserve' as AdminSection, label: 'Reserve Pool', icon: Landmark },
    { id: 'deposits' as AdminSection, label: 'Deposits', icon: SavingsWalletIcon },
    { id: 'contributions' as AdminSection, label: 'Contributions', icon: Trophy },
    { id: 'ads' as AdminSection, label: 'Ad Control', icon: Megaphone, badge: activeAdsCount },
    { id: 'promotions' as AdminSection, label: 'Promotions', icon: Bell },
    { id: 'workforce' as AdminSection, label: 'AI Officers (2)', icon: Sparkles },
    { id: 'notifications' as AdminSection, label: 'Notifications', icon: Bell, badge: unreadNotificationsCount },
    { id: 'email_hub' as AdminSection, label: 'Email System', icon: Mail, badge: failedEmailsCount },
    { id: 'gateway' as AdminSection, label: 'Payment Gateway', icon: KeyRound },
    { id: 'settings' as AdminSection, label: 'Settings', icon: Settings },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#091022] border-r border-white/[0.08] w-60 select-none">
      {/* Brand Header */}
      <div className="p-4 border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Shield className="w-4 h-4 fill-amber-400/20 text-amber-400" />
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-wider text-amber-400 font-sans leading-none">T.U.T</div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase mt-1">Operations Desk</div>
          </div>
        </div>

        {/* Mobile close button */}
        <button
          onClick={onCloseMobileMenu}
          className="lg:hidden text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/5 cursor-pointer"
          aria-label="Close navigation menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation List */}
      <nav className="flex-1 px-2.5 py-3.5 space-y-1 overflow-y-auto custom-scrollbar">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = 
            activeSection === item.id || 
            (item.id === 'requests' && activeSection === 'request_detail') ||
            (item.id === 'members' && activeSection === 'member_profile');

          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobileMenu();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#132247] text-amber-300 border border-amber-500/35 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span className={`px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-bold rounded ${
                  isActive ? 'bg-amber-400 text-slate-950' : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                }`}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* User Footer Profile */}
      <div className="p-3 border-t border-[#152347]/80 bg-[#090F24]">
        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-[#0D1836]/60 border border-[#182C58]">
          <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-500 to-amber-300 p-[1.5px] shrink-0">
            {adminPhoto ? (
              <img src={adminPhoto} alt={adminName} className="w-full h-full object-cover rounded-full" />
            ) : (
              <div className="w-full h-full bg-[#0B132B] rounded-full flex items-center justify-center text-amber-400 font-bold text-[11px]">
                {adminName.charAt(0)}
              </div>
            )}
          </div>
          <div className="overflow-hidden min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-200 truncate">{adminName}</div>
            <div className="text-[10px] text-slate-400 truncate">{adminRole}</div>
          </div>
          <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" title="Online" />
        </div>
        <div className="mt-2 text-center text-[10px] font-mono text-slate-500">
          {APP_VERSION_DISPLAY}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar (Permanent) */}
      <aside className="hidden lg:flex shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div 
          className="lg:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
          onClick={onCloseMobileMenu}
        />
      )}

      {/* Mobile Drawer (Slide in) */}
      <div className={`lg:hidden fixed inset-y-0 left-0 z-50 transition-transform duration-300 transform ${
        mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
      }`}>
        {sidebarContent}
      </div>
    </>
  );
};
