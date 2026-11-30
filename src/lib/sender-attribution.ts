import type { PayflowCommunication, PayflowDnsRecord, PayflowSenderIdentity } from "../types";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type SenderGate = {
  configured: boolean;
  verifiedPrimary: boolean;
};

export function isSenderEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim().toLowerCase());
}

export function domainOfEmail(value: string): string {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : "";
}

/** PayFlow API host + the real SendGrid event webhook path. */
export function sendgridWebhookUrl(): string {
  const base = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
  if (/^https?:\/\//i.test(base)) {
    const origin = base.replace(/\/api$/i, "");
    return `${origin}/webhooks/sendgrid`;
  }
  return "/webhooks/sendgrid";
}

export function verificationLabel(status: string | null | undefined): string {
  switch ((status || "").trim().toLowerCase()) {
    case "verified":
      return "Verified";
    case "dns_pending":
      return "DNS Pending";
    case "pending":
      return "Pending";
    case "failed":
      return "Failed";
    case "disabled":
      return "Disabled";
    case "verifying":
      return "Verifying";
    default:
      return status?.trim() || "Not configured";
  }
}

export function verificationTone(
  status: string | null | undefined,
): "success" | "warning" | "danger" | "info" | "neutral" {
  switch ((status || "").trim().toLowerCase()) {
    case "verified":
      return "success";
    case "failed":
      return "danger";
    case "dns_pending":
    case "pending":
    case "verifying":
      return "warning";
    default:
      return "neutral";
  }
}

export function dnsRecordValue(row: PayflowDnsRecord): string {
  return String(row.data ?? row.value ?? "").trim();
}

export function dnsRecordType(row: PayflowDnsRecord): string {
  return String(row.type || "CNAME").toUpperCase();
}

export function sortIdentities(rows: PayflowSenderIdentity[]): PayflowSenderIdentity[] {
  return [...rows].sort((a, b) => {
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    if (a.failover_order !== b.failover_order) return a.failover_order - b.failover_order;
    return a.id - b.id;
  });
}

export function hasVerifiedPrimary(rows: PayflowSenderIdentity[]): boolean {
  return rows.some(
    (row) => row.is_primary && row.is_enabled && row.verification_status === "verified",
  );
}

type FailoverSource = {
  restriction_reason?: string | null;
  from_failover?: boolean | null;
  events?: { label?: string | null; detail?: string | null }[] | null;
};

/** Failover is shown only when the API text or flag says it happened. */
export function failoverCue(source: FailoverSource): { active: boolean; detail: string | null } {
  if (source.from_failover === true) {
    return { active: true, detail: source.restriction_reason?.trim() || "Sent via failover" };
  }
  const reason = (source.restriction_reason || "").trim();
  if (/from failover/i.test(reason)) return { active: true, detail: reason };
  for (const event of source.events || []) {
    const blob = `${event.label || ""} ${event.detail || ""}`;
    if (/from failover|email_from_failover/i.test(blob)) {
      return { active: true, detail: (event.detail || event.label || reason || "").trim() || null };
    }
  }
  return { active: false, detail: null };
}

export function displayedFrom(comm: Pick<PayflowCommunication, "from_email" | "email_from" | "from_name" | "sender_name">): {
  email: string | null;
  name: string | null;
  /** `send` is the communication's own From. `profile` is the client email_from mirror. */
  source: "send" | "profile" | "none";
} {
  if (comm.from_email?.trim()) {
    return {
      email: comm.from_email.trim(),
      name: comm.from_name?.trim() || comm.sender_name?.trim() || null,
      source: "send",
    };
  }
  if (comm.email_from?.trim()) {
    return {
      email: comm.email_from.trim(),
      name: comm.sender_name?.trim() || null,
      source: "profile",
    };
  }
  return { email: null, name: null, source: "none" };
}

export function unsubscribeFromEmail(row: {
  from_email?: string | null;
  sender_email?: string | null;
}): string | null {
  return row.from_email?.trim() || row.sender_email?.trim() || null;
}

export function senderSetupIssue(issues?: string[] | null): string | null {
  return (
    (issues || []).find((message) =>
      /sendgrid|verified primary|from email|email from address/i.test(message),
    ) || null
  );
}
