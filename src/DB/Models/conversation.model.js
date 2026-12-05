import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const conversationModel = sequelize.define(
  "conversation",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    ai_config_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    channel: {
      type: DataTypes.ENUM("web", "whatsapp", "messenger", "instagram"),
      allowNull: false,
      defaultValue: "web",
    },
    external_user_id: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    customer_name: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    mode: {
      type: DataTypes.ENUM("customer", "admin"),
      allowNull: false,
      defaultValue: "customer",
    },
    is_ai_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    last_interaction_id: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM("open", "escalated", "closed"),
      allowNull: false,
      defaultValue: "open",
    },
    handoff_reason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    last_message_preview: {
      type: DataTypes.STRING(200),
      allowNull: true,
    },
    last_message_role: {
      type: DataTypes.ENUM("user", "assistant", "moderator"),
      allowNull: true,
    },
    unread_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    last_customer_message_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    last_message_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["channel", "external_user_id", "mode"],
      },
      {
        fields: ["status", "last_message_at"],
      },
      {
        fields: ["channel", "last_message_at"],
      },
    ],
  },
);
