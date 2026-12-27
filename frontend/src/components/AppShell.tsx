"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clearStoredToken, type UserProfile } from "@/lib/api";

interface NavItem {
  label: string;
  href: string | null;
  phase: string | null;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", phase: null },
  { label: "Repositories", href: "/repositories", phase: null },
  { label: "Scan History", href: "/scans", phase: null },
  { label: "Vulnerabilities", href: "/vulnerabilities", phase: null },
  { label: "AI Workforce", href: "/agents", phase: null },
  { label: "Remediation", href: "/remediation", phase: null },
  { label: "Reports", href: "/reports", phase: null },
  { label: "Settings", href: null, phase: "Phase 8" },
];



interface AppShellProps {
  user: UserProfile;
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
}

export default function AppShell({
  user,
  title,
  headerRight,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const activeOrg = user.organizations[0];

  function handleSignOut() {
    clearStoredToken();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="hidden w-64 flex-col border-r border-slate-800 bg-slate-900/50 p-5 md:flex">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
            Sentinel
          </p>
          <p className="mt-1 text-xs text-slate-400">AI Security Workforce</p>
        </div>

        <nav className="mt-8 flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = item.href !== null && pathname === item.href;

            if (item.href) {
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm transition ${
                    isActive
                      ? "bg-cyan-500/15 font-medium text-cyan-300"
                      : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
                  }`}
                >
                  <span>{item.label}</span>
                </Link>
              );
            }

            return (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-500"
              >
                <span>{item.label}</span>
                {item.phase && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {item.phase}
                  </span>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 pt-4">
          <p className="truncate text-sm font-medium text-slate-200">
            {user.name}
          </p>
          <p className="truncate text-xs text-slate-400">{user.email}</p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-3 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-rose-500/60 hover:text-rose-300"
          >
            Sign Out
          </button>
        </div>
      </aside>

      <main className="flex-1 px-6 py-8 md:px-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
              {activeOrg ? `${activeOrg.name} · ${activeOrg.role}` : "Workspace"}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{title}</h1>
          </div>
          {headerRight && <div className="flex items-center gap-3">{headerRight}</div>}
        </header>

        <div className="mt-8">{children}</div>
      </main>
    </div>
  );
}
