"use client";

import { useBrowserReady } from '@/app/lib/useBrowserReady';
import { useSettings } from '@/context/SettingsContext';
import React, { useEffect, useRef, useState } from 'react';

type VideoPostPreviewProps = {
  src: string;
  thumbnailUrl?: string;
  overlayClassName?: string;
  overlayStyle?: React.CSSProperties;
  priority?: boolean;
};

/**
 * Profil şəbəkəsində görünən video kartları səssiz, qısa canlı önizləmə göstərir.
 * Videolar yalnız görünən karta yaxınlaşanda yüklənir ki, profil səhifəsi ağırlaşmasın.
 */
export default function VideoPostPreview({
  src,
  thumbnailUrl,
  overlayClassName,
  overlayStyle,
  priority = false,
}: VideoPostPreviewProps) {
  const { settings } = useSettings();
  const autoPlay = settings?.account.autoPlayVideos !== false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [nearViewport, setShouldLoad] = useState(priority);
  const browserReady = useBrowserReady();
  const shouldLoad = priority || nearViewport || (browserReady && typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (shouldLoad) return;
    const video = videoRef.current;
    if (!video) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px 0px', threshold: 0.1 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [shouldLoad]);

  useEffect(() => {
    const video = videoRef.current;
    if (!shouldLoad || !video) return;
    if (!autoPlay) { video.pause(); return; }
    video.muted = true;
    video.defaultMuted = true;
    const playPreview = () => {
      void video.play().catch((error) => {
        // Some mobile browsers defer autoplay until the preview is visible again.
        console.debug('[VideoPostPreview] muted preview autoplay deferred:', error);
      });
    };
    if (video.readyState >= 2) playPreview();
    else video.addEventListener('canplay', playPreview, { once: true });
    return () => video.removeEventListener('canplay', playPreview);
  }, [shouldLoad, src, autoPlay]);

  return (
    <span
      aria-label="Video paylaşımı"
      className={overlayClassName}
      style={{
        display: 'block',
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        background: '#000',
        ...overlayStyle,
      }}
    >
      <video
        ref={videoRef}
        src={shouldLoad ? src : undefined}
        poster={thumbnailUrl || undefined}
        aria-hidden="true"
        muted
        playsInline
        loop
        autoPlay={shouldLoad && autoPlay}
        controls={false}
        disablePictureInPicture
        preload={shouldLoad ? (autoPlay ? 'auto' : 'metadata') : 'none'}
        onCanPlay={(event) => {
          const video = event.currentTarget;
          video.muted = true;
          if (autoPlay && video.paused) {
            void video.play().catch((error) => console.debug('[VideoPostPreview] preview play deferred:', error));
          }
        }}
        style={{
          display: 'block',
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          pointerEvents: 'none',
        }}
      />
    </span>
  );
}
