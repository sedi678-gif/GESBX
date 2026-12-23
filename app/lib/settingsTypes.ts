export type AppLanguage = 'az' | 'en' | 'ru' | 'tr';

export interface UserSettings {
  userId: string;
  language: AppLanguage;
  notifications: {
    messages: boolean;
    likes: boolean;
    followers: boolean;
    alliance: boolean;
    marketing: boolean;
  };
  privacy: {
    profilePublic: boolean;
    showOnlineStatus: boolean;
    allowMessagesFrom: 'everyone' | 'followers' | 'none';
    showActivity: boolean;
  };
  appearance: {
    theme: 'dark' | 'light' | 'system';
    reduceMotion: boolean;
  };
  account: {
    readReceipts: boolean;
    autoPlayVideos: boolean;
  };
  updatedAt: number;
}

export const DEFAULT_SETTINGS = (userId: string): UserSettings => ({
  userId,
  language: 'az',
  notifications: {
    messages: true,
    likes: true,
    followers: true,
    alliance: true,
    marketing: false,
  },
  privacy: {
    profilePublic: true,
    showOnlineStatus: true,
    allowMessagesFrom: 'everyone',
    showActivity: true,
  },
  appearance: {
    theme: 'dark',
    reduceMotion: false,
  },
  account: {
    readReceipts: true,
    autoPlayVideos: true,
  },
  updatedAt: Date.now(),
});

export type SettingsPatch = {
  language?: AppLanguage;
  notifications?: Partial<UserSettings['notifications']>;
  privacy?: Partial<UserSettings['privacy']>;
  appearance?: Partial<UserSettings['appearance']>;
  account?: Partial<UserSettings['account']>;
};

export function mergeSettings(userId: string, raw: unknown): UserSettings {
  const defaults = DEFAULT_SETTINGS(userId);
  const data = raw && typeof raw === 'object' ? raw as Partial<UserSettings> : {};
  const flags = <T extends Record<string, unknown>>(base: T, patch: unknown): T => {
    const result = { ...base };
    if (patch && typeof patch === 'object') {
      for (const key of Object.keys(base) as (keyof T)[]) {
        const value = (patch as T)[key];
        if (typeof base[key] === 'boolean' && typeof value === 'boolean') result[key] = value;
      }
    }
    return result;
  };
  return {
    ...defaults,
    userId,
    language: data.language && ['az', 'en', 'ru', 'tr'].includes(data.language) ? data.language : defaults.language,
    notifications: flags(defaults.notifications, data.notifications),
    privacy: {
      ...flags(defaults.privacy, data.privacy),
      allowMessagesFrom: data.privacy?.allowMessagesFrom && ['everyone', 'followers', 'none'].includes(data.privacy.allowMessagesFrom)
        ? data.privacy.allowMessagesFrom : defaults.privacy.allowMessagesFrom,
    },
    appearance: {
      ...flags(defaults.appearance, data.appearance),
      theme: data.appearance?.theme && ['dark', 'light', 'system'].includes(data.appearance.theme) ? data.appearance.theme : defaults.appearance.theme,
    },
    account: flags(defaults.account, data.account),
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : defaults.updatedAt,
  };
}

export function applySettingsPatch(base: UserSettings, patch: SettingsPatch): UserSettings {
  return mergeSettings(base.userId, {
    ...base, ...patch,
    notifications: { ...base.notifications, ...patch.notifications },
    privacy: { ...base.privacy, ...patch.privacy },
    appearance: { ...base.appearance, ...patch.appearance },
    account: { ...base.account, ...patch.account },
    updatedAt: Date.now(),
  });
}
