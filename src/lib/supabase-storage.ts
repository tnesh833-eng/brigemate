import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let _client: SupabaseClient | null = null;

export const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'ideabridge-uploads';
const STORAGE_PREFIX = 'sb://';

function getSupabaseServiceKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && getSupabaseServiceKey());
}

export function getSupabaseStorageConfigStatus(): { configured: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!process.env.SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!getSupabaseServiceKey()) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (!process.env.SUPABASE_STORAGE_BUCKET) missing.push('SUPABASE_STORAGE_BUCKET');
  return { configured: missing.length === 0 || (Boolean(process.env.SUPABASE_URL) && Boolean(getSupabaseServiceKey())), missing };
}

export function getSupabaseAdmin(): SupabaseClient {
  if (_client) return _client;
  const url = process.env.SUPABASE_URL;
  const key = getSupabaseServiceKey();
  if (!url || !key) {
    throw new Error('Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }
  _client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _client;
}

export function makeStoredObjectRef(objectPath: string, bucket = STORAGE_BUCKET): string {
  return `${STORAGE_PREFIX}${bucket}/${objectPath.replace(/^\/+/, '')}`;
}

export function parseStoredObjectRef(value: string): { bucket: string; path: string } | null {
  if (!value.startsWith(STORAGE_PREFIX)) return null;
  const rest = value.slice(STORAGE_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const bucket = rest.slice(0, slash);
  const path = rest.slice(slash + 1);
  if (!bucket || !path) return null;
  return { bucket, path };
}

export function isStoredObjectRef(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(STORAGE_PREFIX);
}

export async function uploadBufferToStorage(params: {
  buffer: Buffer;
  mimeType: string;
  originalName: string;
  folder: string;
}): Promise<{ ref: string; path: string; bucket: string }> {
  const supabase = getSupabaseAdmin();
  const bucket = STORAGE_BUCKET;
  const safeName = params.originalName.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 100) || 'upload';
  const objectPath = `${params.folder.replace(/^\/+|\/+$/g, '')}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safeName}`;

  const { error } = await supabase.storage.from(bucket).upload(objectPath, params.buffer, {
    contentType: params.mimeType || 'application/octet-stream',
    upsert: false,
  });
  if (error) throw error;

  return { ref: makeStoredObjectRef(objectPath, bucket), path: objectPath, bucket };
}

export async function getSignedStorageUrl(refOrPath: string, expiresInSeconds = 3600): Promise<string | null> {
  const parsed = parseStoredObjectRef(refOrPath);
  if (!parsed) return null;
  if (!isSupabaseStorageConfigured()) return null;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(parsed.bucket).createSignedUrl(parsed.path, expiresInSeconds);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function downloadStorageObject(refOrPath: string): Promise<{ data: Blob; contentType: string | null } | null> {
  const parsed = parseStoredObjectRef(refOrPath);
  if (!parsed) return null;
  if (!isSupabaseStorageConfigured()) return null;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage.from(parsed.bucket).download(parsed.path);
  if (error || !data) return null;
  return { data, contentType: (data as any).type || null };
}

export async function removeStorageObject(refOrPath: string): Promise<void> {
  const parsed = parseStoredObjectRef(refOrPath);
  if (!parsed || !isSupabaseStorageConfigured()) return;
  const supabase = getSupabaseAdmin();
  await supabase.storage.from(parsed.bucket).remove([parsed.path]);
}

export function resolvePublicStorageUrl(refOrPath: string): string | null {
  const parsed = parseStoredObjectRef(refOrPath);
  if (!parsed) return null;
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  if (!base) return null;
  // Public URL format (works when bucket/object is public). We still use signed/proxy for private.
  return `${base}/storage/v1/object/public/${parsed.bucket}/${parsed.path.split('/').map(encodeURIComponent).join('/')}`;
}
