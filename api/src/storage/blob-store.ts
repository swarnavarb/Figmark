import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { DefaultAzureCredential } from '@azure/identity';
import { CHAT_PHOTO_CONTAINER_NAME, PHOTO_CONTAINER_NAME } from '../../../shared/containers.js';
import type { StorageConfig } from '../config.js';
import { randomUUID } from 'node:crypto';
import { extensionFor } from './memory-store.js';
import { loadWebp } from './webp.js';
import { isThumbName, thumbNameOf, thumbType, type BlobEntry, type PhotoScope, type PhotoStore, type PrivatePhotoInfo, type PublicPhotoInfo, type StoredPhoto, type StorageStatus } from './types.js';

/** Azure Blob Storage implementation for listing and condition photos. */
export class BlobPhotoStore implements PhotoStore {
  private readonly client: BlobServiceClient;
  private state: StorageStatus;

  constructor(private readonly storageConfig: StorageConfig) {
    this.client = buildClient(storageConfig);
    this.state = {
      backend: 'azure_blob',
      connected: false,
      account: storageConfig.account,
      detail: 'Not yet initialised.',
    };
  }

  async init(): Promise<void> {
    try {
      const container = this.client.getContainerClient(PHOTO_CONTAINER_NAME);
      const exists = await container.exists();
      const chatExists = await this.client.getContainerClient(CHAT_PHOTO_CONTAINER_NAME).exists();
      this.state = {
        backend: 'azure_blob',
        connected: true,
        account: this.storageConfig.account,
        detail: !exists
          ? `Connected, but container "${PHOTO_CONTAINER_NAME}" does not exist yet. Run "npm run azure:provision".`
          : !chatExists
            ? `Connected, but container "${CHAT_PHOTO_CONTAINER_NAME}" (private chat photos) does not exist yet. Run "npm run azure:provision".`
            : `Connected. Containers "${PHOTO_CONTAINER_NAME}" and "${CHAT_PHOTO_CONTAINER_NAME}" are present.`,
      };
    } catch (error) {
      // As with Cosmos: report the failure through the status page rather than
      // failing the whole API.
      this.state = {
        backend: 'azure_blob',
        connected: false,
        account: this.storageConfig.account,
        detail: `Could not reach Blob Storage: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  }

  status(): StorageStatus {
    return this.state;
  }

  urlFor(blobName: string): string | null {
    return `${this.client.url.replace(/\/$/, '')}/${PHOTO_CONTAINER_NAME}/${encodeURIComponent(blobName)}`;
  }

  async upload(bytes: Uint8Array, contentType: string, uploadedBy?: string, thumb?: Uint8Array): Promise<StoredPhoto> {
    const blobName = `${randomUUID()}.${extensionFor(contentType)}`;
    const container = this.client.getContainerClient(PHOTO_CONTAINER_NAME);
    const metadata = { ...(uploadedBy ? { uploadedby: uploadedBy } : {}), ...(thumb ? { thumb: '1' } : {}) };
    // Every name is a fresh UUID and a photo is never rewritten in place, so
    // browsers and any CDN in front may keep it for good.
    const cacheControl = 'public, max-age=31536000, immutable';
    // The small copy first: a photo that says it has one always does.
    if (thumb) {
      await container.getBlockBlobClient(thumbNameOf(blobName)).uploadData(thumb, {
        blobHTTPHeaders: { blobContentType: thumbType(thumb), blobCacheControl: cacheControl },
      });
    }
    await container.getBlockBlobClient(blobName).uploadData(bytes, {
      blobHTTPHeaders: { blobContentType: contentType, blobCacheControl: cacheControl },
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    });
    // The container is public-read, so the storage URL is the fast path and
    // this app never has to proxy the bytes.
    return { blobName, url: this.urlFor(blobName)!, ...(thumb ? { thumbUrl: this.urlFor(thumbNameOf(blobName))! } : {}) };
  }

  async read(blobName: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    try {
      const blob = this.client.getContainerClient(PHOTO_CONTAINER_NAME).getBlockBlobClient(blobName);
      const buffer = await blob.downloadToBuffer();
      const properties = await blob.getProperties();
      if (properties.contentType === 'image/webp') await loadWebp();
      return {
        bytes: new Uint8Array(buffer),
        contentType: properties.contentType ?? 'image/jpeg',
      };
    } catch {
      return null;
    }
  }

  private publicBlob(blobName: string) {
    return this.client.getContainerClient(PHOTO_CONTAINER_NAME).getBlockBlobClient(blobName);
  }

  async publicInfo(blobName: string): Promise<PublicPhotoInfo | null> {
    try {
      const properties = await this.publicBlob(blobName).getProperties();
      return {
        uploadedBy: properties.metadata?.uploadedby ?? null,
        attachedTo: properties.metadata?.attachedto ?? null,
        uploadedAt: (properties.lastModified ?? new Date()).toISOString(),
        hasThumb: properties.metadata?.thumb === '1',
      };
    } catch {
      return null;
    }
  }

  async claimPublic(blobName: string, owner: string): Promise<boolean> {
    try {
      const blob = this.publicBlob(blobName);
      const { metadata } = await blob.getProperties();
      if (metadata?.attachedto) return metadata.attachedto === owner;
      await blob.setMetadata({ ...(metadata ?? {}), attachedto: owner });
      return true;
    } catch {
      return false;
    }
  }

  private chatBlob(blobName: string) {
    return this.client.getContainerClient(CHAT_PHOTO_CONTAINER_NAME).getBlockBlobClient(blobName);
  }

  async uploadPrivate(bytes: Uint8Array, contentType: string, uploadedBy: string): Promise<{ blobName: string }> {
    const blobName = `${randomUUID()}.${extensionFor(contentType)}`;
    // The container has no anonymous access, so this blob has no public URL.
    await this.chatBlob(blobName).uploadData(bytes, {
      blobHTTPHeaders: { blobContentType: contentType, blobCacheControl: 'private, max-age=31536000, immutable' },
      metadata: { uploadedby: uploadedBy },
    });
    return { blobName };
  }

  async privateInfo(blobName: string): Promise<PrivatePhotoInfo | null> {
    try {
      const { metadata } = await this.chatBlob(blobName).getProperties();
      if (!metadata?.uploadedby) return null;
      return { uploadedBy: metadata.uploadedby, threadKey: metadata.threadkey ?? null };
    } catch {
      return null;
    }
  }

  async attachPrivate(blobName: string, threadKey: string): Promise<void> {
    const blob = this.chatBlob(blobName);
    const { metadata } = await blob.getProperties();
    await blob.setMetadata({ ...(metadata ?? {}), threadkey: threadKey });
  }

  async readPrivate(blobName: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    try {
      const blob = this.chatBlob(blobName);
      const buffer = await blob.downloadToBuffer();
      const properties = await blob.getProperties();
      return { bytes: new Uint8Array(buffer), contentType: properties.contentType ?? 'image/jpeg' };
    } catch {
      return null;
    }
  }

  async list(): Promise<BlobEntry[]> {
    const entries: BlobEntry[] = [];
    for (const [scope, containerName] of [
      ['public', PHOTO_CONTAINER_NAME],
      ['private', CHAT_PHOTO_CONTAINER_NAME],
    ] as const) {
      const container = this.client.getContainerClient(containerName);
      try {
        for await (const blob of container.listBlobsFlat()) {
          // A small copy lives and dies with its photo; never listed on its own.
          if (scope === 'public' && isThumbName(blob.name)) continue;
          entries.push({
            scope,
            name: blob.name,
            size: blob.properties.contentLength ?? 0,
            uploadedAt: (blob.properties.lastModified ?? new Date()).toISOString(),
          });
        }
      } catch {
        // A container that is not there yet has nothing to list.
      }
    }
    return entries;
  }

  async remove(scope: PhotoScope, blobName: string): Promise<boolean> {
    const containerName = scope === 'public' ? PHOTO_CONTAINER_NAME : CHAT_PHOTO_CONTAINER_NAME;
    if (scope === 'public' && !isThumbName(blobName)) {
      await this.client.getContainerClient(containerName).getBlockBlobClient(thumbNameOf(blobName)).deleteIfExists().catch(() => undefined);
    }
    const gone = await this.client.getContainerClient(containerName).getBlockBlobClient(blobName).deleteIfExists();
    return gone.succeeded;
  }
}

function buildClient(storageConfig: StorageConfig): BlobServiceClient {
  if (storageConfig.connectionString) {
    return BlobServiceClient.fromConnectionString(storageConfig.connectionString);
  }

  const url = `https://${storageConfig.account}.blob.core.windows.net`;
  if (storageConfig.key) {
    return new BlobServiceClient(
      url,
      new StorageSharedKeyCredential(storageConfig.account, storageConfig.key),
    );
  }
  return new BlobServiceClient(url, new DefaultAzureCredential());
}
