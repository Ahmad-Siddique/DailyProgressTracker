import { AiShell } from "@/components/ai/ai-shell";
import { AuthGuard } from "@/components/auth/auth-guard";
import { OfflineProvider } from "@/components/pwa/offline-provider";
import { RegisterServiceWorker } from "@/components/pwa/register-sw";
import { SessionCacheGuard } from "@/components/pwa/session-cache-guard";
import { ReminderInbox } from "@/features/reminders/inbox";
import { DesktopSidebar, MobileTabBar } from "@/components/shell/nav";
import { QuickAdd } from "@/components/quick-add/quick-add";
import { ShellThemeSync } from "@/components/shell/shell-theme-sync";
import { ShellBootstrap } from "@/components/shell/shell-bootstrap";

/**
 * The frame holds no server data. Preferences arrive once from the client
 * profile query, so a route switch never waits on auth or a database read.
 */
export default function ShellLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <OfflineProvider>
      <ShellThemeSync />
      <ShellBootstrap />
      <RegisterServiceWorker />
      <SessionCacheGuard />
      <ReminderInbox />
      <div id="app-shell" className="flex min-h-screen w-full flex-col md:flex-row">
        <DesktopSidebar />
        <AiShell>
          <AuthGuard>{children}</AuthGuard>
        </AiShell>
        <MobileTabBar />
        <QuickAdd />
      </div>
    </OfflineProvider>
  );
}
