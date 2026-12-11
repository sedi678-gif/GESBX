"use client";

import React from 'react';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { AllianceBrainProvider } from '@/app/components/alliance/AllianceBrainContext';
import { CallProvider } from '@/context/CallContext';

/** Tətbiq səviyyəsində tək mərkəzi beyin — bütün səhifələr eyni state paylaşır */
export default function AppBrainProvider({ children, enabled = true }: { children: React.ReactNode; enabled?: boolean }) {
  const { userId, user } = useUser();
  const userName = user?.displayName || user?.email || getLocalProfileDisplayName();

  return (
    <AllianceBrainProvider userId={userId} userName={userName} firebaseUid={user?.uid ?? null} enabled={enabled}>
      <CallProvider>
        {children}
      </CallProvider>
    </AllianceBrainProvider>
  );
}
