import { useMemo, useState } from "react";
import type { TranslationCatalog } from "../i18n/types";
import type { MediaMetadataDTO } from "../types/domain";
import { SfIcon } from "./SfIcons";

export interface GeoPinCluster {
  key: string;
  label: string;
  latitude: number;
  longitude: number;
  count: number;
  filePaths: string[];
}

interface OfflineGeoMapProps {
  items: MediaMetadataDTO[];
  t: TranslationCatalog;
  onSelectCluster: (cluster: GeoPinCluster) => void;
}

// Simplified offline equirectangular continent paths (viewBox 0 0 360 180 -> x = lon + 180, y = 90 - lat)
const CONTINENT_PATHS = [
  // North America
  "M 18 22 L 55 18 L 118 20 L 128 36 L 112 46 L 104 58 L 92 64 L 84 74 L 74 74 L 68 62 L 56 54 L 46 42 L 24 34 Z",
  // Greenland
  "M 130 10 L 160 8 L 165 24 L 142 30 L 128 22 Z",
  // South America
  "M 98 80 L 124 84 L 146 98 L 138 128 L 116 146 L 106 144 L 104 114 L 94 94 Z",
  // Europe
  "M 170 24 L 214 20 L 222 36 L 206 48 L 194 48 L 182 46 L 172 44 L 168 34 Z",
  // Africa
  "M 164 52 L 206 54 L 226 76 L 218 112 L 202 126 L 188 124 L 182 96 L 162 78 Z",
  // Asia
  "M 214 20 L 298 18 L 328 32 L 320 56 L 296 74 L 278 86 L 260 76 L 246 82 L 228 66 L 210 50 Z",
  // Australia
  "M 294 108 L 332 108 L 336 132 L 316 136 L 294 126 Z",
];

function extractPinLabel(item: MediaMetadataDTO): string {
  if (item.sublocation && item.city) return `${item.sublocation}, ${item.city}`;
  if (item.city && item.country) return `${item.city}, ${item.country}`;
  if (item.city) return item.city;
  if (item.country) return item.country;
  if (item.gps) {
    return `${item.gps.latitude.toFixed(2)}, ${item.gps.longitude.toFixed(2)}`;
  }
  return "GPS";
}

export function OfflineGeoMap({ items, t, onSelectCluster }: OfflineGeoMapProps) {
  const [focusPins, setFocusPins] = useState(true);

  const clusters = useMemo<GeoPinCluster[]>(() => {
    const map = new Map<
      string,
      { label: string; latSum: number; lonSum: number; filePaths: string[] }
    >();
    for (const item of items) {
      if (!item.gps) continue;
      const lat = item.gps.latitude;
      const lon = item.gps.longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const bucketLat = Math.round(lat * 2) / 2;
      const bucketLon = Math.round(lon * 2) / 2;
      const key = `${bucketLat.toFixed(1)},${bucketLon.toFixed(1)}`;
      const existing = map.get(key);
      if (existing) {
        existing.latSum += lat;
        existing.lonSum += lon;
        existing.filePaths.push(item.filePath);
      } else {
        map.set(key, {
          label: extractPinLabel(item),
          latSum: lat,
          lonSum: lon,
          filePaths: [item.filePath],
        });
      }
    }
    return Array.from(map.entries())
      .map(([key, v]) => ({
        key,
        label: v.label,
        latitude: v.latSum / v.filePaths.length,
        longitude: v.lonSum / v.filePaths.length,
        count: v.filePaths.length,
        filePaths: v.filePaths,
      }))
      .sort((a, b) => b.count - a.count);
  }, [items]);

  const viewBox = useMemo(() => {
    if (!focusPins || clusters.length === 0) {
      return { x: 0, y: 0, w: 360, h: 180 };
    }
    let minX = 360;
    let maxX = 0;
    let minY = 180;
    let maxY = 0;
    for (const c of clusters) {
      const x = c.longitude + 180;
      const y = 90 - c.latitude;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const padX = Math.max(18, (maxX - minX) * 0.25);
    const padY = Math.max(10, (maxY - minY) * 0.35);
    let w = Math.min(360, Math.max(60, maxX - minX + padX * 2));
    let h = Math.min(180, Math.max(30, maxY - minY + padY * 2));
    // Maintain 2:1 map aspect ratio cleanly
    if (w / h > 2) h = w / 2;
    else w = h * 2;
    w = Math.min(360, w);
    h = Math.min(180, h);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const x = Math.max(0, Math.min(360 - w, cx - w / 2));
    const y = Math.max(0, Math.min(180 - h, cy - h / 2));
    return { x, y, w, h };
  }, [clusters, focusPins]);

  if (clusters.length === 0) {
    return null;
  }

  const pinScale = Math.max(0.32, viewBox.w / 360);

  return (
    <section className="grouped-tray overview-section" data-testid="offline-geo-map">
      <div className="overview-map-header">
        <h3 className="studio-card-title overview-heading-with-icon" style={{ margin: 0 }}>
          <SfIcon name="mappin.and.ellipse" size={16} />
          <span>{t.overviewMapHeading}</span>
          <span className="people-cluster-privacy-pill">{t.overviewMapOfflineBadge}</span>
        </h3>
        <button
          type="button"
          className="btn btn-quiet studio-compact-btn"
          onClick={() => setFocusPins((prev) => !prev)}
        >
          {focusPins ? t.overviewMapWorldView : t.overviewMapFocusPins}
        </button>
      </div>

      <div className="offline-map-frame">
        <svg
          className="offline-map-svg"
          viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
          role="img"
          aria-label={t.overviewMapHeading}
        >
          <rect x="0" y="0" width="360" height="180" className="offline-map-ocean" />
          {/* Subtle lat/lon graticule lines */}
          {[30, 60, 90, 120, 150].map((gy) => (
            <line key={`lat-${gy}`} x1="0" y1={gy} x2="360" y2={gy} className="offline-map-grid" />
          ))}
          {[60, 120, 180, 240, 300].map((gx) => (
            <line key={`lon-${gx}`} x1={gx} y1="0" x2={gx} y2="180" className="offline-map-grid" />
          ))}
          {CONTINENT_PATHS.map((d, idx) => (
            <path key={idx} d={d} className="offline-map-land" />
          ))}

          {clusters.map((cluster) => {
            const cx = cluster.longitude + 180;
            const cy = 90 - cluster.latitude;
            const radius = Math.min(7.5, 3.8 + Math.log2(cluster.count + 1) * 1.1) * pinScale;
            return (
              <g
                key={cluster.key}
                className="offline-map-pin"
                role="button"
                tabIndex={0}
                aria-label={`${cluster.label} (${cluster.count})`}
                data-testid={`map-pin-${cluster.key}`}
                onClick={() => onSelectCluster(cluster)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectCluster(cluster);
                  }
                }}
              >
                <title>{`${cluster.label} (${cluster.count})`}</title>
                <circle cx={cx} cy={cy} r={radius * 1.5} className="offline-map-pin-halo" />
                <circle cx={cx} cy={cy} r={radius} className="offline-map-pin-dot" />
                <text
                  x={cx}
                  y={cy + radius * 0.36}
                  textAnchor="middle"
                  fontSize={radius * 1.05}
                  className="offline-map-pin-count"
                >
                  {cluster.count}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="offline-map-pills">
        {clusters.slice(0, 8).map((cluster) => (
          <button
            key={cluster.key}
            type="button"
            className="studio-filter-pill"
            onClick={() => onSelectCluster(cluster)}
          >
            <span>{cluster.label}</span>
            <span className="studio-filter-count">{cluster.count}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
