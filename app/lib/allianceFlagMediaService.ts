import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/firebase';
import { requireFirebaseAuth, compressImageSafe, withTimeout } from './firebaseAuth';

const FLAG_MAX_WIDTH = 1200;
const FLAG_QUALITY = 0.84;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export async function prepareAllianceFlagFile(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Yalnız şəkil faylı yükləmək olar.');
  const blob = await compressImageSafe(file, FLAG_MAX_WIDTH, FLAG_QUALITY);
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Şəkil həcmi çox böyükdür. Daha kiçik şəkil seçin.');
  }
  return new File([blob], 'flag.jpg', { type: 'image/jpeg', lastModified: Date.now() });
}

/** Şəkli Firebase Storage-a həqiqətən yükləyir və daimi HTTPS ünvanını qaytarır. */
export async function uploadAllianceFlagImage(allianceId: string, file: File): Promise<string> {
  if (!allianceId?.trim()) throw new Error('İttifaq tapılmadı.');
  await requireFirebaseAuth();
  const prepared = await prepareAllianceFlagFile(file);
  const path = `alliances/${allianceId}/flag_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
  const storageRef = ref(storage, path);
  await withTimeout(
    uploadBytes(storageRef, prepared, { contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000,immutable' }),
    30_000,
    'Şəkil Firebase Storage-a yüklənmədi. İnterneti yoxlayıb yenidən cəhd edin.',
  );
  return withTimeout(
    getDownloadURL(storageRef),
    10_000,
    'Şəkil yükləndi, lakin onun ünvanı alınmadı.',
  );
}
