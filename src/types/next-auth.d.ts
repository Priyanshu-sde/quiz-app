import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    userId?: string;
  }
  interface Session {
    user: {
      id: string;
      userId?: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    username?: string;
  }
}
