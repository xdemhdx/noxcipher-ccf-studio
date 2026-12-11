// Local JWT inspection. Nothing leaves the browser; signatures are not verified.

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  signaturePresent: boolean;
  claims: { name: string; value: string; note?: string }[];
}

function b64url(s: string): string {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const TIME_CLAIMS = ['exp', 'nbf', 'iat', 'auth_time'];

export function decodeJwt(token: string, now = Date.now()): DecodedJwt {
  const t = token.trim().replace(/^Bearer\s+/i, '');
  const parts = t.split('.');
  if (parts.length < 2) throw new Error('A JWT has three dot-separated parts.');
  let header: Record<string, unknown>, payload: Record<string, unknown>;
  try {
    header = JSON.parse(b64url(parts[0]));
    payload = JSON.parse(b64url(parts[1]));
  } catch {
    throw new Error('Header or payload is not base64url-encoded JSON.');
  }
  const claims = Object.entries(payload).map(([name, v]) => {
    const value = typeof v === 'string' ? v : JSON.stringify(v);
    let note: string | undefined;
    if (TIME_CLAIMS.includes(name) && typeof v === 'number') {
      const d = new Date(v * 1000);
      note = d.toISOString();
      if (name === 'exp') note += v * 1000 < now ? ' (expired)' : ` (expires in ${Math.round((v * 1000 - now) / 60000)} min)`;
    }
    return { name, value, note };
  });
  return { header, payload, signaturePresent: !!parts[2], claims };
}
