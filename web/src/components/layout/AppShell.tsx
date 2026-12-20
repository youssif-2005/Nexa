import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { BottomNav, MobileNavDrawer } from './MobileNav';
import { AssistantFab, AssistantPanel } from './Assistant';
import { CommandPalette } from './CommandPalette';

export function AppShell() {
  return (
    <div className="flex min-h-dvh bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[var(--content-max)] flex-1 px-4 pb-24 pt-6 outline-none sm:px-6 md:pb-10 lg:px-8">
          <Outlet />
        </main>
      </div>
      <MobileNavDrawer />
      <BottomNav />
      <AssistantFab />
      <AssistantPanel />
      <CommandPalette />
    </div>
  );
}
