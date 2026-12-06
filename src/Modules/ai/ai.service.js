import { aiConfig, getAiClient } from "./ai.client.js";
import { buildSystemInstruction } from "./ai.prompt.js";
import { DEFAULT_BUSINESS_CONFIG } from "./ai.rules.js";
import { executeTool, getToolDeclarations } from "./ai.tools.js";
import { AppError } from "../../utils/AppError.js";

const MAX_TOOL_ROUNDS = 5;
const GEMINI_REQUEST_TIMEOUT_MS = 15_000;

const normalizeMediaMimeType = (mimetype = "") => {
  const lower = String(mimetype).toLowerCase().trim();
  if (lower === "image/jpg") return "image/jpeg";
  if (lower === "audio/mp4" || lower === "audio/x-m4a") return "audio/m4a";
  if (lower === "audio/x-wav") return "audio/wav";
  return lower;
};

const buildUserInput = ({ message, media }) => {
  const text = typeof message === "string" ? message.trim() : "";

  if (!media) {
    return text;
  }

  const base64 = media.base64 || media.buffer?.toString("base64");
  const mime_type = normalizeMediaMimeType(media.mimetype);
  const contents = [];

  if (mime_type.startsWith("audio/") && base64) {
    contents.push({ type: "audio", data: base64, mime_type });
    contents.push({
      type: "text",
      text:
        text ||
        "استمع للرسالة الصوتية من العميل ونفذ طلبه أو أجب عليه بنفس لغته.",
    });
    // Gemini Interactions v1 requires multimodal content arrays inside a user_input step
    return [{ type: "user_input", content: contents }];
  }

  if (mime_type.startsWith("image/") && base64) {
    contents.push({ type: "image", data: base64, mime_type });
    contents.push({
      type: "text",
      text:
        text ||
        "افحص هذه الصورة في سياق طلب أو استفسار العميل وأجب عليه بدقة.",
    });
    return [{ type: "user_input", content: contents }];
  }

  throw new AppError(400, "صيغة الميديا غير مدعومة");
};

const buildGenerationConfig = (cfg) => ({
  max_output_tokens: Number.isFinite(cfg.max_output_tokens)
    ? cfg.max_output_tokens
    : Number.isFinite(aiConfig.defaultMaxTokens)
      ? aiConfig.defaultMaxTokens
      : 500,
  temperature: Number.isFinite(cfg.temperature)
    ? cfg.temperature
    : Number.isFinite(aiConfig.defaultTemperature)
      ? aiConfig.defaultTemperature
      : 0.2,
  thinking_level:
    cfg.thinking_level || aiConfig.defaultThinkingLevel || "minimal",
});

/**
 * Channel-agnostic AI conversation turn handler (supports text, voice notes, images, and tools).
 */
export const processAiChat = async ({
  message = "",
  media = null,
  previousInteractionId = null,
  businessConfig = {},
  mode = "customer",
  channel = "web",
  user = null,
} = {}) => {
  const cfg = { ...DEFAULT_BUSINESS_CONFIG, ...businessConfig };

  if (!aiConfig.aiEnabled || cfg.is_ai_enabled === false) {
    return {
      reply: cfg.offline_reply || DEFAULT_BUSINESS_CONFIG.offline_reply,
      interaction_id: null,
      attachments: [],
      handoff: null,
      ai_active: false,
      tool_calls_count: 0,
      latency_ms: 0,
    };
  }

  const startedAt = Date.now();
  const ai = getAiClient();
  const model = cfg.model || aiConfig.model;
  const system_instruction = buildSystemInstruction(cfg, mode);
  const tools = getToolDeclarations(cfg.business_type, mode);
  const generation_config = buildGenerationConfig(cfg);
  const input = buildUserInput({ message, media });

  if (!input || (Array.isArray(input) && input.length === 0)) {
    throw new AppError(400, "يرجى إرسال رسالة أو ملف صوتي أو صورة");
  }

  const context = {
    businessType: cfg.business_type,
    businessConfig: cfg,
    mode,
    channel,
    user: mode === "admin" ? user : null,
    attachments: [],
    handoff: null,
  };

  let toolCallsCount = 0;

  try {
    let interaction = await ai.interactions.create(
      {
        model,
        input,
        system_instruction,
        generation_config,
        ...(tools.length > 0 && { tools }),
        ...(previousInteractionId && {
          previous_interaction_id: previousInteractionId,
        }),
      },
      { timeout_ms: GEMINI_REQUEST_TIMEOUT_MS },
    );

    let rounds = 0;
    let fcSteps =
      interaction.steps?.filter((s) => s.type === "function_call") || [];

    while (fcSteps.length > 0 && rounds < MAX_TOOL_ROUNDS) {
      rounds += 1;
      toolCallsCount += fcSteps.length;

      const resultsInput = await Promise.all(
        fcSteps.map(async (fcStep) => {
          const result = await executeTool(
            fcStep.name,
            fcStep.arguments || {},
            context,
          );
          return {
            type: "function_result",
            name: fcStep.name,
            call_id: fcStep.id,
            result: [{ type: "text", text: JSON.stringify(result ?? null) }],
          };
        }),
      );

      interaction = await ai.interactions.create(
        {
          model,
          previous_interaction_id: interaction.id,
          system_instruction,
          generation_config,
          ...(tools.length > 0 && { tools }),
          input: resultsInput,
        },
        { timeout_ms: GEMINI_REQUEST_TIMEOUT_MS },
      );

      fcSteps =
        interaction.steps?.filter((s) => s.type === "function_call") || [];
    }

    return {
      reply: interaction.output_text || "",
      interaction_id: interaction.id,
      attachments: context.attachments,
      handoff: context.handoff,
      ai_active: true,
      tool_calls_count: toolCallsCount,
      latency_ms: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    console.error("AI Service Error:", error?.message || error);
    const status = error?.status === 400 ? 400 : 500;
    throw new AppError(
      status,
      status === 400
        ? "تعذر معالجة طلب المحادثة، يرجى التحقق من البيانات أو بدء محادثة جديدة"
        : "حدث خطأ أثناء التواصل مع المساعد الذكي",
    );
  }
};
