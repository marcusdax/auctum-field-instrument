import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  Building2,
  CheckCircle2,
  Cloud,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { downloadTextFile } from "@/field/chain";
import {
  loadUserCompanyProfileFromFirestore,
  signInWithGoogleAccount,
  signOutAccount,
  subscribeAuth,
  syncUserCompanyProfileToFirestore,
} from "@/field/firebase";
import { jobById } from "@/field/model";
import { useField } from "@/field/store";

type SettingsTab = "profile" | "integrations" | "email";

type ServerHealthStatus = {
  ok: boolean;
  hasGeminiKey: boolean;
  hasMapsKey?: boolean;
  hasEmailWebhook?: boolean;
};

export function SettingsAccountDrawer({
  open,
  initialTab = "profile",
  onClose,
}: {
  open: boolean;
  initialTab?: SettingsTab;
  onClose: () => void;
}) {
  const field = useField();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);

  // Compose email state
  const activeJob = jobById(field.activeJobId, field.customJobs);
  const [emailTo, setEmailTo] = useState(field.userCompanyProfile.companyEmail || "desk@auctum.atlas");
  const [emailCc, setEmailCc] = useState("");
  const [emailSubject, setEmailSubject] = useState(`${activeJob.code} · Roof Inspection Dossier (${activeJob.address})`);
  const [emailBody, setEmailBody] = useState(
    `Attached survey summary for ${activeJob.code} (${activeJob.address}, ${activeJob.place}).\nInspector: ${field.userCompanyProfile.inspectorName} (${field.userCompanyProfile.companyName}).`,
  );

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    return subscribeAuth((nextUser) => {
      setUser(nextUser);
      if (nextUser?.email && !useField.getState().userCompanyProfile.replyToEmail) {
        useField.getState().updateUserCompanyProfile({
          replyToEmail: nextUser.email,
          inspectorName: nextUser.displayName || useField.getState().userCompanyProfile.inspectorName,
        });
      }
      if (nextUser?.emailVerified && useField.getState().online) {
        void loadUserCompanyProfileFromFirestore(nextUser)
          .then((remote) => {
            if (remote) {
              useField.getState().updateUserCompanyProfile(remote);
            }
          })
          .catch(() => {});
      }
    });
  }, []);

  useEffect(() => {
    if (!open || !field.online) return;
    fetch("/api/health")
      .then((r) => (r.ok ? (r.json() as Promise<ServerHealthStatus>) : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => {});
  }, [open, field.online]);

  useEffect(() => {
    setEmailSubject(`${activeJob.code} · Roof Inspection Dossier (${activeJob.address})`);
  }, [activeJob.code, activeJob.address]);

  if (!open) return null;

  const profile = field.userCompanyProfile;
  const settings = field.integrationSettings;
  const queuedEmails = field.emailOutbox.filter((e) => e.status === "queued" || e.status === "error");

  const handleSignIn = async () => {
    setAuthBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const signed = await signInWithGoogleAccount();
      setStatusMsg(`Signed in as ${signed.email || signed.displayName}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCloudProfileSave = async () => {
    if (!user || !field.online) {
      setStatusMsg("Profile saved locally on device. Sign in online to sync to cloud.");
      return;
    }
    setSyncBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      await syncUserCompanyProfileToFirestore(user, profile);
      setStatusMsg("User & company profile saved locally and synced to Firestore.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to sync profile to Firestore.");
    } finally {
      setSyncBusy(false);
    }
  };

  const handleQueueOrSendEmail = async () => {
    setErrorMsg("");
    setStatusMsg("");
    if (!emailTo.trim() || !emailTo.includes("@")) {
      setErrorMsg("Enter a valid recipient email address.");
      return;
    }
    const created = await field.queueEmail({
      to: emailTo.trim(),
      cc: emailCc.trim(),
      subject: emailSubject.trim() || `${activeJob.code} Inspection Summary`,
      body: emailBody.trim(),
      jobCode: activeJob.code,
      attachmentKind: "general",
      attachmentNames: [`${activeJob.code.toLowerCase()}-summary.json`],
    });
    if (created.status === "queued") {
      setStatusMsg(`Email queued offline for ${created.to}. It will dispatch automatically when signal returns.`);
    } else {
      setStatusMsg(created.dispatchDetail || `Email processed for ${created.to}.`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40"
      role="dialog"
      aria-modal="true"
      aria-label="Account, Company & Email Settings"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-ink bg-paper text-ink shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line bg-paper-warm px-4 py-3">
          <div>
            <p className="eyebrow text-oxblood">Fieldwright settings &amp; identity</p>
            <h2 className="wordmark text-xl">Login, Company &amp; Email Queue</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex min-h-11 min-w-11 items-center justify-center border border-line-strong bg-paper text-ink"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Auth Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated px-4 py-2.5 text-xs">
          {user ? (
            <>
              <div className="min-w-0">
                <span className="eyebrow block text-[10px] text-verified">Authenticated Inspector</span>
                <span className="truncate font-medium text-ink">{user.displayName || user.email}</span>
                {user.email && <span className="ml-1.5 text-sage">({user.email})</span>}
              </div>
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex min-h-9 items-center gap-1 border border-line-strong bg-paper px-2.5 text-xs text-ink"
              >
                <LogOut className="size-3.5" aria-hidden />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <>
              <span className="text-sage">Sign in with Google to pair Auctum.atlas templates &amp; cloud profiles.</span>
              <button
                type="button"
                disabled={!field.online || authBusy}
                onClick={() => void handleSignIn()}
                className="inline-flex min-h-9 items-center gap-1.5 bg-ink px-3 text-xs font-medium text-paper disabled:opacity-40"
              >
                <LogIn className="size-3.5" aria-hidden />
                <span>{authBusy ? "Signing in..." : "Sign in"}</span>
              </button>
            </>
          )}
        </div>

        {/* Sub Tabs */}
        <div className="grid grid-cols-3 border-b border-line bg-paper">
          <button
            type="button"
            onClick={() => setTab("profile")}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 border-r border-line px-2 text-xs font-medium ${
              tab === "profile" ? "bg-ink text-paper" : "text-ink"
            }`}
          >
            <Building2 className="size-3.5" aria-hidden />
            <span>User &amp; Co.</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("integrations")}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 border-r border-line px-2 text-xs font-medium ${
              tab === "integrations" ? "bg-ink text-paper" : "text-ink"
            }`}
          >
            <KeyRound className="size-3.5" aria-hidden />
            <span>Keys &amp; Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("email")}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-xs font-medium ${
              tab === "email" ? "bg-ink text-paper" : "text-ink"
            }`}
          >
            <Mail className="size-3.5" aria-hidden />
            <span>Email ({queuedEmails.length})</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {statusMsg && (
            <p className="flex items-center gap-1.5 border border-verified bg-elevated px-3 py-2 text-xs text-verified">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>{statusMsg}</span>
            </p>
          )}
          {errorMsg && (
            <p className="border border-oxblood bg-elevated px-3 py-2 text-xs text-oxblood">{errorMsg}</p>
          )}

          {tab === "profile" && (
            <div className="space-y-4">
              <section className="border border-line p-3 space-y-3">
                <p className="eyebrow">Inspector credentials (auto-fills forms &amp; PDF reports)</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-sage">
                    Full Name
                    <input
                      type="text"
                      value={profile.inspectorName}
                      onChange={(e) => field.updateUserCompanyProfile({ inspectorName: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Title / Role
                    <input
                      type="text"
                      value={profile.inspectorTitle}
                      onChange={(e) => field.updateUserCompanyProfile({ inspectorTitle: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    License / Cert ID
                    <input
                      type="text"
                      value={profile.licenseId}
                      onChange={(e) => field.updateUserCompanyProfile({ licenseId: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Inspector Phone
                    <input
                      type="tel"
                      value={profile.inspectorPhone}
                      onChange={(e) => field.updateUserCompanyProfile({ inspectorPhone: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage sm:col-span-2">
                    Reply-To Email
                    <input
                      type="email"
                      value={profile.replyToEmail}
                      onChange={(e) => field.updateUserCompanyProfile({ replyToEmail: e.target.value })}
                      placeholder="inspector@company.com"
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                </div>
              </section>

              <section className="border border-line p-3 space-y-3">
                <p className="eyebrow">Company / firm masthead</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-sage sm:col-span-2">
                    Company Name
                    <input
                      type="text"
                      value={profile.companyName}
                      onChange={(e) => field.updateUserCompanyProfile({ companyName: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage sm:col-span-2">
                    Office / Dispatch Address
                    <input
                      type="text"
                      value={profile.companyAddress}
                      onChange={(e) => field.updateUserCompanyProfile({ companyAddress: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Company Dispatch Email
                    <input
                      type="email"
                      value={profile.companyEmail}
                      onChange={(e) => field.updateUserCompanyProfile({ companyEmail: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Company Phone
                    <input
                      type="tel"
                      value={profile.companyPhone}
                      onChange={(e) => field.updateUserCompanyProfile({ companyPhone: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage sm:col-span-2">
                    Report Footer &amp; Legal Disclaimer
                    <textarea
                      rows={2}
                      value={profile.reportDisclaimer}
                      onChange={(e) => field.updateUserCompanyProfile({ reportDisclaimer: e.target.value })}
                      className="mt-1 w-full border border-line-strong bg-paper p-2 text-xs text-ink"
                    />
                  </label>
                </div>
              </section>

              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleCloudProfileSave()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 bg-ink px-4 text-xs font-medium text-paper disabled:opacity-40"
              >
                <Cloud className="size-4" aria-hidden />
                <span>
                  {syncBusy
                    ? "Syncing profile..."
                    : user && field.online
                      ? "Save & Sync Profile to Cloud"
                      : "Save Profile Offline"}
                </span>
              </button>
            </div>
          )}

          {tab === "integrations" && (
            <div className="space-y-4">
              <section className="border border-line bg-elevated p-3 space-y-2.5">
                <p className="eyebrow">Server-managed API keys &amp; service health</p>
                <p className="text-xs text-sage">
                  Platform API credentials (Gemini multimodal inference, Google Maps Platform, and SMTP relay webhooks) are provisioned securely in server environment variables and never stored in browser inputs.
                </p>
                <div className="grid gap-2 pt-1 text-xs sm:grid-cols-2">
                  <div className="border border-line bg-paper p-2.5">
                    <span className="eyebrow block text-[10px]">Gemini AI Proxy</span>
                    <span className={`stat font-medium ${health?.hasGeminiKey ? "text-verified" : "text-review"}`}>
                      {health ? (health.hasGeminiKey ? "● Configured on Server" : "○ Key Not Set") : "Checking..."}
                    </span>
                  </div>
                  <div className="border border-line bg-paper p-2.5">
                    <span className="eyebrow block text-[10px]">Google Maps Platform</span>
                    <span
                      className={`stat font-medium ${
                        health?.hasMapsKey || Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
                          ? "text-verified"
                          : "text-review"
                      }`}
                    >
                      {health?.hasMapsKey || Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
                        ? "● Active Client + Weather Key"
                        : "○ Vector Offline Fallback"}
                    </span>
                  </div>
                  <div className="border border-line bg-paper p-2.5">
                    <span className="eyebrow block text-[10px]">Email Dispatch Relay</span>
                    <span className="stat font-medium text-teal">
                      {health?.hasEmailWebhook ? "● Webhook Connected" : "● Queue + .eml Archive"}
                    </span>
                  </div>
                  <div className="border border-line bg-paper p-2.5">
                    <span className="eyebrow block text-[10px]">Firebase Custody Rules</span>
                    <span className="stat font-medium text-verified">● Verified UID Isolation</span>
                  </div>
                </div>
              </section>

              <section className="border border-line p-3 space-y-3">
                <p className="eyebrow">Auctum.atlas device pairing &amp; behavior</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs text-sage">
                    Atlas Workspace ID
                    <input
                      type="text"
                      value={settings.atlasWorkspaceId}
                      onChange={(e) => field.updateIntegrationSettings({ atlasWorkspaceId: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Paired Handset Tag
                    <input
                      type="text"
                      value={settings.pairedDeviceTag}
                      onChange={(e) => field.updateIntegrationSettings({ pairedDeviceTag: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage sm:col-span-2">
                    Atlas Relay Endpoint URL
                    <input
                      type="url"
                      value={settings.atlasEndpointUrl}
                      onChange={(e) => field.updateIntegrationSettings({ atlasEndpointUrl: e.target.value })}
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Masternex.os Local Edge Gateway
                    <input
                      type="url"
                      value={settings.masternexEndpointUrl}
                      onChange={(e) => field.updateIntegrationSettings({ masternexEndpointUrl: e.target.value })}
                      placeholder="http://127.0.0.1:11434/v1"
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    Masternex / Edge Model ID
                    <input
                      type="text"
                      value={settings.masternexModelId}
                      onChange={(e) => field.updateIntegrationSettings({ masternexModelId: e.target.value })}
                      placeholder="qwen2.5-vl-7b-instruct"
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                </div>

                <div className="space-y-2 border-t border-line pt-2 text-xs">
                  <label className="flex min-h-9 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.autoDispatchEmails}
                      onChange={(e) => field.updateIntegrationSettings({ autoDispatchEmails: e.target.checked })}
                      className="size-4 accent-ink"
                    />
                    <span>Automatically flush queued emails when online connectivity returns</span>
                  </label>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.autoSyncOnOnline}
                      onChange={(e) => field.updateIntegrationSettings({ autoSyncOnOnline: e.target.checked })}
                      className="size-4 accent-ink"
                    />
                    <span>Automatically flush Atlas outbox items upon reconnect</span>
                  </label>
                  <label className="flex min-h-9 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.hapticSoundEnabled}
                      onChange={(e) => field.updateIntegrationSettings({ hapticSoundEnabled: e.target.checked })}
                      className="size-4 accent-ink"
                    />
                    <span>Enable tactile audio feedback alongside vibration during Vault verification</span>
                  </label>
                </div>
              </section>
            </div>
          )}

          {tab === "email" && (
            <div className="space-y-4">
              <section className="border border-line p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="eyebrow">Compose / queue email</p>
                  <span className={`stamp ${field.online ? "text-verified" : "text-review"}`}>
                    {field.online ? "Online · Immediate Dispatch" : "Offline · Queues Till Signal"}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-xs text-sage">
                    To
                    <input
                      type="email"
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      placeholder="adjuster@carrier.com"
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                  <label className="block text-xs text-sage">
                    CC
                    <input
                      type="email"
                      value={emailCc}
                      onChange={(e) => setEmailCc(e.target.value)}
                      placeholder="optional@company.com"
                      className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                    />
                  </label>
                </div>
                <label className="block text-xs text-sage">
                  Subject
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="mt-1 min-h-10 w-full border border-line-strong bg-paper px-2.5 text-sm text-ink"
                  />
                </label>
                <label className="block text-xs text-sage">
                  Message
                  <textarea
                    rows={3}
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    className="mt-1 w-full border border-line-strong bg-paper p-2 text-xs text-ink"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleQueueOrSendEmail()}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 bg-ink px-4 text-xs font-medium text-paper"
                >
                  <Send className="size-4" aria-hidden />
                  <span>{field.online ? "Send Email Now" : "Queue Email Offline Till Signal Returns"}</span>
                </button>
              </section>

              <section className="border border-line p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow">Email dispatch queue ({field.emailOutbox.length})</p>
                  {queuedEmails.length > 0 && (
                    <button
                      type="button"
                      disabled={!field.online || field.flushingEmails}
                      onClick={() => void field.flushEmailOutbox()}
                      className="inline-flex min-h-9 items-center gap-1.5 border border-ink bg-elevated px-2.5 text-xs font-medium text-ink disabled:opacity-40"
                    >
                      <RefreshCw className={`size-3.5 ${field.flushingEmails ? "animate-spin" : ""}`} aria-hidden />
                      <span>
                        {field.online
                          ? `Flush ${queuedEmails.length} Queued`
                          : "Offline · Waiting"}
                      </span>
                    </button>
                  )}
                </div>

                {field.emailOutbox.length === 0 ? (
                  <p className="border-t border-line pt-2.5 text-xs text-sage">
                    No queued or sent emails yet. Any report or form emailed while offline sits here automatically until online.
                  </p>
                ) : (
                  <ul className="divide-y divide-line border-t border-line">
                    {field.emailOutbox.map((item) => (
                      <li key={item.id} className="py-2.5 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-ink truncate">{item.subject}</p>
                            <p className="stat text-[11px] text-sage">
                              To: {item.to} · {item.jobCode}
                            </p>
                          </div>
                          <span
                            className={`stamp shrink-0 ${
                              item.status === "dispatched"
                                ? "text-verified"
                                : item.status === "prepared_eml"
                                  ? "text-teal"
                                  : item.status === "error"
                                    ? "text-oxblood"
                                    : "text-review"
                            }`}
                          >
                            {item.status === "queued"
                              ? "Queued"
                              : item.status === "prepared_eml"
                                ? "EML Ready"
                                : item.status === "dispatched"
                                  ? "Dispatched"
                                  : "Error"}
                          </span>
                        </div>
                        {item.dispatchDetail && <p className="text-[11px] text-sage">{item.dispatchDetail}</p>}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {item.emlContent && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadTextFile(
                                  `${item.jobCode.toLowerCase()}-dispatch.eml`,
                                  item.emlContent!,
                                  "message/rfc822",
                                )
                              }
                              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-elevated px-2 text-[11px] text-ink"
                            >
                              <Download className="size-3" aria-hidden />
                              <span>Download .eml</span>
                            </button>
                          )}
                          <a
                            href={`mailto:${encodeURIComponent(item.to)}?subject=${encodeURIComponent(item.subject)}&body=${encodeURIComponent(item.body)}`}
                            className="inline-flex min-h-8 items-center border border-line-strong px-2 text-[11px] text-teal"
                          >
                            Open Mail App
                          </a>
                          <button
                            type="button"
                            onClick={() => field.removeEmail(item.id)}
                            aria-label="Remove queued email"
                            className="ml-auto p-1 text-sage hover:text-oxblood"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
