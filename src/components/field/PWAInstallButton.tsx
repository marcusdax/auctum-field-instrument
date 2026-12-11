import { useState } from "react";
import { Download } from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-11 items-center gap-1.5 border border-line-strong bg-elevated px-2.5 text-xs font-medium text-ink whitespace-nowrap shrink-0"
      >
        <Download className="size-3.5" strokeWidth={1.6} aria-hidden />
        <span>Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-11 items-center gap-1.5 border border-line-strong bg-elevated px-2.5 text-xs font-medium text-ink whitespace-nowrap shrink-0"
        >
          <Download className="size-3.5" strokeWidth={1.6} aria-hidden />
          <span>Add App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-4 sm:items-center">
            <div className="w-full max-w-sm border border-ink bg-paper p-5">
              <p className="eyebrow">Offline field install</p>
              <h3 className="wordmark mt-1 text-xl">Install Fieldwright on iOS</h3>
              <ol className="mt-3 space-y-2 text-sm text-ink-soft">
                <li>1. Tap the Safari Share icon at the bottom of the screen.</li>
                <li>2. Scroll and tap Add to Home Screen.</li>
                <li>3. Launch from your home screen for full-screen offline caching.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 min-h-11 w-full bg-ink px-4 text-sm font-medium text-paper"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
