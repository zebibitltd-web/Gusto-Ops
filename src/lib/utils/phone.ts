export function formatPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  
  let phone = digits;
  // Strip leading zero if they typed it (e.g., 080...)
  if (phone.startsWith('0')) {
    phone = phone.slice(1);
  }
  // Add Nigeria country code if missing
  if (!phone.startsWith('234')) {
    phone = `234${phone}`;
  }
  
  return `+${phone}`;
}
