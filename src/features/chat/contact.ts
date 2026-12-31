/**
 * Where users can reach the developer about a reported message (Play UGC policy).
 * Keep it the same as the contact in docs/privacy-policy.md and docs/play/listing.md.
 */
export const DEVELOPER_CONTACT = 'nandagopal1000gb@gmail.com';

export const hasDeveloperContact = () => /@/.test(DEVELOPER_CONTACT) && !DEVELOPER_CONTACT.includes('<');

export function reportMailto(messageId: string, reason: string): string {
  const subject = encodeURIComponent('Hisaab: reported message');
  const body = encodeURIComponent(`Message id: ${messageId}\nReason: ${reason}\n\nDetails:\n`);
  return `mailto:${DEVELOPER_CONTACT}?subject=${subject}&body=${body}`;
}
