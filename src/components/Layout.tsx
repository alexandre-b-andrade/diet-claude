import { NavLink, Outlet } from "react-router-dom";
import { LayoutDashboard, MessageCircle, NotebookPen, Settings } from "lucide-react";
import { useT, type Key } from "../i18n";
import { useCoachActivity } from "../lib/coachRuns";
import ReplyToast from "./ReplyToast";

const tabs: { to: string; label: Key; icon: typeof LayoutDashboard }[] = [
  { to: "/hoje", label: "nav.today", icon: LayoutDashboard },
  { to: "/chat", label: "nav.coach", icon: MessageCircle },
  { to: "/registros", label: "nav.records", icon: NotebookPen },
  { to: "/config", label: "nav.settings", icon: Settings },
];

export default function Layout() {
  const { t } = useT();
  const activity = useCoachActivity();
  return (
    <div className="flex h-full flex-col">
      <main className="flex-1 overflow-hidden">
        <Outlet />
      </main>
      <ReplyToast />
      <nav className="shrink-0 border-t border-stone-200 bg-white">
        <ul className="mx-auto flex max-w-2xl">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 py-2 text-xs ${
                    isActive ? "text-brand-700 font-medium" : "text-stone-500"
                  }`
                }
              >
                <span className="relative">
                  <Icon size={22} strokeWidth={1.75} />
                  {to === "/chat" && (activity.running || activity.unseen) && (
                    <span
                      className={`absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full border-2 border-white ${activity.running ? "animate-pulse bg-amber-500" : "bg-brand-600"}`}
                      aria-hidden="true"
                      data-activity={activity.running ? "running" : "unseen"}
                      title={activity.running ? "Coach respondendo" : "Nova resposta do coach"}
                    />
                  )}
                </span>
                {t(label)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
