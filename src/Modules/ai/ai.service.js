import { aiConfig, getAiClient } from "./ai.client.js";
import { buildSystemInstruction } from "./ai.prompt.js";
import { DEFAULT_BUSINESS_CONFIG } from "./ai.rules.js";
import { executeTool, getToolDeclarations } from "./ai.tools.js";
import { AppError } from "../../utils/AppError.js";

const MAX_TOOL_ROUNDS = 6;
const GEMINI_REQUEST_TIMEOUT_MS = 25_000;
const MIN_TOOL_MAX_TOKENS = 2048;
const RETRY_MAX_TOKENS = 4096;

const MIME_ALIASES = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
  "image/x-ms-bmp": "image/bmp",
  "audio/x-m4a": "audio/m4a",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/x-mpeg": "audio/mpeg",
  "audio/x-aac": "audio/aac",
  "audio/aacp": "audio/aac",
  "audio/x-flac": "audio/flac",
};

const normalizeMediaMimeType = (mimetype = "") => {
  const clean = String(mimetype).split(";")[0].toLowerCase().trim();
  return MIME_ALIASES[clean] || clean;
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

const buildGenerationConfig = (cfg, hasTools = false) => {
  const configured = Number.isFinite(cfg.max_output_tokens)
    ? cfg.max_output_tokens
    : Number.isFinite(aiConfig.defaultMaxTokens)
      ? aiConfig.defaultMaxTokens
      : MIN_TOOL_MAX_TOKENS;

  return {
    // Tool calls (thought + structured order JSON) regularly exceed 500 tokens; enforce safe floor
    max_output_tokens: Math.max(configured, hasTools ? MIN_TOOL_MAX_TOKENS : 1024),
    temperature: Number.isFinite(cfg.temperature)
      ? cfg.temperature
      : Number.isFinite(aiConfig.defaultTemperature)
        ? aiConfig.defaultTemperature
        : 0.2,
    thinking_level:
      cfg.thinking_level || aiConfig.defaultThinkingLevel || "minimal",
  };
};

const runInteractionHop = async (ai, params) => {
  const res = await ai.interactions.create(params, {
    timeout_ms: GEMINI_REQUEST_TIMEOUT_MS,
  });

  if (
    res?.status === "incomplete" &&
    (params.generation_config?.max_output_tokens || 0) < RETRY_MAX_TOKENS
  ) {
    console.warn(
      `Gemini interaction incomplete at max_output_tokens=${params.generation_config?.max_output_tokens}; retrying with ${RETRY_MAX_TOKENS}`,
    );
    return await ai.interactions.create(
      {
        ...params,
        generation_config: {
          ...params.generation_config,
          max_output_tokens: RETRY_MAX_TOKENS,
        },
      },
      { timeout_ms: GEMINI_REQUEST_TIMEOUT_MS },
    );
  }

  return res;
};

const executeToolSteps = async (fcSteps, context) =>
  await Promise.all(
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
  const generation_config = buildGenerationConfig(cfg, tools.length > 0);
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
    let interaction = await runInteractionHop(ai, {
      model,
      input,
      system_instruction,
      generation_config,
      ...(tools.length > 0 && { tools }),
      ...(previousInteractionId && {
        previous_interaction_id: previousInteractionId,
      }),
    });

    let rounds = 0;
    let fcSteps =
      interaction.steps?.filter((s) => s.type === "function_call") || [];

    while (fcSteps.length > 0 && rounds < MAX_TOOL_ROUNDS) {
      rounds += 1;
      toolCallsCount += fcSteps.length;

      const resultsInput = await executeToolSteps(fcSteps, context);

      interaction = await runInteractionHop(ai, {
        model,
        previous_interaction_id: interaction.id,
        system_instruction,
        generation_config,
        ...(tools.length > 0 && { tools }),
        input: resultsInput,
      });

      fcSteps =
        interaction.steps?.filter((s) => s.type === "function_call") || [];
    }

    // If tool budget exhausted while model still requested another call, run one final summary hop without tools
    if (!String(interaction.output_text || "").trim() && fcSteps.length > 0) {
      toolCallsCount += fcSteps.length;
      const resultsInput = await executeToolSteps(fcSteps, context);
      interaction = await runInteractionHop(ai, {
        model,
        previous_interaction_id: interaction.id,
        system_instruction,
        generation_config: buildGenerationConfig(cfg, false),
        tools: [],
        input: resultsInput,
      });
    }

    const finalReply = String(interaction.output_text || "").trim();
    if (!finalReply) {
      console.error("Gemini returned empty output:", {
        status: interaction.status,
        id: interaction.id,
      });
      const emptyErr = new AppError(500, "حدث خطأ أثناء التواصل مع المساعد الذكي");
      emptyErr.retryFreshSession = Boolean(previousInteractionId);
      throw emptyErr;
    }

    return {
      reply: finalReply,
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
