export interface ChecksumManifest {
  generated_at: string;
  schema_version: number;
  files: Record<string, string>;
}

export async function sha256Hex(input: ArrayBuffer | string): Promise<string> {
  const data = typeof input === 'string'
    ? new TextEncoder().encode(input)
    : new Uint8Array(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashBytes = new Uint8Array(hashBuffer);
  return Array.from(hashBytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyChecksum(
  input: ArrayBuffer | string,
  expectedHex: string,
): Promise<boolean> {
  const normalizedExpected = expectedHex.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) return false;
  const actual = await sha256Hex(input);
  return actual === normalizedExpected;
}

export async function fetchChecksumManifest(
  url = '/data/checksums.json',
): Promise<ChecksumManifest> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Gagal memuat manifest checksum (${res.status})`);
  }
  const data = (await res.json()) as Partial<ChecksumManifest>;
  if (
    typeof data.generated_at !== 'string' ||
    typeof data.schema_version !== 'number' ||
    typeof data.files !== 'object' ||
    data.files === null
  ) {
    throw new Error('Struktur checksums.json tidak valid');
  }
  return {
    generated_at: data.generated_at,
    schema_version: data.schema_version,
    files: data.files,
  };
}
