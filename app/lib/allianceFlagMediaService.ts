import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from '@/firebase';
import { requireFirebaseAuth, withTimeout } from './firebaseAuth';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export async function prepareAllianceFlagFile(file: File): Promise<File> {
  if (file.type !== 'image/png' || !file.name.toLowerCase().endsWith('.png')) {
    throw new Error('Bayraq üçün yalnız PNG şəkil qəbul edilir.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('PNG şəkli 8 MB-dan kiçik olmalıdır.');
  }
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!PNG_SIGNATURE.every((byte, index) => header[index] === byte)) {
    throw new Error('Seçilən fayl düzgün PNG formatında deyil.');
  }
  // Keep the original PNG bytes: transparency is essential for clean flag edges.
  return file;
}

/** Uploads the original transparent PNG to Firebase Storage and returns its permanent URL. */
export async function uploadAllianceFlagImage(allianceId: string, file: File): Promise<string> {
  if (!allianceId?.trim()) throw new Error('İttifaq tapılmadı.');
  await requireFirebaseAuth();
  const prepared = await prepareAllianceFlagFile(file);
  const path = `alliances/${allianceId}/flag_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
  const storageRef = ref(storage, path);
  await withTimeout(
    uploadBytes(storageRef, prepared, { contentType: 'image/png', cacheControl: 'public,max-age=31536000,immutable' }),
    30_000,
    'PNG şəkli Firebase Storage-a yüklənmədi. İnterneti yoxlayıb yenidən cəhd edin.',
  );
  return withTimeout(
    getDownloadURL(storageRef),
    10_000,
    'PNG yükləndi, lakin onun daimi ünvanı alınmadı.',
  );
}
