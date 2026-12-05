import Joi from "joi";
import { uuidField, uuidParamSchema } from "../../utils/validationHelpers.js";

const META_CHANNELS = ["whatsapp", "messenger", "instagram"];

export const upsertChannelSchema = {
  body: Joi.object({
    ai_config_id: uuidField("معرّف إعداد الذكاء الاصطناعي", { nullable: true }),
    channel: Joi.string()
      .valid(...META_CHANNELS)
      .required(),
    external_account_id: Joi.string().trim().min(2).max(120).required(),
    display_name: Joi.string().trim().max(150).allow("", null).optional(),
    access_token: Joi.string().trim().min(10).optional(),
    verify_token: Joi.string().trim().min(4).max(255).optional(),
    is_active: Joi.boolean().default(true),
  }),
};

export const toggleChannelSchema = {
  params: uuidParamSchema("id", "معرّف اتصال القناة").params,
  body: Joi.object({
    is_active: Joi.boolean().required(),
  }),
};
