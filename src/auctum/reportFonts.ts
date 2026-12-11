/** Fonts for PDF reports, bundled so reports work offline (cached by the service worker). */
import regularUrl from "./fonts/DejaVuSans.subset.ttf?url";
import boldUrl from "./fonts/DejaVuSans-Bold.subset.ttf?url";
import type { ReportFonts } from "./auditReport";

let fonts: Promise<ReportFonts> | null = null;

export function loadReportFonts(): Promise<ReportFonts> {
  fonts ??= (async () => {
    const [r, b] = await Promise.all([fetch(regularUrl), fetch(boldUrl)]);
    if (!r.ok || !b.ok) throw new Error("Report fonts are not available offline yet. Open the app once with a connection.");
    return { regular: new Uint8Array(await r.arrayBuffer()), bold: new Uint8Array(await b.arrayBuffer()) };
  })();
  fonts.catch(() => (fonts = null));
  return fonts;
}
