import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const messageModel = sequelize.define(
  "message",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    conversation_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    role: {
      type: DataTypes.ENUM("user", "assistant", "moderator"),
      allowNull: false,
    },
    message_type: {
      type: DataTypes.ENUM("text", "audio", "image"),
      allowNull: false,
      defaultValue: "text",
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    media_url: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    external_message_id: {
      type: DataTypes.STRING(255),
      allowNull: true,
      unique: true,
    },
    delivery_status: {
      type: DataTypes.ENUM("pending", "sent", "delivered", "read", "failed"),
      allowNull: true,
    },
    delivery_error: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    interaction_id: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    attachments: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    latency_ms: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
  },
  {
    timestamps: true,
    indexes: [
      {
        fields: ["conversation_id", "createdAt"],
      },
    ],
  },
);
