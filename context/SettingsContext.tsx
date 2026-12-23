"use client";

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { useUser } from '@/context/UserContext';
import { getLocalProfileUserId } from '@/app/lib/userId';
import {
  listenUserSettings,
  saveUserSettings,
  getCachedSettings,
} from '@/app/lib/settingsService';
import {
  bootstrapLanguage,
  persistAppLanguage,
  subscribeAppLanguage,
} from '@/app/lib/appLanguage';
import { AppLanguage, DEFAULT_SETTINGS, UserSettings, SettingsPatch, applySettingsPatch } from '@/app/lib/settingsTypes';

interface SettingsContextType {
  settings: UserSettings | null;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  ready: boolean;
  saveError: string;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

function withLanguage(base: UserSettings, language: AppLanguage): UserSettings {
  if (base.language === language) return base;
  return { ...base, language, updatedAt: Date.now() };
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { userId, user, authReady } = useUser();
  // Do not attach a Firestore settings listener from a cached local ID
  // until Firebase Auth has restored the signed-in account.
  const resolvedId =
    authReady && user
      ? (userId !== 'anonim_user_id' ? userId : getLocalProfileUserId(user.uid) || '')
      : '';

  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [ready, setReady] = useState(false);
  const [saveError, setSaveError] = useState('');

  useLayoutEffect(() => {
    const lang = bootstrapLanguage();
    persistAppLanguage(lang);
    const cached = getCachedSettings(resolvedId || 'guest');
    const base = cached || DEFAULT_SETTINGS(resolvedId || 'guest');
    setSettings(resolvedId && cached ? base : withLanguage(base, lang));
  }, [resolvedId]);

  useEffect(() => {
    return subscribeAppLanguage((lang) => {
      setSettings((prev) => {
        const base = prev || DEFAULT_SETTINGS(resolvedId || 'guest');
        return withLanguage(base, lang);
      });
      if (typeof document !== 'undefined') {
        document.documentElement.lang = lang;
      }
    });
  }, [resolvedId]);

  useEffect(() => {
    const lang = bootstrapLanguage();
    persistAppLanguage(lang);

    if (!resolvedId) {
      const guest = getCachedSettings('guest') || DEFAULT_SETTINGS('guest');
      setSettings(withLanguage(guest, lang));
      setReady(true);
      return;
    }

    setReady(false);
    const cached = getCachedSettings(resolvedId);
    if (cached) {
      setSettings(cached);
      setReady(true);
    }

    const unsub = listenUserSettings(resolvedId, (remote) => {
      setSettings(remote);
      setReady(true);
      persistAppLanguage(remote.language);
    }, () => { setReady(true); setSaveError('Ayarları serverdən yükləmək mümkün olmadı.'); });

    return unsub;
  }, [resolvedId]);

  const updateSettings = useCallback(
    async (patch: SettingsPatch) => {
      const effectiveId = resolvedId || 'guest';
      setSaveError('');
      if (resolvedId) {
        try {
          await saveUserSettings(resolvedId, patch);
          setSettings(prev => prev?.userId === resolvedId ? applySettingsPatch(prev, patch) : prev);
          if (patch.language) persistAppLanguage(patch.language);
        } catch {
          setSaveError('Ayar saxlanılmadı. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
        }
        return;
      }
      if (patch.language) persistAppLanguage(patch.language);
      setSettings((prev) => {
        const next = applySettingsPatch(prev?.userId === effectiveId ? prev : DEFAULT_SETTINGS(effectiveId), patch);
        try { localStorage.setItem(`gesbx_user_settings_v1_${effectiveId}`, JSON.stringify(next)); } catch { /* storage unavailable */ }
        return next;
      });
    },
    [resolvedId]
  );

  const setLanguage = useCallback(
    (lang: AppLanguage) => {
      void updateSettings({ language: lang });
    },
    [updateSettings]
  );

  const language = settings?.language ?? 'az';

  return (
    <SettingsContext.Provider value={{ settings, language, setLanguage, updateSettings, ready, saveError }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
