import { useCallback, useEffect, useState } from "react";
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { AlertTriangle, CloudRain, ExternalLink, Flame, Map as MapIcon, Plus, RefreshCw, Satellite } from "lucide-react";
import type { Fix, Job } from "@/field/model";
import { createGoogleThermalTileUrl, type MapLayerMode } from "@/field/thermalMap";

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

type AdvancedMarkerInstance = NonNullable<ReturnType<typeof useAdvancedMarkerRef>[1]>;

type WeatherAlertItem = {
  id: string;
  title: string;
  eventType: string;
  severity: string;
  urgency: string;
  areaDesc: string;
  headline: string;
  instruction: string;
  expires: string | null;
  polygons: Array<Array<{ lat: number; lng: number }>>;
  dataSource: {
    name: string;
    authorityUri: string;
  };
};

type WeatherConditions = {
  temperatureF: number | null;
  windSpeed: string;
  windDirection: string;
  shortForecast: string;
  precipProbability: number | null;
  sourceName: string;
  sourceUri: string;
};

type ParcelWeatherResponse = {
  lat: number;
  lng: number;
  checkedAt: string;
  radarProvider: string;
  conditions: WeatherConditions | null;
  alerts: WeatherAlertItem[];
};

function ParcelMarker({
  job,
  active,
  sealed,
  onSelect,
}: {
  job: Job;
  active: boolean;
  sealed: boolean;
  onSelect: (job: Job, marker: AdvancedMarkerInstance) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const background = sealed ? "#27693b" : active ? "#17231d" : job.isCustom ? "#1a6666" : "#8c2f22";

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: job.lat, lng: job.lon }}
      title={`${job.code} · ${job.address}`}
      zIndex={active ? 1000 : sealed ? 500 : 100}
      onClick={() => {
        if (marker) onSelect(job, marker);
      }}
    >
      <Pin
        background={background}
        borderColor="#f1f2ea"
        glyphColor="#f1f2ea"
        glyphText={job.code.replace("FW-", "")}
        scale={active ? 1.15 : 0.95}
      />
    </AdvancedMarker>
  );
}

function MapsInner({
  jobs,
  activeId,
  sealedIds,
  fix,
  onPick,
  onCreatePin,
}: {
  jobs: Job[];
  activeId: string;
  sealedIds: string[];
  fix: Fix;
  onPick: (id: string) => void;
  onCreatePin: (coords: { mapX: number; mapY: number; lat: number; lon: number }) => void;
}) {
  const status = useApiLoadingStatus();
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const coreLib = useMapsLibrary("core");

  const activeJob = jobs.find((j) => j.id === activeId) ?? jobs[0]!;
  const [layerMode, setLayerMode] = useState<MapLayerMode>("hybrid");
  const [thermalBase, setThermalBase] = useState<"hybrid" | "roadmap">("hybrid");
  const [pinMode, setPinMode] = useState(false);
  const [radarOn, setRadarOn] = useState(false);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const [weatherData, setWeatherData] = useState<ParcelWeatherResponse | null>(null);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [weatherRefreshNonce, setWeatherRefreshNonce] = useState(0);
  const [infoJob, setInfoJob] = useState<Job | null>(null);
  const [infoAnchor, setInfoAnchor] = useState<AdvancedMarkerInstance | null>(null);

  const effectiveMapTypeId = layerMode === "vector" ? "roadmap" : layerMode === "hybrid" ? "hybrid" : thermalBase;
  const thermalOn = layerMode === "thermal";

  const handleMarkerSelect = useCallback(
    (job: Job, marker: AdvancedMarkerInstance) => {
      setInfoJob(job);
      setInfoAnchor(marker);
      onPick(job.id);
    },
    [onPick],
  );

  // Mount / unmount Ironbow Thermal Infrared tile overlay (ImageMapType)
  useEffect(() => {
    if (!thermalOn || !map || !mapsLib || !coreLib) return;

    const thermalLayer = new mapsLib.ImageMapType({
      name: "Thermal IR Overlay",
      alt: "Roof surface thermal delta & moisture signature",
      tileSize: new coreLib.Size(256, 256),
      maxZoom: 21,
      minZoom: 4,
      opacity: 0.68,
      getTileUrl: (coord: { x: number; y: number } | null, zoom: number) => {
        if (!coord || zoom < 4 || zoom > 21) return "";
        const maxTile = 1 << zoom;
        const x = ((coord.x % maxTile) + maxTile) % maxTile;
        const y = coord.y;
        if (y < 0 || y >= maxTile) return "";
        return createGoogleThermalTileUrl(zoom, x, y, jobs);
      },
    });

    map.overlayMapTypes.insertAt(0, thermalLayer);

    return () => {
      const layers = map.overlayMapTypes.getArray();
      const idx = layers.indexOf(thermalLayer);
      if (idx >= 0) {
        map.overlayMapTypes.removeAt(idx);
      }
    };
  }, [thermalOn, map, mapsLib, coreLib, jobs]);

  // Mount / unmount live precipitation radar tile overlay (ImageMapType)
  useEffect(() => {
    if (!radarOn || !map || !mapsLib || !coreLib) return;

    const radarLayer = new mapsLib.ImageMapType({
      name: "NEXRAD Precipitation Radar",
      alt: "NOAA / IEM NEXRAD Base Reflectivity",
      tileSize: new coreLib.Size(256, 256),
      maxZoom: 18,
      minZoom: 3,
      opacity: 0.72,
      getTileUrl: (coord: { x: number; y: number } | null, zoom: number) => {
        if (!coord || zoom < 3 || zoom > 18) return "";
        const maxTile = 1 << zoom;
        const x = ((coord.x % maxTile) + maxTile) % maxTile;
        const y = coord.y;
        if (y < 0 || y >= maxTile) return "";
        return `/api/weather/radar/${zoom}/${x}/${y}.png`;
      },
    });

    const insertIdx = map.overlayMapTypes.getLength();
    map.overlayMapTypes.insertAt(insertIdx, radarLayer);

    return () => {
      const layers = map.overlayMapTypes.getArray();
      const idx = layers.indexOf(radarLayer);
      if (idx >= 0) {
        map.overlayMapTypes.removeAt(idx);
      }
    };
  }, [radarOn, map, mapsLib, coreLib]);

  // Fetch active storm warnings & parcel hourly conditions when radar is toggled on
  useEffect(() => {
    if (!radarOn) return;
    let cancelled = false;
    setWeatherLoading(true);
    setWeatherError("");

    fetch(`/api/weather/parcel?lat=${encodeURIComponent(activeJob.lat)}&lng=${encodeURIComponent(activeJob.lon)}`)
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`Weather check returned HTTP ${resp.status}`);
        }
        return (await resp.json()) as ParcelWeatherResponse;
      })
      .then((data) => {
        if (cancelled) return;
        setWeatherData(data);
        setSelectedAlertId((prev) => {
          if (prev && data.alerts.some((a) => a.id === prev)) return prev;
          return data.alerts[0]?.id ?? null;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setWeatherError(err instanceof Error ? err.message : "Failed to load active storm warnings.");
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [radarOn, activeJob.id, activeJob.lat, activeJob.lon, weatherRefreshNonce]);

  // Render active NWS / Weather API warning polygons over Google Map
  useEffect(() => {
    if (!radarOn || !map || !mapsLib || !weatherData?.alerts?.length) return;

    const overlays: Array<{ setMap: (m: null) => void }> = [];

    for (const alert of weatherData.alerts) {
      const isSevere = alert.severity === "EXTREME" || alert.severity === "SEVERE";
      const isSelected = alert.id === selectedAlertId;
      const strokeColor = isSevere ? "#8c2f22" : "#9b6400";
      const fillColor = isSevere ? "#8c2f22" : "#c58b1f";

      for (const ring of alert.polygons) {
        if (ring.length < 3) continue;
        const polygon = new mapsLib.Polygon({
          paths: ring,
          strokeColor,
          strokeOpacity: isSelected ? 0.95 : 0.72,
          strokeWeight: isSelected ? 2.5 : 1.5,
          fillColor,
          fillOpacity: isSelected ? 0.24 : 0.14,
          clickable: true,
          zIndex: isSelected ? 40 : 20,
          map,
        });
        polygon.addListener("click", () => {
          setSelectedAlertId(alert.id);
        });
        overlays.push(polygon);
      }
    }

    return () => {
      for (const poly of overlays) {
        poly.setMap(null);
      }
    };
  }, [radarOn, map, mapsLib, weatherData, selectedAlertId]);

  // Adjust map zoom smoothly when radar is toggled on/off so regional cells & alert polygons are visible
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: activeJob.lat, lng: activeJob.lon });
    map.setZoom(radarOn ? 8 : layerMode === "thermal" ? 17 : 15);
  }, [radarOn, layerMode, map, activeJob.lat, activeJob.lon]);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="flex h-64 items-center justify-center bg-elevated p-4 text-center text-sm text-sage sm:h-80">
        Unable to load Google Maps tiles. Switch to Offline Vector Cache or check your network and API configuration.
      </div>
    );
  }

  const activeAlerts = weatherData?.alerts ?? [];
  const selectedAlert = activeAlerts.find((a) => a.id === selectedAlertId) ?? activeAlerts[0] ?? null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-elevated px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Standard Vector / Hybrid Satellite / Thermal Infrared Switcher */}
          <div className="inline-flex border border-line-strong bg-paper" role="group" aria-label="Google Map view layer">
            <button
              type="button"
              onClick={() => setLayerMode("vector")}
              className={`inline-flex min-h-9 items-center gap-1 px-2 text-xs whitespace-nowrap ${
                layerMode === "vector" ? "bg-ink text-paper" : "text-ink"
              }`}
            >
              <MapIcon className="size-3.5" aria-hidden />
              <span>Vector</span>
            </button>
            <button
              type="button"
              onClick={() => setLayerMode("hybrid")}
              className={`inline-flex min-h-9 items-center gap-1 border-x border-line-strong px-2 text-xs whitespace-nowrap ${
                layerMode === "hybrid" ? "bg-ink text-paper" : "text-ink"
              }`}
            >
              <Satellite className="size-3.5" aria-hidden />
              <span>Hybrid Sat</span>
            </button>
            <button
              type="button"
              onClick={() => setLayerMode("thermal")}
              className={`inline-flex min-h-9 items-center gap-1 px-2 text-xs whitespace-nowrap ${
                layerMode === "thermal" ? "bg-oxblood text-paper" : "text-ink"
              }`}
            >
              <Flame className="size-3.5" aria-hidden />
              <span>Thermal IR</span>
            </button>
          </div>

          {thermalOn && (
            <button
              type="button"
              onClick={() => setThermalBase((b) => (b === "hybrid" ? "roadmap" : "hybrid"))}
              className="inline-flex min-h-9 items-center border border-line-strong bg-paper px-2 text-[11px] text-ink"
            >
              Base: {thermalBase === "hybrid" ? "Sat" : "Vector"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setPinMode((v) => !v)}
            className={`inline-flex min-h-9 items-center gap-1 border px-2.5 text-xs ${pinMode ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink"}`}
          >
            <Plus className="size-3.5" aria-hidden />
            <span>{pinMode ? "Tap map to drop pin" : "Pin intake"}</span>
          </button>
          <button
            type="button"
            aria-pressed={radarOn}
            onClick={() => setRadarOn((v) => !v)}
            className={`inline-flex min-h-9 items-center gap-1.5 border px-2.5 text-xs ${
              radarOn ? "border-teal bg-teal text-paper" : "border-line-strong bg-paper text-ink"
            }`}
          >
            <CloudRain className="size-3.5" aria-hidden />
            <span>{radarOn ? "Radar: ON" : "Weather Radar"}</span>
            {radarOn && activeAlerts.length > 0 && (
              <span className="ml-0.5 bg-oxblood px-1.5 py-0.5 font-mono text-[10px] text-paper">
                {activeAlerts.length}
              </span>
            )}
          </button>
        </div>
        <span className="stat text-xs text-sage">
          {activeJob.lat.toFixed(4)}, {activeJob.lon.toFixed(4)}
        </span>
      </div>

      <div className="h-64 w-full sm:h-80">
        <GoogleMap
          className="h-full w-full"
          defaultCenter={{ lat: activeJob.lat, lng: activeJob.lon }}
          defaultZoom={radarOn ? 9 : 15}
          mapId="DEMO_MAP_ID"
          mapTypeId={effectiveMapTypeId}
          gestureHandling="greedy"
          disableDefaultUI={false}
          internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
          onClick={(ev) => {
            if (!pinMode || !ev.detail.latLng) return;
            const lat = Number(ev.detail.latLng.lat.toFixed(5));
            const lon = Number(ev.detail.latLng.lng.toFixed(5));
            const mapX = Math.max(0.1, Math.min(0.9, 0.5 + (lon + 97.094) / 0.04));
            const mapY = Math.max(0.1, Math.min(0.9, 0.5 - (lat - 32.837) / 0.03));
            onCreatePin({ mapX, mapY, lat, lon });
            setPinMode(false);
          }}
        >
          {jobs.map((job) => (
            <ParcelMarker
              key={job.id}
              job={job}
              active={job.id === activeId}
              sealed={sealedIds.includes(job.id)}
              onSelect={handleMarkerSelect}
            />
          ))}

          {fix.mode === "gnss" && fix.lat != null && fix.lon != null && (
            <AdvancedMarker position={{ lat: fix.lat, lng: fix.lon }} title="Operator GNSS Position">
              <Pin background="#1a6666" borderColor="#ffffff" glyphColor="#ffffff" glyphText="G" scale={0.85} />
            </AdvancedMarker>
          )}

          {infoJob && infoAnchor && (
            <InfoWindow anchor={infoAnchor} onCloseClick={() => setInfoJob(null)}>
              <div className="max-w-xs p-1 text-ink">
                <p className="font-mono text-xs font-semibold">{infoJob.code}</p>
                <p className="text-sm font-medium">{infoJob.address}</p>
                <p className="text-xs text-sage">
                  {infoJob.roofClass} · {infoJob.pitchLabel}
                </p>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </div>

      {thermalOn && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper-warm px-3 py-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="eyebrow text-oxblood">Thermal IR · Ironbow ΔT</span>
            <span className="stat text-sage">62°F</span>
            <div
              className="h-2.5 w-28 border border-line-strong"
              style={{
                background:
                  "linear-gradient(90deg, #0a0624 0%, #360e6c 20%, #841a72 40%, #ca3e36 60%, #f68e10 80%, #fffdc6 100%)",
              }}
              aria-label="Ironbow infrared temperature gradient from 62 degrees Fahrenheit to 148 degrees Fahrenheit"
            />
            <span className="stat text-ink">148°F</span>
          </div>
          <span className="text-sage">
            {activeJob.pitchRise < 2
              ? `${activeJob.code}: Low-slope moisture basin shows cool violet/magenta pocket inside warm membrane perimeter.`
              : `${activeJob.code}: Sunlit ridge heat plume & flashing seam thermal anomaly highlighted.`}
          </span>
        </div>
      )}

      {radarOn && (
        <div className="border-t border-line bg-elevated px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow text-teal">Fieldwatch radar &amp; alerts</span>
              <span className="stat text-ink">
                {weatherData?.conditions
                  ? `${weatherData.conditions.temperatureF != null ? `${weatherData.conditions.temperatureF}°F · ` : ""}${weatherData.conditions.windDirection} ${weatherData.conditions.windSpeed}${
                      weatherData.conditions.precipProbability != null
                        ? ` · ${weatherData.conditions.precipProbability}% precip`
                        : ""
                    }${weatherData.conditions.shortForecast ? ` · ${weatherData.conditions.shortForecast}` : ""}`
                  : weatherLoading
                    ? "Loading parcel forecast & active storm warnings..."
                    : "NEXRAD precipitation reflectivity active"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setWeatherRefreshNonce((n) => n + 1)}
              disabled={weatherLoading}
              className="inline-flex min-h-8 items-center gap-1 border border-line-strong bg-paper px-2 text-xs text-ink disabled:opacity-40"
            >
              <RefreshCw className={`size-3 ${weatherLoading ? "animate-spin" : ""}`} aria-hidden />
              <span>Refresh</span>
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-[11px] text-sage">
            <div className="flex flex-wrap items-center gap-2">
              <span className="stat">Radar dBZ:</span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-2.5 bg-[#24c668]" /> Light Rain
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-2.5 bg-[#e6c322]" /> Moderate
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-2.5 bg-[#d94126]" /> Heavy Cell
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block size-2.5 bg-[#a634b8]" /> Severe / Hail Core
              </span>
            </div>
            <span>{weatherData?.radarProvider || "NOAA / IEM NEXRAD Base Reflectivity"}</span>
          </div>

          {weatherError && <p className="mt-2 text-oxblood">{weatherError}</p>}

          {!weatherLoading && !weatherError && activeAlerts.length === 0 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border border-line bg-paper px-2.5 py-2">
              <span className="text-ink">
                0 active storm warnings at parcel {activeJob.code} ({activeJob.lat.toFixed(3)}, {activeJob.lon.toFixed(3)}).
              </span>
              <a
                href={weatherData?.conditions?.sourceUri || "https://www.weather.gov/"}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-teal underline underline-offset-2"
              >
                <span>{weatherData?.conditions?.sourceName || "NOAA National Weather Service"}</span>
                <ExternalLink className="size-3" aria-hidden />
              </a>
            </div>
          )}

          {activeAlerts.length > 0 && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {activeAlerts.map((alert) => {
                  const isSel = selectedAlert?.id === alert.id;
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => setSelectedAlertId(alert.id)}
                      className={`inline-flex min-h-8 items-center gap-1.5 border px-2 text-xs ${
                        isSel ? "border-oxblood bg-oxblood text-paper" : "border-line-strong bg-paper text-oxblood"
                      }`}
                    >
                      <AlertTriangle className="size-3.5" aria-hidden />
                      <span className="font-medium">{alert.title}</span>
                      <span className="stat text-[10px]">({alert.severity})</span>
                    </button>
                  );
                })}
              </div>

              {selectedAlert && (
                <div className="border border-oxblood bg-paper p-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-oxblood">
                      {selectedAlert.title} · {selectedAlert.severity} ({selectedAlert.urgency})
                    </p>
                    <a
                      href={selectedAlert.dataSource.authorityUri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-teal underline underline-offset-2"
                    >
                      <span>Source: {selectedAlert.dataSource.name}</span>
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  </div>
                  {selectedAlert.areaDesc && <p className="mt-1 text-[11px] text-sage">{selectedAlert.areaDesc}</p>}
                  {selectedAlert.headline && <p className="mt-1 text-xs text-ink">{selectedAlert.headline}</p>}
                  {selectedAlert.instruction && (
                    <p className="mt-1 border-t border-line pt-1 text-[11px] text-sage">{selectedAlert.instruction}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-sage">
        <span>
          {pinMode
            ? "Click any rooftop on Google Maps to create a new parcel intake."
            : radarOn
              ? "Zoom out slightly (mouse wheel or − button) to inspect regional storm cells and warning polygons."
              : thermalOn
                ? "Thermal IR layer shows roof radiant ΔT and moisture traps over parcel coordinates."
                : "Tap a parcel marker to inspect its roof dossier or switch to Offline Vector Cache anytime."}
        </span>
        <span className="stat">Google Maps Platform</span>
      </div>
    </div>
  );
}

export function GoogleFieldMap(props: {
  online: boolean;
  jobs: Job[];
  activeId: string;
  sealedIds: string[];
  fix: Fix;
  onPick: (id: string) => void;
  onCreatePin: (coords: { mapX: number; mapY: number; lat: number; lon: number }) => void;
  onFallbackOffline: () => void;
}) {
  if (!props.online) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3 bg-elevated p-4 text-center sm:h-80">
        <p className="text-sm text-ink">Offline mode is active — live Google Maps tiles require connectivity.</p>
        <button
          type="button"
          onClick={props.onFallbackOffline}
          className="min-h-11 bg-ink px-4 text-xs font-medium text-paper"
        >
          Switch to Offline Vector WebGIS
        </button>
      </div>
    );
  }

  if (!MAPS_API_KEY) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3 bg-elevated p-4 text-center sm:h-80">
        <p className="text-sm text-sage">Google Maps API key is unavailable in the client environment.</p>
        <button
          type="button"
          onClick={props.onFallbackOffline}
          className="min-h-11 border border-ink px-4 text-xs font-medium text-ink"
        >
          Use Offline Vector WebGIS
        </button>
      </div>
    );
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={["marker", "maps", "core"]} language="en" region="US">
      <MapsInner
        jobs={props.jobs}
        activeId={props.activeId}
        sealedIds={props.sealedIds}
        fix={props.fix}
        onPick={props.onPick}
        onCreatePin={props.onCreatePin}
      />
    </APIProvider>
  );
}
