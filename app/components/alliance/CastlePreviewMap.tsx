"use client";

import { useEffect, useRef } from 'react';
import type { Map as LeafletMap, Marker as LeafletMarker } from 'leaflet';
import { getStableAllianceCoords } from './regionCoords';
import { AZ_MAP_TILE } from './azerbaijanMapStyle';
import {
  ALLIANCE_CASTLE_ICON_ANCHOR,
  ALLIANCE_CASTLE_ICON_SIZE,
  applyCastleZoomToMap,
  buildAllianceCastleMarkerHtml,
} from './allianceCastleMarkerImage';
import styles from './castlePreviewMap.module.css';

interface CastlePreviewMapProps {
  allianceId: string;
  allianceName: string;
  region: string;
  level: number;
}

export default function CastlePreviewMap({
  allianceId,
  allianceName,
  region,
  level,
}: CastlePreviewMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: LeafletMap | null = null;
    let marker: LeafletMarker | null = null;

    void import('leaflet/dist/leaflet.css');
    void import('leaflet').then((leafletModule) => {
      if (cancelled || !container) return;
      const L = leafletModule.default;
      const coords = getStableAllianceCoords(region || 'Bakı', allianceId || allianceName);
      map = L.map(container, {
        center: [coords.lat, coords.lng],
        zoom: 12,
        zoomControl: true,
        dragging: true,
        scrollWheelZoom: true,
        doubleClickZoom: true,
        touchZoom: true,
        minZoom: 6,
        maxZoom: 18,
        attributionControl: true,
      });
      map.attributionControl.setPrefix(false);
      L.tileLayer(AZ_MAP_TILE.url, {
        attribution: AZ_MAP_TILE.attribution,
        maxZoom: AZ_MAP_TILE.maxZoom,
      }).addTo(map);

      const html = buildAllianceCastleMarkerHtml({
        name: allianceName,
        region,
        score: 0,
        isActive: true,
        fortressLevel: level,
      });
      const icon = L.divIcon({
        className: 'alliance-map-pin',
        html,
        iconSize: ALLIANCE_CASTLE_ICON_SIZE,
        iconAnchor: ALLIANCE_CASTLE_ICON_ANCHOR,
      });
      marker = L.marker([coords.lat, coords.lng], { icon, zIndexOffset: 600 }).addTo(map);
      const applyScale = () => applyCastleZoomToMap(map!.getContainer(), map!.getZoom());
      map.on('zoom zoomend', applyScale);
      applyScale();
      window.requestAnimationFrame(() => map?.invalidateSize());
    });

    return () => {
      cancelled = true;
      marker?.remove();
      map?.remove();
    };
  }, [allianceId, allianceName, region, level]);

  return (
    <section className={styles.panel} aria-label="Qalanın xəritədə görünüşü">
      <div className={styles.heading}>
        <div>
          <strong>XƏRİTƏDƏ QALA</strong>
          <span>Yaxınlaşdır və qalanın xəritədə ölçüsünə bax</span>
        </div>
        <span className={styles.level}>Lv.{level}</span>
      </div>
      <div ref={containerRef} className={styles.map} />
      <div className={styles.footer}>Xəritəni barmaqla hərəkət etdir, + və − ilə yaxınlaşdır.</div>
    </section>
  );
}
