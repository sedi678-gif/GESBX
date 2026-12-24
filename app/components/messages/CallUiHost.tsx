"use client";

import React, { useEffect, useState } from 'react';
import { unlockCallAudio } from '@/app/lib/audioUnlock';
import {
  flipLocalCamera,
  getCallMedia,
  listenCallMedia,
} from '@/app/lib/callMediaBridge';
import { startCallPulse, startRingtone, startRingback, stopCallPulse, stopRingtone } from '@/app/lib/callRingtone';
import {
  getCallUiState,
  listenCallUiState,
  requestCallInvite,
} from '@/app/lib/callUiBridge';
import {
  setJoinWithCamera,
  zegoEnableCamera,
  zegoHangUp,
  zegoMuteMicrophone,
  zegoMuteSpeaker,
} from '@/app/lib/zegoCallKit';
import CallOverlay from './CallOverlay';

export default function CallUiHost() {
  const [ui, setUi] = useState(getCallUiState);
  const [media, setMedia] = useState(getCallMedia);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => listenCallUiState(next => {
    setUi(next);
    if (!next) {
      setMicMuted(false); setSpeakerOn(true); setCameraOn(false); setMinimized(false);
    } else if (next.mode !== 'active') {
      setCameraOn(next.callType === 'video'); setMinimized(false);
    }
  }), []);
  useEffect(() => listenCallMedia(setMedia), []);

  useEffect(() => {
    if (!ui) {
      stopRingtone();
      stopCallPulse();
      return;
    }

    try {
      if (ui.mode === 'incoming') {
        stopRingtone();
        void startRingtone();
        startCallPulse();
      } else if (ui.mode === 'ringing') {
        stopRingtone();
        stopCallPulse();
        void startRingback();
      } else {
        stopRingtone();
        stopCallPulse();
      }
    } catch {
      /* */
    }

  }, [ui]);

  if (!ui) return null;

  return (
    <CallOverlay
      mode={ui.mode}
      callType={ui.callType}
      peerName={ui.peerName}
      peerAvatar={ui.peerAvatar}
      localStream={media.local}
      remoteStream={media.remote}
      micMuted={micMuted}
      speakerOn={speakerOn}
      cameraOn={cameraOn}
      errorMessage={ui.hint || null}
      minimized={minimized}
      onToggleMinimize={() => setMinimized((v) => !v)}
      onAccept={() => {
        // ZegoCallKit's accept handler owns the single microphone/camera
        // permission request. Do not call getUserMedia a second time here.
        void unlockCallAudio();
        ui.accept?.();
      }}
      onReject={() => {
        ui.refuse?.();
      }}
      onEnd={() => {
        zegoHangUp();
      }}
      onToggleMute={() => {
        const next = !micMuted;
        setMicMuted(next);
        zegoMuteMicrophone(next);
      }}
      onToggleSpeaker={() => {
        const next = !speakerOn;
        setSpeakerOn(next);
        zegoMuteSpeaker(!next);
        void unlockCallAudio();
      }}
      onToggleCamera={async () => {
        const next = !cameraOn;
        setCameraOn(next);
        setJoinWithCamera(next);
        zegoEnableCamera(next);
      }}
      onOpenInvite={() => requestCallInvite()}
      onShare={() => {
        const text = `${ui.peerName} — GESBX zəng`;
        if (navigator.share) {
          void navigator.share({ title: 'GESBX', text }).catch((error: unknown) => {
            if (error instanceof DOMException && error.name === 'AbortError') return;
            console.warn('[CallUiHost] Call sharing failed.', error);
          });
          return;
        }
        void navigator.clipboard?.writeText(text);
      }}
      onFlipCamera={() => {
        void flipLocalCamera();
      }}
    />
  );
}
