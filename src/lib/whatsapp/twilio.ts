import type { WhatsAppProvider } from './provider';

export class TwilioProvider implements WhatsAppProvider {
  constructor(
    private sid = process.env.TWILIO_SID!,
    private token = process.env.TWILIO_TOKEN!,
    private from = process.env.TWILIO_WHATSAPP_FROM!,
  ) {}

  private async post(params: Record<string, string>) {
    const auth = Buffer.from(`${this.sid}:${this.token}`).toString('base64');
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${this.sid}/Messages.json`,
      {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      },
    );
    if (!res.ok) throw new Error(`Twilio ${res.status}`);
    return { id: ((await res.json()) as { sid: string }).sid };
  }

  sendText(to: string, body: string) {
    return this.post({ From: this.from, To: `whatsapp:${to}`, Body: body });
  }

  sendTemplate(to: string, name: string, _lang: string, params: string[]) {
    return this.sendText(to, `[${name}] ${params.join(' | ')}`);
  }
}
