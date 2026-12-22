"use client";

import { useState } from 'react';
import AllianceMapSheet from './AllianceMapSheet';
import ModelCardsGrid from './ModelCardsGrid';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import ArenaDefensePicker from './ArenaDefensePicker';
import SoloArenaMatchmaking from './SoloArenaMatchmaking';
import { useAllianceBrain } from './AllianceBrainContext';
import { IconMapFortress, IconMapGlobe } from './AllianceMapIcons';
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
  const { userId } = useAllianceBrain();

  return (
    <aside className={styles.allianceMapRight}>
      <div className={styles.mapRoundBtnRow}>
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
        {userId ? <ArenaDefensePicker playerId={userId} /> : null}
        <SoloArenaMatchmaking />
      </div>
      <AllianceMapSheet open={cardsOpen} onClose={() => setCardsOpen(false)} title="Döyüş kartları" wide>
        <ModelCardsGrid />
      </AllianceMapSheet>
    </aside>
  );
}
