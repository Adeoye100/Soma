import React, { useRef, useState } from 'react';
import { User } from '@supabase/supabase-js';
import { Menu } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { Page1Studio } from './Page1Studio';
import { Page2Analytics } from './Page2Analytics';
import { Page3History } from './Page3History';
import { Page4Library } from './Page4Library';
import { Page5Marketplace } from './Page5Marketplace';
import { Page6Wallet } from './Page6Wallet';
import { DashboardView, UploadedFileRecord } from './types';
import { ExamConfig, ExamResult, Question } from '../../types';
import AppIcon from '../AppIcon';
import { DirectionalSlide } from '@/components/ui/motion-primitives';

const VIEW_ORDER: DashboardView[] = ['studio', 'marketplace', 'wallet', 'analytics', 'history', 'library'];

interface DashboardLayoutProps {
  user: User;
  history: ExamResult[];
  activeView?: DashboardView;
  onSelectView?: (view: DashboardView) => void;
  onExamStart: (questions: Question[], config: ExamConfig) => void;
  onViewResult: (result: ExamResult) => void;
  onClearHistory: () => void;
  onLogout: () => void;
  onOpenProfileSettings: () => void;
  onOpenInfoModal: () => void;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  user,
  history,
  activeView,
  onSelectView,
  onExamStart,
  onViewResult,
  onClearHistory,
  onLogout,
  onOpenProfileSettings,
  onOpenInfoModal,
}) => {
  const [internalView, setInternalView] = useState<DashboardView>('studio');
  const currentView = activeView ?? internalView;
  const prevViewRef = useRef<DashboardView>(currentView);
  const [viewDirection, setViewDirection] = useState<1 | -1>(1);
  const setCurrentView = (next: DashboardView) => {
    const prevIdx = VIEW_ORDER.indexOf(prevViewRef.current);
    const nextIdx = VIEW_ORDER.indexOf(next);
    if (prevIdx !== -1 && nextIdx !== -1 && nextIdx !== prevIdx) {
      setViewDirection(nextIdx > prevIdx ? 1 : -1);
    }
    prevViewRef.current = next;
    setInternalView(next);
    if (onSelectView) {
      onSelectView(next);
    }
  };
  const [studioVisitKey, setStudioVisitKey] = useState<number>(0);
  const [studioSeed, setStudioSeed] = useState<UploadedFileRecord | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const userName = user.user_metadata?.full_name || user.email?.split('@')[0] || 'Learner';
  const avatarUrl = `https://api.dicebear.com/10.x/triangles/svg?seed=${encodeURIComponent(userName)}`;

  const handleSelectView = (v: DashboardView) => {
    if (v === 'studio') {
      setStudioVisitKey((prev) => prev + 1);
      setStudioSeed(null);
    }
    setCurrentView(v);
    setMobileMenuOpen(false);
  };

  const handleStartExamFromTopicOrFile = (file?: UploadedFileRecord) => {
    setStudioSeed(file ?? null);
    setStudioVisitKey((prev) => prev + 1);
    setCurrentView('studio');
    setMobileMenuOpen(false);
  };

  const handleFileUploaded = (file: UploadedFileRecord) => {
    // Handled in storage and state
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-base text-text-1 selection:bg-text-1/20 selection:text-text-1">
      {/* Desktop Collapsible Sidebar (Borrowing UI-sample.png context) */}
      <div className="hidden md:flex h-full shrink-0 z-20">
        <Sidebar
          currentView={currentView}
          onSelectView={handleSelectView}
          user={user}
          onLogout={onLogout}
          onOpenProfileSettings={onOpenProfileSettings}
          onOpenInfoModal={onOpenInfoModal}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
        />
      </div>

      {/* Mobile Drawer Navigation Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#1e1e1c]/70 backdrop-blur-sm md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Mobile Drawer */}
      <div
        className={`fixed top-0 bottom-0 left-0 w-64 z-50 md:hidden transform transition-transform duration-300 ease-spring ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar
          currentView={currentView}
          onSelectView={handleSelectView}
          user={user}
          onLogout={onLogout}
          onOpenProfileSettings={onOpenProfileSettings}
          onOpenInfoModal={onOpenInfoModal}
          collapsed={false}
          onToggleCollapse={() => setMobileMenuOpen(false)}
        />
      </div>

      {/* Main Content Pane */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-base">
        {/* Mobile Top Header */}
        <header className="flex md:hidden items-center justify-between px-4 h-14 border-b border-border bg-surface-1 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex size-9 items-center justify-center rounded-none text-text-2 hover:text-text-1 hover:bg-surface-2 hover:border-foreground/40 border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
              aria-label="Open navigation menu"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2">
              <AppIcon className="size-7 shrink-0" />
              <span
                className="font-['Preospe'] text-lg font-bold tracking-tight text-text-1"
                style={{ fontFamily: "'Preospe', sans-serif" }}
              >
                Somma
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenProfileSettings}
            aria-label="Open account settings"
            className="inline-flex size-9 items-center justify-center rounded-none border border-border bg-surface-2 hover:border-foreground/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation"
          >
            <img src={avatarUrl} alt={userName} width={28} height={28} className="size-7 bg-surface-3" />
          </button>
        </header>

        {/* Scrollable View Container with direction-aware slide transitions */}
        <main
          className={`flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 md:p-8 flex flex-col ${
            currentView === 'studio' ? 'justify-center items-center' : ''
          }`}
        >
          <DirectionalSlide
            slideKey={currentView}
            direction={viewDirection}
            distance={20}
            className={currentView === 'studio' ? 'w-full flex flex-col items-center' : 'w-full'}
          >
            {currentView === 'studio' && (
              <Page1Studio
                key={`studio-${studioVisitKey}`}
                user={user}
                onExamStart={onExamStart}
                onFileUploaded={handleFileUploaded}
                initialMaterial={studioSeed ?? undefined}
                onOpenMarketplace={() => handleSelectView('marketplace')}
                onOpenWallet={() => handleSelectView('wallet')}
              />
            )}

            {currentView === 'marketplace' && (
              <Page5Marketplace
                onExamStart={onExamStart}
                onCreateNewExam={() => handleSelectView('studio')}
              />
            )}

            {currentView === 'wallet' && <Page6Wallet history={history} />}

            {currentView === 'analytics' && <Page2Analytics history={history} userId={user.id} />}

            {currentView === 'history' && (
              <Page3History
                userId={user.id}
                history={history}
                onViewResult={onViewResult}
                onClearHistory={onClearHistory}
                onStartNewExam={handleStartExamFromTopicOrFile}
              />
            )}

            {currentView === 'library' && <Page4Library userId={user.id} />}
          </DirectionalSlide>
        </main>
      </div>
    </div>
  );
};

export default DashboardLayout;
