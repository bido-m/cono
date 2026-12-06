import "dotenv/config";

const config = {
  DATABASE_URL: process.env.DATABASE_URL,
  API_USERNAME: process.env.API_USERNAME,
  API_PASSWORD: process.env.API_PASSWORD,
  JWT_SECRET: process.env.JWT_SECRET,
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
  NODE_ENV: process.env.NODE_ENV || "development",
  PORT: process.env.PORT || 3000,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL || "gemini-3.5-flash",
  DEFAULT_TEMPERATURE: Number(process.env.DEFAULT_TEMPERATURE ?? 0.2),
  DEFAULT_MAX_TOKENS: Number(process.env.DEFAULT_MAX_TOKENS ?? 2048),
  DEFAULT_THINKING_LEVEL: process.env.DEFAULT_THINKING_LEVEL || "minimal",
  AI_ENABLED: process.env.AI_ENABLED !== "false",
  CHANNEL_ENCRYPTION_KEY: process.env.CHANNEL_ENCRYPTION_KEY,
  META_APP_SECRET: process.env.META_APP_SECRET,
  META_VERIFY_TOKEN: process.env.META_VERIFY_TOKEN,
  META_GRAPH_VERSION: process.env.META_GRAPH_VERSION || "v21.0",
  PUSHER_APP_ID: process.env.PUSHER_APP_ID,
  PUSHER_KEY: process.env.PUSHER_KEY,
  PUSHER_SECRET: process.env.PUSHER_SECRET,
  PUSHER_CLUSTER: process.env.PUSHER_CLUSTER,
};

export default config;
