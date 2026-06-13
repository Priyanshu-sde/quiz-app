"use server";

import { z } from "zod";
import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { prisma } from "@/lib/prisma";
import { signIn, signOut } from "@/lib/auth";
import { RATING } from "@/lib/rating/config";

const signupSchema = z.object({
  userId: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(32)
    .regex(/^[a-zA-Z0-9_.-]+$/, "Letters, numbers, _ . - only"),
  name: z.string().min(1, "Name is required").max(80),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export type ActionState = { error?: string; ok?: boolean };

export async function signupAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = signupSchema.safeParse({
    userId: formData.get("userId"),
    name: formData.get("name"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { userId, name, password } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { userId } });
  if (existing) return { error: "Username already taken" };

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.create({
    data: {
      userId,
      name,
      passwordHash,
      rating: RATING.START,
      status: "PROVISIONAL",
    },
  });

  try {
    await signIn("credentials", {
      userId,
      password,
      redirectTo: "/dashboard",
    });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Account created — please log in." };
    throw e; // redirect throws — let it propagate
  }
  return { ok: true };
}

export async function loginAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    await signIn("credentials", {
      userId: formData.get("userId"),
      password: formData.get("password"),
      redirectTo: "/dashboard",
    });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Invalid username or password" };
    throw e;
  }
  return { ok: true };
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}
