import { randomUUID } from 'node:crypto';
import { isThumbName, thumbNameOf, thumbType, type BlobEntry, type PhotoScope, type PhotoStore, type PrivatePhotoInfo, type PublicPhotoInfo, type StoredPhoto, type StorageStatus } from './types.js';
import { loadWebp } from './webp.js';

/**
 * Used when no storage account is configured.
 *
 * Photos are held in the process, which is exactly as durable as the in-memory
 * repository beside it: the demo works end to end, a restart loses both, and
 * the health page says so rather than letting anyone believe otherwise. The
 * alternative - refusing uploads without an Azure account - would mean the one
 * screen a seller uses most could not be tried at all.
 */
export class MemoryPhotoStore implements PhotoStore {
  private readonly blobs = new Map<
    string,
    { bytes: Uint8Array; contentType: string; createdAt: string; uploadedBy: string | null; attachedTo: string | null }
  >();

  async init(): Promise<void> {}

  status(): StorageStatus {
    return {
      backend: 'memory',
      connected: true,
      account: null,
      detail:
        `In-memory photos: ${this.blobs.size} stored, lost on restart. `
        + 'Set STORAGE_ACCOUNT to use Azure Blob Storage.',
    };
  }

  urlFor(blobName: string): string | null {
    // Served back through the API, because there is no storage account to
    // point at and a null here would render as a broken image.
    return `/api/photos/${encodeURIComponent(blobName)}`;
  }

  async upload(bytes: Uint8Array, contentType: string, uploadedBy?: string, thumb?: Uint8Array): Promise<StoredPhoto> {
    const blobName = `${randomUUID()}.${extensionFor(contentType)}`;
    const createdAt = new Date().toISOString();
    this.blobs.set(blobName, { bytes, contentType, createdAt, uploadedBy: uploadedBy ?? null, attachedTo: null });
    if (!thumb) return { blobName, url: this.urlFor(blobName)! };
    const small = thumbNameOf(blobName);
    this.blobs.set(small, { bytes: thumb, contentType: thumbType(thumb), createdAt, uploadedBy: uploadedBy ?? null, attachedTo: null });
    return { blobName, url: this.urlFor(blobName)!, thumbUrl: this.urlFor(small)! };
  }

  async read(blobName: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const found = this.blobs.get(blobName) ?? null;
    if (found?.contentType === 'image/webp') await loadWebp();
    return found;
  }

  async publicInfo(blobName: string): Promise<PublicPhotoInfo | null> {
    const found = this.blobs.get(blobName);
    return found
      ? { uploadedBy: found.uploadedBy, attachedTo: found.attachedTo, uploadedAt: found.createdAt, hasThumb: this.blobs.has(thumbNameOf(blobName)) }
      : null;
  }

  async claimPublic(blobName: string, owner: string): Promise<boolean> {
    const found = this.blobs.get(blobName);
    if (!found) return false;
    found.attachedTo ??= owner;
    return found.attachedTo === owner;
  }

  private readonly privateBlobs = new Map<
    string,
    { bytes: Uint8Array; contentType: string; uploadedBy: string; threadKey: string | null; createdAt: string }
  >();

  async uploadPrivate(bytes: Uint8Array, contentType: string, uploadedBy: string): Promise<{ blobName: string }> {
    const blobName = `${randomUUID()}.${extensionFor(contentType)}`;
    this.privateBlobs.set(blobName, { bytes, contentType, uploadedBy, threadKey: null, createdAt: new Date().toISOString() });
    return { blobName };
  }

  async privateInfo(blobName: string): Promise<PrivatePhotoInfo | null> {
    const found = this.privateBlobs.get(blobName);
    return found ? { uploadedBy: found.uploadedBy, threadKey: found.threadKey } : null;
  }

  async attachPrivate(blobName: string, threadKey: string): Promise<void> {
    const found = this.privateBlobs.get(blobName);
    if (found) found.threadKey = threadKey;
  }

  async readPrivate(blobName: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    return this.privateBlobs.get(blobName) ?? null;
  }

  async list(): Promise<BlobEntry[]> {
    const entries: BlobEntry[] = [];
    for (const [name, blob] of this.blobs) {
      if (isThumbName(name)) continue;
      entries.push({ scope: 'public', name, size: blob.bytes.byteLength, uploadedAt: blob.createdAt });
    }
    for (const [name, blob] of this.privateBlobs) {
      entries.push({ scope: 'private', name, size: blob.bytes.byteLength, uploadedAt: blob.createdAt });
    }
    return entries;
  }

  async remove(scope: PhotoScope, blobName: string): Promise<boolean> {
    if (scope === 'public' && !isThumbName(blobName)) this.blobs.delete(thumbNameOf(blobName));
    return (scope === 'public' ? this.blobs : this.privateBlobs).delete(blobName);
  }
}

export function extensionFor(contentType: string): string {
  if (contentType === 'image/png') return 'png';
  if (contentType === 'image/webp') return 'webp';
  if (contentType === 'image/gif') return 'gif';
  return 'jpg';
}
