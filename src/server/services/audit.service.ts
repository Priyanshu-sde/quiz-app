import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export async function audit(args: {
  adminId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  await prisma.auditLog.create({
    data: {
      adminId: args.adminId ?? null,
      action: args.action,
      entityType: args.entityType,
      entityId: args.entityId ?? null,
      metadata: (args.metadata as Prisma.InputJsonValue | undefined) ?? undefined,
    },
  });
}
