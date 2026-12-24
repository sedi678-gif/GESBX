import { apiBaseUrl } from '@/firebase';

export function postShareUrl(userId: string, postId: string) {
  const url = new URL('/profile/', apiBaseUrl || window.location.origin);
  url.searchParams.set('user', userId);
  url.searchParams.set('post', postId);
  return url.href;
}
