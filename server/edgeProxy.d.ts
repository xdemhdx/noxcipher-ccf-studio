export const MAX_BYTES: number;
export const TIMEOUT_MS: number;
export function json(status: number, body: unknown): Response;
export function isBlockedHost(host: string): boolean;
export function handleProxy(request: Request, env: { CCF_PROXY_TOKEN?: string }): Promise<Response>;
export function parseTokens(value: string | undefined): string[];
