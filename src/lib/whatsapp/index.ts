import { MetaProvider } from './meta';
import { TwilioProvider } from './twilio';
import type { WhatsAppProvider } from './provider';

export function getProvider(): WhatsAppProvider | null {
  const name = process.env.WHATSAPP_PROVIDER ?? 'noop';
  if (name === 'meta') return new MetaProvider();
  if (name === 'twilio') return new TwilioProvider();
  return null;
}
