import { useState } from "react";
import { Link2, Link2Off, RefreshCw, ScanLine, ShieldAlert } from "lucide-react";
import type { SupportedLang } from "@/auctum/i18n";
import { t } from "@/auctum/i18n";
import { usePlotWalk } from "@/auctum/plotStore";
import { modeNames, roleName, topicName } from "@/auctum/persona";
import { useSyncStatus } from "@/auctum/syncStatus";

const btn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-line-strong bg-elevated px-3 text-sm disabled:opacity-40";
const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap border border-ink bg-ink px-3 text-sm text-paper disabled:opacity-40";
const input = "mt-1 block min-h-11 w-full border border-line-strong bg-paper px-3 text-ink";

type Detector = { detect: (img: ImageBitmap) => Promise<Array<{ rawValue: string }>> };

/**
 * Connect this phone to the AUCTUM platform with a code from the desk, and show what the
 * connection is doing: role, records waiting, desk messages, and a revoked state if it happens.
 */
export default function ConnectPanel({ lang }: { lang: SupportedLang }) {
  const sync = useSyncStatus();
  const plots = usePlotWalk();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const hasDetector = typeof window !== "undefined" && "BarcodeDetector" in window;

  if (!sync.link) {
    return (
      <section className="border border-line-strong p-4" aria-labelledby="connect-title">
        <p className="eyebrow">{t(lang, "connectEyebrow")}</p>
        <h2 id="connect-title" className="mt-1 text-lg font-semibold text-ink">
          {t(lang, "connectTitle")}
        </h2>
        <p className="mt-1 text-sm text-sage">{t(lang, "connectIntro")}</p>
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void sync.pair(code, label).then((ok) => ok && setCode(""));
          }}
        >
          <label className="text-sm">
            {t(lang, "connectCodeLabel")}
            <input
              className={`${input} stat uppercase tracking-wider`}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="AUCT-7KQ2-M9XD"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {hasDetector && (
            <label className={`${btn} cursor-pointer self-start`}>
              <ScanLine className="size-4" aria-hidden /> {t(lang, "connectScan")}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setScanNote(null);
                  try {
                    const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
                    const found = await new Ctor({ formats: ["qr_code"] }).detect(await createImageBitmap(f));
                    if (found[0]) setCode(found[0].rawValue);
                    else setScanNote(t(lang, "connectScanMiss"));
                  } catch {
                    setScanNote(t(lang, "connectScanMiss"));
                  }
                }}
              />
            </label>
          )}
          <label className="text-sm">
            {t(lang, "connectLabelLabel")}
            <input className={input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="DL-HANDSET-019" maxLength={80} />
            <span className="mt-1 block text-xs text-sage">{t(lang, "connectLabelHint")}</span>
          </label>
          <button type="submit" className={`${btnPrimary} self-start`} disabled={sync.pairing || !code.trim() || !sync.online}>
            <Link2 className="size-4" aria-hidden /> {sync.pairing ? t(lang, "connectBusy") : t(lang, "connectButton")}
          </button>
          {!sync.online && <p className="text-xs text-review">{t(lang, "connectOffline")}</p>}
          {scanNote && <p className="text-xs text-review">{scanNote}</p>}
          {sync.pairError && (
            <div role="alert" className="border border-oxblood p-3 text-sm">
              <p className="font-semibold text-ink">{sync.pairError.reason}</p>
              <p className="mt-1 text-ink-soft">{sync.pairError.remedy}</p>
              <p className="stat mt-1 text-xs text-sage">{sync.pairError.code}</p>
            </div>
          )}
        </form>
      </section>
    );
  }

  const link = sync.link;
  const waiting = sync.queuedPlotIds.length;
  return (
    <section className={`border p-4 ${sync.revoked ? "border-oxblood" : "border-verified"}`} aria-labelledby="connect-title">
      <p className="eyebrow">{t(lang, "connectEyebrow")}</p>
      <h2 id="connect-title" className="mt-1 text-lg font-semibold text-ink">
        {sync.revoked ? t(lang, "connectRevokedTitle") : `${t(lang, "connectConnectedAs")} ${roleName(link.actorRole, lang)}`}
      </h2>
      {sync.revoked ? (
        <p role="alert" className="mt-1 flex gap-2 text-sm text-oxblood">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {t(lang, "connectRevokedBody")}
        </p>
      ) : (
        <p className="mt-1 text-sm text-sage">
          {link.label} · {new Date(link.pairedAt).toLocaleDateString()} · {modeNames(link.allowedModes, lang)}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-sage">{t(lang, "connectWaiting")}</dt>
          <dd className={`stat text-lg ${waiting ? "text-review" : "text-verified"}`}>{waiting}</dd>
        </div>
        <div>
          <dt className="text-xs text-sage">{t(lang, "connectSent")}</dt>
          <dd className="stat text-lg text-ink">{sync.syncedPlotIds.length}</dd>
        </div>
        <div>
          <dt className="text-xs text-sage">{t(lang, "connectLastSync")}</dt>
          <dd className="stat text-sm text-ink">{sync.lastFlushedAt ? new Date(sync.lastFlushedAt).toLocaleString() : "—"}</dd>
        </div>
      </dl>
      {sync.flushError && <p className="mt-2 text-sm text-review">{sync.flushError}</p>}
      {sync.inbox.length > 0 && (
        <div className="mt-3 border border-line p-3">
          <p className="text-xs font-semibold text-ink">{t(lang, "connectInbox")}</p>
          <ul className="mt-1 space-y-1 text-xs text-ink-soft">
            {sync.inbox.map((m) => (
              <li key={m.id}>
                {topicName(m.topic, lang)}
                {m.createdAt ? <span className="stat text-sage"> · {new Date(m.createdAt).toLocaleString()}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={sync.revoked || sync.flushing || !sync.online || waiting === 0 || plots.status !== "ready"}
          onClick={() => void sync.flushPlots(plots.sealed, { onlyQueued: true }).catch(() => {})}
        >
          <RefreshCw className="size-4" aria-hidden /> {sync.flushing ? t(lang, "connectSending") : t(lang, "connectSendNow")}
        </button>
        {confirmUnpair ? (
          <>
            <button type="button" className={`${btn} border-oxblood text-oxblood`} onClick={() => void sync.unpair().then(() => setConfirmUnpair(false))}>
              <Link2Off className="size-4" aria-hidden /> {t(lang, "connectUnpairConfirm")}
            </button>
            <button type="button" className={btn} onClick={() => setConfirmUnpair(false)}>
              {t(lang, "connectCancel")}
            </button>
          </>
        ) : (
          <button type="button" className={btn} onClick={() => setConfirmUnpair(true)}>
            <Link2Off className="size-4" aria-hidden /> {t(lang, "connectUnpair")}
          </button>
        )}
      </div>
      {confirmUnpair && <p className="mt-2 text-xs text-sage">{t(lang, "connectUnpairHint")}</p>}
    </section>
  );
}
