import { callSecureApi } from '@/app/lib/secureFunctions';

export type Membership = { allianceId: string; playerId: string; createdBy: string; allianceName: string; playerName: string; createdByName: string; kind: 'invite'|'request'; status: string; createdAt: number; expiresAt: number };
export async function membership(operation: 'invite'|'request'|'respond', payload: Record<string,string>) {
  try {
    return await callSecureApi<Record<string,string>, Pick<Membership,'status'|'kind'>>('/api/alliance?operation='+operation, 'allianceMembership:'+operation, payload);
  } catch (error) {
    const messages: Record<string,string> = {
      ALLIANCE_FULL:'İttifaqda boş yer yoxdur.', ALLIANCE_ALREADY_MEMBER:'İstifadəçi artıq ittifaq üzvüdür.',
      ALLIANCE_REQUEST_COOLDOWN:'Rədd cavabından 24 saat sonra yenidən cəhd et.',
      USER_BLOCKED:'Bu istifadəçiyə sorğu göndərmək olmur.', MEMBERSHIP_REQUEST_EXPIRED:'Sorğunun vaxtı bitib.',
      ALLIANCE_INVITE_NO_LONGER_VALID:'Dəvət göndərən üzv ittifaqdan çıxıb.',
      ALLIANCE_INVITE_NOT_ALLOWED:'Dəvət üçün ittifaq üzvü olmalısan.', MEMBERSHIP_RESPONSE_NOT_ALLOWED:'Bu sorğuya cavab vermək səlahiyyətin yoxdur.',
    };
    const code = Object.keys(messages).find(key => String(error).includes(key));
    throw new Error(code ? messages[code] : 'Sorğu tamamlanmadı. Yenidən cəhd et.');
  }
}
