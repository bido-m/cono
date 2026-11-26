import Joi from "joi";
import { uuidField, uuidParamSchema } from "../../utils/validationHelpers.js";

// 1. IdSchema
export const IdSchema = uuidParamSchema(
  "id",
  "معرّف حجم المنتج",
  "معرّف حجم المنتج مطلوب في الرابط",
);

// 2. productIdSchema
export const productIdSchema = uuidParamSchema(
  "productId",
  "معرّف المنتج",
  "معرّف المنتج مطلوب في الرابط",
);

// 3. createProductSizeSchema
export const createProductSizeSchema = {
  body: Joi.object({
    product_id: uuidField("معرّف المنتج", {
      required: true,
      requiredMessage: "معرّف المنتج مطلوب لربط الحجم به",
    }),

    size_id: uuidField("معرّف الحجم", { required: true }),

    price: Joi.number().positive().required().messages({
      "any.required": "سعر الحجم مطلوب",
      "number.base": "سعر الحجم يجب أن يكون رقماً",
      "number.positive": "سعر الحجم يجب أن يكون رقماً موجباً أكبر من الصفر",
    }),
  }),
};

// 4. updateProductSizeSchema
export const updateProductSizeSchema = {
  params: Joi.object({
    id: uuidField("معرّف حجم المنتج", {
      required: true,
      requiredMessage: "معرّف حجم المنتج مطلوب في الرابط",
    }),
  }),

  body: Joi.object({
    product_id: uuidField("معرّف المنتج"),

    size_id: uuidField("معرّف الحجم"),

    price: Joi.number().positive().messages({
      "number.base": "سعر الحجم يجب أن يكون رقماً",
      "number.positive": "سعر الحجم يجب أن يكون رقماً موجباً أكبر من الصفر",
    }),
  })
    .min(1)
    .messages({
      "object.min": "يجب إرسال حقل واحد على الأقل للتعديل",
    }),
};

export default {
  IdSchema,
  productIdSchema,
  createProductSizeSchema,
  updateProductSizeSchema,
};
