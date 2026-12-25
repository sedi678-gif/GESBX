"use client";

import NextImage from 'next/image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconCallHangup,
  IconCallMic,
  IconCallMicOff,
  IconCallMinimize,
  IconCallMore,
  IconCallPhone,
  IconCallSpeaker,
  IconCallSpeakerOff,
  IconCallVideo,
  IconCallVideoOff,
} from './CallControlIcons';
import { unlockCallAudio } from '@/app/lib/audioUnlock';
import { getAppStrings } from '@/app/lib/appI18n';
import { readStoredLanguage } from '@/app/lib/appLanguage';
import { CallType } from '@/app/lib/callService';
import { watchVideoTrackActivity } from '@/app/lib/callVideoUtils';
import styles from './callOverlay.module.css';

interface CallOverlayProps {
  mode: 'outgoing' | 'incoming' | 'ringing' | 'connecting' | 'active';
  callType: CallType;
  peerName: string;
  peerAvatar?: string;
  localStream?: MediaStream | null;
  remoteStream?: MediaStream | null;
  onAccept?: () => void;
  onReject?: () => void;
  onEnd?: () => void;
  onToggleMute?: () => void;
  onToggleSpeaker?: () => void;
  onToggleCamera?: () => Promise<void> | void;
  onShare?: () => void;
  onFlipCamera?: () => void;
  micMuted?: boolean;
  speakerOn?: boolean;
  cameraOn?: boolean;
  errorMessage?: string | null;
  minimized?: boolean;
  onToggleMinimize?: () => void;
}

const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='50' fill='%23334155'/%3E%3Ccircle cx='50' cy='37' r='18' fill='%2394a3b8'/%3E%3Cpath d='M18 91c3-20 15-30 32-30s29 10 32 30' fill='%2394a3b8'/%3E%3C/svg%3E";

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

async function playMedia(el: HTMLMediaElement | null, stream: MediaStream | null, muted: boolean) {
  if (!el) return;
  if (!stream) {
    el.srcObject = null;
    return;
  }
  if (el.srcObject !== stream) el.srcObject = stream;
  el.muted = muted;
  el.volume = 1;
  try {
    await el.play();
  } catch {
    /* user gesture / autoplay */
  }
}

function PadBtn({
  label,
  onClick,
  on: isOn = false,
  danger = false,
  children,
}: {
  label: string;
  onClick?: () => void;
  on?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button type="button" className={styles.controlBtn} aria-label={label} aria-pressed={danger ? undefined : isOn} disabled={!onClick} onClick={onClick}>
      <span
        className={[
          styles.circle,
          isOn ? styles.circleOn : '',
          danger ? styles.circleDanger : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </span>
      <span className={styles.label}>{label}</span>
    </button>
  );
}

export default function CallOverlay({
  mode,
  callType,
  peerName,
  peerAvatar,
  localStream,
  remoteStream,
  onAccept,
  onReject,
  onEnd,
  onToggleMute,
  onToggleSpeaker,
  onToggleCamera,
  onShare,
  onFlipCamera,
  micMuted = false,
  speakerOn = true,
  cameraOn = false,
  errorMessage = null,
  minimized = false,
  onToggleMinimize,
}: CallOverlayProps) {
  const t = getAppStrings(readStoredLanguage() ?? 'az');
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const [previousMode, setPreviousMode] = useState(mode);
  if (previousMode !== mode) { setPreviousMode(mode); setElapsed(0); }
  const [remoteVideoLive, setRemoteVideoLive] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const avatar = peerAvatar || DEFAULT_AVATAR;
  const showVideo = (remoteVideoLive && Boolean(remoteStream)) || (cameraOn && Boolean(localStream));
  const statusText =
    mode === 'incoming'
      ? t.messages.callIncoming
      : mode === 'outgoing'
        ? t.messages.callOutgoing
        : mode === 'ringing'
          ? t.messages.callRinging
          : mode === 'connecting'
          ? t.messages.callConnecting
          : t.messages.callInProgress;

  const callTitle = callType === 'video' ? t.messages.videoCall : t.messages.voiceCall;
  const showHint = errorMessage && !(mode === 'outgoing' && errorMessage === 'Zəng göndərilir…');

  const bind = useCallback(async () => {
    await unlockCallAudio();
    await playMedia(remoteAudioRef.current, remoteStream ?? null, false);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = 1;
    }
    await playMedia(remoteVideoRef.current, remoteStream ?? null, true);
    await playMedia(localVideoRef.current, cameraOn ? localStream ?? null : null, true);
  }, [remoteStream, localStream, cameraOn]);

  useEffect(() => watchVideoTrackActivity(remoteStream, setRemoteVideoLive), [remoteStream]);
  useEffect(() => {
    void bind();
  }, [bind, minimized, showVideo, remoteVideoLive]);

  useEffect(() => {
    if (mode !== 'active') return;
    const startedAt = Date.now();
    const tick = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [mode]);

  return (
    <div className={`${styles.overlay} ${minimized ? styles.minimized : ''} ${showVideo ? styles.videoCall : ''}`}
      data-call-layout="compact-v2" role="dialog" aria-modal={!minimized} aria-label={`${peerName} — ${statusText}`}>
      <audio ref={remoteAudioRef} autoPlay playsInline className={styles.srOnly} />
      {minimized ? (
        <div className={styles.miniRow}>
          <button type="button" className={styles.chromeHit} onClick={onToggleMinimize} aria-label={statusText}>
            <NextImage unoptimized width={42} height={42} src={avatar} alt="" className={styles.miniAvatar} />
            <span className={styles.miniMeta}><span className={styles.miniName}>{peerName}</span>
              <span className={styles.miniStatus}>{mode === 'active' ? formatTimer(elapsed) : statusText}</span></span>
          </button>
          <button type="button" className={styles.miniEnd} aria-label={mode === 'incoming' ? t.messages.callDecline : t.messages.callEnd}
            onClick={mode === 'incoming' ? onReject : onEnd}><IconCallHangup size={20}/></button>
        </div>
      ) : <>
      {showVideo && <div className={styles.videoStage}>
        {remoteVideoLive && remoteStream ? <video ref={remoteVideoRef} autoPlay playsInline muted className={styles.remoteVideo} /> : null}
        {cameraOn && localStream ? <video ref={localVideoRef} autoPlay playsInline muted
          className={remoteVideoLive ? styles.localPip : styles.remoteVideo} /> : null}
      </div>}

      <header className={styles.topBar}>
        <button type="button" className={styles.roundIcon} aria-label={t.messages.callMinimize} onClick={onToggleMinimize}>
          <IconCallMinimize size={22} />
        </button>
        <div className={styles.callType}>
          {callType === 'video' ? <IconCallVideo size={16}/> : <IconCallPhone size={16}/>}
          <span>{callTitle}</span>
        </div>
        <span className={styles.headerSpacer} aria-hidden="true" />
      </header>

      <main className={styles.main}>
        {!showVideo && <div className={`${styles.portrait} ${mode !== 'active' ? styles.calling : ''}`}>
          <div className={styles.portraitRing}>
            <NextImage unoptimized width={192} height={192} loading="eager" src={avatar} alt="" className={styles.avatar} />
          </div>
        </div>}
        <h2 className={styles.peerName}>{peerName}</h2>
        <p className={styles.status} role="status"><span className={`${styles.statusDot} ${mode === 'active' ? styles.connected : ''}`}/>
          {mode === 'active' ? <span className={styles.timer}>{formatTimer(elapsed)}</span> : statusText}
        </p>
        {showHint ? <p className={styles.hint} role="status">{errorMessage}</p> : null}
      </main>

      {moreOpen ? (
        <div className={styles.moreSheet}>
          {cameraOn && <button
            type="button"
            className={styles.moreItem}
            onClick={() => {
              setMoreOpen(false);
              onFlipCamera?.();
            }}
          >
            {t.messages.callFlip}
          </button>}
          <button type="button" className={styles.moreItem} onClick={() => {setMoreOpen(false); onShare?.();}}>{t.messages.callShare}</button>
          <button type="button" className={styles.moreItem} onClick={() => setMoreOpen(false)}>{t.messages.callCancel}</button>
        </div>
      ) : null}

      <footer className={styles.footer}>
        {mode === 'incoming' ? (
          <div className={styles.incomingRow}>
            <PadBtn label={t.messages.callDecline} danger onClick={onReject}>
              <IconCallHangup size={26} />
            </PadBtn>
            <button type="button" className={styles.controlBtn} onClick={onAccept} aria-label={t.messages.callAccept}>
              <span className={`${styles.circle} ${styles.circleAccept}`}>
                {callType === 'video' ? <IconCallVideo size={26} /> : <IconCallPhone size={26} />}
              </span>
              <span className={styles.label}>{t.messages.callAccept}</span>
            </button>
          </div>
        ) : (
          <div className={styles.pad}>
            <div className={styles.primaryControls}>
              <PadBtn
                label={speakerOn ? t.messages.callSpeaker : t.messages.callSpeakerOff}
                on={speakerOn}
                onClick={onToggleSpeaker}
              >
                {speakerOn ? <IconCallSpeaker /> : <IconCallSpeakerOff />}
              </PadBtn>
              <PadBtn
                label={t.messages.callCamera}
                on={cameraOn}
                onClick={() => void onToggleCamera?.()}
              >
                {cameraOn ? <IconCallVideo /> : <IconCallVideoOff />}
              </PadBtn>
              <PadBtn
                label={micMuted ? t.messages.callMuted : t.messages.callMute}
                on={micMuted}
                onClick={onToggleMute}
              >
                {micMuted ? <IconCallMicOff /> : <IconCallMic />}
              </PadBtn>
              <PadBtn label={t.messages.callMore} on={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                <IconCallMore />
              </PadBtn>
            </div>
            <button type="button" className={styles.endCall} onClick={onEnd} disabled={!onEnd}>
              <IconCallHangup size={24} />
              <span>{mode === 'active' ? t.messages.callEnd : t.messages.callCancel}</span>
            </button>
          </div>
        )}
      </footer>
      </>}
    </div>
  );
}
