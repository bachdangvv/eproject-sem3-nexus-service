export interface PaymentPayload {
  amount?: number | null;
  note?: string | null;
  invoiceId?: number | null;
  method?: string | null;
  reference?: string | null;
  operationId?: string;
}

const pending = new Map<string, string>();

/** Generates a 16–64 char alphanumeric/hyphen operation ID safe in non-HTTPS contexts. */
export function generateOperationId(prefix?: string): string {
  let raw: string;
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    raw = globalThis.crypto.randomUUID();
  } else if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    raw = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } else {
    const rand = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    raw = `${Date.now().toString(16)}-${rand()}-${rand()}-${rand()}`;
  }
  const combined = prefix ? `${prefix}-${raw}` : raw;
  return combined.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64);
}

/** Deterministic pure-JS 128-bit digest fallback for non-HTTPS contexts lacking crypto.subtle. */
function fallbackHashHex(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (c ^ (i << 3)), 0x27d4eb2d) >>> 0;
  }
  return [h1, h2, h3, h4].map(n => n.toString(16).padStart(8, '0')).join('');
}

async function computeDigestHex(text: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle && typeof globalThis.crypto.subtle.digest === 'function') {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }
  return fallbackHashHex(text);
}

/** Keep the same receipt identity after an uncertain response, including a tab reload. */
export async function withPaymentOperation<T>(
  scope: string,
  input: PaymentPayload | undefined,
  post: (body: PaymentPayload & { operationId: string }) => Promise<T>,
): Promise<T> {
  const normalizedMethod = input?.method?.trim() || undefined;
  const normalizedReference = input?.reference?.trim() || undefined;
  const body: PaymentPayload = {
    invoiceId: input?.invoiceId ?? null,
    amount: input?.amount ?? null,
    note: input?.note?.trim() || null,
    ...(normalizedMethod ? { method: normalizedMethod } : {}),
    ...(normalizedReference ? { reference: normalizedReference } : {}),
  };
  const digestHex = await computeDigestHex(JSON.stringify([scope, body]));
  const key = `nexus.payment.${digestHex}`;
  let storage: Storage | undefined;
  try { storage = globalThis.sessionStorage; } catch { /* Memory fallback if browser storage is unavailable. */ }
  let stored: string | null = null;
  try { stored = storage?.getItem(key) ?? null; } catch { /* Memory fallback. */ }
  const operationId = input?.operationId ?? pending.get(key) ?? stored ?? generateOperationId();
  pending.set(key, operationId);
  try { storage?.setItem(key, operationId); } catch { /* Memory fallback. */ }
  const clear = () => {
    pending.delete(key);
    try { storage?.removeItem(key); } catch { /* Memory fallback. */ }
  };
  try {
    const result = await post({ ...body, operationId });
    clear();
    return result;
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
    // These responses conclusively reject the write. Network, timeout and server failures are uncertain.
    if ([400, 401, 403, 404, 409, 429].includes(status)) clear();
    throw error;
  }
}
