import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { ApiError } from "../../api/client";
import {
  resubscribeEmailPreference,
  resolveEmailPreference,
  unsubscribeEmailPreference,
  type PayflowEmailPreferencePublic,
} from "../../api/publicEmailPreferences";
import { EMAIL_UNSUBSCRIBE_REASON_OPTIONS } from "../../lib/emailUnsubscribe";

function SuccessCheckIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-8 text-emerald-600"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="m8.2 12.3 2.5 2.5 5.2-5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MailOffIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-7 text-blue-600"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 7 9-7" />
      <path d="M15.2 3.8 19.2 7.8" strokeLinecap="round" />
      <path d="M19.2 3.8 15.2 7.8" strokeLinecap="round" />
    </svg>
  );
}

function PreferenceCard({ brand, children }: { brand?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#eef3f8] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-[440px] overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_18px_50px_-28px_rgba(15,23,42,0.55)]">
        <div className="bg-primary px-5 py-3.5 text-primary-foreground">
          <p className="text-[15px] font-semibold tracking-tight">{brand || "Email preferences"}</p>
        </div>
        <div className="px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

export function EmailPreferencesPage() {
  const { token = "" } = useParams<{ token: string }>();
  const [pref, setPref] = useState<PayflowEmailPreferencePublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [comment, setComment] = useState("");

  useEffect(() => {
    if (!token) {
      setError("This preference link is invalid.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setSelected("");
    setComment("");
    resolveEmailPreference(token)
      .then((res) => {
        if (!cancelled) setPref(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.detail : "Unable to load preferences");
          setPref(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleUnsubscribe() {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    const note = comment.trim();
    try {
      const res = await unsubscribeEmailPreference(token, {
        source: "preference_page",
        ...(selected ? { reasons: [selected] } : {}),
        ...(note ? { comment: note } : {}),
      });
      setPref({ ...res, subscribed: false });
      setSelected("");
      setComment("");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Unsubscribe failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleResubscribe() {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await resubscribeEmailPreference(token);
      setPref(res);
      setSelected("");
      setComment("");
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Resubscribe failed");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <PreferenceCard>
        <p className="text-sm text-slate-500">Loading preferences…</p>
      </PreferenceCard>
    );
  }

  if (error && !pref) {
    return (
      <PreferenceCard>
        <h1 className="text-[20px] font-semibold text-slate-900">Link unavailable</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{error}</p>
      </PreferenceCard>
    );
  }

  const brand = pref?.brand_name?.trim() || "";
  const subscribed = Boolean(pref?.subscribed);
  const collectReasons = pref?.collect_reasons !== false;
  const reasonOptions = pref?.reason_options?.length
    ? pref.reason_options
    : collectReasons
      ? EMAIL_UNSUBSCRIBE_REASON_OPTIONS
      : [];
  const showChecklist = subscribed && collectReasons && reasonOptions.length > 0;

  if (!subscribed) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f3f6fa] px-4 py-10">
        <div className="w-full max-w-[440px] rounded-2xl border border-slate-200/90 bg-white px-6 py-6 shadow-[0_16px_40px_-28px_rgba(15,23,42,0.45)]">
          <SuccessCheckIcon />
          <h1 className="mt-4 text-[18px] font-semibold leading-snug tracking-tight text-slate-900">
            You've been unsubscribed from email reminders
            {brand ? ` from ${brand}` : ""}.
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-slate-500">
            It may take a short time for this to take effect. You may still receive messages
            required by law, and other ways of contact are not affected.
          </p>
          {error ? <p className="mt-3 text-[13px] font-medium text-red-600">{error}</p> : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResubscribe()}
            className="mt-5 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-[15px] font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            {busy ? "Working…" : "Resubscribe"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <PreferenceCard brand={pref?.brand_name}>
      <MailOffIcon />
      <h1 className="mt-3 text-[22px] font-semibold tracking-tight text-slate-900">
        Unsubscribe from Emails
      </h1>
      <p className="mt-2 text-[14px] text-slate-700">{brand || "Email reminders"}</p>
      {pref?.email_masked ? (
        <p className="text-[14px] text-slate-500">{pref.email_masked}</p>
      ) : null}
      <p className="mt-3 text-[14px] leading-relaxed text-slate-700">
        {brand
          ? `You can unsubscribe from email reminders from ${brand}.`
          : "You can unsubscribe from these email reminders."}
      </p>

      {showChecklist ? (
        <fieldset disabled={busy} className="mt-5">
          <legend className="text-[14px] font-semibold text-slate-900">
            Reason <span className="font-normal text-slate-500">(optional)</span>
          </legend>
          <div className="mt-2.5 space-y-2">
            {reasonOptions.map((option) => (
              <label
                key={option.code}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50/50"
              >
                <input
                  type="radio"
                  name="unsubscribe-reason"
                  className="size-4 shrink-0 accent-blue-600"
                  checked={selected === option.code}
                  onChange={() => {
                    setSelected(option.code);
                    setError("");
                  }}
                />
                <span className="text-[14px] leading-snug text-slate-800">{option.label}</span>
              </label>
            ))}
          </div>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-[14px] font-semibold text-slate-900">
              Comments <span className="font-normal text-slate-500">(optional)</span>
            </span>
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              rows={3}
              disabled={busy}
              className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-[14px] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-60"
            />
          </label>
        </fieldset>
      ) : null}

      {error ? <p className="mt-3 text-[13px] font-medium text-red-600">{error}</p> : null}

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleUnsubscribe()}
        className="mt-4 w-full rounded-lg bg-blue-600 px-4 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
      >
        {busy ? "Working…" : "Confirm Unsubscribe"}
      </button>
      <p className="mt-3 text-[12px] leading-relaxed text-slate-400">
        This stops collection emails. It does not close your account or cancel a payment plan.
      </p>
    </PreferenceCard>
  );
}
