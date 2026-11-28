import {
  badRequest,
  Unauthorized,
  Forbidden,
  notFound,
  conflict,
  serverErr,
} from "../services/error.response.js";

export const globalError = (err, _req, res, _next) => {
  if (err?.name === "MulterError") {
    const msg =
      err.code === "LIMIT_FILE_SIZE"
        ? "حجم الصورة يتجاوز الحد الأقصى المسموح (5 ميجابايت)"
        : err.message;
    return badRequest({ res, err: msg });
  }

  if (err?.name === "SequelizeUniqueConstraintError") {
    return conflict({
      res,
      message: err.errors?.[0]?.message || "البيانات المدخلة مكررة مسبقاً",
    });
  }

  if (err?.name === "SequelizeForeignKeyConstraintError") {
    return badRequest({
      res,
      err: "المرجع المحدد غير موجود أو مرتبط ببيانات أخرى",
    });
  }

  if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
    return Unauthorized({ res, message: "رمز الدخول غير صالح أو منتهي الصلاحية" });
  }

  switch (err.statusCode) {
    case 400:
      return badRequest({ res, err: err.message });

    case 401:
      return Unauthorized({ res, message: err.message });

    case 403:
      return Forbidden({ res, err: err.message });

    case 404:
      return notFound({ res, message: err.message });

    case 409:
      return conflict({ res, message: err.message });

    default:
      console.error("Unhandled Server Error:", err);
      return serverErr({ res });
  }
};
