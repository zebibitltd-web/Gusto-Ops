export interface WhatsAppProvider {
  sendText(to: string, body: string): Promise<{ id: string }>;
  sendTemplate(to: string, name: string, language: string, params: string[]): Promise<{ id: string }>;
}
