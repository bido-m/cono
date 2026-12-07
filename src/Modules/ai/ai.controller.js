import {
  getAiConfigService,
  getConversationMessagesService,
  handleAiTurn,
  listConversationsService,
  markConversationReadService,
  sendModeratorReplyService,
  toggleAiTriggerService,
  toggleConversationAiService,
  upsertAiConfigService,
} from "./ai.session.service.js";
import {
  successCreate,
  successFetch,
  successUpdate,
} from "../../services/success.response.js";
import { AppError } from "../../utils/AppError.js";
import { enrichLocationContext } from "../../utils/location.js";

const parseBusinessConfig = (rawConfig) => {
  if (!rawConfig) return null;
  if (typeof rawConfig === "object") return rawConfig;
  if (typeof rawConfig === "string") {
    try {
      const parsed = JSON.parse(rawConfig);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
      throw new Error("Invalid object");
    } catch {
      throw new AppError(400, "صيغة business_config غير صالحة");
    }
  }
  throw new AppError(400, "صيغة business_config غير صالحة");
};

const handleChatRequest = async (req, res, next, mode) => {
  try {
    const {
      message,
      session_id,
      external_user_id,
      external_message_id,
      customer_name,
      business_slug = "default",
      previous_interaction_id,
      channel = "web",
      business_config,
    } = req.body || {};

    if (!message?.trim() && !req.file) {
      throw new AppError(400, "يرجى إرسال نص الرسالة أو ملف صوتي/صورة");
    }

    const parsedConfig =
      mode === "admin" ? parseBusinessConfig(business_config) : null;
    const media = req.file
      ? { buffer: req.file.buffer, mimetype: req.file.mimetype }
      : null;
    const enrichedMessage = await enrichLocationContext({ text: message });

    const data = await handleAiTurn({
      message: enrichedMessage,
      media,
      sessionId: session_id || external_user_id || null,
      externalMessageId: external_message_id || null,
      customerName: customer_name || null,
      previousInteractionId: previous_interaction_id || null,
      businessSlug: business_slug || "default",
      businessConfigOverride: parsedConfig,
      mode,
      channel,
      user: mode === "admin" ? req.user : null,
    });

    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

export const customerChat = (req, res, next) =>
  handleChatRequest(req, res, next, "customer");

export const adminChat = (req, res, next) =>
  handleChatRequest(req, res, next, "admin");

export const getConfig = async (req, res, next) => {
  try {
    const slug = req.query.slug || "default";
    const data = await getAiConfigService(slug);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

export const upsertConfig = async (req, res, next) => {
  try {
    const { slug = "default", ...payload } = req.body;
    const data = await upsertAiConfigService(slug, payload);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

export const toggleGlobalTrigger = async (req, res, next) => {
  try {
    const data = await toggleAiTriggerService(req.body);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

export const listConversations = async (req, res, next) => {
  try {
    const data = await listConversationsService(req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

export const getConversationMessages = async (req, res, next) => {
  try {
    const data = await getConversationMessagesService(req.params.id, req.query);
    successFetch({ res, data });
  } catch (error) {
    next(error);
  }
};

export const toggleConversationAi = async (req, res, next) => {
  try {
    const data = await toggleConversationAiService(req.params.id, req.body);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

export const markConversationRead = async (req, res, next) => {
  try {
    const data = await markConversationReadService(req.params.id);
    successUpdate({ res, data });
  } catch (error) {
    next(error);
  }
};

export const sendModeratorReply = async (req, res, next) => {
  try {
    const data = await sendModeratorReplyService(req.params.id, req.body);
    successCreate({ res, data });
  } catch (error) {
    next(error);
  }
};
