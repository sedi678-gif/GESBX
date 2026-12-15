"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { useSearchParams } from 'next/navigation';
import AppBottomNav from '@/app/components/AppBottomNav';
import AttachSheet from '@/app/components/messages/AttachSheet';
import ChatMessageRow from '@/app/components/messages/ChatMessageRow';
import MessageContextMenu from '@/app/components/messages/MessageContextMenu';
import MessageSelectionBar from '@/app/components/messages/MessageSelectionBar';
import VoiceMessagePlayer from '@/app/components/messages/VoiceMessagePlayer';
import { ChatSystemPill } from '@/app/components/chat/ChatUiParts';
import {
  IconAttach,
  IconBack,
  IconCompose,
  IconMic,
  IconMore,
  IconPhone,
  IconSend,
  IconSettings,
  IconVideo,
} from '@/app/components/messages/MessageHubIcons';
import { useCall } from '@/context/CallContext';
import { unlockCallAudio } from '@/app/lib/audioUnlock';
import { setCallLocalStream } from '@/app/lib/callMediaBridge';
import { setCallUiState } from '@/app/lib/callUiBridge';
import { prepareZegoCallInvitee, zegoHangUp } from '@/app/lib/zegoCallKit';
import {
  primeCallMedia,
  releaseMediaStream,
  ensureMediaPermission,
  validateMediaFile,
  getSupportedAudioMimeType,
  getCurrentLocation,
} from '@/app/lib/mediaPermissions';
import CallSettingsSheet from '@/app/components/messages/CallSettingsSheet';
import {
  listenMessageContacts,
  acceptMessageRequest,
  declineMessageRequest,
  registerMessageContact,
  MessageContact,
} from '@/app/lib/messageRequestService';
import { listenCallHistory, deleteCallHistoryItem, CallHistoryItem } from '@/app/lib/callHistoryService';
import { getFollowerProfiles, getFollowingProfiles } from '@/app/lib/suggestedProfiles';
import { TEEN_SAFETY_RULES, getCallSettings } from '@/app/lib/callSettings';
import {
  isBlocked,
  getUserProfile,
} from '@/app/lib/socialService';
import {
  buildChatId,
  ensurePrivateChat,
  listenUserChats,
  listenChatMessages,
  searchMessageUsers,
  listenBlockedMessageUsers,
  blockMessageUser,
  reportMessageUser,
  sendPrivateMessage,
  toggleMessageReaction,
  toggleMessagePin,
  forwardPrivateMessage,
  deletePrivateChat,
  sendAudioMessageFast,
  sendMediaMessageFast,
  sendFileMessageFast,
  sendLocationMessage,
  deleteMessage,
  clearChat,
  editMessage,
  messagePreview,
  markMessagesReceived,
  isTransferableMessageUrl,
  type FastSendResult,
  ChatSummary,
  StoredMessage,
} from '@/app/lib/messageService';
import {
  onChatError,
  refreshAppSocketAuth,
  emitChatDelete,
  emitChatClear,
  emitChatEdit,
  onChatDelete,
  onChatClear,
  onChatEdit,
  onUserStatusChange,
  onUserStatusSnapshot,
  requestUserStatus,
} from '@/app/lib/messageSocketService';
import { CallType } from '@/app/lib/callService';
import { AppUserProfile } from '@/app/lib/socialTypes';
import { useUser } from '@/context/UserContext';
import { resolveBannerImage } from '@/app/components/shop/cosmeticsConfig';
import { useAppBrain } from '@/app/components/alliance/AllianceBrainContext';
import { getAppUserId } from '@/app/lib/userId';
import { useAppStrings } from '@/app/lib/useAppStrings';
import AppLink from '@/app/components/AppLink';
import styles from './social.module.css';

interface NativeDownloadsBridge {
  downloadApk(options: { url: string; fileName: string }): Promise<{ downloadId: number; fileName: string; folder: string }>;
}
const NativeDownloads = registerPlugin<NativeDownloadsBridge>('NativeDownloads');

const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='50' fill='%23334155'/%3E%3Ccircle cx='50' cy='37' r='18' fill='%2394a3b8'/%3E%3Cpath d='M18 91c3-20 15-30 32-30s29 10 32 30' fill='%2394a3b8'/%3E%3C/svg%3E";

type InboxTab = 'chats' | 'calls';


const wallpaperImage = (svg: string) => \`url("data:image/svg+xml,\${encodeURIComponent(svg)}")\`;

const CHAT_WALLPAPERS = [
  { id: 'default', name: 'Standart', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='a' x2='0' y2='1'><stop stop-color='#19234b'/><stop offset='.58' stop-color='#3c3677'/><stop offset='1' stop-color='#111d3a'/></linearGradient><linearGradient id='b' x2='1' y2='1'><stop stop-color='#9b8cff'/><stop offset='1' stop-color='#36b8df'/></linearGradient></defs><rect width='480' height='900' fill='url(#a)'/><path d='M-30 530 Q90 390 210 520 T510 470 V900 H-30Z' fill='url(#b)' opacity='.22'/><path d='M-20 650 Q100 540 220 650 T510 610' fill='none' stroke='#b5caff' stroke-width='5' opacity='.42'/><circle cx='365' cy='170' r='92' fill='#b9a8ff' opacity='.12'/><circle cx='365' cy='170' r='58' fill='#d6d0ff' opacity='.12'/><g fill='#fff' opacity='.5'><circle cx='70' cy='170' r='3'/><circle cx='150' cy='285' r='2'/><circle cx='420' cy='370' r='3'/><circle cx='300' cy='90' r='2'/></g></svg>\`) },
  { id: 'ocean', name: 'Okean', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='s' x2='0' y2='1'><stop stop-color='#f59b72'/><stop offset='.42' stop-color='#f7bd91'/><stop offset='.58' stop-color='#31547b'/><stop offset='1' stop-color='#071d3d'/></linearGradient><linearGradient id='w' x2='0' y2='1'><stop stop-color='#75d4e6'/><stop offset='1' stop-color='#12385f'/></linearGradient></defs><rect width='480' height='900' fill='url(#s)'/><circle cx='245' cy='390' r='74' fill='#ffe4a6'/><path d='M0 470 Q90 430 180 475 T360 470 T540 470 V900 H0Z' fill='#123b60'/><path d='M-20 535 Q60 475 140 530 T300 530 T520 525' fill='none' stroke='#ffcf9b' stroke-width='15' opacity='.7'/><path d='M-30 620 Q60 555 150 620 T330 615 T520 620' fill='none' stroke='url(#w)' stroke-width='28'/><path d='M-20 735 Q80 660 180 730 T380 730 T520 720' fill='none' stroke='#69b9d1' stroke-width='18' opacity='.75'/><path d='M-20 830 Q90 770 190 825 T390 825 T520 820' fill='none' stroke='#0b294d' stroke-width='42'/></svg>\`) },
  { id: 'lavender', name: 'Lavanda', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='s' x2='0' y2='1'><stop stop-color='#e7a7c9'/><stop offset='.55' stop-color='#7a5b9e'/><stop offset='1' stop-color='#211f4c'/></linearGradient></defs><rect width='480' height='900' fill='url(#s)'/><circle cx='370' cy='170' r='65' fill='#ffe0c8' opacity='.8'/><path d='M0 500 Q120 420 240 500 T480 490 V900 H0Z' fill='#4c356f'/><path d='M0 590 Q100 510 200 600 T480 580 V900 H0Z' fill='#322752'/><g stroke='#d6a6ef' stroke-width='7' opacity='.9'><path d='M40 900 Q55 700 25 590 M115 900 Q140 690 95 560 M210 900 Q200 700 230 570 M315 900 Q300 700 345 560 M430 900 Q405 710 450 590'/></g><g fill='#e4b5f5'><g><ellipse cx='25' cy='585' rx='13' ry='34'/><ellipse cx='95' cy='555' rx='13' ry='34'/><ellipse cx='230' cy='565' rx='13' ry='34'/><ellipse cx='345' cy='555' rx='13' ry='34'/><ellipse cx='450' cy='585' rx='13' ry='34'/></g></g></svg>\`) },
  { id: 'forest', name: 'Meşə', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='f' x2='0' y2='1'><stop stop-color='#1a493e'/><stop offset='.55' stop-color='#183c39'/><stop offset='1' stop-color='#101f31'/></linearGradient></defs><rect width='480' height='900' fill='url(#f)'/><path d='M0 0 L115 0 170 390 90 900 0 900Z' fill='#102b2b'/><path d='M480 0 L360 0 305 390 390 900 480 900Z' fill='#0c292a'/><g fill='#2b7657'><path d='M0 120 Q120 10 220 190 L170 390 0 330Z'/><path d='M480 130 Q350 0 260 190 L310 390 480 340Z'/><path d='M0 360 Q90 230 190 390 L130 560 0 550Z'/><path d='M480 350 Q380 230 280 390 L350 570 480 540Z'/></g><path d='M220 900 Q180 650 230 480 Q250 350 240 250 Q290 470 270 620 L330 900Z' fill='#b8a078' opacity='.38'/><path d='M235 900 Q220 650 245 480 Q265 650 290 900Z' fill='#e0c99b' opacity='.25'/><g fill='#ffe7a4' opacity='.6'><circle cx='255' cy='190' r='22'/><circle cx='300' cy='245' r='12'/><circle cx='195' cy='280' r='10'/></g></svg>\`) },
  { id: 'sunset', name: 'Gün batımı', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='g' x2='0' y2='1'><stop stop-color='#ed8c83'/><stop offset='.5' stop-color='#f5b16f'/><stop offset='1' stop-color='#47385f'/></linearGradient></defs><rect width='480' height='900' fill='url(#g)'/><circle cx='345' cy='470' r='92' fill='#ffe0a0'/><path d='M0 610 Q150 540 280 620 T480 590 V900 H0Z' fill='#302a46'/><path d='M0 700 Q120 650 240 700 T480 680 V900 H0Z' fill='#1d263b'/><path d='M245 620 Q260 480 250 360 M250 455 Q170 400 140 340 M252 470 Q330 400 370 335' stroke='#201e2e' stroke-width='24' fill='none' stroke-linecap='round'/><g fill='#222033'><circle cx='145' cy='330' r='76'/><circle cx='220' cy='300' r='100'/><circle cx='335' cy='320' r='94'/><circle cx='390' cy='365' r='65'/></g></svg>\`) },
  { id: 'midnight', name: 'Gecə', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='n' x2='0' y2='1'><stop stop-color='#07132f'/><stop offset='.7' stop-color='#152b50'/><stop offset='1' stop-color='#07152d'/></linearGradient></defs><rect width='480' height='900' fill='url(#n)'/><circle cx='245' cy='260' r='95' fill='#e5e9ff'/><circle cx='280' cy='225' r='95' fill='#0b1b3a'/><g fill='#fff' opacity='.75'><circle cx='60' cy='130' r='3'/><circle cx='390' cy='115' r='3'/><circle cx='130' cy='350' r='2'/><circle cx='420' cy='420' r='2'/><circle cx='320' cy='80' r='2'/></g><path d='M0 560 Q80 520 160 570 T320 560 T480 565 V900 H0Z' fill='#0b2544'/><path d='M0 640 Q100 590 200 650 T400 640 T520 650' stroke='#8ab8e8' stroke-width='10' fill='none' opacity='.55'/><path d='M0 760 Q110 700 220 765 T440 760' stroke='#3d78a7' stroke-width='18' fill='none' opacity='.45'/></svg>\`) },
  { id: 'aurora', name: 'Şimal işıqları', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='a' x2='0' y2='1'><stop stop-color='#081b3c'/><stop offset='1' stop-color='#101e3e'/></linearGradient><linearGradient id='l'><stop stop-color='#35e5bd' stop-opacity='.05'/><stop offset='.5' stop-color='#6b8dff' stop-opacity='.8'/><stop offset='1' stop-color='#c27aff' stop-opacity='.08'/></linearGradient></defs><rect width='480' height='900' fill='url(#a)'/><path d='M-40 420 Q70 80 170 340 T390 280 T530 110' stroke='url(#l)' stroke-width='100' fill='none' opacity='.8'/><path d='M-20 500 Q100 180 210 420 T510 200' stroke='#48e4c3' stroke-width='32' fill='none' opacity='.32'/><path d='M0 660 L100 470 190 610 300 390 480 660 V900 H0Z' fill='#102743'/><path d='M0 710 L110 555 190 690 300 505 480 730 V900 H0Z' fill='#07192d'/><path d='M0 790 Q130 740 250 800 T480 790 V900 H0Z' fill='#102f48'/></svg>\`) },
  { id: 'sakura', name: 'Sakura', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='p' x2='0' y2='1'><stop stop-color='#533b68'/><stop offset='.5' stop-color='#9a668e'/><stop offset='1' stop-color='#292b4c'/></linearGradient></defs><rect width='480' height='900' fill='url(#p)'/><path d='M-30 180 Q170 260 300 90 T520 140 M80 0 Q110 190 250 260' stroke='#39253f' stroke-width='22' fill='none'/><g fill='#ffc5dd'><g><ellipse cx='110' cy='190' rx='25' ry='48'/><ellipse cx='150' cy='155' rx='25' ry='48' transform='rotate(72 150 155)'/><ellipse cx='185' cy='205' rx='25' ry='48' transform='rotate(140 185 205)'/><ellipse cx='145' cy='245' rx='25' ry='48' transform='rotate(210 145 245)'/><ellipse cx='95' cy='235' rx='25' ry='48' transform='rotate(280 95 235)'/></g><g transform='translate(240 100) scale(.7)'><ellipse cx='0' cy='-35' rx='24' ry='44'/><ellipse cx='38' cy='-5' rx='24' ry='44'/><ellipse cx='22' cy='40' rx='24' ry='44'/><ellipse cx='-28' cy='35' rx='24' ry='44'/><ellipse cx='-40' cy='-10' rx='24' ry='44'/></g></g><g fill='#ffe6a6'><circle cx='145' cy='200' r='13'/><circle cx='230' cy='95' r='10'/></g><g fill='#ffd7e7' opacity='.7'><circle cx='350' cy='360' r='8'/><circle cx='390' cy='480' r='6'/><circle cx='70' cy='420' r='7'/></g></svg>\`) },
  { id: 'marble', name: 'Mərmər', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='m' x2='1' y2='1'><stop stop-color='#18202f'/><stop offset='.5' stop-color='#44404b'/><stop offset='1' stop-color='#111a2a'/></linearGradient></defs><rect width='480' height='900' fill='url(#m)'/><path d='M-50 100 Q90 160 140 300 T300 450 T520 650' stroke='#d8b77d' stroke-width='7' fill='none' opacity='.85'/><path d='M-50 130 Q90 190 140 330 T300 480 T520 680' stroke='#fff0c8' stroke-width='2' fill='none' opacity='.75'/><path d='M-20 570 Q100 470 170 600 T340 750 T510 820' stroke='#c99d5e' stroke-width='9' fill='none' opacity='.8'/><path d='M-20 600 Q100 500 170 630 T340 780 T510 850' stroke='#f5e1b7' stroke-width='2' fill='none' opacity='.7'/><path d='M320 -20 Q260 130 350 240 T430 430' stroke='#a88b65' stroke-width='4' fill='none' opacity='.7'/></svg>\`) },
  { id: 'geometry', name: 'Həndəsi', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='g' x2='1' y2='1'><stop stop-color='#111a39'/><stop offset='.55' stop-color='#292c62'/><stop offset='1' stop-color='#11172e'/></linearGradient></defs><rect width='480' height='900' fill='url(#g)'/><path d='M-40 210 L180 0 390 160 160 390Z' fill='#3d4db1' opacity='.55'/><path d='M180 0 L500 210 300 430 160 390Z' fill='#6c4ec5' opacity='.42'/><path d='M-30 570 L180 350 410 540 180 770Z' fill='#293c88' opacity='.6'/><path d='M180 350 L520 500 410 780 180 770Z' fill='#6244a8' opacity='.35'/><g fill='none' stroke='#9d8cff' stroke-width='4' opacity='.65'><path d='M-40 210 L180 0 390 160 160 390Z'/><path d='M-30 570 L180 350 410 540 180 770Z'/></g></svg>\`) },
  { id: 'desert', name: 'Səhra', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='d' x2='0' y2='1'><stop stop-color='#f2b77e'/><stop offset='.55' stop-color='#bd795b'/><stop offset='1' stop-color='#3d344c'/></linearGradient></defs><rect width='480' height='900' fill='url(#d)'/><circle cx='340' cy='300' r='72' fill='#ffe5a5'/><path d='M0 580 Q140 430 270 590 T520 550 V900 H0Z' fill='#a96143'/><path d='M-40 700 Q120 520 280 700 T520 660 V900 H-40Z' fill='#754638'/><path d='M-20 820 Q130 650 300 820 T520 790' fill='none' stroke='#d89a64' stroke-width='18'/><path d='M0 890 Q140 730 320 890' fill='none' stroke='#e9b779' stroke-width='10' opacity='.6'/></svg>\`) },
  { id: 'city', name: 'Gecə şəhəri', background: wallpaperImage(\`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 480 900'><defs><linearGradient id='c' x2='0' y2='1'><stop stop-color='#121e3d'/><stop offset='.65' stop-color='#25365c'/><stop offset='1' stop-color='#11182d'/></linearGradient></defs><rect width='480' height='900' fill='url(#c)'/><path d='M0 360 H70 V760 H0Z M85 250 H160 V760 H85Z M175 420 H245 V760 H175Z M260 190 H340 V760 H260Z M355 330 H480 V760 H355Z' fill='#101a30'/><g fill='#f6c878'><path d='M100 300h12v22h-12z M130 360h12v22h-12z M280 250h12v22h-12z M310 320h12v22h-12z M390 390h12v22h-12z M430 450h12v22h-12z'/></g><path d='M0 760 Q120 730 240 760 T480 750 V900 H0Z' fill='#0a172c'/><path d='M0 810 Q120 790 240 810 T480 800' stroke='#5e9fd2' stroke-width='12' fill='none' opacity='.65'/><path d='M0 860 Q120 840 240 860 T480 850' stroke='#b37bd8' stroke-width='8' fill='none' opacity='.55'/></svg>\`) },
];

interface ChatItem {
  chatId: string;
  id: string;
  name: string;
  username: string;
  avatar: string;
  isOnline: boolean;
  lastMsg: string;
  lastMessageSenderId?: string;
  lastMessageDeliveredAt?: number;
  lastMessageReadAt?: number;
  time: string;
  isArchived?: boolean;
  unreadCount?: number;
}

function formatPresenceTime(ts: number): string {
  if (!ts) return '';
  const date = new Date(ts);
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday = date.getFullYear() === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && date.getDate() === yesterday.getDate();
  const time = date.toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Bu gün ${time}`;
  if (isYesterday) return `Dünən ${time}`;
  return `${date.toLocaleDateString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${time}`;
}

function formatTime(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function callDateKey(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatCallTime(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('az-AZ', { hour: '2-digit', minute: '2-digit' });
}

function formatCallDateHeading(ts: number, now = new Date()): string {
  const date = new Date(ts);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((today - target) / 86400000);
  if (daysAgo === 0) return 'Bu gün';
  if (daysAgo === 1) return 'Dünən';
  return date.toLocaleDateString('az-AZ', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function groupCallHistoryByDate(items: CallHistoryItem[]): Array<{ key: string; label: string; calls: CallHistoryItem[] }> {
  const groups = new Map<string, { key: string; label: string; calls: CallHistoryItem[] }>();
  const now = new Date();
  items.forEach((call) => {
    const key = callDateKey(call.createdAt);
    let group = groups.get(key);
    if (!group) {
      group = { key, label: formatCallDateHeading(call.createdAt, now), calls: [] };
      groups.set(key, group);
    }
    group.calls.push(call);
  });
  return [...groups.values()];
}

function formatDuration(ms: number): string {
  const sec = Math.max(1, Math.round(ms / 1000));
  return `${sec}s`;
}

function chatSummaryToItem(chat: ChatSummary): ChatItem {
  return {
    chatId: chat.chatId,
    id: chat.otherUserId,
    name: chat.otherUserName,
    username: chat.otherUserHandle,
    avatar: chat.otherUserAvatar || '',
    isOnline: false,
    lastMsg: chat.lastMessage || 'Söhbət',
    lastMessageSenderId: chat.lastMessageSenderId || '',
    lastMessageDeliveredAt: Number(chat.lastMessageDeliveredAt) || 0,
    lastMessageReadAt: Number(chat.lastMessageReadAt) || 0,
    time: formatTime(chat.lastMessageAt),
    isArchived: Boolean(chat.archived),
    unreadCount: Math.max(0, Number(chat.unreadCount) || 0),
  };
}

function getMyProfileMeta(): { name: string; handle: string; avatar: string } {
  if (typeof window === 'undefined') return { name: '', handle: '', avatar: '' };
  try {
    const raw = localStorage.getItem('app_current_user_v6');
    if (!raw) return { name: '', handle: '', avatar: '' };
    const u = JSON.parse(raw);
    const avatar = u.avatar || u.photoURL || u.photoUrl || u.userAvatar || u.avatarUrl || u.profileImage || u.profilePhoto || '';
    return {
      name: [u.name, u.surname].filter(Boolean).join(' '),
      handle: u.handle || '',
      avatar: typeof avatar === 'string' && !avatar.includes('photo-1535713875002-d1d0cf377fde') ? avatar : '',
    };
  } catch {
    return { name: '', handle: '', avatar: '' };
  }
}

function staticMapUrl(lat: number, lng: number): string {
  return `https://staticmap.openstreetmap.de/staticmap.php?center=${lat},${lng}&zoom=15&size=280x140&markers=${lat},${lng},red`;
}

async function openMessageAsset(m: StoredMessage): Promise<void> {
  const url = m.mediaUrl || m.audioUrl;
  if (!url) return;

  const isApk = (m.fileName || '').toLowerCase().endsWith('.apk');
  if (isApk && Capacitor.getPlatform() === 'android') {
    try {
      await NativeDownloads.downloadApk({ url, fileName: m.fileName || 'GESBX.apk' });
      window.alert('APK Yükləmələr (Downloads) qovluğuna endirilir. Endirmə bitəndə Android quraşdırıcısı açılacaq.');
    } catch (error) {
      console.error('[Message] APK download failed:', error);
      window.alert('APK endirilə bilmədi. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
    }
    return;
  }

  if (m.type === 'file' || m.type === 'audio') {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (m.fileName) link.download = m.fileName;
    link.click();
    return;
  }

  if (url.startsWith('http') || url.startsWith('data:') || url.startsWith('blob:')) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function ReplyQuote({ m, myId }: { m: StoredMessage; myId: string }) {
  if (!m.replyTo) return null;
  const who = m.replyTo.senderId === myId ? 'Öz mesajınız' : 'Cavab verilən mesaj';
  const preview = m.replyTo.text || (
    m.replyTo.type === 'image' ? '📷 Şəkil' :
    m.replyTo.type === 'video' ? '🎬 Video' :
    m.replyTo.type === 'audio' ? '🎤 Səs mesajı' :
    m.replyTo.type === 'file' ? '📎 Fayl' : 'Mesaj'
  );
  return (
    <div className={styles.messageReplyQuote}>
      <strong>{who}</strong>
      <span>{preview}</span>
    </div>
  );
}

function MessageBubble({
  m,
  myId,
  onOpenMedia,
}: {
  m: StoredMessage;
  myId: string;
  onOpenMedia?: (m: StoredMessage) => void;
}) {
  const mine = m.senderId === myId;
  const cls = mine ? styles.bubbleMine : styles.bubbleTheirs;
  const timeLabel = formatTime(m.createdAt);
  const editedLabel = m.editedAt ? ' · redaktə olunub' : '';
  const statusMark = mine ? (m.readAt ? 'Oxunub' : m.deliveredAt ? 'Çatdırılıb' : 'Göndərilib') : '';
  const statusClass = m.readAt ? styles.messageStatusRead : m.deliveredAt ? styles.messageStatusDelivered : styles.messageStatusSent;

  if (m.type === 'audio' && m.audioUrl) {
    return (
      <div className={cls}>
        <ReplyQuote m={m} myId={myId} />
        {m.forwardedFrom && <div className={styles.messageForwarded}>↗️ Ötürülüb</div>}
        <VoiceMessagePlayer src={m.audioUrl} durationMs={m.audioDurationMs} waveform={m.audioWaveform} />
        <div className={styles.bubbleMeta}>🎤 Səs mesajı · {timeLabel} {statusMark && <span className={statusClass} title={statusMark} aria-label={statusMark} />}</div>
      </div>
    );
  }

  if ((m.type === 'image' || m.type === 'video') && m.mediaUrl) {
    return (
      <div className={cls}>
        <ReplyQuote m={m} myId={myId} />
        {m.forwardedFrom && <div className={styles.messageForwarded}>↗️ Ötürülüb</div>}
        <button
          type="button"
          className={styles.mediaOpenBtn}
          onClick={(e) => {
            e.stopPropagation();
            onOpenMedia?.(m);
          }}
        >
          {m.type === 'image' ? (
            <img src={m.mediaUrl} alt="Şəkil" className={styles.mediaMessageImage} />
          ) : (
            <video src={m.mediaUrl} controls playsInline className={styles.mediaMessageVideo} preload="metadata" />
          )}
        </button>
        <div className={styles.bubbleMeta}>
          {m.type === 'image' ? '📷 Şəkil' : '🎬 Video'} · {timeLabel} {statusMark && <span className={statusClass} title="Mesaj statusu" aria-label="Mesaj statusu" />}
        </div>
      </div>
    );
  }

  if (m.type === 'file' && m.mediaUrl) {
    const ext = (m.fileName || '').split('.').pop()?.toUpperCase() || 'FILE';
    return (
      <div className={cls}>
        <ReplyQuote m={m} myId={myId} />
        {m.forwardedFrom && <div className={styles.messageForwarded}>↗️ Ötürülüb</div>}
        <button
          type="button"
          className={styles.waDocCard}
          onClick={(e) => {
            e.stopPropagation();
            onOpenMedia?.(m);
          }}
        >
          <span className={styles.waDocIcon}>{ext.slice(0, 4)}</span>
          <span className={styles.waDocInfo}>
            <span className={styles.waDocName}>{m.fileName || 'Sənəd'}</span>
            <span className={styles.waDocMeta}>{(m.fileName || '').toLowerCase().endsWith('.apk') ? 'APK · Telefona yüklə və quraşdır' : 'Aç / yüklə'} · {timeLabel} {statusMark && <span className={statusClass} title={statusMark} aria-label={statusMark} />}</span>
          </span>
        </button>
      </div>
    );
  }

  if (m.type === 'location' && m.locationLat != null && m.locationLng != null) {
    const mapsUrl = m.mediaUrl || `https://www.google.com/maps?q=${m.locationLat},${m.locationLng}`;
    return (
      <div className={cls}>
        <ReplyQuote m={m} myId={myId} />
        {m.forwardedFrom && <div className={styles.messageForwarded}>↗️ Ötürülüb</div>}
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={styles.waLocationCard}>
          <img src={staticMapUrl(m.locationLat, m.locationLng)} alt="Xəritə" className={styles.waLocationMap} />
          <span className={styles.waLocationLabel}>📍 {m.text || 'Konum'}</span>
          <span className={styles.waLocationMeta}>Xəritədə aç · {timeLabel} {statusMark && <span className={statusClass} title={statusMark} aria-label={statusMark} />}</span>
        </a>
      </div>
    );
  }

  if (m.type === 'call') {
    return <ChatSystemPill time={timeLabel}>{m.text}</ChatSystemPill>;
  }

  return (
    <div className={cls}>
      <ReplyQuote m={m} myId={myId} />
      {m.forwardedFrom && <div className={styles.messageForwarded}>↗️ Ötürülüb</div>}
      <span className={styles.bubbleText}>{m.text}</span>
      <div className={styles.bubbleTime}>
        {timeLabel}
        {editedLabel}
        {statusMark && <span className={statusClass} title="Mesaj statusu" aria-label="Mesaj statusu" />}
      </div>
    </div>
  );
}

export default function MessagesPageClient() {
  const searchParams = useSearchParams();
  const { userId, playerProfile } = useUser();
  const { startCall } = useCall();
  const t = useAppStrings();
  const myId = getAppUserId(userId) || 'guest';
  const chatWallpaper = resolveBannerImage(playerProfile?.cosmetics);
  const { relayPrivateMessage, subscribePrivateMessages, realtimeHub, ensureAppSocket } = useAppBrain();

  const [chats, setChats] = useState<ChatItem[]>([]);
  const processedIncomingMessageIdsRef = useRef(new Set<string>());
  const readReconciledChatIdsRef = useRef(new Set<string>());
  const [selectedChat, setSelectedChat] = useState<ChatItem | null>(null);
  const [peerPresence, setPeerPresence] = useState<{ userId: string; isOnline: boolean; lastSeenAt: number }>({ userId: '', isOnline: false, lastSeenAt: 0 });
  const [myAvatar, setMyAvatar] = useState(() => getMyProfileMeta().avatar);
  const avatarLookupRef = useRef(new Set<string>());
  const avatarCacheRef = useRef(new Map<string, string>());
  const resolvedAvatarRef = useRef(new Set<string>());
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [messageText, setMessageText] = useState('');
  const composeInputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const field = composeInputRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 168)}px`;
  }, [messageText]);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [recordingWaveform, setRecordingWaveform] = useState<number[]>(() => Array(28).fill(4));
  const [recordingLocked, setRecordingLocked] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [inboxTab, setInboxTab] = useState<InboxTab>('chats');
  const [showCallSettings, setShowCallSettings] = useState(false);
  const [showRequests, setShowRequests] = useState(false);
  const [messageContacts, setMessageContacts] = useState<MessageContact[]>([]);
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>([]);
  const [selectedCallForDelete, setSelectedCallForDelete] = useState<string | null>(null);
  const [callSwipeDrag, setCallSwipeDrag] = useState<{ id: string; progress: number } | null>(null);
  const callSwipeStartRef = useRef<{ id: string; x: number; width: number } | null>(null);
  const [selectedChatForDelete, setSelectedChatForDelete] = useState<string | null>(null);
  const [chatSwipeDrag, setChatSwipeDrag] = useState<{ id: string; progress: number } | null>(null);
  const chatSwipeStartRef = useRef<{ id: string; x: number; width: number } | null>(null);
  const [callFriends, setCallFriends] = useState<AppUserProfile[]>([]);
  const [listSearch, setListSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [isAndroidApp, setIsAndroidApp] = useState(false);

  const [showSearch, setShowSearch] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showWallpaperPicker, setShowWallpaperPicker] = useState(false);
  const [wallpaperByChat, setWallpaperByChat] = useState<Record<string, string>>({});
  const [draftWallpaperId, setDraftWallpaperId] = useState('default');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`gesbx_chat_wallpapers_v1:${myId}`);
      const parsed = raw ? JSON.parse(raw) : {};
      setWallpaperByChat(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
    } catch {
      setWallpaperByChat({});
    }
  }, [myId]);

  const activeWallpaperId = selectedChat ? (wallpaperByChat[selectedChat.chatId] || 'default') : 'default';
  const activeWallpaper = CHAT_WALLPAPERS.find((item) => item.id === activeWallpaperId) || CHAT_WALLPAPERS[0];
  const applyChatWallpaper = () => {
    if (!selectedChat) return;
    const next = { ...wallpaperByChat, [selectedChat.chatId]: draftWallpaperId };
    setWallpaperByChat(next);
    try {
      localStorage.setItem(`gesbx_chat_wallpapers_v1:${myId}`, JSON.stringify(next));
    } catch (error) {
      console.error('[Messages] Could not save chat wallpaper:', error);
    }
    setShowWallpaperPicker(false);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AppUserProfile[]>([]);
  const [reportReason, setReportReason] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [messageInfo, setMessageInfo] = useState<StoredMessage | null>(null);
  const [contextMenu, setContextMenu] = useState<{ message: StoredMessage; anchor: DOMRect } | null>(null);
  const [editingMessage, setEditingMessage] = useState<StoredMessage | null>(null);
  const [replyTarget, setReplyTarget] = useState<StoredMessage | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<StoredMessage | null>(null);
  const [mediaViewer, setMediaViewer] = useState<{
    url: string;
    type: 'image' | 'video' | 'file';
    fileName?: string;
  } | null>(null);

  useEffect(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    setIsAndroidApp(/Android/i.test(ua) && /GesbxNative/i.test(ua));
  }, []);

  const scrollRef = useRef<HTMLDivElement>(null);
  const keepChatAtBottomRef = useRef(true);
  const deepLinkHandled = useRef(false);
  const selectedChatRef = useRef<ChatItem | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef(0);
  const recordPendingStopRef = useRef(false);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingAudioContextRef = useRef<AudioContext | null>(null);
  const recordingAnalyserRef = useRef<AnalyserNode | null>(null);
  const recordingVisualFrameRef = useRef<number | null>(null);
  const recordingSamplesRef = useRef<number[]>([]);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    selectedChatRef.current = selectedChat;
    if (selectedChat?.chatId) setChats((prev) => prev.map((chat) => chat.chatId === selectedChat.chatId ? { ...chat, unreadCount: 0 } : chat));
    keepChatAtBottomRef.current = true;
    setSelectionMode(false);
    setSelectedIds([]);
    setContextMenu(null);
    setEditingMessage(null);
  }, [selectedChat?.chatId]);

  // Refresh the peer photo whenever a chat is opened, even when old chat
  // metadata contains a non-empty but stale/broken placeholder URL.
  useEffect(() => {
    if (!selectedChat?.id || !myId || myId === 'guest') return;
    const peerId = String(selectedChat.id);
    // Do not wait for the inbox's background lookup: opening a chat always
    // performs its own profile refresh, so the first open is sufficient.
    void getUserProfile(peerId).then((profile) => {
      const avatar = profile?.avatar || '';
      if (!avatar) return;
      resolvedAvatarRef.current.add(peerId);
      avatarCacheRef.current.set(peerId, avatar);
      setChats((rows) => rows.map((row) => row.id === peerId ? { ...row, avatar } : row));
      setSelectedChat((current) => current?.id === peerId ? { ...current, avatar } : current);
    }).catch((error) => {
      console.debug('[Message] profile photo lookup deferred:', error);
    });
    void prepareZegoCallInvitee(peerId, selectedChat.name, avatarCacheRef.current.get(peerId) || selectedChat.avatar)
      .catch((error) => console.debug('[Call] invitee warm-up deferred:', error));
  }, [selectedChat?.id, selectedChat?.name, myId]);

  useEffect(() => {
    let active = true;
    if (myId && myId !== 'guest') {
      void getUserProfile(String(myId)).then((profile) => {
        if (active && profile?.avatar) setMyAvatar(profile.avatar);
      }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [myId]);

  useEffect(() => {
    if (!myId || myId === 'guest') return;
    return listenBlockedMessageUsers(myId, setBlockedIds, (error) => console.error('[Message] blok siyahısı yüklənmədi:', error));
  }, [myId]);

  useEffect(() => {
    if (!myId || myId === 'guest') return;
    return listenMessageContacts(myId, setMessageContacts);
  }, [myId]);

  useEffect(() => {
    if (!myId || myId === 'guest') return;
    let errorShown = false;
    return listenCallHistory(myId, setCallHistory, (error) => {
      console.error('[Calls] zəng tarixçəsi yüklənmədi:', error);
      if (!errorShown) {
        errorShown = true;
        alert('Zəng tarixçəsi yüklənmədi: ' + error.message);
      }
    });
  }, [myId]);

  // Repair legacy call records that did not persist the peer's display name.
  useEffect(() => {
    let active = true;
    const missingNames = [...new Set(callHistory
      .filter((call) => !call.peerName || call.peerName === 'İstifadəçi' || call.peerName === 'User')
      .map((call) => call.peerId)
      .filter(Boolean))];
    missingNames.forEach((peerId) => {
      void getUserProfile(peerId).then((profile) => {
        if (!active || !profile) return;
        const fullName = [profile.name, profile.surname].filter(Boolean).join(' ').trim() || profile.handle || '';
        if (!fullName) return;
        setCallHistory((current) => current.map((call) =>
          call.peerId === peerId && (!call.peerName || call.peerName === 'İstifadəçi' || call.peerName === 'User')
            ? { ...call, peerName: fullName }
            : call
        ));
      }).catch((error) => console.debug('[Calls] peer name lookup deferred:', peerId, error));
    });
    return () => { active = false; };
  }, [callHistory]);

  useEffect(() => {
    let active = true;
    if (!myId || myId === 'guest') {
      setCallFriends([]);
      return () => { active = false; };
    }
    void Promise.all([getFollowerProfiles(myId), getFollowingProfiles(myId)])
      .then(([followers, following]) => {
        if (!active) return;
        const unique = new Map<string, AppUserProfile>();
        [...followers, ...following].forEach((profile) => {
          const previous = unique.get(profile.id);
          unique.set(profile.id, {
            ...previous,
            ...profile,
            avatar: profile.avatar || previous?.avatar,
          });
        });
        const profiles = [...unique.values()];
        setCallFriends(profiles);
        // Follower/following indexes can contain an incomplete profile snapshot.
        // Resolve missing photos from the canonical public profile records.
        profiles.filter((profile) => !profile.avatar).forEach((profile) => {
          void getUserProfile(profile.id).then((fresh) => {
            if (!active || !fresh?.avatar) return;
            setCallFriends((current) => current.map((item) =>
              item.id === profile.id ? { ...item, ...fresh, avatar: fresh.avatar } : item
            ));
          }).catch((error) => console.debug('[Calls] profile photo lookup deferred:', error));
        });
      })
      .catch(err => console.error('[Calls] əlaqə siyahısı yüklənmədi:', err));
    return () => { active = false; };
  }, [myId]);

  useEffect(() => {
    if (!myId || myId === 'guest') return;
    return listenUserChats(myId, (summaries) => {
      const mapped = summaries.map((summary) => {
        const item = chatSummaryToItem(summary);
        // A cached profile photo wins over stale avatar metadata stored in a chat.
        return { ...item, avatar: avatarCacheRef.current.get(item.id) || item.avatar || '' };
      });
      setChats(mapped);
      mapped.forEach((item) => {
        // Refresh every peer once per screen session, not only empty-avatar rows.
        // This repairs legacy chats whose stored avatar is an obsolete URL.
        if (resolvedAvatarRef.current.has(item.id) || avatarLookupRef.current.has(item.id)) return;
        avatarLookupRef.current.add(item.id);
        void getUserProfile(item.id).then((profile) => {
          if (!profile) return;
          const avatar = profile.avatar || '';
          const name = [profile.name, profile.surname].filter(Boolean).join(' ').trim();
          const username = profile.handle || '';
          if (avatar) {
            resolvedAvatarRef.current.add(item.id);
            avatarCacheRef.current.set(item.id, avatar);
          }
          setChats((prev) => prev.map((chat) => chat.id === item.id ? {
            ...chat,
            name: name || chat.name,
            username: username || chat.username,
            avatar: avatar || chat.avatar,
          } : chat));
          setSelectedChat((prev) => prev?.id === item.id ? {
            ...prev,
            name: name || prev.name,
            username: username || prev.username,
            avatar: avatar || prev.avatar,
          } : prev);
        }).catch((error) => {
          console.debug('[Message] chat profile refresh deferred:', item.id, error);
        }).finally(() => {
          avatarLookupRef.current.delete(item.id);
        });
      });
    }, (error) => {
      console.error('[Message] söhbət siyahısı yüklənmədi:', error);
      alert('Söhbət siyahısı serverdən yüklənmədi: ' + error.message);
    });
  }, [myId]);

  useEffect(() => {
    const activeChatId = selectedChat?.chatId;
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    return listenChatMessages(activeChatId, String(myId), (nextMessages) => {
      setMessages(nextMessages);

      // Keep the inbox dot in sync when the server changes delivery/read
      // timestamps on our latest outgoing message while this chat is open.
      const latestMessage = nextMessages[nextMessages.length - 1];
      if (latestMessage && String(latestMessage.senderId) === String(myId)) {
        setChats((prev) => prev.map((chat) => chat.chatId === activeChatId
          ? {
              ...chat,
              lastMessageSenderId: String(myId),
              lastMessageDeliveredAt: Number(latestMessage.deliveredAt) || 0,
              lastMessageReadAt: Number(latestMessage.readAt) || 0,
            }
          : chat));
      }

      const visible = typeof document !== 'undefined' && document.visibilityState === 'visible';
      const receivedByMe = nextMessages.filter((message) => String(message.recipientId) === String(myId));
      const unread = receivedByMe.filter((message) => !message.deliveredAt || (visible && !message.readAt));
      const shouldReconcileRead = visible && !readReconciledChatIdsRef.current.has(activeChatId);
      if (unread.length || shouldReconcileRead) {
        const status: { deliveredAt?: number; readAt?: number } = { deliveredAt: Date.now() };
        if (visible) status.readAt = Date.now();
        const ids = shouldReconcileRead ? receivedByMe.map((message) => message.id) : unread.map((message) => message.id);
        if (shouldReconcileRead) readReconciledChatIdsRef.current.add(activeChatId);
        void markMessagesReceived(activeChatId, ids, status, String(myId)).catch((err) => {
          if (shouldReconcileRead) readReconciledChatIdsRef.current.delete(activeChatId);
          console.warn('[Message] bulk status update failed:', err);
        });
      }
    }, (error) => {
      // Tarixçə sorğusu şəbəkə/Firestore səbəbindən müvəqqəti alınmasa,
      // istifadəçini popup ilə narahat etmə; listener avtomatik yenidən cəhd edir.
      console.warn('[Message] history load will retry automatically:', error);
    });
  }, [selectedChat?.chatId]);

  const applyIncomingMessage = useCallback((message: StoredMessage) => {
    const preview = messagePreview(message);
    const time = formatTime(message.createdAt);
    const isUnreadIncoming = String(message.recipientId) === String(myId)
      && selectedChatRef.current?.chatId !== message.chatId
      && !processedIncomingMessageIdsRef.current.has(String(message.id));
    if (String(message.recipientId) === String(myId) && message.id) processedIncomingMessageIdsRef.current.add(String(message.id));

    // Our own sent messages can be echoed by realtime delivery. They may update
    // an existing chat preview, but must never be processed as incoming messages
    // or create an incoming conversation/request in the sender's inbox.
    if (String(message.senderId) === String(myId)) {
      setChats((prev) => prev.map((chat) => chat.chatId === message.chatId
        ? { ...chat, lastMsg: preview, lastMessageSenderId: String(myId), lastMessageDeliveredAt: Number(message.deliveredAt) || 0, lastMessageReadAt: Number(message.readAt) || 0, time }
        : chat));
      return;
    }

    setChats((prev) => {
      const idx = prev.findIndex((c) => c.chatId === message.chatId);
      if (idx === -1) {
        const otherId = message.senderId === myId ? message.recipientId : message.senderId;
        const chat: ChatItem = {
          chatId: message.chatId,
          id: otherId,
          name: 'İstifadəçi',
          username: '',
          avatar: '',
          isOnline: false,
          lastMsg: preview,
          lastMessageSenderId: String(message.senderId),
          lastMessageDeliveredAt: Number(message.deliveredAt) || 0,
          lastMessageReadAt: Number(message.readAt) || 0,
          time,
          unreadCount: isUnreadIncoming ? 1 : 0,
        };
        void getUserProfile(otherId).then(async (profile) => {
          if (!profile) return;
          const name = [profile.name, profile.surname].filter(Boolean).join(' ').trim();
          const username = profile.handle || '';
          const avatar = profile.avatar || '';
          if (avatar) {
            avatarCacheRef.current.set(otherId, avatar);
            resolvedAvatarRef.current.add(otherId);
          }
          setChats((rows) => rows.map((row) => row.id === otherId ? {
            ...row,
            name: name || row.name,
            username: username || row.username,
            avatar: avatar || row.avatar,
          } : row));
          setSelectedChat((current) => current?.id === otherId ? {
            ...current,
            name: name || current.name,
            username: username || current.username,
            avatar: avatar || current.avatar,
          } : current);
          const myMeta = getMyProfileMeta();
          try {
            await ensurePrivateChat({
              senderId: String(myId),
              recipientId: otherId,
              senderName: myMeta.name,
              senderHandle: myMeta.handle,
              senderAvatar: myMeta.avatar,
              recipientName: name || 'İstifadəçi',
              recipientHandle: username,
              recipientAvatar: avatar,
            });
          } catch (error) {
            console.debug('[Message] incoming conversation sync deferred:', error);
          }
        }).catch((error) => console.debug('[Message] incoming profile lookup deferred:', error));
        return [chat, ...prev];
      }
      const next = [...prev];
      const item = { ...next[idx], lastMsg: preview, lastMessageSenderId: String(message.senderId), lastMessageDeliveredAt: Number(message.deliveredAt) || 0, lastMessageReadAt: Number(message.readAt) || 0, time, unreadCount: isUnreadIncoming ? (next[idx].unreadCount || 0) + 1 : next[idx].unreadCount };
      next.splice(idx, 1);
      return [item, ...next];
    });

    if (selectedChatRef.current?.chatId === message.chatId) {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === message.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = message;
          return next.sort((a, b) => a.createdAt - b.createdAt);
        }
        return [...prev, message].sort((a, b) => a.createdAt - b.createdAt);
      });
    }
  }, [myId]);

  const relayMessage = useCallback((recipientId: string, message: StoredMessage) => {
    relayPrivateMessage(recipientId, message);
    applyIncomingMessage(message);
  }, [relayPrivateMessage, applyIncomingMessage]);

  const trackMessageContact = useCallback(async (recipientId: string, preview: string) => {
    const myMeta = getMyProfileMeta();
    await registerMessageContact({
      ownerId: recipientId,
      contactId: myId,
      initiatedBy: myId,
      contactName: myMeta.name,
      contactAvatar: myMeta.avatar,
      contactHandle: myMeta.handle,
      lastPreview: preview,
    });
  }, [myId]);

  const getMessageTransferUrl = useCallback((message: StoredMessage): string | undefined => {
    return message.audioUrl || message.mediaUrl;
  }, []);

  const dispatchFastMessage = useCallback(
    (
      recipientId: string,
      preview: string,
      result: FastSendResult,
      options?: { replacePendingId?: string }
    ) => {
      const { instant, persist, localPreviewUrl } = result;
      const transferUrl = getMessageTransferUrl(instant);

      setMessages((prev) => {
        let next = options?.replacePendingId
          ? prev.filter((m) => m.id !== options.replacePendingId)
          : [...prev];
        const idx = next.findIndex((m) => m.id === instant.id);
        if (idx >= 0) {
          next[idx] = instant;
        } else {
          next = [...next, instant];
        }
        return next.sort((a, b) => a.createdAt - b.createdAt);
      });

      applyIncomingMessage(instant);

      if (isTransferableMessageUrl(transferUrl)) {
        relayPrivateMessage(recipientId, instant);
      }

      void trackMessageContact(recipientId, preview);

      void persist()
        .then((final) => {
          const finalUrl = getMessageTransferUrl(final);
          const instantUrl = getMessageTransferUrl(instant);
          if (!isTransferableMessageUrl(instantUrl) || finalUrl !== instantUrl) {
            relayPrivateMessage(recipientId, final);
          }
          setMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === final.id);
            if (idx < 0) return prev;
            const next = [...prev];
            next[idx] = final;
            return next.sort((a, b) => a.createdAt - b.createdAt);
          });
        })
        .catch((err) => {
          console.error('[Message] persist failed:', err);
          setMessages((prev) => prev.filter((message) => message.id !== instant.id));
          alert(err instanceof Error ? `Fayl/mesaj göndərilmədi: ${err.message}` : 'Fayl/mesaj serverdə saxlanmadı. Yenidən cəhd edin.');
        })
        .finally(() => {
          if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
        });
    },
    [applyIncomingMessage, relayPrivateMessage, trackMessageContact, getMessageTransferUrl]
  );

  const stopRecordingVisualizer = useCallback(() => {
    if (recordingVisualFrameRef.current !== null) {
      cancelAnimationFrame(recordingVisualFrameRef.current);
      recordingVisualFrameRef.current = null;
    }
    recordingAnalyserRef.current = null;
    const context = recordingAudioContextRef.current;
    recordingAudioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
    setRecordingWaveform(Array(28).fill(4));
  }, []);

  const cleanupRecordingStream = useCallback(() => {
    stopRecordingVisualizer();
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    mediaRecorderRef.current = null;
    recordChunksRef.current = [];
    setRecording(false);
  }, [stopRecordingVisualizer]);

  const finalizeVoiceRecording = useCallback(
    async (recorder: MediaRecorder, mimeType: string) => {
      mediaRecorderRef.current = null;
      setRecording(false);
      setRecordingLocked(false);
      stopRecordingVisualizer();

      recordStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordStreamRef.current = null;

      const wasCancelled = recordCancelledRef.current;
      recordCancelledRef.current = false;
      const blobType = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(recordChunksRef.current, { type: blobType });
      recordChunksRef.current = [];

      if (wasCancelled) return;

      const durationMs = Math.max(0, Date.now() - recordStartRef.current);
      const samples = recordingSamplesRef.current;
      const waveformBars = 36;
      const audioWaveform = samples.length
        ? Array.from({ length: waveformBars }, (_, index) => {
            const start = Math.floor((index * samples.length) / waveformBars);
            const end = Math.max(start + 1, Math.floor(((index + 1) * samples.length) / waveformBars));
            return Math.max(5, Math.min(100, Math.round(Math.max(...samples.slice(start, end), 0))));
          })
        : Array(waveformBars).fill(5);
      recordingSamplesRef.current = [];
      const chat = selectedChatRef.current;

      if (!chat) {
        console.warn('[VoiceMessage] Chat seçilməyib, səs mesajı ləğv edildi.');
        return;
      }

      if (blob.size < 100 || durationMs < 300) {
        if (durationMs >= 100) {
          alert('Səs mesajı çox qısadır. Bir az daha uzun saxlayın.');
        }
        return;
      }

      const myMeta = getMyProfileMeta();
      const chatId = buildChatId(String(myId), String(chat.id));
      const previewUrl = URL.createObjectURL(blob);
      const pendingId = `voice-pending-${Date.now()}`;

      const optimisticMessage: StoredMessage = {
        id: pendingId,
        chatId,
        senderId: String(myId),
        recipientId: String(chat.id),
        type: 'audio',
        audioUrl: previewUrl,
        audioDurationMs: durationMs,
        audioWaveform,
        createdAt: Date.now(),
      };

      applyIncomingMessage(optimisticMessage);

      try {
        const result = await sendAudioMessageFast({
          senderId: String(myId),
          recipientId: String(chat.id),
          audioBlob: blob,
          durationMs,
          audioWaveform,
          senderName: myMeta.name,
          senderHandle: myMeta.handle,
          senderAvatar: myMeta.avatar,
          recipientName: chat.name,
          recipientHandle: chat.username,
          recipientAvatar: chat.avatar,
        });

        dispatchFastMessage(String(chat.id), '🎤 Səs mesajı', result, {
          replacePendingId: pendingId,
        });
      } catch (err) {
        console.error('[VoiceMessage] send failed:', err);
        alert('Səs mesajı göndərilmədi. Yenidən cəhd edin.');
        setMessages((prev) => prev.filter((m) => m.id !== pendingId));
      } finally {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [myId, applyIncomingMessage, dispatchFastMessage, stopRecordingVisualizer]
  );

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      recordPendingStopRef.current = true;
      setRecording(false);
      return;
    }

    recordPendingStopRef.current = false;

    if (recorder.state === 'inactive') {
      setRecording(false);
      return;
    }

    try {
      if (recorder.state === 'recording') {
        recorder.requestData();
      }
      recorder.stop();
    } catch (err) {
      console.error('[VoiceMessage] stop recording failed:', err);
      alert('Səs yazması dayandırıla bilmədi.');
      cleanupRecordingStream();
    }
  }, [cleanupRecordingStream]);

  useEffect(() => {
    if (!myId || myId === 'guest') return;
    ensureAppSocket();
    const unsubMessages = subscribePrivateMessages((message) => {
      if (message.senderId === myId) return;
      applyIncomingMessage(message);
      const isOpenAndVisible =
        selectedChatRef.current?.chatId === message.chatId &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible';
      const receivedAt = Date.now();
      void markMessagesReceived(
        message.chatId,
        [message.id],
        { deliveredAt: receivedAt, ...(isOpenAndVisible ? { readAt: receivedAt } : {}) },
        String(myId)
      ).catch((error) => console.warn('[Message] incoming delivery status failed:', error));
    });
    const unsubErrors = onChatError((payload) => {
      if (/private message.*expired|expired.*private message/i.test(payload.message || '')) {
        void refreshAppSocketAuth().catch((error) => console.warn('[Message] socket re-auth failed:', error));
        return;
      }
      if (payload.message) alert(payload.message);
    });
    const unsubDelete = onChatDelete(({ chatId, messageId }) => {
      if (selectedChatRef.current?.chatId === chatId) {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      }
    });
    const unsubClear = onChatClear(({ chatId }) => {
      if (selectedChatRef.current?.chatId === chatId) setMessages([]);
    });
    const unsubEdit = onChatEdit(({ chatId, messageId, text, editedAt }) => {
      if (selectedChatRef.current?.chatId !== chatId) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, text, editedAt } : m))
      );
    });
    return () => {
      unsubMessages();
      unsubErrors();
      unsubDelete();
      unsubClear();
      unsubEdit();
    };
  }, [myId, applyIncomingMessage, subscribePrivateMessages, ensureAppSocket]);

  useEffect(() => {
    setChats((prev) =>
      prev.map((c) => ({
        ...c,
        isOnline: realtimeHub.onlineUserIds[c.id] ?? c.isOnline,
      }))
    );
  }, [realtimeHub.onlineUserIds]);

  useEffect(() => {
    const applyStatus = (payload: { userId: string; isOnline: boolean; lastSeenAt?: number }) => {
      const userId = String(payload.userId || '');
      if (!userId) return;
      setChats((rows) => rows.map((row) => row.id === userId ? { ...row, isOnline: payload.isOnline } : row));
      setPeerPresence((current) => current.userId === userId
        ? { userId, isOnline: payload.isOnline, lastSeenAt: Number(payload.lastSeenAt) || (payload.isOnline ? current.lastSeenAt : Date.now()) }
        : current);
    };
    const unsubChange = onUserStatusChange(applyStatus);
    const unsubSnapshot = onUserStatusSnapshot((payload) => {
      setPeerPresence({ userId: String(payload.userId || ''), isOnline: Boolean(payload.isOnline), lastSeenAt: Number(payload.lastSeenAt) || 0 });
    });
    return () => { unsubChange(); unsubSnapshot(); };
  }, []);

  useEffect(() => {
    if (!selectedChat?.id || !myId || myId === 'guest') return;
    setPeerPresence({ userId: String(selectedChat.id), isOnline: false, lastSeenAt: 0 });
    ensureAppSocket();
    requestUserStatus(String(selectedChat.id));
  }, [selectedChat?.id, myId, ensureAppSocket]);

  useEffect(() => {
    const targetId = String(searchParams.get('user') || '').trim();
    // UserContext can initially expose "guest" while Firebase/profile identity
    // is still loading. Do not consume the one-shot deep link until identity is ready.
    if (
      !targetId ||
      !myId ||
      myId === 'guest' ||
      myId === 'anonim_user_id' ||
      deepLinkHandled.current ||
      isBlocked(blockedIds, targetId)
    ) return;

    deepLinkHandled.current = true;
    void (async () => {
      try {
        const profile = await getUserProfile(targetId);
        if (profile) {
          await startChatWithUser(profile);
          return;
        }
        const users = await searchMessageUsers(targetId, myId);
        const match = users.find((user) => String(user.id) === targetId);
        if (match) {
          await startChatWithUser(match);
          return;
        }
        console.warn('[Message] keçid profili tapılmadı:', targetId);
      } catch (error) {
        // Allow a later auth/network recovery to retry the same deep link.
        deepLinkHandled.current = false;
        console.error('[Message] keçid söhbəti açıla bilmədi:', error);
      }
    })();
  }, [searchParams, blockedIds, myId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !keepChatAtBottomRef.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
  }, [messages]);

  useEffect(() => {
    if (!recording) {
      setRecordElapsed(0);
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }
    recordTimerRef.current = setInterval(() => {
      setRecordElapsed(Math.floor((Date.now() - recordStartRef.current) / 1000));
    }, 200);
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    };
  }, [recording]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current?.state !== 'inactive') {
        mediaRecorderRef.current?.stop();
      }
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startChatWithUser = async (u: AppUserProfile) => {
    const chatId = buildChatId(myId, u.id);
    const chat: ChatItem = {
      chatId,
      id: u.id,
      name: [u.name, u.surname].filter(Boolean).join(' '),
      username: u.handle,
      avatar: u.avatar || '',
      isOnline: false,
      lastMsg: 'Yeni söhbət',
      time: 'İndi',
    };
    const myMeta = getMyProfileMeta();
    try {
      await ensurePrivateChat({
      senderId: String(myId),
      recipientId: String(u.id),
      senderName: myMeta.name,
      senderHandle: myMeta.handle,
      senderAvatar: myMeta.avatar,
      recipientName: chat.name,
      recipientHandle: chat.username,
      recipientAvatar: chat.avatar,
      });
      setChats((prev) => (prev.some((c) => c.chatId === chat.chatId) ? prev : [chat, ...prev]));
    } catch (err) {
      console.error('[Message] chat creation failed:', err);
      alert('Söhbət açılmadı: ' + (err instanceof Error ? err.message : 'SERVER_ERROR'));
      return;
    }
    setSelectedChat(chat);
    setShowSearch(false);
  };

  const handleSend = async () => {
    if (!messageText.trim() || !selectedChat || sending) return;
    if (isBlocked(blockedIds, selectedChat.id)) {
      alert('Bu istifadəçini bloklamısınız.');
      return;
    }

    const text = messageText.trim();
    setMessageText('');
    setSending(true);
    const myMeta = getMyProfileMeta();
    let optimisticId = '';

    try {
      if (editingMessage) {
        const editedAt = Date.now();
        await editMessage(editingMessage.id, editingMessage.chatId, text, String(myId));
        emitChatEdit(selectedChat.id, {
          chatId: editingMessage.chatId,
          messageId: editingMessage.id,
          text,
          editedAt,
        });
        setMessages((prev) =>
          prev.map((m) => (m.id === editingMessage.id ? { ...m, text, editedAt } : m))
        );
        setEditingMessage(null);
        return;
      }

      optimisticId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const optimisticMessage: StoredMessage = {
        id: optimisticId,
        chatId: buildChatId(String(myId), String(selectedChat.id)),
        senderId: String(myId),
        recipientId: String(selectedChat.id),
        type: 'text',
        text,
        createdAt: Date.now(),
        replyTo: replyTarget ? {
          id: replyTarget.id,
          senderId: replyTarget.senderId,
          type: replyTarget.type,
          text: replyTarget.text || '',
        } : undefined,
      };
      setMessages((prev) => [...prev, optimisticMessage]);
      const message = await sendPrivateMessage({
        id: optimisticId,
        senderId: String(myId),
        recipientId: String(selectedChat.id),
        text,
        ...myMeta,
        senderName: myMeta.name,
        senderHandle: myMeta.handle,
        senderAvatar: myMeta.avatar,
        recipientName: selectedChat.name,
        recipientHandle: selectedChat.username,
        recipientAvatar: selectedChat.avatar,
        replyTo: replyTarget ? {
          id: replyTarget.id,
          senderId: replyTarget.senderId,
          type: replyTarget.type,
          text: replyTarget.text || '',
        } : undefined,
      });

      setMessages((prev) => prev.map((item) => item.id === optimisticId ? message : item));
      setChats((prev) => prev.map((chat) => chat.chatId === message.chatId ? { ...chat, lastMsg: messagePreview(message), lastMessageSenderId: String(myId), lastMessageDeliveredAt: Number(message.deliveredAt) || 0, lastMessageReadAt: Number(message.readAt) || 0, time: formatTime(message.createdAt) } : chat));
      setReplyTarget(null);
      relayMessage(String(selectedChat.id), message);
      void trackMessageContact(selectedChat.id, text).catch((contactError) => {
        console.warn('[Message] contact tracking failed:', contactError);
      });
    } catch (err) {
      console.error(err);
      if (optimisticId) setMessages((prev) => prev.filter((item) => item.id !== optimisticId));
      alert((editingMessage ? 'Mesaj düzənlənmədi: ' : 'Mesaj göndərilmədi: ') + (err instanceof Error ? err.message : 'SERVER_ERROR'));
      setMessageText(text);
    } finally {
      setSending(false);
      // Keep the composer focused after sending so Android does not dismiss the IME.
      window.requestAnimationFrame(() => composeInputRef.current?.focus({ preventScroll: true }));
    }
  };

  const startRecording = async () => {
    if (!selectedChatRef.current || mediaRecorderRef.current) return;
    recordPendingStopRef.current = false;
    recordCancelledRef.current = false;

    const allowed = await ensureMediaPermission('microphone');
    if (!allowed) {
      alert(t.messages.micDenied);
      return;
    }

    try {
      const mimeType = getSupportedAudioMimeType();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });

      if (recordPendingStopRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        recordPendingStopRef.current = false;
        return;
      }

      recordStreamRef.current = stream;
      recordingSamplesRef.current = [];

      // Mikrofonun real amplitudasını ölç: danışıqda dalğa qalxır, sükutda sakit qalır.
      try {
        const AudioContextClass = window.AudioContext ||
          (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          const audioContext = new AudioContextClass();
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.72;
          audioContext.createMediaStreamSource(stream).connect(analyser);
          recordingAudioContextRef.current = audioContext;
          recordingAnalyserRef.current = analyser;
          const samples = new Uint8Array(analyser.fftSize);
          let lastPaint = 0;
          const drawMicWave = (now: number) => {
            if (recordingAnalyserRef.current !== analyser) return;
            recordingVisualFrameRef.current = requestAnimationFrame(drawMicWave);
            if (now - lastPaint < 85) return;
            lastPaint = now;
            analyser.getByteTimeDomainData(samples);
            let energy = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const centered = (samples[i] - 128) / 128;
              energy += centered * centered;
            }
            const rms = Math.sqrt(energy / samples.length);
            const level = Math.max(5, Math.min(100, Math.round(5 + rms * 650)));
            recordingSamplesRef.current.push(level);
            setRecordingWaveform((previous) => [...previous.slice(1), Math.max(4, Math.round(level * 0.27))]);
          };
          if (audioContext.state === 'suspended') void audioContext.resume().catch(() => undefined);
          recordingVisualFrameRef.current = requestAnimationFrame(drawMicWave);
        }
      } catch (visualError) {
        console.warn('[VoiceMessage] Live microphone waveform unavailable:', visualError);
      }

      const recorderOptions: MediaRecorderOptions = {};
      if (MediaRecorder.isTypeSupported(mimeType)) recorderOptions.mimeType = mimeType;
      const recorder = new MediaRecorder(stream, recorderOptions);
      recordChunksRef.current = [];
      recordStartRef.current = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };

      recorder.onerror = (event) => {
        console.error('[VoiceMessage] MediaRecorder error:', event);
        alert('Səs yazılarkən xəta baş verdi.');
        cleanupRecordingStream();
      };

      recorder.onstop = () => {
        void finalizeVoiceRecording(recorder, mimeType);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setRecording(true);

      if (recordPendingStopRef.current) {
        stopRecording();
      }
    } catch (err) {
      console.error('[VoiceMessage] start recording failed:', err);
      alert('Mikrofon açıla bilmədi. Brauzer icazəsini yoxlayın.');
      cleanupRecordingStream();
    }
  };

  const micPressStartedAtRef = useRef(0);
  const micPointerStartXRef = useRef<number | null>(null);
  const micPointerStartYRef = useRef<number | null>(null);
  const recordCancelledRef = useRef(false);
  const micGestureHandledRef = useRef(false);

  const onMicHoldStart = (e: React.PointerEvent) => {
    if (recordingLocked) { micGestureHandledRef.current = false; return; }
    micGestureHandledRef.current = false;
    if (sending || messageText.trim()) return;
    e.preventDefault();
    micPressStartedAtRef.current = Date.now();
    micPointerStartXRef.current = e.clientX;
    micPointerStartYRef.current = e.clientY;
    recordCancelledRef.current = false;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    if (!recording && !mediaRecorderRef.current) void startRecording();
  };

  const onMicPointerMove = (e: React.PointerEvent) => {
    if (micPointerStartXRef.current === null || micPointerStartYRef.current === null) return;
    const deltaX = micPointerStartXRef.current - e.clientX;
    const deltaY = micPointerStartYRef.current - e.clientY;

    // Sola sürüşdürmək yazını ləğv edir.
    if (deltaX > 72 && Math.abs(deltaX) > Math.abs(deltaY)) {
      recordCancelledRef.current = true;
      setRecordingLocked(false);
      micPointerStartXRef.current = null;
      micPointerStartYRef.current = null;
      micPressStartedAtRef.current = 0;
      stopRecording();
      return;
    }

    // Yuxarı sürüşdürmək yazını kilidləyir; barmağı buraxmaq yazını dayandırmır.
    if (deltaY > 62 && deltaY > Math.abs(deltaX)) {
      setRecordingLocked(true);
      micGestureHandledRef.current = true;
      micPointerStartXRef.current = null;
      micPointerStartYRef.current = null;
      micPressStartedAtRef.current = 0;
    }
  };

  const onMicHoldEnd = (e: React.PointerEvent) => {
    if (micPointerStartXRef.current === null) return;
    e.preventDefault();
    micGestureHandledRef.current = true;
    micPointerStartXRef.current = null;
    micPointerStartYRef.current = null;
    micPressStartedAtRef.current = 0;
    if (!recordCancelledRef.current) stopRecording();
  };

  const onMicCancel = () => {
    if (micPointerStartXRef.current === null) return;
    recordCancelledRef.current = true;
    setRecordingLocked(false);
    micPointerStartXRef.current = null;
    micPointerStartYRef.current = null;
    micPressStartedAtRef.current = 0;
    stopRecording();
  };

  const cancelLockedRecording = () => {
    recordCancelledRef.current = true;
    setRecordingLocked(false);
    stopRecording();
  };

  const onMicClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (micGestureHandledRef.current) { micGestureHandledRef.current = false; return; }
    if (recordingLocked) {
      event.preventDefault();
      stopRecording();
      setRecordingLocked(false);
      return;
    }
    // Klaviatura ilə istifadə üçün ehtiyat idarəetmə.
    if (event.detail === 0) {
      if (recording || mediaRecorderRef.current) stopRecording();
      else if (!sending && !messageText.trim()) void startRecording();
    }
  };

  const handleDeleteChat = async (chat: ChatItem) => {
    try {
      await deletePrivateChat(chat.chatId, String(myId));
      setChats((prev) => prev.filter((item) => item.chatId !== chat.chatId));
      setSelectedChatForDelete(null);
    } catch (error) {
      console.error('[Message] söhbət silinmədi:', chat.chatId, error);
      window.alert('Söhbət silinə bilmədi. Yenidən cəhd edin.');
    }
  };

  const handleDeleteCallHistory = async (call: CallHistoryItem) => {
    try {
      await deleteCallHistoryItem(call.documentId, myId);
      setSelectedCallForDelete(null);
    } catch (error) {
      console.error('[Call] tarixçə qeydi silinmədi:', error);
      window.alert('Zəng qeydi silinə bilmədi. İcazələri yoxlayın və yenidən cəhd edin.');
    }
  };

  const handleStartCall = async (callType: CallType, targetChat = selectedChat) => {
    if (!targetChat) {
      alert('Zəng üçün söhbət seçin.');
      return;
    }
    if (!myId || myId === 'guest') {
      alert('Zəng etmək üçün profil qeydiyyatından keçin.');
      return;
    }
    const settings = getCallSettings();
    if (callType === 'video' && !settings.videoCallsEnabled) {
      alert('Video zəng parametrlərdə söndürülüb. ⚙️ Parametrlərdən açın.');
      setShowCallSettings(true);
      return;
    }
    ensureAppSocket();
    void unlockCallAudio();
    // Resolve the callee's latest public profile: old chat metadata may be empty or stale.
    const avatarPromise = getUserProfile(String(targetChat.id)).catch(() => null);
    setCallUiState({
      mode: 'outgoing',
      callType,
      peerName: targetChat.name,
      peerAvatar: targetChat.avatar,
      cancel: () => {
        zegoHangUp();
      },
    });
    let previewStream: MediaStream | null = null;
    try {
      const media = await primeCallMedia(callType === 'video');
      previewStream = media.stream;
      if (!media.audio) {
        releaseMediaStream(media.stream);
        setCallLocalStream(null);
        setCallUiState(null);
        alert(media.error || 'Mikrofon icazəsi verilməyib.');
        return;
      }
      /*
       * Keep video preview while ringing, but release the preview microphone
       * before ZEGO joins so two SDKs never compete for the same audio device.
       */
      if (callType === 'video' && media.video && media.stream) {
        media.stream.getAudioTracks().forEach((track) => {
          try {
            track.stop();
            media.stream?.removeTrack(track);
          } catch {
            /* track artıq dayandırılıb */
          }
        });
        setCallLocalStream(media.stream);
      } else {
        releaseMediaStream(media.stream);
        previewStream = null;
        setCallLocalStream(null);
      }
      const resolvedPeer = await avatarPromise;
      const callAvatar = resolvedPeer?.avatar || avatarCacheRef.current.get(String(targetChat.id)) || targetChat.avatar || '';
      if (callAvatar) {
        avatarCacheRef.current.set(String(targetChat.id), callAvatar);
        resolvedAvatarRef.current.add(String(targetChat.id));
        setChats((rows) => rows.map((row) => row.id === targetChat.id ? { ...row, avatar: callAvatar } : row));
        setSelectedChat((current) => current?.id === targetChat.id ? { ...current, avatar: callAvatar } : current);
      }
      // Always refresh the outgoing overlay after the profile lookup finishes.
      setCallUiState({ mode: 'outgoing', callType, peerName: targetChat.name, peerAvatar: callAvatar, cancel: () => zegoHangUp() });
      await startCall({
        calleeId: String(targetChat.id),
        calleeName: targetChat.name,
        calleeAvatar: callAvatar,
        chatId: targetChat.chatId,
        callType,
        joinCamera: callType === 'video' && media.video,
      });
    } catch (error) {
      if (previewStream) releaseMediaStream(previewStream);
      setCallLocalStream(null);
      setCallUiState(null);
      console.error('[Call] media preparation failed:', error);
      alert(error instanceof Error ? error.message : 'Zəng üçün kamera və mikrofon hazırlana bilmədi.');
    }
  };

  // Only show requests that were genuinely initiated by the other person.
  // This excludes the sender's own accepted contact record and malformed/stale self entries.
  const pendingRequests = messageContacts.filter((c) =>
    c.status === 'pending'
    && c.ownerId === String(myId)
    && c.contactId !== String(myId)
    && c.initiatedBy === c.contactId
  );
  const mainChats = chats.filter((c) => {
    if (isBlocked(blockedIds, c.id)) return false;
    if (listSearch.trim()) {
      const q = listSearch.toLowerCase();
      return c.name.toLowerCase().includes(q) || c.username.toLowerCase().includes(q);
    }
    return true;
  });

  const archivedChats = chats.filter((c) => c.isArchived && !isBlocked(blockedIds, c.id));

  const openRequestChat = (contact: MessageContact) => {
    const chat: ChatItem = {
      chatId: buildChatId(myId, contact.contactId),
      id: contact.contactId,
      name: contact.contactName || 'İstifadəçi',
      username: contact.contactHandle || '',
      avatar: contact.contactAvatar || '',
      isOnline: false,
      lastMsg: contact.lastPreview || 'Mesaj istəyi',
      time: 'İndi',
    };
    setSelectedChat(chat);
    setShowRequests(false);
  };

  const handleAcceptRequest = async (contactId: string) => {
    await acceptMessageRequest(myId, contactId);
    const contact = pendingRequests.find((c) => c.contactId === contactId);
    if (contact) openRequestChat(contact);
  };

  const handleBlock = async () => {
    if (!selectedChat) return;
    const blockedId = selectedChat.id;
    try {
      await blockMessageUser(myId, blockedId);
      setBlockedIds((prev) => prev.includes(blockedId) ? prev : [...prev, blockedId]);
      alert(`${selectedChat.name} bloklandı.`);
      setShowActions(false);
      setSelectedChat(null);
    } catch (error) {
      console.error('[Message] bloklama alınmadı:', error);
      alert('İstifadəçi bloklana bilmədi.');
    }
  };

  const handleReport = async () => {
    if (!selectedChat || !reportReason.trim()) return;
    await reportMessageUser(myId, selectedChat.id, reportReason);
    alert('Şikayət qeydə alındı.');
    setReportReason('');
    setShowActions(false);
  };

  const handleOpenMedia = useCallback((m: StoredMessage) => {
    if ((m.type === 'image' || m.type === 'video') && m.mediaUrl) {
      setMediaViewer({ url: m.mediaUrl, type: m.type, fileName: m.fileName });
      return;
    }
    openMessageAsset(m);
  }, []);

  const clearSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds([]);
  }, []);

  const enterSelection = useCallback((m: StoredMessage) => {
    setSelectionMode(true);
    setSelectedIds((prev) => (prev.includes(m.id) ? prev : [...prev, m.id]));
    setContextMenu(null);
  }, []);

  const toggleSelect = useCallback((m: StoredMessage) => {
    setSelectedIds((prev) =>
      prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
    );
  }, []);

  const getSelectedMessages = useCallback((): StoredMessage[] => {
    return messages.filter((m) => selectedIds.includes(m.id));
  }, [messages, selectedIds]);

  const copySelectedText = useCallback(async () => {
    const texts = getSelectedMessages()
      .map((m) => m.text || messagePreview(m))
      .filter(Boolean);
    if (!texts.length) return;
    try {
      await navigator.clipboard.writeText(texts.join('\n'));
      alert('Kopyalandı');
    } catch {
      alert('Kopyalama mümkün olmadı');
    }
    clearSelection();
  }, [clearSelection, getSelectedMessages]);

  const deleteSelected = useCallback(async () => {
    if (!selectedChat || selectedIds.length === 0) return;
    if (!window.confirm(`${selectedIds.length} mesaj silinsin?`)) return;
    ensureAppSocket();
    for (const id of selectedIds) {
      const m = messages.find((x) => x.id === id);
      if (!m) continue;
      try {
        await deleteMessage(m.id, m.chatId, String(myId));
        emitChatDelete(selectedChat.id, { chatId: m.chatId, messageId: m.id });
      } catch (err) {
        console.error('[Message] batch delete:', err);
      }
    }
    setMessages((prev) => prev.filter((m) => !selectedIds.includes(m.id)));
    clearSelection();
  }, [selectedChat, selectedIds, messages, ensureAppSocket, clearSelection]);

  const handleDeleteMessage = async (m: StoredMessage) => {
    if (!selectedChat) return;
    setContextMenu(null);
    try {
      ensureAppSocket();
      await deleteMessage(m.id, m.chatId, String(myId));
      emitChatDelete(selectedChat.id, { chatId: m.chatId, messageId: m.id });
      setMessages((prev) => prev.filter((x) => x.id !== m.id));
    } catch (err) {
      console.error('[Message] delete failed:', err);
      alert('Mesaj silinə bilmədi.');
    }
  };

  const handleStartEdit = (m: StoredMessage) => {
    setContextMenu(null);
    clearSelection();
    setEditingMessage(m);
    setMessageText(m.text || '');
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setMessageText('');
  };

  const handleClearChat = async () => {
    if (!selectedChat) return;
    if (!window.confirm('Bütün mesajlar silinsin? Bu geri qaytarıla bilməz.')) return;
    try {
      ensureAppSocket();
      await clearChat(selectedChat.chatId, String(myId));
      emitChatClear(selectedChat.id, { chatId: selectedChat.chatId });
      setMessages([]);
      setShowActions(false);
    } catch (err) {
      console.error('[Message] clear chat failed:', err);
      alert('Söhbət təmizlənə bilmədi.');
    }
  };

  const handlePinMessage = async (message: StoredMessage) => {
    setContextMenu(null);
    try {
      const pinnedBy = await toggleMessagePin(message.id, message.chatId, String(myId));
      setMessages((prev) => prev.map((item) => item.id === message.id ? { ...item, pinnedBy } : item));
    } catch (error) {
      console.error('[Message] pin failed:', error);
      alert('Mesaj sabitlənmədi: ' + (error instanceof Error ? error.message : 'SERVER_ERROR'));
    }
  };

  const handleReactMessage = async (message: StoredMessage, emoji: string) => {
    setContextMenu(null);
    try {
      const reactions = await toggleMessageReaction(message.id, message.chatId, emoji, String(myId));
      setMessages((prev) => prev.map((item) => item.id === message.id ? { ...item, reactions } : item));
    } catch (error) {
      console.error('[Message] reaction failed:', error);
      alert('Reaksiya göndərilmədi.');
    }
  };

  const handleForwardToUser = async (user: AppUserProfile) => {
    if (!forwardingMessage) return;
    const myMeta = getMyProfileMeta();
    try {
      const forwarded = await forwardPrivateMessage({
        messageId: forwardingMessage.id,
        targetUserId: String(user.id),
        senderId: String(myId),
        senderName: myMeta.name,
        senderHandle: myMeta.handle,
        senderAvatar: myMeta.avatar,
        forwardedFromName: forwardingMessage.senderId === String(myId)
          ? myMeta.name
          : (selectedChat?.name || 'İstifadəçi'),
      });
      relayPrivateMessage(String(user.id), forwarded);
      const targetChat: ChatItem = {
        chatId: forwarded.chatId,
        id: String(user.id),
        name: [user.name, user.surname].filter(Boolean).join(' ') || user.handle || 'İstifadəçi',
        username: user.handle || '',
        avatar: user.avatar || '',
        isOnline: false,
        lastMsg: messagePreview(forwarded),
        time: formatTime(forwarded.createdAt),
      };
      setChats((prev) => [targetChat, ...prev.filter((chat) => chat.chatId !== targetChat.chatId)]);
      setForwardingMessage(null);
      setShowSearch(false);
      setSearchQuery('');
      setSearchResults([]);
    } catch (error) {
      console.error('[Message] forward failed:', error);
      alert('Mesaj ötürülmədi: ' + (error instanceof Error ? error.message : 'SERVER_ERROR'));
    }
  };

  const runSearch = async () => {
    try {
      const results = await searchMessageUsers(searchQuery, myId);
      setSearchResults(results.filter((u) => !isBlocked(blockedIds, u.id)));
    } catch (error) {
      console.error('[Message] istifadəçi axtarışı alınmadı:', error);
      alert('İstifadəçi axtarışı alınmadı: ' + (error instanceof Error ? error.message : 'SERVER_ERROR'));
    }
  };

  const handleMediaSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedChat || sending) return;

    const validation = validateMediaFile(file);
    if (!validation.ok) {
      alert(validation.error);
      return;
    }

    const mediaKind = validation.kind === 'video' ? 'video' : 'image';
    const myMeta = getMyProfileMeta();
    setShowAttach(false);

    try {
      const result = await sendMediaMessageFast({
        senderId: String(myId),
        recipientId: String(selectedChat.id),
        file,
        mediaKind,
        senderName: myMeta.name,
        senderHandle: myMeta.handle,
        senderAvatar: myMeta.avatar,
        recipientName: selectedChat.name,
        recipientHandle: selectedChat.username,
        recipientAvatar: selectedChat.avatar,
      });
      dispatchFastMessage(
        String(selectedChat.id),
        mediaKind === 'video' ? '📹 Video' : '📷 Şəkil',
        result
      );
    } catch (err) {
      console.error('[Message] media send failed:', err);
      alert(t.messages.uploadFailed);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedChat || sending) return;

    const validation = validateMediaFile(file);
    if (!validation.ok) {
      alert(validation.error);
      return;
    }

    const myMeta = getMyProfileMeta();
    setShowAttach(false);

    try {
      let result: FastSendResult;
      let preview: string;

      if (validation.kind === 'image' || validation.kind === 'video') {
        result = await sendMediaMessageFast({
          senderId: String(myId),
          recipientId: String(selectedChat.id),
          file,
          mediaKind: validation.kind,
          senderName: myMeta.name,
          senderHandle: myMeta.handle,
          senderAvatar: myMeta.avatar,
          recipientName: selectedChat.name,
          recipientHandle: selectedChat.username,
          recipientAvatar: selectedChat.avatar,
        });
        preview = validation.kind === 'image' ? '📷 Şəkil' : '📹 Video';
      } else {
        result = await sendFileMessageFast({
          senderId: String(myId),
          recipientId: String(selectedChat.id),
          file,
          senderName: myMeta.name,
          senderHandle: myMeta.handle,
          senderAvatar: myMeta.avatar,
          recipientName: selectedChat.name,
          recipientHandle: selectedChat.username,
          recipientAvatar: selectedChat.avatar,
        });
        preview = '📎 Fayl';
      }

      dispatchFastMessage(String(selectedChat.id), preview, result);
    } catch (err) {
      console.error('[Message] file send failed:', err);
      alert(t.messages.uploadFailed);
    }
  };

  const handleSendLocation = async () => {
    if (!selectedChat || sending) return;
    setShowAttach(false);
    setSending(true);
    const myMeta = getMyProfileMeta();

    try {
      const loc = await getCurrentLocation();
      const message = await sendLocationMessage({
        senderId: String(myId),
        recipientId: String(selectedChat.id),
        lat: loc.lat,
        lng: loc.lng,
        label: loc.label,
        senderName: myMeta.name,
        senderHandle: myMeta.handle,
        senderAvatar: myMeta.avatar,
        recipientName: selectedChat.name,
        recipientHandle: selectedChat.username,
        recipientAvatar: selectedChat.avatar,
      });
      await trackMessageContact(selectedChat.id, '📍 Konum');
      relayMessage(String(selectedChat.id), message);
    } catch (err) {
      console.error(err);
      alert('Konum göndərilmədi. GPS icazəsini yoxlayın.');
    } finally {
      setSending(false);
    }
  };

  const triggerFileInput = (input: HTMLInputElement | null) => {
    setShowAttach(false);
    window.setTimeout(() => input?.click(), 80);
  };

  const openGalleryPicker = () => {
    triggerFileInput(mediaInputRef.current);
  };

  const openCameraPhotoPicker = () => {
    triggerFileInput(cameraPhotoInputRef.current);
  };

  const openCameraVideoPicker = () => {
    triggerFileInput(cameraVideoInputRef.current);
  };

  const openFilePicker = () => {
    triggerFileInput(fileInputRef.current);
  };

  const hasComposeText = messageText.trim().length > 0;
  const topPinnedMessage = [...messages]
    .filter((message) => (message.pinnedBy?.length || 0) > 0)
    .sort((a, b) => b.createdAt - a.createdAt)[0] || null;
  const jumpToPinnedMessage = () => {
    if (!topPinnedMessage || !scrollRef.current) return;
    const target = Array.from(scrollRef.current.querySelectorAll<HTMLElement>('[data-message-id]'))
      .find((element) => element.dataset.messageId === topPinnedMessage.id);
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className={`${styles.msgHubPage} ${selectedChat ? styles.msgHubChatOpen : ''} ${isAndroidApp ? styles.androidMessenger : ''}`}>
      <header className={styles.msgHubHeader}>
        {selectedChat && (selectionMode || selectedIds.length > 0) ? (
          <MessageSelectionBar
            android={isAndroidApp}
            count={selectedIds.length}
            onCancel={clearSelection}
            onReply={() => { const message = getSelectedMessages()[0]; if (message) setReplyTarget(message); clearSelection(); }}
            onPin={() => { const message = getSelectedMessages()[0]; if (message) void handlePinMessage(message); clearSelection(); }}
            onDelete={() => void deleteSelected()}
            onForward={() => { const message = getSelectedMessages()[0]; if (message) { setForwardingMessage(message); setSearchQuery(''); setSearchResults([]); setShowSearch(true); } clearSelection(); }}
            onMore={() => void copySelectedText()}
            onInfo={() => { const message = getSelectedMessages()[0]; if (message) setMessageInfo(message); }}
          />
        ) : selectedChat ? (
          <>
            <button type="button" className={styles.msgHubIconBtn} onClick={() => setSelectedChat(null)} aria-label="Geri">
              <IconBack />
            </button>
            <div className={styles.androidChatIdentity}>
              <AppLink href={`/profile?user=${selectedChat.id}`} className={styles.chatHeaderProfile}>
                <img src={selectedChat.avatar || DEFAULT_AVATAR} alt="" className={styles.msgHubAvatarSm} onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = DEFAULT_AVATAR; }} />
                <div>
                  <h1 className={styles.msgHubChatTitle}>{selectedChat.name}</h1>
                  <p className={styles.msgHubChatSub}>{peerPresence.userId === String(selectedChat.id) && peerPresence.isOnline ? 'Online' : (peerPresence.userId === String(selectedChat.id) ? formatPresenceTime(peerPresence.lastSeenAt) : '')}</p>
                </div>
              </AppLink>
              {isAndroidApp && topPinnedMessage && (
                <button type="button" className={styles.androidPinnedPreview} onClick={jumpToPinnedMessage} title="Sabitlənmiş mesaja keç">
                  <span aria-hidden>📌</span>
                  <span className={styles.androidPinnedPreviewText}>{topPinnedMessage.text || messagePreview(topPinnedMessage)}</span>
                  <span aria-hidden>›</span>
                </button>
              )}
            </div>
            <div className={styles.headerActions}>
              <button type="button" className={`${styles.msgHubIconBtn} ${styles.msgHubIconBtnAccent}`} onClick={() => void handleStartCall('voice')} aria-label={t.messages.voiceCall} title={t.messages.voiceCall}>
                <IconPhone />
              </button>
              <button type="button" className={`${styles.msgHubIconBtn} ${styles.msgHubIconBtnAccent}`} onClick={() => void handleStartCall('video')} aria-label={t.messages.videoCall} title={t.messages.videoCall}>
                <IconVideo />
              </button>
              <button type="button" className={styles.msgHubIconBtn} onClick={() => setShowActions(true)} aria-label="Daha çox">
                <IconMore />
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h1 className={styles.msgHubTitle}>Mesajlar</h1>
              <p className={styles.msgHubSubtitle}>13+ · Təhlükəsiz söhbət</p>
            </div>
            <div className={styles.headerActions}>
              <button type="button" className={styles.msgHubIconBtn} onClick={() => setShowCallSettings(true)} title="Zəng parametrləri" aria-label="Zəng parametrləri">
                <IconSettings />
              </button>
              <button type="button" className={`${styles.msgHubIconBtn} ${styles.msgHubIconBtnPrimary}`} onClick={() => setShowSearch(true)} aria-label="Yeni söhbət">
                <IconCompose />
              </button>
            </div>
          </>
        )}
      </header>

      {!selectedChat && (
        <>
          <div className={styles.msgSafetyStrip}>
            🛡️ {TEEN_SAFETY_RULES[0]}
          </div>
          <div className={styles.msgTabBar}>
            {(['chats', 'calls'] as InboxTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`${styles.msgTabBtn} ${inboxTab === tab ? styles.msgTabBtnActive : ''}`}
                onClick={() => setInboxTab(tab)}
              >
                <span className={styles.msgTabContent}>
                  <span className={styles.msgTabIcon} aria-hidden="true">
                    {tab === 'chats' ? (
                      <svg viewBox="0 0 24 24" fill="none">
                        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5A7.5 7.5 0 1 1 20 11.5Z" />
                        <path d="M8 10h8M8 13.5h5" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none">
                        <path d="M7.1 3.8 9.4 3a1.7 1.7 0 0 1 2.1.9l1 2.4a1.7 1.7 0 0 1-.4 1.9l-1.3 1.1a14 14 0 0 0 4 4l1.1-1.3a1.7 1.7 0 0 1 1.9-.4l2.4 1a1.7 1.7 0 0 1 .9 2.1l-.8 2.3a2.5 2.5 0 0 1-2.5 1.7A15.8 15.8 0 0 1 5.4 6.3a2.5 2.5 0 0 1 1.7-2.5Z" />
                      </svg>
                    )}
                  </span>
                  <span>{tab === 'chats' ? 'Mesajlar' : 'Zənglər'}</span>
                </span>
              </button>
            ))}
          </div>
          {inboxTab !== 'calls' ? (
            <input
              className={styles.msgSearchInput}
              placeholder="Axtar..."
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
            />
          ) : null}
        </>
      )}

      {!selectedChat ? (
        <div className={styles.msgHubBody}>
          {inboxTab === 'chats' && (
            <>
              {pendingRequests.length > 0 && (
                <button type="button" className={styles.msgRequestBanner} onClick={() => setShowRequests(true)}>
                  <span className={styles.msgRequestIcon}>📩</span>
                  <span className={styles.msgRequestText}>
                    <strong>Mesaj istəkləri</strong>
                    <small>{pendingRequests.length} yeni sorğu</small>
                  </span>
                  <span className={styles.msgRequestChevron}>›</span>
                </button>
              )}
              {showArchived ? (
                <>
                  <div className={styles.msgChatTop}><strong>Arxivləşdirilmiş</strong><button type="button" className={styles.secondaryBtn} onClick={() => { setShowArchived(false); }}>Geri</button></div>
                  {archivedChats.length === 0 ? <div className={styles.msgEmpty}><p>Arxiv boşdur</p></div> : archivedChats.map((chat) => (
                    <div key={chat.chatId} className={styles.msgChatRow} style={{ background: "linear-gradient(115deg, #3b1d5e 0%, #65359a 52%, #482477 100%)", border: "1px solid rgba(196, 150, 255, 0.58)", boxShadow: "0 6px 20px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(245, 230, 255, 0.16)" }} onClick={() => { setSelectedChatForDelete(null); setSelectedChat(chat); setShowArchived(false); }}> 

                      <div className={styles.msgChatBody}>
                        <div className={styles.msgChatTop}><span className={styles.msgChatName}>{chat.name}</span><span className={styles.msgChatTime}>{chat.time}</span></div>
                        {chat.lastMessageSenderId ? (
                          <p className={styles.msgChatPreview}>

                            <span className={(chat.unreadCount || 0) > 0 && chat.lastMessageSenderId !== String(myId) ? styles.msgChatUnreadText : undefined}>{(chat.unreadCount || 0) > 0 && chat.lastMessageSenderId !== String(myId) ? `${chat.unreadCount} yeni mesaj` : chat.lastMsg}</span>

                            {chat.lastMessageSenderId === String(myId) ? <span className={`${styles.inboxMessageStatus} ${chat.lastMessageReadAt ? styles.messageStatusRead : chat.lastMessageDeliveredAt ? styles.messageStatusDelivered : styles.messageStatusSent}`} aria-label={chat.lastMessageReadAt ? 'Oxunub' : chat.lastMessageDeliveredAt ? 'Çatdırılıb' : 'Göndərilib'} title={chat.lastMessageReadAt ? 'Oxunub' : chat.lastMessageDeliveredAt ? 'Çatdırılıb' : 'Göndərilib'} /> : null}
                          </p>
                        ) : null}
                      </div>

                    </div>
                  ))}
                </>
              ) : mainChats.length === 0 ? (
                <div className={styles.msgEmpty}>
                  <div className={styles.msgEmptyIcon}>💬</div>
                  <p>Söhbət yoxdur</p>
                  <button type="button" className={styles.primaryBtn} onClick={() => setShowSearch(true)}>Yeni söhbət</button>
                </div>
              ) : (
                mainChats.map((chat) => (
                  <div
                    key={chat.chatId}
                    className={`${styles.msgChatRow} ${(chat.unreadCount || 0) > 0 ? styles.msgChatUnread : ""}`}
                    style={{ background: "linear-gradient(115deg, #3b1d5e 0%, #65359a 52%, #482477 100%)", border: "1px solid rgba(196, 150, 255, 0.58)", boxShadow: "0 6px 20px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(245, 230, 255, 0.16)" }}
                    onTouchStart={(event) => {
                      const touch = event.touches[0];
                      if (!touch) return;
                      chatSwipeStartRef.current = { id: chat.chatId, x: touch.clientX, width: event.currentTarget.getBoundingClientRect().width };
                    }}
                    onTouchMove={(event) => {
                      const start = chatSwipeStartRef.current;
                      const touch = event.touches[0];
                      if (!start || start.id !== chat.chatId || !touch) return;
                      const delta = touch.clientX - start.x;
                      if (delta >= 12) setChatSwipeDrag({ id: chat.chatId, progress: Math.min(start.width, delta) });
                      else if (delta <= -12 && selectedChatForDelete === chat.chatId) setChatSwipeDrag({ id: chat.chatId, progress: Math.max(0, start.width + delta) });
                    }}
                    onTouchEnd={(event) => {
                      const start = chatSwipeStartRef.current;
                      const endX = event.changedTouches[0]?.clientX ?? start?.x;
                      chatSwipeStartRef.current = null;
                      setChatSwipeDrag(null);
                      if (!start || start.id !== chat.chatId || endX == null) return;
                      const delta = endX - start.x;
                      if (delta > 65) setSelectedChatForDelete(chat.chatId);
                      else if (delta < -65 && selectedChatForDelete === chat.chatId) setSelectedChatForDelete(null);
                    }}
                    onTouchCancel={() => { chatSwipeStartRef.current = null; setChatSwipeDrag(null); }}
                    onClick={() => { if (selectedChatForDelete === chat.chatId) return; setSelectedChat(chat); }}
                  >

                    <img src={chat.avatar || DEFAULT_AVATAR} alt="" className={styles.msgHubAvatar} onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = DEFAULT_AVATAR; }} />
                    <div className={styles.msgChatBody}>
                      <div className={styles.msgChatTop}>
                        <span className={styles.msgChatName}>{chat.name}</span>
                        <span className={styles.msgChatTime}>{chat.time}</span>
                      </div>
                      {chat.lastMessageSenderId ? (
                          <p className={styles.msgChatPreview}>

                            <span className={(chat.unreadCount || 0) > 0 && chat.lastMessageSenderId !== String(myId) ? styles.msgChatUnreadText : undefined}>{(chat.unreadCount || 0) > 0 && chat.lastMessageSenderId !== String(myId) ? `${chat.unreadCount} yeni mesaj` : chat.lastMsg}</span>

                            {chat.lastMessageSenderId === String(myId) ? <span className={`${styles.inboxMessageStatus} ${chat.lastMessageReadAt ? styles.messageStatusRead : chat.lastMessageDeliveredAt ? styles.messageStatusDelivered : styles.messageStatusSent}`} aria-label={chat.lastMessageReadAt ? 'Oxunub' : chat.lastMessageDeliveredAt ? 'Çatdırılıb' : 'Göndərilib'} title={chat.lastMessageReadAt ? 'Oxunub' : chat.lastMessageDeliveredAt ? 'Çatdırılıb' : 'Göndərilib'} /> : null}
                          </p>
                        ) : null}
                    </div>
                    {(selectedChatForDelete === chat.chatId || chatSwipeDrag?.id === chat.chatId) && (
                      <div
                        className={styles.msgCallDeleteConfirm}
                        style={{ width: `${selectedChatForDelete === chat.chatId ? 100 : Math.min(100, (chatSwipeDrag?.progress || 0) / Math.max(1, chatSwipeStartRef.current?.width || 1) * 100)}%`, right: 'auto', maskImage: selectedChatForDelete === chat.chatId ? 'none' : 'linear-gradient(90deg, #000 0%, #000 calc(100% - 36px), transparent 100%)', WebkitMaskImage: selectedChatForDelete === chat.chatId ? 'none' : 'linear-gradient(90deg, #000 0%, #000 calc(100% - 36px), transparent 100%)' }}
                        role="group"
                        aria-label="Söhbəti silmək istəyirsiniz?"
                      >
                        <span>Söhbəti silmək istəyirsən?</span>
                        <button type="button" className={styles.msgCallDeleteBtn} onClick={() => void handleDeleteChat(chat)} aria-label="Bəli, söhbəti sil">Bəli</button>
                        <button type="button" className={styles.msgCallKeepBtn} onClick={() => setSelectedChatForDelete(null)} aria-label="Xeyr, silmə">Xeyr</button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}

          {inboxTab === 'calls' && (
            <div className={styles.msgCallsPane}>
              <div style={{ padding: '10px 12px 14px' }}>
                <h3 style={{ margin: '0 0 10px', fontWeight: 800 }}>İzləyicilər və izlədiklərin — zəng et</h3>
                {callFriends.filter(friend => !isBlocked(blockedIds, friend.id)).length === 0 ? (
                  <p style={{ color: '#94a3b8', fontSize: 13 }}>İzləyicilərin və izlədiyin profillər burada görünəcək.</p>
                ) : callFriends.filter(friend => !isBlocked(blockedIds, friend.id)).map(friend => {
                  const existingChat = chats.find(item => item.id === friend.id);
                  const chat: ChatItem = existingChat ? {
                    ...existingChat,
                    // An empty legacy chat avatar must not hide the real follower photo.
                    avatar: friend.avatar || existingChat.avatar || '',
                    name: existingChat.name || [friend.name, friend.surname].filter(Boolean).join(' ') || friend.handle || 'İstifadəçi',
                    username: existingChat.username || friend.handle || '',
                  } : {
                    chatId: buildChatId(myId, friend.id), id: friend.id,
                    name: [friend.name, friend.surname].filter(Boolean).join(' ') || friend.handle || 'İstifadəçi',
                    username: friend.handle || '', avatar: friend.avatar || '',
                    isOnline: false, lastMsg: '', time: '',
                  };
                  return (
                    <div key={friend.id} className={styles.msgCallRow}>
                      <img src={chat.avatar || DEFAULT_AVATAR} alt="" className={styles.avatar} />
                      <div className={styles.msgChatBody}>
                        <span className={styles.msgChatName}>{chat.name}</span>
                        <p className={styles.msgChatPreview}>GESBX əlaqəsi</p>
                      </div>
                      <button type="button" className={`${styles.msgHubIconBtn} ${styles.msgHubIconBtnAccent}`} onClick={() => { void handleStartCall('voice', chat); }} aria-label="Səsli zəng et"><IconPhone /></button>
                      <button type="button" className={styles.msgHubIconBtn} onClick={() => { void handleStartCall('video', chat); }} aria-label="Video zəng et">📹</button>
                    </div>
                  );
                })}
              </div>
              <h3 style={{ padding: '0 12px', fontWeight: 800 }}>Son zənglər</h3>
              {callHistory.length === 0 ? (
                <div className={styles.msgEmpty}>
                  <div className={styles.msgEmptyIcon}>📞</div>
                  <p>Zəng tarixçəsi boşdur</p>
                </div>
              ) : (
                groupCallHistoryByDate(callHistory).map((group) => (
                  <React.Fragment key={group.key}>
                    <h4 style={{ padding: '12px 16px 6px', margin: 0, color: '#8fdff0', fontSize: 13, fontWeight: 800, letterSpacing: '0.04em', borderTop: '1px solid rgba(120, 190, 210, 0.14)' }}>
                      {group.label}
                    </h4>
                    {group.calls.map((call) => (
                      <div
                        key={call.documentId}
                        className={styles.msgCallRow}
                        onTouchStart={(event) => {
                          const touch = event.touches[0];
                          if (!touch) return;
                          callSwipeStartRef.current = {
                            id: call.documentId,
                            x: touch.clientX,
                            width: event.currentTarget.getBoundingClientRect().width,
                          };
                        }}
                        onTouchMove={(event) => {
                          const start = callSwipeStartRef.current;
                          const touch = event.touches[0];
                          if (!start || start.id !== call.documentId || !touch) return;
                          const delta = touch.clientX - start.x;
                          // Do not reveal the delete panel on touch/tap; wait for a deliberate horizontal swipe.
                          if (delta >= 12) {
                            setCallSwipeDrag({ id: call.documentId, progress: Math.min(start.width, delta) });
                          } else if (delta <= -12 && selectedCallForDelete === call.documentId) {
                            setCallSwipeDrag({ id: call.documentId, progress: Math.max(0, start.width + delta) });
                          }
                        }}
                        onTouchEnd={(event) => {
                          const start = callSwipeStartRef.current;
                          const endX = event.changedTouches[0]?.clientX ?? start?.x;
                          callSwipeStartRef.current = null;
                          setCallSwipeDrag(null);
                          if (!start || start.id !== call.documentId || endX == null) return;
                          const delta = endX - start.x;
                          if (delta > 65) {
                            setSelectedCallForDelete(call.documentId);
                          } else if (delta < -65 && selectedCallForDelete === call.documentId) {
                            setSelectedCallForDelete(null);
                          }
                        }}
                        onTouchCancel={() => {
                          callSwipeStartRef.current = null;
                          setCallSwipeDrag(null);
                        }}
                      >
                        <img
                          src={chats.find((chat) => chat.id === call.peerId)?.avatar || callFriends.find((friend) => friend.id === call.peerId)?.avatar || DEFAULT_AVATAR}
                          alt=""
                          className={styles.avatar}
                          onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = DEFAULT_AVATAR; }}
                        />
                        {/(missed|unanswered|no[-_ ]?answer|timeout)/i.test(call.status) ? (
                          <span className={`${styles.msgCallDir} ${styles.msgCallDirMissed}`} aria-label="Cavabsız zəng" title="Cavabsız zəng"><IconPhone /></span>
                        ) : (
                          <span className={`${styles.msgCallDir} ${call.direction === 'incoming' ? styles.msgCallDirIncoming : styles.msgCallDirOutgoing}`} aria-label={call.direction === 'incoming' ? 'Gələn zəng' : 'Gedən zəng'}>{call.direction === 'incoming' ? '↓' : '↑'}</span>
                        )}
                        <div className={styles.msgChatBody}>
                          <span className={styles.msgChatName}>{call.peerName}</span>
                          <p className={styles.msgChatPreview}>
                            {call.callType === 'video' ? '📹' : '📞'} {call.status} · {formatCallTime(call.createdAt)}
                          </p>
                        </div>
                        {(selectedCallForDelete === call.documentId || callSwipeDrag?.id === call.documentId) && (
                          <div
                            className={styles.msgCallDeleteConfirm}
                            style={{ width: `${selectedCallForDelete === call.documentId ? 100 : Math.min(100, (callSwipeDrag?.progress || 0) / Math.max(1, callSwipeStartRef.current?.width || 1) * 100)}%`, right: 'auto', maskImage: selectedCallForDelete === call.documentId ? 'none' : 'linear-gradient(90deg, #000 0%, #000 calc(100% - 36px), transparent 100%)', WebkitMaskImage: selectedCallForDelete === call.documentId ? 'none' : 'linear-gradient(90deg, #000 0%, #000 calc(100% - 36px), transparent 100%)' }}
                            role="group"
                            aria-label="Zəng qeydini silmək istəyirsiniz?"
                          >
                            <span>Zəngi silmək istəyirsən?</span>
                            <button type="button" className={styles.msgCallDeleteBtn} onClick={() => void handleDeleteCallHistory(call)} aria-label="Bəli, zəng qeydini sil">Bəli</button>
                            <button type="button" className={styles.msgCallKeepBtn} onClick={() => setSelectedCallForDelete(null)} aria-label="Xeyr, silmə">Xeyr</button>
                          </div>
                        )}
                        <button
                          type="button"
                          className={`${styles.msgHubIconBtn} ${styles.msgHubIconBtnAccent}`}
                          onClick={() => {
                            const chat = chats.find((c) => c.id === call.peerId) || {
                              chatId: buildChatId(myId, call.peerId),
                              id: call.peerId,
                              name: call.peerName,
                              username: '',
                              avatar: '',
                              isOnline: false,
                              lastMsg: '',
                              time: '',
                            };
                            void handleStartCall(call.callType, chat);
                          }}
                          aria-label="Zəng et"
                        >
                          <IconPhone />
                        </button>
                      </div>
                    ))}
                  </React.Fragment>
                ))
              )}
            </div>
          )}
        </div>
      ) : (
        <div className={styles.messageArea}>
          <div
            className={styles.messageScroll}
            ref={scrollRef}
            onScroll={(event) => {
              const el = event.currentTarget;
              keepChatAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
            }}
            style={{
              backgroundImage: wallpaperByChat[selectedChat.chatId]
                ? activeWallpaper.background
                : (chatWallpaper
                  ? `linear-gradient(rgba(7, 15, 25, 0.58), rgba(7, 15, 25, 0.68)), url("${chatWallpaper}")`
                  : activeWallpaper.background),
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundAttachment: 'local',
            }}
          >
            <ChatSystemPill>Təhlükəsiz söhbət · Blokla və ya şikayət et</ChatSystemPill>
            {messages.map((m) => (
              <ChatMessageRow
                key={m.id}
                message={m}
                myId={myId}
                avatar={m.senderId === String(myId) ? myAvatar : selectedChat.avatar}
                selected={selectedIds.includes(m.id)}
                selectionMode={selectionMode}
                onBubbleLongPress={(msg, anchor) => setContextMenu({ message: msg, anchor })}
                onGutterLongPress={enterSelection}
                onToggleSelect={toggleSelect}
              >
                {(m.pinnedBy?.length || 0) > 0 && <span className={styles.messagePinnedLabel}>📌 Sabitlənib</span>}
                <MessageBubble m={m} myId={myId} onOpenMedia={handleOpenMedia} />
                {m.reactions && Object.entries(m.reactions).filter(([, ids]) => ids.length > 0).length > 0 && (
                  <div className={styles.messageReactions}>
                    {Object.entries(m.reactions).filter(([, ids]) => ids.length > 0).map(([emoji, ids]) => (
                      <button key={emoji} type="button" className={ids.includes(String(myId)) ? styles.messageReactionActive : ''} onClick={() => void handleReactMessage(m, emoji)} onContextMenu={(event) => { if (ids.includes(String(myId))) { event.preventDefault(); void handleReactMessage(m, emoji); } }}>
                        {emoji} {ids.length}
                      </button>
                    ))}
                  </div>
                )}
              </ChatMessageRow>
            ))}
          </div>
          {replyTarget && !editingMessage && (
            <div className={styles.editBanner}>
              <span>↩️ Cavab: {replyTarget.text || messagePreview(replyTarget)}</span>
              <button type="button" onClick={() => setReplyTarget(null)}>Ləğv</button>
            </div>
          )}
          {editingMessage && (
            <div className={styles.editBanner}>
              <span>✏️ Mesajı düzənləyirsən</span>
              <button type="button" onClick={handleCancelEdit}>Ləğv</button>
            </div>
          )}
          <div className={styles.composeBar}>
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              className={styles.hiddenFileInput}
              onChange={(e) => void handleMediaSelect(e)}
            />
            <input
              ref={cameraPhotoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className={styles.hiddenFileInput}
              onChange={(e) => void handleMediaSelect(e)}
            />
            <input
              ref={cameraVideoInputRef}
              type="file"
              accept="video/*"
              capture="environment"
              className={styles.hiddenFileInput}
              onChange={(e) => void handleMediaSelect(e)}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="*/*"
              className={styles.hiddenFileInput}
              onChange={(e) => void handleFileSelect(e)}
            />
            <button
              type="button"
              className={styles.msgComposeBtn}
              onClick={() => setShowAttach(true)}
              disabled={sending || recording}
              title={t.messages.attachTitle}
              aria-label="Fayl əlavə et"
            >
              <IconAttach />
            </button>
            <div className={`${styles.composeInputWrap} ${recording ? styles.voiceComposeActive : ''}`} dir="ltr">
              {recording ? (
                <div className={styles.voiceComposeVisual} aria-live="polite">
                  {recordingLocked && (
                    <button type="button" className={styles.voiceTrashBtn} onClick={cancelLockedRecording} aria-label="Səs yazısını sil" title="Səs yazısını sil">Sil</button>
                  )}
                  <span className={styles.voiceRecDot} aria-hidden />
                  <span className={styles.voiceElapsed}>{recordElapsed}s</span>
                  <div className={styles.voiceWave} aria-label="Səs yazılır">
                    {recordingWaveform.map((height, i) => (
                      <i key={i} style={{ height: `${height}px` }} />
                    ))}
                  </div>
                  <span className={styles.voiceGestureHint}>{recordingLocked ? 'Kilidləndi' : '← Sil · ↑ Kilidlə'}</span>
                </div>
              ) : (
                <textarea
                  ref={composeInputRef}
                  dir="auto"
                  rows={1}
                  className={styles.composeInput}
                  inputMode="text"
                  enterKeyHint="send"
                  autoComplete="off"
                  autoCorrect="on"
                  spellCheck
                  placeholder={editingMessage ? 'Mesajı düzənlə...' : sending ? t.messages.sending : t.messages.placeholder}
                  value={messageText}
                  onChange={(e) => {
                    setMessageText(e.target.value);
                    const field = e.currentTarget;
                    field.style.height = 'auto';
                    field.style.height = `${Math.min(field.scrollHeight, 168)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && hasComposeText) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  aria-disabled={sending}
                />
              )}
            </div>
            {hasComposeText ? (
              <button
                type="button"
                className={`${styles.msgComposeBtn} ${styles.msgComposeSendBtn}`}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => void handleSend()}
                disabled={sending || recording}
                aria-label="Göndər"
              >
                <IconSend />
              </button>
            ) : (
              <button
                type="button"
                className={`${styles.msgComposeBtn} ${styles.msgComposeMicBtn}`}
                style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
                onPointerDown={onMicHoldStart}
                onPointerMove={onMicPointerMove}
                onPointerUp={onMicHoldEnd}
                onPointerCancel={onMicCancel}
                onClick={onMicClick}
                disabled={sending}
                title={recordingLocked ? "Səs yazısını göndər" : "Basılı saxlayın; sola sürüşdürüb silin və ya yuxarı sürüşdürüb kilidləyin"}
                aria-label={recordingLocked ? "Səs yazısını göndər" : "Səs yaz: buraxanda göndər, sola sil, yuxarı kilidlə"}
              >
                <IconMic />
              </button>
            )}
          </div>
        </div>
      )}

      {showCallSettings && <CallSettingsSheet onClose={() => setShowCallSettings(false)} />}

      {showRequests && (
        <div className={styles.modalOverlay} onClick={() => setShowRequests(false)}>
          <div className={styles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>📩 Mesaj istəkləri</h2>
            <p className={styles.msgSafetyIntro}>Instagram tipli — qəbul et və ya rədd et</p>
            {pendingRequests.map((req) => (
              <div key={req.id} className={styles.msgRequestRow}>
                <img src={req.contactAvatar || DEFAULT_AVATAR} alt="" className={styles.msgHubAvatarSm} />
                <div className={styles.msgChatBody}>
                  <strong>{req.contactName || 'İstifadəçi'}</strong>
                  <p className={styles.msgChatPreview}>Yeni mesaj</p>
                </div>
                <button type="button" className={styles.msgAcceptBtn} onClick={() => void handleAcceptRequest(req.contactId)}>✓</button>
                <button type="button" className={styles.msgDeclineBtn} onClick={() => void declineMessageRequest(myId, req.contactId)}>✕</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {showAttach && (
        <AttachSheet
          onGallery={openGalleryPicker}
          onCameraPhoto={openCameraPhotoPicker}
          onCameraVideo={openCameraVideoPicker}
          onDocument={openFilePicker}
          onLocation={() => void handleSendLocation()}
          onClose={() => setShowAttach(false)}
        />
      )}

      {showSearch && (
        <div className={styles.modalOverlay} onClick={() => { setShowSearch(false); setForwardingMessage(null); }}>
          <div className={styles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>{forwardingMessage ? 'Mesajı kimə ötürək?' : t.messages.search}</h2>
            <input className={styles.input} placeholder={t.messages.searchPlaceholder} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            <button type="button" className={styles.primaryBtn} onClick={runSearch}>{t.messages.searchBtn}</button>
            {searchResults.map((u) => (
              <div key={u.id} className={styles.userResult} onClick={() => forwardingMessage ? void handleForwardToUser(u) : void startChatWithUser(u)}>
                <img src={u.avatar || DEFAULT_AVATAR} alt="" className={styles.avatar} />
                <div>
                  <div style={{ fontWeight: 800 }}>{u.name} {u.surname}</div>
                  <div style={{ fontSize: 12, color: '#94a3b8' }}>{u.handle}</div>
                </div>
              </div>
            ))}
            {forwardingMessage && (
              <button type="button" className={styles.secondaryBtn} onClick={() => { setForwardingMessage(null); setShowSearch(false); }}>
                Ləğv et
              </button>
            )}
          </div>
        </div>
      )}

      {showActions && selectedChat && (
        <div className={styles.modalOverlay} onClick={() => setShowActions(false)}>
          <div className={`${styles.modalSheet} ${styles.chatActionsSheet}`} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>{selectedChat.name}</h2>
            <AppLink
              href={`/profile?user=${selectedChat.id}`}
              className={`${styles.secondaryBtn} ${styles.chatActionItem}`}
            >
              👤 {t.messages.viewProfile}
            </AppLink>
            <button
              type="button"
              className={`${styles.secondaryBtn} ${styles.chatActionItem}`}
              onClick={() => {
                setDraftWallpaperId(activeWallpaperId);
                setShowActions(false);
                setShowWallpaperPicker(true);
              }}
            >
              🎨 Söhbət divar kağızı
            </button>
            <button type="button" className={`${styles.dangerBtn} ${styles.chatActionItem}`} onClick={handleClearChat}>
              Söhbəti təmizlə
            </button>
            <button type="button" className={`${styles.dangerBtn} ${styles.chatActionItem}`} onClick={handleBlock}>🚫 Blokla</button>
            <textarea className={`${styles.input} ${styles.chatReportInput}`} rows={3} placeholder="Şikayət səbəbi..." value={reportReason} onChange={(e) => setReportReason(e.target.value)} />
            <button type="button" className={`${styles.secondaryBtn} ${styles.chatActionItem}`} onClick={handleReport}>⚠️ Şikayət et</button>
          </div>
        </div>
      )}


      {showWallpaperPicker && selectedChat && (
        <div className={styles.modalOverlay} onClick={() => setShowWallpaperPicker(false)}>
          <div className={`${styles.modalSheet} ${styles.chatWallpaperSheet}`} role="dialog" aria-modal="true" aria-label="Söhbət divar kağızı" onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>Söhbət divar kağızı</h2>
            <p className={styles.chatWallpaperHint}>Bu fon yalnız {selectedChat.name} ilə olan söhbətdə görünəcək.</p>
            <div className={styles.chatWallpaperGrid}>
              {CHAT_WALLPAPERS.map((wallpaper) => (
                <button
                  key={wallpaper.id}
                  type="button"
                  className={`${styles.chatWallpaperOption} ${draftWallpaperId === wallpaper.id ? styles.chatWallpaperOptionActive : ''}`}
                  style={{ background: wallpaper.background, backgroundSize: 'cover', backgroundPosition: 'center' }}
                  onClick={() => setDraftWallpaperId(wallpaper.id)}
                  aria-pressed={draftWallpaperId === wallpaper.id}
                >
                  <span>{wallpaper.name}</span>
                  {draftWallpaperId === wallpaper.id && <b>✓</b>}
                </button>
              ))}
            </div>
            <div className={styles.chatWallpaperActions}>
              <button type="button" className={styles.secondaryBtn} onClick={() => setShowWallpaperPicker(false)}>Ləğv et</button>
              <button type="button" className={styles.primaryBtn} onClick={applyChatWallpaper}>Tətbiq et</button>
            </div>
          </div>
        </div>
      )}

      {contextMenu && (
        <MessageContextMenu
          message={contextMenu.message}
          anchor={contextMenu.anchor}
          myId={myId}
          onEdit={() => handleStartEdit(contextMenu.message)}
          onPin={() => void handlePinMessage(contextMenu.message)}
          onReply={() => { setReplyTarget(contextMenu.message); setContextMenu(null); }}
          onForward={() => { setForwardingMessage(contextMenu.message); setSearchQuery(''); setSearchResults([]); setShowSearch(true); setContextMenu(null); }}
          onReact={(emoji) => void handleReactMessage(contextMenu.message, emoji)}
          onDelete={() => void handleDeleteMessage(contextMenu.message)}
          onCopy={() => {
            const value = contextMenu.message.text || messagePreview(contextMenu.message);
            if (navigator.clipboard?.writeText) {
              void navigator.clipboard.writeText(value).catch(() => {
                const field = document.createElement('textarea');
                field.value = value;
                field.style.position = 'fixed';
                field.style.opacity = '0';
                document.body.appendChild(field);
                field.select();
                try { document.execCommand('copy'); } finally { field.remove(); }
              });
            } else {
              const field = document.createElement('textarea');
              field.value = value;
              field.style.position = 'fixed';
              field.style.opacity = '0';
              document.body.appendChild(field);
              field.select();
              try { document.execCommand('copy'); } finally { field.remove(); }
            }
            setContextMenu(null);
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      {mediaViewer && (
        <div className={styles.mediaLightbox} onClick={() => setMediaViewer(null)}>
          <button
            type="button"
            className={styles.mediaLightboxClose}
            onClick={() => setMediaViewer(null)}
            aria-label="Bağla"
          >
            ✕
          </button>
          {mediaViewer.type === 'image' ? (
            <img
              src={mediaViewer.url}
              alt={mediaViewer.fileName || 'Şəkil'}
              className={styles.mediaLightboxImage}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <video
              src={mediaViewer.url}
              controls
              autoPlay
              playsInline
              className={styles.mediaLightboxVideo}
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <div className={styles.mediaLightboxActions} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => {
                const link = document.createElement('a');
                link.href = mediaViewer.url;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                if (mediaViewer.fileName) link.download = mediaViewer.fileName;
                link.click();
              }}
            >
              Yeni pəncərədə aç
            </button>
          </div>
        </div>
      )}

      {messageInfo && (
        <div className={styles.modalOverlay} onClick={() => setMessageInfo(null)}>
          <div className={styles.modalSheet} role="dialog" aria-modal="true" aria-labelledby="message-info-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="message-info-title" className={styles.modalTitle}>ⓘ Mesaj məlumatı</h2>
            <div className={styles.messageInfoRow}>
              <span>Göndərildi</span>
              <strong>{messageInfo.createdAt ? new Date(messageInfo.createdAt).toLocaleString('az-AZ') : 'Məlumat yoxdur'}</strong>
            </div>
            <div className={styles.messageInfoRow}>
              <span>Çatdırıldı</span>
              <strong>{messageInfo.deliveredAt ? new Date(messageInfo.deliveredAt).toLocaleString('az-AZ') : 'Hələ çatdırılmayıb'}</strong>
            </div>
            <div className={styles.messageInfoRow}>
              <span>Oxundu</span>
              <strong>{messageInfo.readAt ? new Date(messageInfo.readAt).toLocaleString('az-AZ') : 'Hələ oxunmayıb'}</strong>
            </div>
            <button type="button" className={styles.secondaryBtn} onClick={() => setMessageInfo(null)}>Bağla</button>
          </div>
        </div>
      )}

      {!selectedChat && <AppBottomNav activeTab="messages" />}
    </div>
  );
}
