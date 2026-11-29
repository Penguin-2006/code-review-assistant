import { createHmac, timingSafeEqual } from "node:crypto";

export const verifySignature = (secret: string, rawBody: Buffer, header: string | undefined): boolean => {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
};

export const signPayload = (secret: string, rawBody: string | Buffer): string =>
  `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
