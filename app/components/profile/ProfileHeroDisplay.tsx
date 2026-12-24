"use client";



import NextImage from 'next/image';
import React from 'react';

import { PlayerCosmetics } from '@/app/components/alliance/types';

import {

  resolveBannerGradient,

  resolveFrameGradient,
  resolveFrameImage,

  resolveNameStyleClass,

  resolveBadgeEmoji,

  isVipActive,

  DEFAULT_BANNER,

} from '@/app/components/shop/cosmeticsConfig';

import profileStyles from './profile.module.css';



interface ProfileHeroDisplayProps {

  name: string;

  surname?: string;

  avatar: string;

  handle?: string;

  metaExtra?: string;
  bio?: string;

  cosmetics?: PlayerCosmetics | null;

  bannerFallback?: string;

  bannerImage?: string;

  vipGlow?: boolean;

  editable?: boolean;

  uploadingAvatar?: boolean;

  uploadingBanner?: boolean;

  onEditAvatar?: () => void;
  onRemoveAvatar?: () => void;

  onEditBanner?: () => void;
  onRemoveBanner?: () => void;
  onEditName?: () => void;

  bannerActions?: React.ReactNode;

  children?: React.ReactNode;

}



export default function ProfileHeroDisplay({

  name,

  surname,

  avatar,

  handle,

  metaExtra,
  bio,

  cosmetics,

  bannerFallback = DEFAULT_BANNER,

  bannerImage,

  vipGlow = true,

  editable = false,




  onEditBanner,
  onEditName,

  bannerActions,

  children,

}: ProfileHeroDisplayProps) {

  const [avatarPreviewOpen, setAvatarPreviewOpen] = React.useState(false);
  React.useEffect(() => {
    if (!avatarPreviewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAvatarPreviewOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [avatarPreviewOpen]);

  const banner = resolveBannerGradient(cosmetics, bannerFallback);

  const frameGradient = resolveFrameGradient(cosmetics);
  const frameImage = resolveFrameImage(cosmetics);

  const nameStyleKey = resolveNameStyleClass(cosmetics);

  const badge = resolveBadgeEmoji(cosmetics);

  const vipActive = isVipActive(cosmetics);



  const nameClass = [

    profileStyles.profileName,

    nameStyleKey ? profileStyles[nameStyleKey as keyof typeof profileStyles] : '',

  ]

    .filter(Boolean)

    .join(' ');



  const ringClass = [

    profileStyles.avatarRing,

    vipActive && vipGlow ? profileStyles.avatarRingVip : '',

    cosmetics?.equipped?.frameId && profileStyles.avatarRingEquipped,

  ]

    .filter(Boolean)

    .join(' ');



  const activeBannerImage = bannerImage;

  const bannerStyle: React.CSSProperties = activeBannerImage

    ? {

        backgroundImage: `url(${activeBannerImage})`,

        backgroundSize: 'cover',

        backgroundPosition: 'center',

      }

    : { background: banner };



  return (

    <>

      <div className={profileStyles.profileFrame}>
      <section className={profileStyles.heroSection}>

        <div

          className={`${profileStyles.heroBanner} ${vipActive ? profileStyles.heroBannerVip : ''} ${activeBannerImage ? profileStyles.heroBannerPhoto : ''}`}

          style={bannerStyle}

        >

          {(bannerActions || (editable && onEditBanner)) && (

            <div className={profileStyles.heroBannerTools}>

              {bannerActions}


            </div>

          )}

        </div>



        <div className={profileStyles.profileIdentity}>

          <div

            className={ringClass}

            style={frameGradient ? { background: frameGradient } : undefined}

          >

            <div
              className={`${profileStyles.avatarInner} ${frameImage ? profileStyles.avatarInnerFramed : ''} ${profileStyles.avatarPreviewTarget}`}
              role="button"
              tabIndex={0}
              aria-label={`${name} ${surname || ''} profil şəklinə bax`}
              aria-haspopup="dialog"
              onClick={() => setAvatarPreviewOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setAvatarPreviewOpen(true);
                }
              }}
            >

              <NextImage unoptimized width={128} height={128} src={avatar} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />

            </div>

            {frameImage && <NextImage unoptimized width={160} height={160} className={profileStyles.avatarFrameArtwork} src={frameImage} alt="" aria-hidden="true" />}


            {vipActive && <span className={profileStyles.vipRingPulse} aria-hidden="true" />}

          </div>



          <h1 className={nameClass}>

            {name} {surname}

            {badge && <span className={profileStyles.profileBadge}>{badge}</span>}

            {editable && onEditName && <button type="button" className={profileStyles.profileNameEditBtn} onClick={onEditName} aria-label="Profili düzənlə" title="Profili düzənlə">✎</button>}

          </h1>




          {bio?.trim() && <p className={profileStyles.profileBio}>{bio}</p>}

          {(handle || metaExtra) && (

            <p className={profileStyles.profileMeta}>

              {[handle, metaExtra].filter(Boolean).join(' · ')}

            </p>

          )}



          {vipActive && (

            <div className={profileStyles.vipStatusPill}>

              {cosmetics!.vip.tier === 'platinum' ? '💎 Platinum VIP' : '👑 Gold VIP'}

            </div>

          )}

        </div>

      </section>
      </div>

      {children}

      {avatarPreviewOpen && (
        <div
          className={profileStyles.avatarPreviewOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={`${name} ${surname || ''} profil şəkli`}
          onClick={() => setAvatarPreviewOpen(false)}
        >
          <div className={profileStyles.avatarPreviewDialog} onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className={profileStyles.avatarPreviewClose}
              onClick={() => setAvatarPreviewOpen(false)}
              aria-label="Önizləməni bağla"
            >
              ✕
            </button>
            <NextImage unoptimized width={640} height={640}
              className={profileStyles.avatarPreviewImage}
              src={avatar}
              alt={`${name} ${surname || ''} profil şəkli`}
            />
          </div>
        </div>
      )}

    </>

  );

}

