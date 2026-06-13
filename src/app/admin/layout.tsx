import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BookOpen, FileQuestion, LayoutDashboard, ListTree, Shield } from "lucide-react";

const NAV = [
  { href: "/admin", label: "Overview", icon: Shield },
  { href: "/admin/subjects", label: "Subjects", icon: BookOpen },
  { href: "/admin/topics", label: "Topics", icon: ListTree },
  { href: "/admin/questions", label: "Questions", icon: FileQuestion },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  return (
    <div className="relative min-h-screen">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/70 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="size-5 text-primary" />
            <span className="font-display text-lg font-bold">Admin</span>
            <Badge variant="muted">control plane</Badge>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard">
              <LayoutDashboard className="size-4" /> App
            </Link>
          </Button>
        </div>
      </header>

      <div className="container grid gap-8 py-8 md:grid-cols-[200px_1fr]">
        <nav className="flex gap-2 overflow-x-auto md:flex-col">
          {NAV.map((n) => (
            <Button key={n.href} asChild variant="ghost" size="sm" className="justify-start">
              <Link href={n.href}>
                <n.icon className="size-4" /> {n.label}
              </Link>
            </Button>
          ))}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
