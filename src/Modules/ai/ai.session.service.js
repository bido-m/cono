import { Op } from "sequelize";
import { aiConfigModel } from "../../DB/Models/aiConfig.model.js";
import { conversationModel } from "../../DB/Models/conversation.model.js";
import { messageModel } from "../../DB/Models/message.model.js";
import { AppError } from "../../utils/AppError.js";
import { parsePagination } from "../../utils/branchAccess.js";
import { enrichLocationContext, hasLocationSignal } from "../../utils/location.js";
import { emitInboxEvent } from "../../utils/realtime.js";
import { delCacheByPrefix, withCache } from "../../utils/ttlCache.js";
import { dispatchOutboundMessage } from "../channels/channel.dispatcher.js";
import { DEFAULT_BUSINESS_CONFIG } from "./ai.rules.js";
import { processAiChat } from "./ai.service.js";

const CONFIG_CACHE_TTL_MS = 60_000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const DEFAULT_ENABLED_CHANNELS = {
  web: true,
  whatsapp: true,
  messenger: true,
  instagram: true,
};

// In-memory per-conversation queue lock: avoids holding Neon DB connections during Gemini HTTP calls
const conversationLocks = new Map();

const withConversationLock = async (key, fn) => {
  const prev = conversationLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  conversationLocks.set(key, next);
  try {
    return await next;
  } finally {
    if (conversationLocks.get(key) === next) {
      conversationLocks.delete(key);
    }
  }
};

const detectMessageType = (media) => {
  if (!media?.mimetype) return "text";
  if (media.mimetype.startsWith("audio/")) return "audio";
  if (media.mimetype.startsWith("image/")) return "image";
  return "text";
};

const toPreview = (text, fallbackLabel = "") =>
  String(text || fallbackLabel || "")
    .trim()
    .slice(0, 200);

const mapDbConfigToRuntime = (row) => {
  if (!row) return { ...DEFAULT_BUSINESS_CONFIG, ai_config_id: null };
  const json = row.toJSON();
  return {
    ...DEFAULT_BUSINESS_CONFIG,
    ai_config_id: json.id,
    slug: json.slug,
    business_name: json.business_name,
    business_type: json.business_type,
    timezone: json.timezone || DEFAULT_BUSINESS_CONFIG.timezone,
    is_ai_enabled: json.is_ai_enabled,
    enabled_channels: json.enabled_channels || DEFAULT_ENABLED_CHANNELS,
    ...(json.model_name && { model: json.model_name }),
    ...(json.tone && { tone: json.tone }),
    ...(json.refusal_reply && { refusal_reply: json.refusal_reply }),
    ...(json.offline_reply && { offline_reply: json.offline_reply }),
    ...(json.custom_context && { custom_context: json.custom_context }),
    ...(Array.isArray(json.rules) &&
      json.rules.length > 0 && { rules: json.rules }),
    ...(Array.isArray(json.menu_media) && { menu_media: json.menu_media }),
  };
};

export const loadRuntimeBusinessConfig = async (slug = "default") =>
  withCache(`ai_cfg:${slug}`, CONFIG_CACHE_TTL_MS, async () => {
    const row = await aiConfigModel.findOne({
      where: { slug, is_active: true },
    });
    return mapDbConfigToRuntime(row);
  });

const findOrCreateConversation = async ({
  aiConfigId = null,
  channel = "web",
  externalUserId,
  customerName = null,
  mode = "customer",
}) => {
  const where = {
    channel,
    external_user_id: String(externalUserId).trim(),
    mode,
  };

  try {
    const [conversation] = await conversationModel.findOrCreate({
      where,
      defaults: {
        ...where,
        ai_config_id: aiConfigId,
        customer_name: customerName,
        is_ai_active: true,
        status: "open",
        unread_count: 0,
        last_message_at: new Date(),
      },
    });
    return conversation;
  } catch (err) {
    if (err?.name === "SequelizeUniqueConstraintError") {
      return await conversationModel.findOne({ where });
    }
    throw err;
  }
};

const runAiWithSelfHeal = async ({
  conversation,
  previousInteractionId,
  message,
  media,
  effectiveConfig,
  mode,
  channel,
  user,
}) => {
  const initialPrevId =
    conversation.last_interaction_id || previousInteractionId;

  try {
    return await processAiChat({
      message,
      media,
      previousInteractionId: initialPrevId,
      businessConfig: effectiveConfig,
      mode,
      channel,
      user,
    });
  } catch (err) {
    // Self-heal once if a stored Gemini interaction_id expired/became invalid or returned empty incomplete state
    if (
      (err?.statusCode === 400 || err?.retryFreshSession) &&
      conversation.last_interaction_id
    ) {
      conversation.last_interaction_id = null;
      return await processAiChat({
        message,
        media,
        previousInteractionId: null,
        businessConfig: effectiveConfig,
        mode,
        channel,
        user,
      });
    }
    throw err;
  }
};

/**
 * Fault-isolated, high-load conversation turn orchestrator.
 * - Saves customer message BEFORE calling Gemini so nothing is lost on AI outage
 * - Uses RAM per-conversation lock so concurrent messages from same user stay ordered
 * - Never blocks on Cloudinary/Pusher failures
 */
export const handleAiTurn = async ({
  message = "",
  media = null,
  mediaUrl = null,
  mediaUploadPromise = null,
  sessionId = null,
  externalMessageId = null,
  replyToExternalMessageId = null,
  customerName = null,
  previousInteractionId = null,
  businessSlug = "default",
  businessConfigOverride = null,
  mode = "customer",
  channel = "web",
  user = null,
  onProcessingStart = null,
} = {}) => {
  if (externalMessageId) {
    const existing = await messageModel.findOne({
      where: { external_message_id: String(externalMessageId) },
      attributes: ["id"],
    });
    if (existing) {
      return {
        duplicate: true,
        skipped: true,
        ai_active: false,
        reply: null,
        attachments: [],
        handoff: null,
      };
    }
  }

  const dbConfig = await loadRuntimeBusinessConfig(businessSlug);
  const effectiveConfig =
    mode === "admin" && businessConfigOverride
      ? { ...dbConfig, ...businessConfigOverride }
      : dbConfig;

  const isChannelEnabled =
    effectiveConfig.enabled_channels?.[channel] !== false;
  const globalOrChannelOff =
    effectiveConfig.is_ai_enabled === false || !isChannelEnabled;

  let effectiveMessage = message;
  const alreadyEnriched =
    String(effectiveMessage || "").includes("العنوان التقريبي من الخريطة:") ||
    String(effectiveMessage || "").includes("اسم المكان من الخريطة:");
  if (!alreadyEnriched && hasLocationSignal(effectiveMessage)) {
    effectiveMessage = await enrichLocationContext({ text: effectiveMessage });
  }

  // Stateless quick mode (when no sessionId supplied)
  if (!sessionId) {
    if (globalOrChannelOff) {
      return {
        reply: effectiveConfig.offline_reply,
        interaction_id: null,
        attachments: [],
        handoff: null,
        ai_active: false,
        disabled_reason:
          effectiveConfig.is_ai_enabled === false
            ? "global_disabled"
            : "channel_disabled",
        tool_calls_count: 0,
        latency_ms: 0,
      };
    }

    return await processAiChat({
      message: effectiveMessage,
      media,
      previousInteractionId,
      businessConfig: effectiveConfig,
      mode,
      channel,
      user,
    });
  }

  let aiPromptMessage = effectiveMessage;
  if (replyToExternalMessageId) {
    try {
      const parentMsg = await messageModel.findOne({
        where: { external_message_id: String(replyToExternalMessageId) },
        attributes: ["role", "content"],
      });
      if (parentMsg?.content) {
        const snippet = String(parentMsg.content).replace(/\s+/g, " ").trim().slice(0, 220);
        aiPromptMessage = `[رداً على رسالة سابقة (${parentMsg.role}): "${snippet}"]\n${effectiveMessage || ""}`;
      }
    } catch {
      // Ignore reply lookup failures so incoming customer turn still proceeds
    }
  }

  const lockKey = `${channel}:${String(sessionId).trim()}:${mode}`;

  return await withConversationLock(lockKey, async () => {
    const conversation = await findOrCreateConversation({
      aiConfigId: effectiveConfig.ai_config_id || null,
      channel,
      externalUserId: sessionId,
      customerName,
      mode,
    });

    if (customerName && !conversation.customer_name) {
      conversation.customer_name = customerName;
    }

    const messageType = detectMessageType(media);
    const previewText = toPreview(effectiveMessage, `[${messageType}]`);
    const now = new Date();

    const userMsg = await messageModel.create({
      conversation_id: conversation.id,
      role: "user",
      message_type: messageType,
      content: effectiveMessage?.trim() || (media ? `[${messageType} attachment]` : null),
      media_url: mediaUrl || null,
      external_message_id: externalMessageId || null,
    });

    conversation.last_message_preview = previewText;
    conversation.last_message_role = "user";
    conversation.last_message_at = now;
    if (mode === "customer") {
      conversation.last_customer_message_at = now;
      conversation.unread_count = (conversation.unread_count || 0) + 1;
    }

    if (globalOrChannelOff || !conversation.is_ai_active) {
      if (!mediaUrl && mediaUploadPromise) {
        const uploadedUrl = await mediaUploadPromise.catch(() => null);
        if (uploadedUrl) {
          userMsg.media_url = uploadedUrl;
          await userMsg.save();
        }
      }
      await conversation.save();

      void emitInboxEvent("new_message", {
        conversation_id: conversation.id,
        channel,
        message: userMsg.toJSON(),
        unread_count: conversation.unread_count,
      });

      const reason = !conversation.is_ai_active
        ? "human_takeover"
        : effectiveConfig.is_ai_enabled === false
          ? "global_disabled"
          : "channel_disabled";

      return {
        conversation_id: conversation.id,
        user_message_id: userMsg.id,
        reply: reason === "human_takeover" ? null : effectiveConfig.offline_reply,
        interaction_id: conversation.last_interaction_id,
        attachments: [],
        handoff: null,
        ai_active: false,
        disabled_reason: reason,
        tool_calls_count: 0,
        latency_ms: 0,
      };
    }

    // Notify caller non-blocking right before AI starts thinking (only when AI is active for this conversation)
    if (typeof onProcessingStart === "function") {
      void Promise.resolve(onProcessingStart()).catch(() => {});
    }

    // Run Gemini isolated from Cloudinary/DB connection locking; fallback safely on AI outage
    let aiResult;
    let aiFallbackUsed = false;

    try {
      aiResult = await runAiWithSelfHeal({
        conversation,
        previousInteractionId,
        message: aiPromptMessage,
        media,
        effectiveConfig,
        mode,
        channel,
        user,
      });
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 400) {
        throw err;
      }
      console.error("AI Turn Fallback triggered:", err?.message || err);
      aiFallbackUsed = true;
      aiResult = {
        reply:
          effectiveConfig.offline_reply ||
          DEFAULT_BUSINESS_CONFIG.offline_reply,
        interaction_id: conversation.last_interaction_id,
        attachments: [],
        handoff: null,
        ai_active: false,
        tool_calls_count: 0,
        latency_ms: 0,
      };
    }

    // Wait briefly for parallel Cloudinary upload if not saved yet (never throws)
    if (!mediaUrl && mediaUploadPromise) {
      const uploadedUrl = await mediaUploadPromise.catch(() => null);
      if (uploadedUrl) {
        userMsg.media_url = uploadedUrl;
        await userMsg.save();
      }
    }

    let assistantMsg = null;
    if (aiResult.reply) {
      assistantMsg = await messageModel.create({
        conversation_id: conversation.id,
        role: "assistant",
        message_type: "text",
        content: aiResult.reply,
        interaction_id: aiResult.interaction_id,
        attachments: aiResult.attachments || [],
        delivery_status: channel === "web" ? "sent" : "pending",
        latency_ms: aiResult.latency_ms,
      });

      conversation.last_message_preview = toPreview(aiResult.reply, "[attachment]");
      conversation.last_message_role = "assistant";
      conversation.last_message_at = new Date();
    }

    if (aiResult.ai_active && aiResult.interaction_id && aiResult.reply) {
      conversation.last_interaction_id = aiResult.interaction_id;
    }

    if (aiResult.handoff?.requested) {
      conversation.is_ai_active = false;
      conversation.status = "escalated";
      conversation.handoff_reason =
        aiResult.handoff.reason || "Customer requested human support";
    }

    await conversation.save();

    // Non-blocking realtime notifications for the Unified Inbox UI
    void emitInboxEvent("new_message", {
      conversation_id: conversation.id,
      channel,
      user_message: userMsg.toJSON(),
      assistant_message: assistantMsg ? assistantMsg.toJSON() : null,
      unread_count: conversation.unread_count,
      status: conversation.status,
      is_ai_active: conversation.is_ai_active,
    });

    if (aiResult.handoff?.requested) {
      void emitInboxEvent("human_handoff", {
        conversation_id: conversation.id,
        channel,
        external_user_id: conversation.external_user_id,
        reason: conversation.handoff_reason,
      });
    }

    return {
      conversation_id: conversation.id,
      user_message_id: userMsg.id,
      assistant_message_id: assistantMsg?.id || null,
      ...aiResult,
      ai_fallback_used: aiFallbackUsed,
      conversation_ai_active: conversation.is_ai_active,
      conversation_status: conversation.status,
    };
  });
};

/**
 * Updates message delivery_status (✓ / ✓✓ / read / failed) in a single SQL UPDATE.
 */
export const updateMessageDeliveryStatus = async ({
  messageId = null,
  externalMessageId = null,
  delivery_status,
  delivery_error = null,
  newExternalMessageId = null,
} = {}) => {
  const where = messageId
    ? { id: messageId }
    : externalMessageId
      ? { external_message_id: String(externalMessageId) }
      : null;

  if (!where || !delivery_status) return 0;

  const updates = {
    delivery_status,
    ...(delivery_error !== undefined && { delivery_error }),
    ...(newExternalMessageId && { external_message_id: newExternalMessageId }),
  };

  const [affected] = await messageModel.update(updates, { where });
  if (affected > 0) {
    void emitInboxEvent("message_status", {
      ...where,
      delivery_status,
      delivery_error,
    });
  }
  return affected;
};

// ======================== MANAGEMENT & UNIFIED INBOX SERVICES ========================

export const getAiConfigService = async (slug = "default") => {
  const row = await aiConfigModel.findOne({ where: { slug } });
  if (!row) {
    return {
      slug,
      ...DEFAULT_BUSINESS_CONFIG,
      is_ai_enabled: true,
      enabled_channels: DEFAULT_ENABLED_CHANNELS,
      model_name: null,
      is_seeded_in_db: false,
    };
  }
  return { ...row.toJSON(), is_seeded_in_db: true };
};

export const upsertAiConfigService = async (slug = "default", payload = {}) => {
  const existing = await aiConfigModel.findOne({ where: { slug } });
  let saved;

  if (!existing) {
    saved = await aiConfigModel.create({
      slug,
      business_name:
        payload.business_name || DEFAULT_BUSINESS_CONFIG.business_name,
      business_type:
        payload.business_type || DEFAULT_BUSINESS_CONFIG.business_type,
      timezone: payload.timezone || DEFAULT_BUSINESS_CONFIG.timezone,
      is_ai_enabled: payload.is_ai_enabled ?? true,
      enabled_channels: payload.enabled_channels || DEFAULT_ENABLED_CHANNELS,
      model_name: payload.model_name || null,
      tone: payload.tone ?? DEFAULT_BUSINESS_CONFIG.tone,
      refusal_reply:
        payload.refusal_reply ?? DEFAULT_BUSINESS_CONFIG.refusal_reply,
      offline_reply:
        payload.offline_reply ?? DEFAULT_BUSINESS_CONFIG.offline_reply,
      custom_context:
        payload.custom_context ?? DEFAULT_BUSINESS_CONFIG.custom_context,
      rules: payload.rules ?? DEFAULT_BUSINESS_CONFIG.rules,
      menu_media: payload.menu_media ?? DEFAULT_BUSINESS_CONFIG.menu_media,
      is_active: payload.is_active ?? true,
    });
  } else {
    existing.set(payload);
    saved = await existing.save();
  }

  delCacheByPrefix("ai_cfg:");
  return saved;
};

export const toggleAiTriggerService = async ({
  slug = "default",
  is_ai_enabled,
  channel,
  enabled,
} = {}) => {
  let cfg = await aiConfigModel.findOne({ where: { slug } });
  if (!cfg) {
    cfg = await upsertAiConfigService(slug, {});
  }

  if (typeof is_ai_enabled === "boolean") {
    cfg.is_ai_enabled = is_ai_enabled;
  }
  if (channel && typeof enabled === "boolean") {
    cfg.enabled_channels = {
      ...(cfg.enabled_channels || DEFAULT_ENABLED_CHANNELS),
      [channel]: enabled,
    };
  }

  await cfg.save();
  delCacheByPrefix("ai_cfg:");
  return cfg;
};

export const listConversationsService = async (query = {}) => {
  const { channel, status, is_ai_active, mode = "customer", updated_after } = query;
  const { limit, offset } = parsePagination(query);
  const where = { mode };

  if (channel) where.channel = channel;
  if (status) where.status = status;
  if (is_ai_active !== undefined) {
    where.is_ai_active =
      is_ai_active === true || is_ai_active === "true";
  }
  if (updated_after) {
    where.last_message_at = { [Op.gte]: new Date(updated_after) };
  }

  const result = await conversationModel.findAndCountAll({
    where,
    order: [
      ["last_message_at", "DESC"],
      ["createdAt", "DESC"],
    ],
    ...(limit !== undefined && { limit, offset }),
  });

  const nowMs = Date.now();
  return {
    count: result.count,
    rows: result.rows.map((c) => {
      const json = c.toJSON();
      const lastCustomerMs = json.last_customer_message_at
        ? new Date(json.last_customer_message_at).getTime()
        : 0;
      return {
        ...json,
        window_24h_open:
          json.channel === "web" ||
          (lastCustomerMs > 0 && nowMs - lastCustomerMs < TWENTY_FOUR_HOURS_MS),
      };
    }),
  };
};

export const getConversationMessagesService = async (
  conversationId,
  query = {},
) => {
  const conversation = await conversationModel.findByPk(conversationId);
  if (!conversation) throw new AppError(404, "المحادثة غير موجودة");

  const { limit, offset } = parsePagination(query);
  const where = { conversation_id: conversationId };
  if (query.after) {
    where.createdAt = { [Op.gt]: new Date(query.after) };
  }

  const messages = await messageModel.findAndCountAll({
    where,
    order: [["createdAt", "ASC"]],
    ...(limit !== undefined && { limit, offset }),
  });

  return { conversation, messages };
};

export const markConversationReadService = async (conversationId) => {
  const conversation = await conversationModel.findByPk(conversationId);
  if (!conversation) throw new AppError(404, "المحادثة غير موجودة");

  if (conversation.unread_count !== 0) {
    conversation.unread_count = 0;
    await conversation.save();
  }
  return conversation;
};

export const toggleConversationAiService = async (
  conversationId,
  { is_ai_active, status } = {},
) => {
  const conversation = await conversationModel.findByPk(conversationId);
  if (!conversation) throw new AppError(404, "المحادثة غير موجودة");

  if (typeof is_ai_active === "boolean") {
    conversation.is_ai_active = is_ai_active;
  }
  if (status) {
    conversation.status = status;
  } else if (is_ai_active === true && conversation.status === "escalated") {
    conversation.status = "open";
    conversation.handoff_reason = null;
  }

  await conversation.save();
  void emitInboxEvent("conversation_updated", {
    conversation_id: conversation.id,
    is_ai_active: conversation.is_ai_active,
    status: conversation.status,
  });
  return conversation;
};

export const sendModeratorReplyService = async (
  conversationId,
  { content, pause_ai = true } = {},
) => {
  const conversation = await conversationModel.findByPk(conversationId);
  if (!conversation) throw new AppError(404, "المحادثة غير موجودة");

  const cleanContent = String(content).trim();
  const msg = await messageModel.create({
    conversation_id: conversationId,
    role: "moderator",
    message_type: "text",
    content: cleanContent,
    delivery_status: conversation.channel === "web" ? "sent" : "pending",
  });

  if (conversation.channel !== "web") {
    const dispatch = await dispatchOutboundMessage({
      channel: conversation.channel,
      aiConfigId: conversation.ai_config_id,
      externalUserId: conversation.external_user_id,
      text: cleanContent,
    });
    msg.delivery_status = dispatch.delivery_status;
    msg.delivery_error = dispatch.delivery_error;
    if (dispatch.external_message_id) {
      msg.external_message_id = dispatch.external_message_id;
    }
    await msg.save();
  }

  conversation.last_message_preview = toPreview(cleanContent);
  conversation.last_message_role = "moderator";
  conversation.last_message_at = new Date();
  conversation.unread_count = 0;
  if (pause_ai) {
    conversation.is_ai_active = false;
  }
  await conversation.save();

  void emitInboxEvent("new_message", {
    conversation_id: conversation.id,
    channel: conversation.channel,
    message: msg.toJSON(),
  });

  return { conversation, message: msg };
};
