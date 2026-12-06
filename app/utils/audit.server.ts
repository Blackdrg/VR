import prisma from "../db.server";

export async function recordAuditLog(params: {
  shopId?: string | null;
  tenantId?: string | null;
  actor: string;
  action: string;
  resource: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        shopId: params.shopId ?? null,
        tenantId: params.tenantId ?? null,
        actor: params.actor,
        action: params.action,
        resource: params.resource,
        metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
      },
    });
  } catch {
    // Audit logging must never break primary request flow
  }
}
