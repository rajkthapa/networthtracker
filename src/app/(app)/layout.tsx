'use client';

import { useAuth } from '@/lib/auth-context';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AppProvider } from '@/lib/store';
import { SubscriptionProvider } from '@/lib/subscription-context';
import { ToastProvider } from '@/lib/toast-context';
import { DrilldownProvider } from '@/lib/drilldown-context';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { MobileNav } from '@/components/layout/MobileNav';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.push('/auth/login');
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-th-base">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-primary-500/20 border-t-primary-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-th-faint text-sm">Loading WealthPulse...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <AppProvider>
      <SubscriptionProvider>
        <ToastProvider>
          <DrilldownProvider>
          <div className="flex h-screen overflow-hidden bg-th-base print:block print:h-auto print:overflow-visible">
            <div className="contents print:hidden"><Sidebar /></div>
            <div className="flex-1 flex flex-col overflow-hidden print:block print:overflow-visible">
              <div className="contents print:hidden"><TopBar /></div>
              <main className="flex-1 overflow-y-auto pb-20 md:pb-6 px-4 md:px-8 pt-4 print:overflow-visible print:p-0">
                {children}
              </main>
            </div>
          </div>
          <div className="contents print:hidden"><MobileNav /></div>
          </DrilldownProvider>
        </ToastProvider>
      </SubscriptionProvider>
    </AppProvider>
  );
}
