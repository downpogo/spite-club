export const CHECK_IN_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const CHECK_IN_ATTACHMENT_MAX_BASE64_LENGTH =
  Math.ceil(CHECK_IN_ATTACHMENT_MAX_BYTES / 3) * 4;
export const CHECK_IN_IMAGE_TYPE_MESSAGE = "Choose a JPEG, PNG, or WebP image.";
export const CHECK_IN_IMAGE_SIZE_MESSAGE = "Choose an image that is 5 MB or smaller.";

export type CheckInImage = {
  extension: "jpg" | "png" | "webp";
  contentType: "image/jpeg" | "image/png" | "image/webp";
};

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function detectCheckInImage(bytes: Uint8Array): CheckInImage | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { extension: "jpg", contentType: "image/jpeg" };
  }

  if (
    bytes.length >= pngSignature.length &&
    pngSignature.every((value, index) => bytes[index] === value)
  ) {
    return { extension: "png", contentType: "image/png" };
  }

  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 4) === "WEBP"
  ) {
    return { extension: "webp", contentType: "image/webp" };
  }

  return null;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}
