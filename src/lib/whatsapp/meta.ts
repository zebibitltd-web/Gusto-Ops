import type { WhatsAppProvider } from './provider';

const BASE = 'https://graph.facebook.com/v20.0';

export class MetaProvider implements WhatsAppProvider {
  constructor(
    private phoneId = process.env.WHATSAPP_PHONE_ID!,
    private token = process.env.WHATSAPP_TOKEN!,
  ) {}

  private async post(body: unknown) {
    const res = await fetch(`${BASE}/${this.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Meta ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const json = (await res.json()) as { messages: { id: string }[] };
    return { id: json.messages[0].id };
  }

  sendText(to: string, body: string) {
    return this.post({ messaging_product: 'whatsapp', to, type: 'text', text: { body } });
  }

  sendTemplate(to: string, name: string, language: string, params: string[]) {
    return this.post({
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name, language: { code: language },
        components: [{ type: 'body', parameters: params.map(p => ({ type: 'text', text: p })) }],
      },
    });
  }
}
