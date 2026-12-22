"use client";

import { useState } from 'react';
import AppBottomNav from '@/app/components/AppBottomNav';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceCastleHome from './AllianceCastleHome';
import AzerbaijanAllianceMap from './AzerbaijanAllianceMap';
import AllianceMapSidebar from './AllianceMapSidebar';
import AllianceMapRightPanel from './AllianceMapRightPanel';
import SoloArenaMatchmaking from './SoloArenaMatchmaking';
import AllianceChatDock from './AllianceChatDock';
import AllianceInfoHost from './AllianceInfoHost';
import { AllianceScreenBusyProvider } from './AllianceScreenBusy';
import styles from './alliance.module.css';

function AlliancePageInner() {
  const { alliances, activeAlliance, setFocusAllianceId } = useAllianceBrain();
  const [mapOpen, setMapOpen] = useState(false);
  const [selectedAllianceId, setSelectedAllianceId] = useState<string | null>(null);

  const openAllianceLocation = (allianceId: string) => {
    setFocusAllianceId(allianceId);
    setMapOpen(true);
  };

  return (
    <div
      className={`${styles.world} ${styles.worldAllianceMap} ${styles.worldCastleHub} ${
        mapOpen ? styles.worldMapOpen : ''
      }`}
    >
      <div className={styles.allianceMapLayout}>
        <AllianceCastleHome />
        <AllianceMapSidebar onOpenAllianceLocation={openAllianceLocation} />
        <AllianceMapRightPanel
          mapOpen={mapOpen}
          onToggleMap={() => setMapOpen((open) => !open)}
        />
        <AllianceChatDock />

        <div
          className={`${styles.allianceMapOverlay} ${mapOpen ? styles.allianceMapOverlayOpen : ''}`}
          aria-hidden={!mapOpen}
        >
          <AzerbaijanAllianceMap
            alliances={alliances}
            activeAlliance={activeAlliance}
            active={mapOpen}
            onAllianceSelect={(alliance) => {
              setMapOpen(true);
              setSelectedAllianceId(alliance.id);
            }}
          />
        </div>
      </div>
      <SoloArenaMatchmaking />
      <AllianceInfoHost selectedAllianceId={selectedAllianceId} onClose={() => setSelectedAllianceId(null)} />
      <AppBottomNav activeTab="alliance" />
    </div>
  );
}

export default function AlliancePage() {
  return (
    <AllianceScreenBusyProvider>
      <AlliancePageInner />
    </AllianceScreenBusyProvider>
  );
}
