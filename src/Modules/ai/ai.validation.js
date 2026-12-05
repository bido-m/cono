import Joi from "joi";
import { uuidParamSchema } from "../../utils/validationHelpers.js";

const CHANNELS = ["web", "whatsapp", "messenger", "instagram"];

export const chatSchema = {
  body: Joi.object({
    message: Joi.string().trim().max(2000).allow("", null).optional(),
    session_id: Joi.string().trim().max(120).allow("", null).optional(),
    external_user_id: Joi.string().trim().max(120).allow("", null).optional(),
    external_message_id: Joi.string()
      .trim()
      .max(255)
      .allow("", null)
      .optional(),
    customer_name: Joi.string().trim().max(150).allow("", null).optional(),
    business_slug: Joi.string().trim().max(50).default("default"),
    previous_interaction_id: Joi.string()
      .trim()
      .max(255)
      .allow("", null)
      .optional(),
    channel: Joi.string()
      .valid(...CHANNELS)
      .default("web"),
    business_config: Joi.alternatives()
      .try(Joi.object(), Joi.string().trim())
      .optional(),
  }),
};

export const upsertConfigSchema = {
  body: Joi.object({
    slug: Joi.string().trim().min(2).max(50).optional(),
    business_name: Joi.string().trim().min(2).max(150).optional(),
    business_type: Joi.string().trim().min(2).max(50).optional(),
    timezone: Joi.string().trim().max(60).optional(),
    is_ai_enabled: Joi.boolean().optional(),
    enabled_channels: Joi.object({
      web: Joi.boolean(),
      whatsapp: Joi.boolean(),
      messenger: Joi.boolean(),
      instagram: Joi.boolean(),
    }).optional(),
    model_name: Joi.string().trim().max(100).allow("", null).optional(),
    tone: Joi.string().trim().allow("", null).optional(),
    refusal_reply: Joi.string().trim().allow("", null).optional(),
    offline_reply: Joi.string().trim().allow("", null).optional(),
    custom_context: Joi.string().trim().allow("", null).optional(),
    rules: Joi.array().items(Joi.string().trim().min(1)).optional(),
    menu_media: Joi.array()
      .items(
        Joi.object({
          type: Joi.string().valid("document", "image").required(),
          url: Joi.string().trim().uri().required(),
          title: Joi.string().trim().max(150).optional(),
        }),
      )
      .optional(),
    is_active: Joi.boolean().optional(),
  })
    .min(1)
    .messages({
      "object.min": "يجب إرسال حقل واحد على الأقل لتحديث إعدادات الذكاء الاصطناعي",
    }),
};

export const toggleGlobalSchema = {
  body: Joi.object({
    slug: Joi.string().trim().max(50).default("default"),
    is_ai_enabled: Joi.boolean().optional(),
    channel: Joi.string()
      .valid(...CHANNELS)
      .optional(),
    enabled: Joi.boolean().optional(),
  })
    .and("channel", "enabled")
    .or("is_ai_enabled", "channel")
    .messages({
      "object.missing": "يجب تحديد is_ai_enabled أو (channel و enabled)",
      "object.and": "يجب إرسال enabled مع channel معاً",
    }),
};

export const conversationListQuerySchema = {
  query: Joi.object({
    channel: Joi.string()
      .valid(...CHANNELS)
      .optional(),
    status: Joi.string().valid("open", "escalated", "closed").optional(),
    mode: Joi.string().valid("customer", "admin").optional(),
    is_ai_active: Joi.boolean().optional(),
    updated_after: Joi.date().iso().optional(),
    page: Joi.number().integer().min(1).optional(),
    limit: Joi.number().integer().min(1).max(100).optional(),
  }),
};

export const conversationIdSchema = uuidParamSchema("id", "معرّف المحادثة");

export const toggleConversationSchema = {
  params: conversationIdSchema.params,
  body: Joi.object({
    is_ai_active: Joi.boolean().optional(),
    status: Joi.string().valid("open", "escalated", "closed").optional(),
  })
    .min(1)
    .messages({
      "object.min": "يجب إرسال is_ai_active أو status",
    }),
};

export const moderatorReplySchema = {
  params: conversationIdSchema.params,
  body: Joi.object({
    content: Joi.string().trim().min(1).max(2000).required().messages({
      "any.required": "محتوى الرد مطلوب",
      "string.empty": "محتوى الرد لا يمكن أن يكون فارغاً",
    }),
    pause_ai: Joi.boolean().default(true),
  }),
};
