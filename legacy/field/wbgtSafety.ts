export type WbgtRiskTier = {
  deckTempF: number;
  wbgtEstF: number;
  tier: "normal" | "caution" | "high" | "extreme";
  workRestCycle: string;
  hydrationRate: string;
  advisory: string;
};

/**
 * PubMed / NIOSH ISO-7243 inspired Roof Deck Heat Stress & Steep-Slope Ergonomics calculator.
 * Accounts for solar loading on dark asphalt/slate vs reflective white TPO membranes and steep-slope PPE heat burden.
 */
export function calculateRoofDeckWbgt(opts: {
  ambientF: number;
  humidityPct: number;
  roofClass: string;
  pitchRise: number;
}): WbgtRiskTier {
  const isTpo = /tpo|low slope|white/i.test(opts.roofClass);
  const deckOffsetF = isTpo ? 7 : 15; // Dark shingles run ~15°F hotter at deck microclimate than weather stations
  const deckTempF = Math.round(opts.ambientF + deckOffsetF);

  // Simplified Stull-derived field WBGT approximation for outdoor solar work with harness PPE (+2°F above 7:12)
  const ppePenalty = opts.pitchRise >= 7 ? 2.5 : 0.8;
  const wbgtEstF = Number(
    (0.7 * (opts.ambientF - (100 - opts.humidityPct) * 0.14) + 0.3 * deckTempF + ppePenalty).toFixed(1),
  );

  if (wbgtEstF >= 88) {
    return {
      deckTempF,
      wbgtEstF,
      tier: "extreme",
      workRestCycle: "15 min roof / 45 min shaded rest",
      hydrationRate: "1.2 qt/hr + electrolytes",
      advisory:
        "NIOSH Extreme Heat Strain: Severe slip/balance impairment risk on slope. Pause non-urgent climbing or use buddy-check tie-off.",
    };
  }
  if (wbgtEstF >= 84) {
    return {
      deckTempF,
      wbgtEstF,
      tier: "high",
      workRestCycle: "30 min roof / 30 min shaded rest",
      hydrationRate: "1.0 qt/hr cool water + electrolytes",
      advisory:
        "High WBGT Load: PPE harness raises core strain; enforce timed shade cooling between perimeter sweeps.",
    };
  }
  if (wbgtEstF >= 79) {
    return {
      deckTempF,
      wbgtEstF,
      tier: "caution",
      workRestCycle: "45 min roof / 15 min rest",
      hydrationRate: "1.0 qt/hr cool water",
      advisory:
        "Moderate Roof Microclimate Load: Monitor crew posture & hydration while capturing ridge/valley keyframes.",
    };
  }
  return {
    deckTempF,
    wbgtEstF,
    tier: "normal",
    workRestCycle: "Continuous · standard breaks",
    hydrationRate: "0.75 qt/hr water",
    advisory: "Normal Thermal Operating Envelope: Standard steep-slope & ladder protocols apply.",
  };
}

export type BatteryGuardState = {
  supported: boolean;
  levelPct: number | null;
  charging: boolean;
  throttleSuggested: boolean;
};

export async function readBatteryGuard(): Promise<BatteryGuardState> {
  if (typeof navigator === "undefined") {
    return { supported: false, levelPct: null, charging: false, throttleSuggested: false };
  }
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (!nav.getBattery) {
    return { supported: false, levelPct: null, charging: false, throttleSuggested: false };
  }
  try {
    const bat = await nav.getBattery();
    const levelPct = Math.round(bat.level * 100);
    return {
      supported: true,
      levelPct,
      charging: bat.charging,
      throttleSuggested: !bat.charging && levelPct <= 22,
    };
  } catch {
    return { supported: false, levelPct: null, charging: false, throttleSuggested: false };
  }
}

export async function acquireScreenWakeLock(): Promise<{ active: boolean; release: () => Promise<void> }> {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
    return { active: false, release: async () => {} };
  }
  try {
    const sentinel = await (
      navigator as Navigator & { wakeLock: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }
    ).wakeLock.request("screen");
    return {
      active: true,
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // ignore already released
        }
      },
    };
  } catch {
    return { active: false, release: async () => {} };
  }
}
