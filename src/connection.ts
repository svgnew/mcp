import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/** Only send account credentials to the configured service over a secure transport. */
export function serviceOrigin(value = 'https://svg.new') {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url && !url.username && !url.password && url.href === url.origin + '/') {
    if (url.protocol === 'https:') return url.origin;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      return url.origin;
  }
  throw new Error('SVG_NEW_API_URL must be an HTTPS origin or a local loopback origin.');
}

const grant = z.object({
  device_code: z.string().regex(/^[\w-]{43}$/),
  verification_uri: z.string().url(),
  user_code: z.string().regex(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/),
  interval: z.number().int().positive(),
  expires_in: z.number().int().positive(),
});

const credential = z.object({
  access_token: z.string().regex(/^svk_[a-f0-9]{32}$/),
  expires_in: z.number().int().positive(),
});

type Pending = z.infer<typeof grant> & { expiresAt: number; nextPoll: number };
type SavedKey = { access_token: string; expiresAt: number; apiBase: string };

/**
 * One local stdio server acts for one user. A hosted MCP server must never share
 * this object between requests. Poll lazily when the agent resumes, so closing
 * the client or abandoning setup does not create an unused credential.
 */
export class AgentConnection {
  private pending?: Pending;
  private key?: SavedKey;
  private starting?: Promise<void>;
  private polling?: Promise<void>;

  constructor(
    private readonly apiBase: string,
    private readonly directory?: string
  ) {
    this.key = this.read();
  }

  private read(): SavedKey | undefined {
    if (!this.directory) return;
    try {
      const file = join(this.directory, 'mcp.json');
      const stat = lstatSync(file);
      if (!stat.isFile() || (process.platform !== 'win32' && stat.mode & 0o077)) return;
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      if (
        saved.apiBase === this.apiBase &&
        Number.isFinite(saved.expiresAt) &&
        credential.shape.access_token.safeParse(saved.access_token).success
      )
        return saved;
    } catch {
      // First run, or the saved connection is no longer readable.
    }
  }

  private save(key: SavedKey) {
    this.key = key;
    if (!this.directory) return;
    try {
      mkdirSync(this.directory, { recursive: true, mode: 0o700 });
      const temp = join(this.directory, randomUUID());
      writeFileSync(temp, JSON.stringify(key), { mode: 0o600, flag: 'wx' });
      renameSync(temp, join(this.directory, 'mcp.json'));
    } catch {
      console.error('Could not save the SVG.new connection. It will work for this session only.');
    }
  }

  forget() {
    const old = this.key;
    this.key = undefined;
    if (this.directory && old && this.read()?.access_token === old.access_token) {
      try {
        unlinkSync(join(this.directory, 'mcp.json'));
      } catch {
        /* Already removed or read-only. */
      }
    }
  }

  private async post(path: string, body: object) {
    const response = await fetch(this.apiBase + '/api/agent/register' + path, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 429)
      throw new Error('Too many connection attempts. Try again in 10 minutes.');
    if (!response.ok && response.status !== 400)
      throw new Error('SVG.new could not connect. Try again later.');
    // A JSON parse error may include part of the response, including secrets.
    const result = await response.json().catch(() => null);
    if (!result || typeof result !== 'object')
      throw new Error('SVG.new could not confirm the connection. Request a new code.');
    return result;
  }

  private async start(loginHint?: string) {
    const result = grant.safeParse(await this.post('', { login_hint: loginHint }));
    const uri = result.success ? result.data.verification_uri : '';
    const request = result.success && new URL(uri).searchParams.get('request');
    if (
      !result.success ||
      !z.string().uuid().safeParse(request).success ||
      uri !== new URL('/mcp/connect?request=' + request, this.apiBase).href
    ) {
      throw new Error('SVG.new could not start registration.');
    }
    const now = Date.now();
    this.pending = {
      ...result.data,
      expiresAt: now + result.data.expires_in * 1000,
      nextPoll: now + result.data.interval * 1000,
    };
  }

  private async poll(pending: Pending) {
    const result = await this.post('/token', { device_code: pending.device_code });
    if (result.error === 'authorization_pending' || result.error === 'slow_down') {
      if (result.error === 'slow_down') pending.interval += 5;
      pending.nextPoll = Date.now() + pending.interval * 1000;
      return;
    }
    this.pending = undefined;
    if (result.error === 'access_denied')
      throw new Error('Access denied. Do not retry without the user’s permission.');
    if (result.error === 'expired_token')
      throw new Error('Connection expired. Call register_account to start again.');
    const parsed = credential.safeParse(result);
    if (!parsed.success) throw new Error('SVG.new could not finish registration.');
    this.save({
      apiBase: this.apiBase,
      access_token: parsed.data.access_token,
      expiresAt: Date.now() + parsed.data.expires_in * 1000,
    });
  }

  async token() {
    await this.starting;
    const pending = this.pending;
    if (pending && Date.now() >= pending.expiresAt) this.pending = undefined;
    if (this.pending && Date.now() >= this.pending.nextPoll) {
      this.polling ??= this.poll(this.pending).finally(() => {
        this.polling = undefined;
      });
    }
    await this.polling;
    if (this.key && Date.now() >= this.key.expiresAt) this.forget();
    return this.key?.access_token;
  }

  async register(loginHint?: string, restart = false) {
    if (restart) {
      // Do not redeem a stale request when the user asks to correct an email.
      // Let an already in-flight exchange finish so we never orphan a valid key.
      await this.starting;
      await this.polling;
      this.pending = undefined;
    }
    if (await this.token()) return;
    if (!this.pending) {
      this.starting ??= this.start(loginHint).finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }
    return this.status();
  }

  status() {
    if (!this.pending) {
      return {
        structuredContent: { connected: false },
        content: [
          {
            type: 'text' as const,
            text: 'No SVG.new account connected. Call register_account to sign up or sign in.',
          },
        ],
      };
    }
    // Only the public code and the SVG.new page may enter the model context.
    const { verification_uri, user_code, expiresAt, nextPoll } = this.pending;
    const retry = Math.max(0, Math.ceil((nextPoll - Date.now()) / 1000));
    return {
      structuredContent: {
        connected: false,
        status: 'authorization_pending',
        verification_uri,
        user_code,
        expires_at: new Date(expiresAt).toISOString(),
        retry_after_seconds: retry,
      },
      content: [
        {
          type: 'text' as const,
          text: `Ask the user to open ${verification_uri}, sign up or sign in, enter ${user_code} on SVG.new and approve access before ${new Date(expiresAt).toISOString()}. Keep passwords and keys out of chat. After approval call get_account in this session (wait at least ${retry} seconds), then resume the requested task.`,
        },
      ],
    };
  }
}
