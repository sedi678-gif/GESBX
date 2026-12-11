"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { AllianceBrainProvider } from '@/app/components/alliance/AllianceBrainContext';
import { CallProvider } from '@/context/CallContext';

/** Tətbiq səviyyəsində tək mərkəzi beyin — bütün səhifələr eyni state paylaşır */
export default function AppBrainProvider({ children }: { children: React.ReactNode }) {
  const { userId, user } = useUser();
  const pathname = usePathname() ?? '/';
  const allianceFeaturesActive = pathname.startsWith('/alliance') || pathname.startsWith('/arena');
  const userName = user?.displayName || user?.email || getLocalProfileDisplayName();

  return (
    <AllianceBrainProvider userId={userId} userName={userName} firebaseUid={user?.uid ?? null} enabled={allianceFeaturesActive}>
      <CallProvider>
        {children}
      </CallProvider>
    </AllianceBrainProvider>
  );
}
