import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { EnvConfig } from '@chronosai/shared-types';

export interface StoredFileMeta {
  attachmentId: string;
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StorageProvider {
  putObject(params: {
    institutionId: string;
    originalName: string;
    buffer: Buffer;
  }): Promise<StoredFileMeta>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  deleteObject(storageKey: string): Promise<void>;
}

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export function detectAllowedMimeFromMagicBytes(
  buffer: Buffer
): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (!buffer || buffer.length < 12) return null;

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

function sanitizeDisplayFileName(originalName: string, mimeType: string): string {
  const base = path
    .basename(originalName || 'document')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 120);
  if (base.length > 0 && base.includes('.')) {
    return base;
  }
  const extMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
  };
  return `${base || 'attachment'}${extMap[mimeType] || ''}`;
}

export class LocalVolumeStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(storageKey: string): string {
    const normalized = path.normalize(storageKey).replace(/^(\.\.[/\\])+/, '');
    const resolved = path.resolve(this.baseDir, normalized);
    if (!resolved.startsWith(this.baseDir + path.sep) && resolved !== this.baseDir) {
      throw new Error('Forbidden storage path traversal detected');
    }
    return resolved;
  }

  async putObject(params: {
    institutionId: string;
    originalName: string;
    buffer: Buffer;
  }): Promise<StoredFileMeta> {
    if (!params.buffer || params.buffer.length === 0) {
      throw Object.assign(new Error('Attachment file is empty.'), { status: 400 });
    }
    if (params.buffer.length > MAX_ATTACHMENT_BYTES) {
      throw Object.assign(new Error('Attachment exceeds maximum allowed size of 5MB.'), { status: 413 });
    }

    const detectedMime = detectAllowedMimeFromMagicBytes(params.buffer);
    if (!detectedMime) {
      throw Object.assign(
        new Error('Unsupported attachment content. Only valid PDF, JPG, PNG, or WEBP files are accepted.'),
        { status: 415 }
      );
    }

    const attachmentId = crypto.randomUUID();
    const safeTenant = params.institutionId.replace(/[^a-zA-Z0-9_-]/g, '');
    const ext =
      detectedMime === 'application/pdf'
        ? 'pdf'
        : detectedMime === 'image/png'
          ? 'png'
          : detectedMime === 'image/webp'
            ? 'webp'
            : 'jpg';
    const storageKey = path.join(safeTenant, `${attachmentId}.${ext}`);
    const targetPath = this.resolveSafePath(storageKey);

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, params.buffer);

    return {
      attachmentId,
      storageKey,
      fileName: sanitizeDisplayFileName(params.originalName, detectedMime),
      mimeType: detectedMime,
      sizeBytes: params.buffer.length,
    };
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    return fs.readFile(targetPath);
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fs.unlink(targetPath).catch(() => undefined);
  }
}

export function createLeaveStorageProvider(config?: Partial<EnvConfig>): StorageProvider {
  const provider = config?.LEAVE_STORAGE_PROVIDER || process.env.LEAVE_STORAGE_PROVIDER || 'local';
  if (provider === 's3') {
    throw new Error(
      'S3/R2 storage adapter selected (LEAVE_STORAGE_PROVIDER=s3) — wire S3 client credentials for production go-live.'
    );
  }
  const dir =
    config?.LEAVE_STORAGE_DIR ||
    process.env.LEAVE_STORAGE_DIR ||
    path.resolve(process.cwd(), 'uploads', 'leave-attachments');
  return new LocalVolumeStorageProvider(dir);
}
