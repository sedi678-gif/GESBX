// Display only. Never use a cached preview to authorize a write or allocate an ID.
export function profilePreview(value: unknown, uid: string, expectedId: string) {
  if (!uid || !value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const id = String(data.id ?? '');
  if (data.firebaseUid !== uid || data.banned || !/^\d{1,20}$/.test(id)) return null;
  if (/^\d{1,20}$/.test(expectedId) && expectedId !== id) return null;
  const field = (key: string) => typeof data[key] === 'string' ? data[key].trim() : '';
  return { id, name: [field('name'),field('surname')].filter(Boolean).join(' ') || field('displayName'),
    handle: field('handle'), bio: field('bio') };
}
