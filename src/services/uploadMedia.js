import multer from "multer";
import { AppError } from "../utils/AppError.js";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_AI_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/wav",
  "audio/webm",
  "audio/aac",
  "audio/flac",
  "audio/opus",
]);

const MAX_AI_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB

export const uploadMedia = () => {
  const storage = multer.diskStorage({});

  const fileFilter = (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return cb(null, true);
    }
    return cb(
      new AppError(400, "صيغة الصورة غير مدعومة، المسموح فقط: JPEG, PNG, WEBP"),
      false,
    );
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_FILE_SIZE_BYTES },
  });
};

/**
 * In-memory multer middleware for AI chat voice notes and images (Vercel-safe).
 */
export const uploadAiMedia = () => {
  const storage = multer.memoryStorage();

  const fileFilter = (_req, file, cb) => {
    if (ALLOWED_AI_MEDIA_TYPES.has(file.mimetype)) {
      return cb(null, true);
    }
    return cb(
      new AppError(
        400,
        "صيغة الملف غير مدعومة. الصيغ المتاحة للصور: JPEG/PNG/WEBP وللصوت: OGG/MP3/M4A/WAV/WEBM/AAC",
      ),
      false,
    );
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_AI_MEDIA_BYTES },
  });
};
