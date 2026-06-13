import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export interface SessionUser {
  id: string;
  userId?: string;
  name?: string | null;
  isAdmin?: boolean;
}

/** The current session user (shape includes our custom `isAdmin` claim), or null. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  return (session?.user as SessionUser | undefined) ?? null;
}

/** True only for authenticated users flagged `isAdmin`. Use to hide admin UI. */
export async function isAdmin(): Promise<boolean> {
  const user = await getSessionUser();
  return Boolean(user?.isAdmin);
}

/**
 * Backend guard for admin-only work (server actions, admin pages/layout).
 * Sends signed-out users to /login and non-admins to /dashboard, then returns
 * the verified admin user. Throwing/redirecting here is the authority — never
 * rely on UI hiding alone.
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user?.id) redirect("/login");
  if (!user.isAdmin) redirect("/dashboard");
  return user;
}
