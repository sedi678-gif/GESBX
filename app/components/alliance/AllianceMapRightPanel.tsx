"use client";

import { useState } from 'react';
import AllianceMapSheet from './AllianceMapSheet';
import ModelCardsGrid from './ModelCardsGrid';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import { IconMapFortress, IconMapGlobe } from './AllianceMapIcons';
import SoloArenaMatchmaking from './SoloArenaMatchmaking';
import styles from './alliance.module.css';

interface AllianceMapRightPanelProps {
  mapOpen: boolean;
  onToggleMap: () => void;
}

export default function AllianceMapRightPanel({
  mapOpen,
  onToggleMap,
}: AllianceMapRightPanelProps) {
  const [cardsOpen, setCardsOpen] = useState(false);

  return (
    <aside className={styles.allianceMapRight}>
      <div className={styles.mapRoundBtnRow}>
        <SoloArenaMatchmaking />
        <AllianceMapRoundBtn
          icon={<IconMapFortress />}
          label="Kartlar"
          onClick={() => setCardsOpen(true)}
          title="1v1 döyüş kartlarının məlumatları"
        />
        <AllianceMapRoundBtn
          icon={mapOpen ? <IconMapFortress /> : <IconMapGlobe />}
          label={mapOpen ? 'Qala' : 'Xəritə'}
          onClick={onToggleMap}
          active={mapOpen}
          title={mapOpen ? 'Qalaya qayıt' : 'Xəritəni aç'}
        />
      </div>
      <AllianceMapSheet open={cardsOpen} onClose={() => setCardsOpen(false)} title="Döyüş kartları" wide>
        <ModelCardsGrid />
      </AllianceMapSheet>
    </aside>
  );
}
