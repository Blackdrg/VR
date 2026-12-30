import { useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ui";
import { SaveBar } from "../components/SaveBar";
import { AppBanner, AppButton } from "../components/ui";
import { FieldError } from "../components/FieldError";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Link, redirect, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import {
  CheckCircle2,
  CreditCard,
  Download,
  FileCheck,
  History,
  Mail,
  Receipt,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import prisma from "../db.server";
import {
  PLAN_DETAILS,
  getCapForPlan,
  getManagedPricingUrl,
  syncShopSubscription,
} from "../services/billing.server";
import {
  calculateIndianGst,
  validateGstin,
} from "../services/tax-invoicing.server";
import { assertRole, resolveAdminContext } from "../utils/admin-session.server";
import { recordAuditLog } from "../utils/audit.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const { shop, tenantId, platform, admin } = ctx;

  if (admin) {
    try {
      await syncShopSubscription(admin, ctx.shopDomain);
    } catch (err) {
      console.warn("Subscription sync skipped:", err);
    }
  }

  const [tenant, members, auditLogs, lastTaxAudit] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        planTier: true,
        monthlyQuestionsUsed: true,
        monthlyQuestionCap: true,
        subscriptionStatus: true,
        supportEmail: true,
        retentionDays: true,
      },
    }),
    prisma.tenantMember.findMany({
      where: { tenantId },
      include: { user: { select: { id: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.auditLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.auditLog.findFirst({
      where: { tenantId, action: "TAX_PROFILE_UPDATED" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  let taxProfile = {
    gstin: "",
    businessName: "",
    businessAddress: "",
    billingCountry: "IN",
    billingStateCode: "27",
    lutArn: "",
  };
  if (lastTaxAudit?.metadataJson) {
    try {
      taxProfile = { ...taxProfile, ...JSON.parse(lastTaxAudit.metadataJson) };
    } catch {
      // ignore
    }
  }

  const rawPlanTier = (tenant?.planTier || shop.planTier || "PAUSED").toUpperCase();
  const displayPlanTier = rawPlanTier === "FREE" ? "PAUSED" : rawPlanTier;
  const effectiveStatus =
    rawPlanTier === "FREE" ? "PAUSED" : (tenant?.subscriptionStatus ?? "ACTIVE");

  const dataRequestLogs =
    ctx.role === "OWNER"
      ? await prisma.auditLog.findMany({
          where: { tenantId, action: "CUSTOMERS_DATA_REQUEST" },
          orderBy: { createdAt: "desc" },
          take: 20,
        })
      : [];
  const dataRequests = dataRequestLogs.map((r) => {
    let dueAt = "";
    let status = "PENDING";
    if (r.metadataJson) {
      try {
        const m = JSON.parse(r.metadataJson);
        if (typeof m.dueAt === "string") dueAt = m.dueAt;
        if (typeof m.status === "string") status = m.status;
      } catch {
        // ignore
      }
    }
    const isOverdue =
      status === "PENDING" && Boolean(dueAt) && new Date(dueAt).getTime() < Date.now();
    return {
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      dueAt,
      status,
      isOverdue,
    };
  });

  return {
    platform,
    userRole: ctx.role,
    dataRequests,
    currentUserId: ctx.userId,
    planTier: displayPlanTier,
    monthlyQuestionsUsed: tenant?.monthlyQuestionsUsed ?? shop.monthlyQuestionsUsed,
    monthlyQuestionCap:
      displayPlanTier === "PAUSED"
        ? 0
        : Math.max(
            tenant?.monthlyQuestionCap ?? 0,
            shop.monthlyQuestionCap ?? 0,
            getCapForPlan(displayPlanTier),
          ),
    subscriptionStatus: effectiveStatus,
    supportEmail: tenant?.supportEmail || shop.supportEmail || "",
    retentionDays: tenant?.retentionDays ?? 90,
    managedPricingUrl: platform === "SHOPIFY" ? getManagedPricingUrl(ctx.shopDomain) : null,
    plans: PLAN_DETAILS,
    members: members.map((m) => ({
      id: m.id,
      userId: m.userId,
      role: m.role,
      email: m.user.email,
    })),
    taxProfile,
    auditLogs: auditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      resource: a.resource,
      createdAt: a.createdAt.toISOString(),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  assertRole(ctx, ["OWNER", "ADMIN"]);
  const { shop, tenantId } = ctx;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "saveGeneral") {
    const supportEmail = String(formData.get("supportEmail") || "").trim();
    const retentionDays = Math.min(365, Math.max(7, Number(formData.get("retentionDays") || 90)));
    if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
      return { ok: false, message: "Please enter a valid support email." };
    }
    await Promise.all([
      prisma.tenant.update({
        where: { id: tenantId },
        data: { supportEmail: supportEmail || null, retentionDays },
      }),
      prisma.shop.update({
        where: { id: shop.id },
        data: { supportEmail: supportEmail || null },
      }),
    ]);
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "SETTINGS_UPDATED",
      resource: tenantId,
      metadata: { retentionDays },
    });
    return { ok: true, message: "Support email and retention policy saved." };
  }

  if (intent === "inviteMember") {
    assertRole(ctx, ["OWNER"]);
    const email = String(formData.get("email") || "").trim().toLowerCase();
    const role = String(formData.get("role") || "VIEWER");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, message: "Valid team member email is required." };
    }
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email },
    });
    await prisma.tenantMember.upsert({
      where: { tenantId_userId: { tenantId, userId: user.id } },
      update: { role },
      create: { tenantId, userId: user.id, role },
    });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "TEAM_MEMBER_INVITED",
      resource: user.id,
      metadata: { email, role },
    });
    return { ok: true, message: `Added ${email} as ${role}.` };
  }

  if (intent === "removeMember") {
    assertRole(ctx, ["OWNER"]);
    const memberId = String(formData.get("memberId") || "");
    const target = await prisma.tenantMember.findFirst({
      where: { id: memberId, tenantId },
    });
    if (!target) {
      return { ok: false, message: "Team member not found." };
    }
    if (ctx.userId && target.userId === ctx.userId) {
      return { ok: false, message: "You cannot remove yourself." };
    }
    if (target.role === "OWNER" || target.role === "ADMIN") {
      const adminCount = await prisma.tenantMember.count({
        where: { tenantId, role: { in: ["OWNER", "ADMIN"] } },
      });
      if (adminCount <= 1) {
        return { ok: false, message: "At least one Owner or Admin is required." };
      }
    }
    await prisma.tenantMember.delete({ where: { id: target.id } });
    await recordAuditLog({
      shopId: shop.id,
      tenantId,
      actor: ctx.userId ?? "merchant",
      action: "TEAM_MEMBER_REMOVED",
      resource: memberId,
    });
    return { ok: true, message: "Team member removed." };
  }

  if (intent === "saveTaxProfile") {
    const gstinRaw = String(formData.get("gstin") || "").trim();
    const businessName = String(formData.get("businessName") || "").trim();
    const businessAddress = String(formData.get("businessAddress") || "").trim();
    const billingCountry = String(formData.get("billingCountry") || "IN").trim().toUpperCase();
    const billingStateCode = String(formData.get("billingStateCode") || "27").trim();
    const lutArn = String(formData.get("lutArn") || "").trim();

    try {
      const validGstin = validateGstin(gstinRaw || null);
      const preview = calculateIndianGst({
        baseAmountInr: 2499,
        billingCountry,
        billingStateCode,
        buyerGstin: validGstin,
      });
      await recordAuditLog({
        shopId: shop.id,
        tenantId,
        actor: ctx.userId ?? "merchant",
        action: "TAX_PROFILE_UPDATED",
        resource: tenantId,
        metadata: {
          gstin: validGstin ?? "",
          businessName,
          businessAddress,
          billingCountry,
          billingStateCode,
          lutArn,
        },
      });
      return {
        ok: true,
        message: `Tax profile saved (${preview.taxType}, SAC ${preview.sacCode}).`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Invalid tax profile.",
      };
    }
  }

  if (intent === "hardDeleteTenant") {
    assertRole(ctx, ["OWNER"]);
    if (String(formData.get("confirmDelete") || "").trim() !== "DELETE") {
      return { ok: false, message: 'Type "DELETE" to confirm permanent deletion.' };
    }
    await prisma.tenant.delete({ where: { id: tenantId } });
    return redirect("/login");
  }

  return { ok: false, message: "Unknown action" };
};

const cardStyle: React.CSSProperties = {
  background: "var(--p-color-bg-surface)",
  border: "1px solid rgba(15, 23, 42, 0.09)",
  borderRadius: "10px",
  padding: "18px",
  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
};

export default function SettingsAndBillingPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [confirmText, setConfirmText] = useState("");
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [supportEmailInput, setSupportEmailInput] = useState(data.supportEmail ?? "");
  const [retentionDaysInput, setRetentionDaysInput] = useState(String(data.retentionDays ?? 90));

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) {
      queueMicrotask(() => setSettingsDirty(false));
    }
  }, [fetcher.state, fetcher.data]);
  const [pendingRemoveMember, setPendingRemoveMember] = useState<{
    id: string;
    email: string;
  } | null>(null);
  const [settingsTab, setSettingsTab] = useState<
    "plan" | "general" | "team" | "data" | "activity"
  >("plan");
  const usagePct = Math.min(
    100,
    Math.round(
      (data.monthlyQuestionsUsed / Math.max(1, data.monthlyQuestionCap)) * 100,
    ),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, color: "var(--p-color-text)" }}>
          Settings &amp; Billing
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
          Manage subscription &amp; AI credit usage, support email, team members, GSTIN tax profile, data retention, and activity logs.
        </p>
      </div>

      {data.userRole === "OWNER" &&
        data.dataRequests.some((r) => r.status === "PENDING") && (
          <AppBanner
            shell={data.platform === "SHOPIFY" ? "SHOPIFY" : "STANDALONE"}
            tone={
              data.dataRequests.some((r) => r.isOverdue) ? "critical" : "warning"
            }
            title={
              data.dataRequests.some((r) => r.isOverdue)
                ? "Overdue Customer Data Request"
                : "Open Customer Data Request"
            }
          >
            You have {data.dataRequests.filter((r) => r.status === "PENDING").length}{" "}
            pending GDPR/compliance data export request(s). Open the Data &amp; Privacy
            tab to download.
          </AppBanner>
        )}

      <div className="gimik-seg-tabs">
        {(
          [
            { id: "plan", label: "Plan & Usage", icon: CreditCard },
            { id: "general", label: "General & Tax", icon: Receipt },
            { id: "team", label: "Team", icon: Users },
            { id: "data", label: "Data & Privacy", icon: Download },
            { id: "activity", label: "Activity Log", icon: History },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSettingsTab(t.id)}
              className={`gimik-seg-tab${settingsTab === t.id ? " is-active" : ""}`}
            >
              <Icon size={14} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {fetcher.data?.message && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: fetcher.data.ok ? "var(--p-color-bg-surface-success)" : "var(--p-color-bg-surface-critical)",
            border: `1px solid ${fetcher.data.ok ? "var(--p-color-border-success)" : "var(--p-color-border-critical)"}`,
            color: fetcher.data.ok ? "var(--p-color-text-success)" : "var(--p-color-text)",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={15} />
          <span>{fetcher.data.message}</span>
        </div>
      )}

      {/* Plan & Credit Usage Meter */}
      {settingsTab === "plan" && (
      <section style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <CreditCard size={16} />
            <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
              Plan: {data.planTier} ({data.subscriptionStatus})
            </h2>
          </div>
          {data.managedPricingUrl ? (
            <a
              href={data.managedPricingUrl}
              target="_top"
              rel="noopener noreferrer"
              style={{
                padding: "8px 14px",
                borderRadius: "8px",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Manage Plan
            </a>
          ) : (
            <Link
              to="/pricing"
              style={{
                padding: "8px 14px",
                borderRadius: "8px",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Upgrade Plan
            </Link>
          )}
        </div>
        <div style={{ marginTop: "12px", fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
          AI Credits Used This Cycle: <strong>{data.monthlyQuestionsUsed.toLocaleString()}</strong> /{" "}
          <strong>{data.monthlyQuestionCap.toLocaleString()}</strong> ({usagePct}%)
        </div>
        <div style={{ height: "8px", background: "var(--p-color-bg-surface-secondary)", borderRadius: "999px", overflow: "hidden", marginTop: "8px" }}>
          <div style={{ height: "100%", width: `${usagePct}%`, background: usagePct > 85 ? "var(--p-color-text-warning)" : "var(--p-color-text)" }} />
        </div>
        <p style={{ margin: "10px 0 0", fontSize: "12.5px", color: "var(--p-color-text-secondary)" }}>
          Available plans: Pro ($29/mo · 3,000 AI credits) &amp; Growth ($49/mo · 8,000 AI credits) — 14-day free trial included.
        </p>
      </section>
      )}

      {settingsTab === "general" && (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: "16px", alignItems: "start" }}>
        {/* Support Email & Retention */}
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
            <Mail size={16} />
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
              Support Email &amp; Data Retention
            </h2>
          </div>
          <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <input type="hidden" name="intent" value="saveGeneral" />
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              Fallback Support Email
              <input
                type="email"
                name="supportEmail"
                value={supportEmailInput}
                onChange={(e) => {
                  setSupportEmailInput(e.target.value);
                  setSettingsDirty(true);
                }}
                placeholder="support@yourstore.com"
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              Question &amp; Chat Retention (days)
              <input
                type="number"
                name="retentionDays"
                min={7}
                max={365}
                value={retentionDaysInput}
                onChange={(e) => {
                  setRetentionDaysInput(e.target.value);
                  setSettingsDirty(true);
                }}
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <AppButton
              shell={data.platform === "SHOPIFY" ? "SHOPIFY" : "STANDALONE"}
              variant="primary"
              type="submit"
            >
              Save General Settings
            </AppButton>
          </fetcher.Form>
        </section>

        {/* GSTIN & Tax Profile */}
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
            <Receipt size={16} />
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
              GSTIN / Tax &amp; Billing Profile
            </h2>
          </div>
          <fetcher.Form method="post" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <input type="hidden" name="intent" value="saveTaxProfile" />
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              GSTIN (15-char, optional for India B2B)
              <input
                type="text"
                name="gstin"
                defaultValue={data.taxProfile.gstin}
                placeholder="27ABCDE1234F1Z5"
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              Legal Business Name
              <input
                type="text"
                name="businessName"
                defaultValue={data.taxProfile.businessName}
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <div className="gimik-2col-fields" style={{ gap: "8px" }}>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                Country (ISO)
                <input
                  type="text"
                  name="billingCountry"
                  maxLength={2}
                  defaultValue={data.taxProfile.billingCountry}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                State Code
                <input
                  type="text"
                  name="billingStateCode"
                  maxLength={2}
                  defaultValue={data.taxProfile.billingStateCode}
                  style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
                />
              </label>
            </div>
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              Business Address
              <input
                type="text"
                name="businessAddress"
                defaultValue={data.taxProfile.businessAddress}
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
              Export LUT ARN (optional — 0% tax exports)
              <input
                type="text"
                name="lutArn"
                defaultValue={data.taxProfile.lutArn}
                placeholder="AD270426001234X"
                style={{ width: "100%", marginTop: "4px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)", boxSizing: "border-box" }}
              />
            </label>
            <button
              type="submit"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                padding: "9px 14px",
                borderRadius: "8px",
                border: "none",
                background: "var(--p-color-text)",
                color: "var(--p-color-bg-surface)",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <FileCheck size={14} />
              Save Tax Profile
            </button>
          </fetcher.Form>
        </section>
      </div>
      )}

      {/* Team Members */}
      {settingsTab === "team" && (
      <section style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
          <Users size={16} />
          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
            Team Members ({data.members.length})
          </h2>
        </div>
        <fetcher.Form method="post" style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
          <input type="hidden" name="intent" value="inviteMember" />
          <input
            type="email"
            name="email"
            placeholder="teammate@yourstore.com"
            required
            style={{ flex: 1, minWidth: "200px", padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)" }}
          />
          <select name="role" defaultValue="ADMIN" style={{ padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-strong)" }}>
            <option value="ADMIN">ADMIN</option>
            <option value="VIEWER">VIEWER</option>
            <option value="OWNER">OWNER</option>
          </select>
          <button
            type="submit"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "8px 14px",
              borderRadius: "8px",
              border: "none",
              background: "var(--p-color-text)",
              color: "var(--p-color-bg-surface)",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <UserPlus size={14} />
            Add Member
          </button>
        </fetcher.Form>

        {data.members.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {data.members.map((m) => (
              <div
                key={m.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  borderRadius: "6px",
                  background: "var(--p-color-bg-surface-secondary)",
                }}
              >
                <div style={{ fontSize: "13px" }}>
                  <strong>{m.email}</strong> · <span style={{ color: "var(--p-color-text-secondary)" }}>{m.role}</span>
                </div>
                {m.userId !== data.currentUserId && (
                  <button
                    type="button"
                    onClick={() => setPendingRemoveMember({ id: m.id, email: m.email })}
                    style={{
                      padding: "4px 8px",
                      borderRadius: "6px",
                      border: "1px solid var(--p-color-border)",
                      background: "var(--p-color-bg-surface)",
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    Remove
                  </button>
                )}
                <ConfirmDialog
                  open={Boolean(pendingRemoveMember)}
                  title="Remove team member?"
                  description={
                    pendingRemoveMember
                      ? `${pendingRemoveMember.email} will immediately lose access to this workspace.`
                      : ""
                  }
                  confirmLabel="Remove member"
                  onConfirm={() => {
                    if (!pendingRemoveMember) return;
                    const id = pendingRemoveMember.id;
                    setPendingRemoveMember(null);
                    fetcher.submit(
                      { intent: "removeMember", memberId: id },
                      { method: "POST" },
                    );
                  }}
                  onCancel={() => setPendingRemoveMember(null)}
                />
              </div>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Self-Service Data Export & Hard Delete + Audit Log */}
      {settingsTab === "data" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {data.userRole === "OWNER" && (
          <section style={cardStyle}>
            <h2 style={{ margin: "0 0 8px", fontSize: "15px", fontWeight: 600 }}>
              Customer Data Requests (GDPR)
            </h2>
            {data.dataRequests.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
                No customer data requests recorded for this store.
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                {data.dataRequests.map((r) => (
                  <li
                    key={r.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid var(--p-color-border)",
                      fontSize: "13px",
                    }}
                  >
                    <div>
                      <strong>{r.status}</strong>
                      {r.isOverdue ? " (OVERDUE)" : ""} — Due:{" "}
                      {r.dueAt ? new Date(r.dueAt).toLocaleDateString() : "N/A"}
                    </div>
                    <a
                      href={`/app/export/customer-data?requestId=${encodeURIComponent(r.id)}`}
                      style={{ fontWeight: 600, color: "var(--p-color-text)" }}
                    >
                      Download Export
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
            <ShieldAlert size={16} color="var(--p-color-text-critical)" />
            <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
              Data Export &amp; Hard Delete
            </h2>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
            <a
              href="/privacy"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Terms of Service
            </a>
            <a
              href="/cookies"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Cookie Policy
            </a>
            <a
              href="/dpa"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              DPA
            </a>
            <a
              href="/subprocessors"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Subprocessors
            </a>
            <a
              href="/security"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Security
            </a>
            <a
              href="/support"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "12.5px", color: "var(--p-color-text-emphasis)" }}
            >
              Support
            </a>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
            <a
              href="/app/export/questions"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid var(--p-color-border-strong)",
                background: "var(--p-color-bg-surface)",
                color: "var(--p-color-text)",
                fontSize: "12.5px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Download size={13} />
              Export Q&amp;A CSV
            </a>
            <a
              href="/app/export/objections"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid var(--p-color-border-strong)",
                background: "var(--p-color-bg-surface)",
                color: "var(--p-color-text)",
                fontSize: "12.5px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Download size={13} />
              Export Objections CSV
            </a>
            <a
              href="/app/export/attribution"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid var(--p-color-border-strong)",
                background: "var(--p-color-bg-surface)",
                color: "var(--p-color-text)",
                fontSize: "12.5px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Download size={13} />
              Export Attribution CSV
            </a>
            <a
              href="/app/export/tenant"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid var(--p-color-border-strong)",
                background: "var(--p-color-bg-surface)",
                color: "var(--p-color-text)",
                fontSize: "12.5px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              <Download size={13} />
              Export Full Tenant JSON
            </a>
          </div>
          <fetcher.Form method="post" style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input type="hidden" name="intent" value="hardDeleteTenant" />
            <input
              type="text"
              name="confirmDelete"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder='Type "DELETE" to purge all store data'
              style={{ flex: 1, padding: "8px", borderRadius: "6px", border: "1px solid var(--p-color-border-critical)", fontSize: "12.5px" }}
            />
            <button
              type="submit"
              disabled={confirmText !== "DELETE"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "8px 12px",
                borderRadius: "8px",
                border: "none",
                background: confirmText === "DELETE" ? "var(--p-color-text-critical)" : "var(--p-color-border)",
                color: confirmText === "DELETE" ? "var(--p-color-bg-surface)" : "var(--p-color-text-disabled)",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: confirmText === "DELETE" ? "pointer" : "not-allowed",
              }}
            >
              <Trash2 size={13} />
              Hard Delete
            </button>
          </fetcher.Form>
        </section>
        </div>
      )}

      {settingsTab === "activity" && (
        <section style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "14px" }}>
            <History size={16} color="var(--p-color-bg-fill-brand)" />
            <h2 style={{ margin: 0, fontSize: "15.5px", fontWeight: 700 }}>
              Activity Log
            </h2>
          </div>
          {data.auditLogs.length === 0 ? (
            <p style={{ margin: 0, fontSize: "13px", color: "var(--p-color-text-secondary)" }}>
              No audit events recorded yet.
            </p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "420px", overflowY: "auto", fontSize: "13px" }}>
              {data.auditLogs.map((a) => {
                const actionLabels: Record<string, string> = {
                  OBJECTION_PINNED_AS_FAQ: "Pinned Objection as FAQ",
                  PDP_PATCH_APPLIED: "Applied 1-Click PDP Patch",
                  SETTINGS_UPDATED: "Updated General Settings",
                  TAX_PROFILE_UPDATED: "Updated Tax & GSTIN Profile",
                  HELPDESK_CONFIGURED: "Configured Helpdesk Handoff",
                  WHATSAPP_CONFIGURED: "Configured WhatsApp Cloud API",
                  API_KEY_ROTATED: "Rotated Publishable API Key",
                  ALLOWED_ORIGINS_UPDATED: "Updated Allowed Origins",
                  TEAM_MEMBER_INVITED: "Invited Team Member",
                  TEAM_MEMBER_REMOVED: "Removed Team Member",
                  WIDGET_SDK_PREFS_UPDATED: "Updated Widget SDK Preferences",
                  WIDGET_IMPRESSION_BATCH: "Recorded Storefront Impressions",
                  TENANT_CREATED: "Store Workspace Created",
                  AI_INSTRUCTIONS_UPDATED: "Updated AI Brain Instructions",
                  AI_ANSWER_PINNED: "Pinned AI Studio Answer",
                };
                const label =
                  actionLabels[a.action] ??
                  a.action
                    .toLowerCase()
                    .replace(/_/g, " ")
                    .replace(/\b\w/g, (c) => c.toUpperCase());
                return (
                <li
                  key={a.id}
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid var(--p-color-bg-surface-secondary)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", fontWeight: 600, color: "var(--p-color-text)" }}>
                    <span style={{ width: "26px", height: "26px", borderRadius: "999px", background: "var(--p-color-bg-surface-info)", color: "var(--p-color-bg-fill-brand)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <History size={13} />
                    </span>
                    {label}
                  </span>
                  <span style={{ color: "var(--p-color-text-secondary)", whiteSpace: "nowrap", flexShrink: 0, fontSize: "12px", fontVariantNumeric: "tabular-nums" }}>
                    {new Date(a.createdAt).toLocaleString()}
                  </span>
                </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      <FieldError message={fetcher.data && !fetcher.data.ok ? fetcher.data.message : null} />
      <SaveBar
        shell={data.platform === "SHOPIFY" ? "SHOPIFY" : "STANDALONE"}
        dirty={settingsDirty}
        saving={fetcher.state !== "idle"}
        onSave={() => {
          fetcher.submit(
            {
              intent: "saveGeneral",
              supportEmail: supportEmailInput,
              retentionDays: retentionDaysInput,
            },
            { method: "POST" },
          );
        }}
        onDiscard={() => {
          setSupportEmailInput(data.supportEmail ?? "");
          setRetentionDaysInput(String(data.retentionDays ?? 90));
          setSettingsDirty(false);
        }}
      />
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
