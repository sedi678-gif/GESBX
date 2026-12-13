"use client";

import React from 'react';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { AllianceBrainProvider } from '@/app/components/alliance/AllianceBrainContext';
import { CallProvider } from '@/context/CallContext';

/** Tətbiq səviyyəsində tək mərkəzi beyin — bütün səhifələr eyni state paylaşır */
export default function AppBrainProvider({ children }: { children: React.ReactNode }) {
  const { userId, user, playerProfile } = useUser();
  const localProfileName = getLocalProfileDisplayName();
  const userName = (localProfileName !== 'İstifadəçi' ? localProfileName : '') || playerProfile?.displayName || user?.displayName || 'Oyunçu';

  return (
    <AllianceBrainProvider userId={userId} userName={userName} firebaseUid={user?.uid ?? null}>
      <CallProvider>
        {children}
      </CallProvider>
    </AllianceBrainProvider>
  );
}
