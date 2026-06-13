import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { logoutAction } from "@/server/actions/auth.actions";
import { Button } from "@/components/ui/button";
import { BarChart3, LayoutDashboard, LogOut, Network, Shield } from "lucide-react";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const username = (session.user as { userId?: string }).userId ?? session.user.name;
  const isAdmin = Boolean((session.user as { isAdmin?: boolean }).isAdmin);

  return (
    <div className="relative min-h-screen">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-6">
            <Link href="/dashboard" className="flex items-center gap-2">
              <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground font-display font-bold">
                A
              </div>
              <span className="font-display text-lg font-bold tracking-tight">Ascent</span>
            </Link>
            <nav className="hidden items-center gap-1 sm:flex">
              <Button asChild variant="ghost" size="sm">
                <Link href="/dashboard">
                  <LayoutDashboard className="size-4" /> Dashboard
                </Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/knowledge">
                  <Network className="size-4" /> Knowledge
                </Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/analytics">
                  <BarChart3 className="size-4" /> Analytics
                </Link>
              </Button>
              {isAdmin && (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/admin">
                    <Shield className="size-4" /> Admin
                  </Link>
                </Button>
              )}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden font-mono text-sm text-muted-foreground sm:block">
              @{username}
            </span>
            <form action={logoutAction}>
              <Button variant="outline" size="sm" type="submit">
                <LogOut className="size-4" /> Log out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="container py-8">{children}</main>
    </div>
  );
}
