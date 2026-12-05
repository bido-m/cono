import { AppError } from "../../utils/AppError.js";
import config from "../../utils/config.js";
import { GoogleGenAI } from "@google/genai";
let cachedClient = null;
export const getAiClient = () => {
  if (!config.GEMINI_API_KEY) {
    throw new AppError(500, "Gemini Api Key is Missisng Check env file!");
  }
  if (!config.GEMINI_MODEL) {
    throw new AppError(
      500,
      "Gemini Model is Missisng please choose Model Check env file!",
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
  }
  return cachedClient;
};

export const aiConfig = {
  model: config.GEMINI_MODEL,
  defaultMaxTokens: Number(config.DEFAULT_MAX_TOKENS),
  defaultTemperature: Number(config.DEFAULT_TEMPERATURE),
  defaultThinkingLevel: config.DEFAULT_THINKING_LEVEL,
  aiEnabled: config.AI_ENABLED,
};
