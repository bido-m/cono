import crypto from "node:crypto";
import config from "./config.js";
import { AppError } from "./AppError.js";

const getAesKey = () => {
  const secret = config.CHANNEL_ENCRYPTION_KEY || config.JWT_SECRET;
  if (!secret) {
    throw new AppError(
      500,
      "Missing CHANNEL_ENCRYPTION_KEY or JWT_SECRET for secret encryption",
    );
  }
  return crypto.createHash("sha256").update(String(secret)).digest();
};

/**
 * Encrypts sensitive strings (e.g. Meta page/WhatsApp tokens) with AES-256-GCM.
 */
export const encryptSecret = (plainText) => {
  if (!plainText) return null;
  const key = getAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plainText), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
};

/**
 * Decrypts values encrypted by encryptSecret.
 */
export const decryptSecret = (cipherText) => {
  if (!cipherText) return null;
  const parts = String(cipherText).split(":");
  if (parts.length !== 3) {
    throw new AppError(500, "Invalid encrypted token format");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getAesKey(),
    Buffer.from(ivHex, "hex"),
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
};

/**
 * Verifies Meta X-Hub-Signature-256 header using constant-time comparison.
 */
export const verifyMetaSignature = (
  rawBody,
  signatureHeader,
  appSecret = config.META_APP_SECRET,
) => {
  if (!appSecret || !signatureHeader || !rawBody) return false;
  const provided = String(signatureHeader);
  if (!provided.startsWith("sha256=")) return false;

  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex");

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
