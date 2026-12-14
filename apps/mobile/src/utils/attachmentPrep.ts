import * as ImageManipulator from 'expo-image-manipulator';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export interface PreparedAttachment {
  uri: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'application/pdf';
  sizeBytes?: number;
}

export function assertAttachmentWithinLimit(
  sizeBytes?: number,
  label = 'Attachment'
): void {
  if (typeof sizeBytes === 'number' && sizeBytes > MAX_ATTACHMENT_BYTES) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(2);
    throw new Error(`${label} is ${mb} MB, which exceeds the 5 MB upload limit.`);
  }
}

export async function measureLocalUriSize(uri: string): Promise<number | undefined> {
  try {
    const resp = await fetch(uri);
    const blob = await resp.blob();
    return typeof blob?.size === 'number' ? blob.size : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Converts iOS HEIC/HEIF or high-res camera images on-device into compressed JPEG (<= 1600px)
 * and verifies the resulting file respects MAX_ATTACHMENT_BYTES (5 MB) before upload.
 */
export async function prepareImageForUpload(params: {
  uri: string;
  fileName?: string;
  width?: number;
  fileSize?: number;
}): Promise<PreparedAttachment> {
  const actions: ImageManipulator.Action[] = [];
  if (params.width && params.width > 1600) {
    actions.push({ resize: { width: 1600 } });
  }

  const manipulated = await ImageManipulator.manipulateAsync(params.uri, actions, {
    compress: 0.78,
    format: ImageManipulator.SaveFormat.JPEG,
  });

  const measuredSize = (await measureLocalUriSize(manipulated.uri)) ?? params.fileSize;
  assertAttachmentWithinLimit(measuredSize, 'Compressed image');

  const baseName = (params.fileName || `document-${Date.now()}`)
    .replace(/\.(heic|heif|png|webp|jpeg|jpg)$/i, '')
    .replace(/[^A-Za-z0-9._-]/g, '_');

  return {
    uri: manipulated.uri,
    fileName: `${baseName}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: measuredSize,
  };
}
