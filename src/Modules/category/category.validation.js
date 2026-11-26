import Joi from "joi";
import { uuidField, uuidParamSchema } from "../../utils/validationHelpers.js";

const createCategorySchema = {
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100).required().messages({
      "any.required": "اسم القسم مطلوب",
      "string.base": "اسم القسم يجب أن يكون نصاً",
      "string.empty": "اسم القسم لا يمكن أن يكون فارغاً",
      "string.min": "اسم القسم يجب ألا يقل عن حرفين",
      "string.max": "اسم القسم يجب ألا يتجاوز 100 حرف",
    }),
    branch_id: uuidField("معرّف الفرع", { required: true }),
  }),
};

const updateCategorySchema = {
  params: Joi.object({
    id: uuidField("معرّف القسم", {
      required: true,
      requiredMessage: "اختر القسم الذي تريد تعديله",
    }),
  }),
  body: Joi.object({
    name: Joi.string().trim().min(2).max(100).optional().messages({
      "string.base": "اسم القسم يجب أن يكون نصاً",
      "string.empty": "اسم القسم لا يمكن أن يكون فارغاً",
      "string.min": "اسم القسم يجب ألا يقل عن حرفين",
      "string.max": "اسم القسم يجب ألا يتجاوز 100 حرف",
    }),
    branch_id: uuidField("معرّف الفرع"),
  })
    .min(1)
    .messages({
      "object.min": "يجب إرسال حقل واحد على الأقل للتعديل",
    }),
};

const getOrDeleteCategorySchema = uuidParamSchema("id", "معرّف القسم");

const fullMenuSchema = {
  query: Joi.object({
    branchId: Joi.string().trim().uuid().allow("", null).optional().messages({
      "string.guid": "معرّف الفرع يجب أن يكون UUID صالحاً",
    }),
  }),
};

export default {
  createCategorySchema,
  updateCategorySchema,
  getOrDeleteCategorySchema,
  fullMenuSchema,
};
