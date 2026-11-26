import Joi from "joi";
import { uuidField, uuidParamSchema } from "../../utils/validationHelpers.js";

// 1. IdSchema
export const IdSchema = uuidParamSchema(
  "id",
  "معرّف إضافة المنتج",
  "معرّف إضافة المنتج مطلوب في الرابط",
);

// 2. productIdSchema
export const productIdSchema = uuidParamSchema(
  "productId",
  "معرّف المنتج",
  "معرّف المنتج مطلوب في الرابط",
);

// 3. createProductAdditionSchema
export const createProductAdditionSchema = {
  body: Joi.object({
    product_id: uuidField("معرّف المنتج", {
      required: true,
      requiredMessage: "معرّف المنتج مطلوب لربط الإضافة به",
    }),

    addition_id: uuidField("معرّف الإضافة", { required: true }),

    price: Joi.number().min(0).default(0).messages({
      "number.base": "سعر الإضافة يجب أن يكون رقماً",
      "number.min": "سعر الإضافة لا يمكن أن يكون رقماً سالباً",
    }),
  }),
};

// 4. updateProductAdditionSchema
export const updateProductAdditionSchema = {
  params: Joi.object({
    id: uuidField("معرّف إضافة المنتج", {
      required: true,
      requiredMessage: "معرّف إضافة المنتج مطلوب في الرابط",
    }),
  }),

  body: Joi.object({
    product_id: uuidField("معرّف المنتج"),

    addition_id: uuidField("معرّف الإضافة"),

    price: Joi.number().min(0).messages({
      "number.base": "سعر الإضافة يجب أن يكون رقماً",
      "number.min": "سعر الإضافة لا يمكن أن يكون رقماً سالباً",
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
  createProductAdditionSchema,
  updateProductAdditionSchema,
};
