import { Link, useLocation } from "wouter";
import { UserButton, useClerk } from "@clerk/react";
import { LayoutDashboard, FileText, Award, Upload, Settings, LogOut, Sparkles, BadgeCheck } from "lucide-react";
import { useGetMyOrganization, getGetMyOrganizationQueryKey } from "@workspace/api-client-react";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/templates", label: "Templates", icon: FileText },
  { href: "/generate", label: "Generate", icon: Sparkles },
  { href: "/certificates", label: "Certificates", icon: Award },
  { href: "/my-certificates", label: "My certificates", icon: BadgeCheck },
  { href: "/certificates/upload", label: "Upload CSV", icon: Upload },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { data: org } = useGetMyOrganization({
    query: { retry: false, queryKey: getGetMyOrganizationQueryKey() },
  });

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="w-64 bg-[#1a2b4c] text-white flex flex-col fixed inset-y-0 left-0 z-10">
        <div className="p-6">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 bg-[#f5b027] rounded flex items-center justify-center text-[#1a2b4c] font-bold text-xl">
              C
            </div>
            <span className="text-xl font-bold tracking-tight">CertStack</span>
          </div>
          {org && (
            <div className="mt-5 px-3 py-2 bg-white/10 rounded-lg">
              <p className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Organization</p>
              <p className="text-sm font-medium truncate" title={org.name}>{org.name}</p>
            </div>
          )}
        </div>

        <nav className="flex-1 px-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const active =
              location === item.href || location.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
                  active
                    ? "bg-[#f5b027] text-[#1a2b4c] font-semibold"
                    : "text-gray-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 flex items-center gap-3">
          <UserButton />
          <button
            onClick={() => signOut()}
            className="ml-auto p-2 text-gray-400 hover:text-white hover:bg-white/10 rounded-md transition-colors"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 pl-64">
        <div className="p-8 max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
