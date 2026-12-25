"use client";

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { LeafletEvent, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet';
import { AllianceData } from './types';
import { AZ_BOUNDS, AZ_CENTER } from './azerbaijanMapGeo';
import { AZ_MAP_TILE } from './azerbaijanMapStyle';
import {
  ALLIANCE_CASTLE_ICON_ANCHOR,
  ALLIANCE_CASTLE_ICON_SIZE,
  buildAllianceCastleMarkerHtml,
  applyCastleZoomToMap,
} from './allianceCastleMarkerImage';
import { withAllianceMapCoords } from './regionCoords';
import { useAllianceBrain } from './AllianceBrainContext';
import styles from './alliance.module.css';

interface AzerbaijanAllianceMapProps {
  alliances: AllianceData[];
  activeAlliance: AllianceData | null;
  active?: boolean;
  onAllianceSelect?: (alliance: AllianceData) => void;
}

export default function AzerbaijanAllianceMap({
  alliances,
  activeAlliance,
  active = true,
  onAllianceSelect,
}: AzerbaijanAllianceMapProps) {
  const { focusAllianceId, setFocusAllianceId, notifyAllianceInfoViewed } = useAllianceBrain();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const markersRef = useRef<Record<string, LeafletMarker>>({});
  const [mapReady, setMapReady] = useState(false);
  const mapAlliances = useMemo(() => withAllianceMapCoords(alliances), [alliances]);

  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;
    let cancelled = false;

    void import('leaflet/dist/leaflet.css');
    void import('leaflet').then((leafletModule) => {
      if (cancelled || !mapRef.current || mapInstanceRef.current) return;
      const L = leafletModule.default;
      const azBounds = L.latLngBounds(AZ_BOUNDS[0], AZ_BOUNDS[1]);
      const map = L.map(mapRef.current, {
        center: AZ_CENTER,
        zoom: 7,
        zoomControl: false,
        dragging: true,
        scrollWheelZoom: true,
        doubleClickZoom: true,
        touchZoom: true,
        boxZoom: false,
        keyboard: true,
        maxBounds: azBounds.pad(0.04),
        maxBoundsViscosity: 0.85,
        minZoom: 6,
        maxZoom: 18,
      });
      // Keep the legally required OpenStreetMap credit, but remove Leaflet's
      // product prefix from the visible map footer.
      map.attributionControl.setPrefix(false);
      L.tileLayer(AZ_MAP_TILE.url, {
        attribution: AZ_MAP_TILE.attribution,
        maxZoom: AZ_MAP_TILE.maxZoom,
      }).addTo(map);
      map.fitBounds(azBounds, { padding: [16, 16], animate: false });
      mapInstanceRef.current = map;
      setMapReady(true);
    });

    return () => {
      cancelled = true;
      setMapReady(false);
      Object.values(markersRef.current).forEach((marker) => marker.remove());
      markersRef.current = {};
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const canvas = mapRef.current;
    if (!active || !map || !canvas || !mapReady) return;
    const frame = window.requestAnimationFrame(() => {
      map.invalidateSize();
      applyCastleZoomToMap(map.getContainer(), map.getZoom());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, mapReady]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const canvas = mapRef.current;
    if (!map || !canvas || !mapReady) return;
    const applyScale = (zoom: number) => {
      applyCastleZoomToMap(map.getContainer(), zoom);
      applyCastleZoomToMap(canvas, zoom);
    };
    const onZoom = () => applyScale(map.getZoom());
    const onZoomAnim = (event: LeafletEvent) => {
      const zoom = (event as LeafletEvent & { zoom?: number }).zoom;
      applyScale(typeof zoom === 'number' ? zoom : map.getZoom());
    };
    applyScale(map.getZoom());
    map.on('zoom', onZoom);
    map.on('zoomend', onZoom);
    map.on('zoomanim', onZoomAnim);
    return () => {
      map.off('zoom', onZoom);
      map.off('zoomend', onZoom);
      map.off('zoomanim', onZoomAnim);
    };
  }, [mapReady]);

  useEffect(() => {
    if (!mapReady || !focusAllianceId) return;
    const target = mapAlliances.find((item) => item.id === focusAllianceId);
    const map = mapInstanceRef.current;
    if (!map || !target?.lat || !target?.lng) return;
    map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 9), { duration: 1.2 });
    const timer = window.setTimeout(() => {
      onAllianceSelect?.(target);
      notifyAllianceInfoViewed(target);
      setFocusAllianceId(null);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [focusAllianceId, mapReady, mapAlliances, setFocusAllianceId, onAllianceSelect, notifyAllianceInfoViewed]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    let cancelled = false;
    void import('leaflet').then((leafletModule) => {
      if (cancelled) return;
      const L = leafletModule.default;
      Object.values(markersRef.current).forEach((marker) => marker.remove());
      markersRef.current = {};
      mapAlliances.forEach((item) => {
        if (!item.lat || !item.lng) return;
        const isActive = activeAlliance?.id === item.id;
        const html = buildAllianceCastleMarkerHtml({
          name: item.name,
          region: item.region,
          score: item.score || 50,
          isActive,
          fortressLevel: item.fortressLevel ?? 1,
        });
        const icon = L.divIcon({
          className: 'alliance-map-pin',
          html,
          iconSize: ALLIANCE_CASTLE_ICON_SIZE,
          iconAnchor: ALLIANCE_CASTLE_ICON_ANCHOR,
        });
        const marker = L.marker([item.lat, item.lng], {
          icon,
          zIndexOffset: isActive ? 600 : 0,
        }).addTo(map);
        marker.on('click', () => {
          onAllianceSelect?.(item);
          notifyAllianceInfoViewed(item);
        });
        markersRef.current[item.id] = marker;
      });
      applyCastleZoomToMap(map.getContainer(), map.getZoom());
    });
    return () => { cancelled = true; };
  }, [mapAlliances, activeAlliance, mapReady, notifyAllianceInfoViewed, onAllianceSelect]);

  return (
    <div className={styles.allianceMapShell}>
      <div ref={mapRef} className={styles.allianceMapCanvas} />
    </div>
  );
}
