import multer from "multer";
import { AppError } from "../utils/AppError.js";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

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
