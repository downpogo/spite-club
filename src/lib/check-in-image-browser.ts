import { createClientOnlyFn } from "@tanstack/react-start";
import {
  CHECK_IN_ATTACHMENT_MAX_BYTES,
  CHECK_IN_IMAGE_SIZE_MESSAGE,
  CHECK_IN_IMAGE_TYPE_MESSAGE,
  detectCheckInImage,
  type CheckInImage,
} from "@/lib/check-in-image";

export const checkInImageAccept = "image/jpeg,image/png,image/webp";

export type ReadCheckInAttachment = {
  bytes: Uint8Array;
  image: CheckInImage;
};

export const readCheckInAttachment = createClientOnlyFn(
  async (file: File): Promise<ReadCheckInAttachment> => {
    if (file.size > CHECK_IN_ATTACHMENT_MAX_BYTES) {
      throw new Error(CHECK_IN_IMAGE_SIZE_MESSAGE);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const image = detectCheckInImage(bytes);
    if (!image) {
      throw new Error(CHECK_IN_IMAGE_TYPE_MESSAGE);
    }

    return { bytes, image };
  },
);

export function encodeCheckInAttachment({ bytes }: ReadCheckInAttachment): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
