import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const aiConfigModel = sequelize.define(
  "ai_config",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    slug: {
      type: DataTypes.STRING(50),
      allowNull: false,
      unique: true,
      defaultValue: "default",
    },
    business_name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    business_type: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: "restaurant",
    },
    timezone: {
      type: DataTypes.STRING(60),
      allowNull: false,
      defaultValue: "Africa/Cairo",
    },
    is_ai_enabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    enabled_channels: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {
        web: true,
        whatsapp: true,
        messenger: true,
        instagram: true,
      },
    },
    model_name: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    tone: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    refusal_reply: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    offline_reply: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    custom_context: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    rules: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    menu_media: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    is_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    timestamps: true,
  },
);
