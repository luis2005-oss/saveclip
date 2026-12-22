/**
 * Interfaz de envío de correos (verificación y recuperación de contraseña).
 * Permite cambiar de proveedor (Resend, Brevo, consola en dev) sin tocar la lógica de auth.
 */
export interface EmailProvider {
  sendVerificationEmail(to: string, token: string): Promise<void>;
  sendPasswordResetEmail(to: string, token: string): Promise<void>;
}

export class ConsoleEmailProvider implements EmailProvider {
  async sendVerificationEmail(to: string, token: string) {
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[email:dev] Verificación pendiente para ${to.replace(/(.{2}).+(@.+)/, '$1***$2')} (token emitido)`);
    }
    void token;
  }

  async sendPasswordResetEmail(to: string, token: string) {
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[email:dev] Recuperación pendiente para ${to.replace(/(.{2}).+(@.+)/, '$1***$2')} (token emitido)`);
    }
    void token;
  }
}

export class ResendEmailProvider implements EmailProvider {
  private readonly apiKey: string;
  private readonly from: string;
  private readonly appUrl: string;

  constructor({ apiKey, from, appUrl }: { apiKey: string; from: string; appUrl: string }) {
    this.apiKey = apiKey;
    this.from = from;
    this.appUrl = appUrl.replace(/\/+$/, '');
  }

  private async send(to: string, subject: string, html: string) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: this.from, to, subject, html }),
    });
    if (!res.ok) {
      throw new Error(`Resend HTTP ${res.status}`);
    }
  }

  async sendVerificationEmail(to: string, token: string) {
    const link = `${this.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
    await this.send(
      to,
      'Verifica tu correo en SaveClip',
      `<p>Hola,</p><p>Usa este enlace o código para verificar tu cuenta (expira en 24 h):</p><p><a href="${link}">${link}</a></p><p>Código: <code>${token}</code></p>`,
    );
  }

  async sendPasswordResetEmail(to: string, token: string) {
    const link = `${this.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await this.send(
      to,
      'Restablece tu contraseña de SaveClip',
      `<p>Hola,</p><p>Usa este enlace o código para restablecer tu contraseña (expira en 1 h):</p><p><a href="${link}">${link}</a></p><p>Código: <code>${token}</code></p>`,
    );
  }
}

export function createEmailProvider(opts: {
  provider: 'console' | 'resend';
  resendApiKey?: string;
  from?: string;
  appUrl?: string;
}): EmailProvider {
  if (opts.provider === 'resend' && opts.resendApiKey) {
    return new ResendEmailProvider({
      apiKey: opts.resendApiKey,
      from: opts.from || 'SaveClip <no-reply@saveclip.app>',
      appUrl: opts.appUrl || 'saveclip://auth',
    });
  }
  return new ConsoleEmailProvider();
}
