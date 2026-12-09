import * as ImageManipulator from 'expo-image-manipulator';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export interface PreparedAttachment {
  uri: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'application/pdf';
  sizeBytes?: number;
}

/**
 * Converts iOS HEIC/HEIF or high-res camera images on-device into compressed JPEG (<= 1600px)
 * so server magic-byte verification and bandwidth stay predictable across mobile networks.
 */
export async function prepareImageForUpload(params: {
  uri: string;
  fileName?: string;
  width?: number;
}): Promise<PreparedAttachment> {
  const actions: ImageManipulator.Action[] = [];
  if (params.width && params.width > 1600) {
    actions.push({ resize: { width: 1600 } });
  }

  const manipulated = await ImageManipulator.manipulateAsync(params.uri, actions, {
    compress: 0.78,
    format: ImageManipulator.SaveFormat.JPEG,
  });

  const baseName = (params.fileName || `document-${Date.now()}`)
    .replace(/\.(heic|heif|png|webp|jpeg|jpg)$/i, '')
    .replace(/[^A-Za-z0-9._-]/g, '_');

  return {
    uri: manipulated.uri,
    fileName: `${baseName}.jpg`,
    mimeType: 'image/jpeg',
  };
}
