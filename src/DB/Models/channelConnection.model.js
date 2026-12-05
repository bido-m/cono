import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const channelConnectionModel = sequelize.define(
  "channel_connection",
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
      type: DataTypes.ENUM("whatsapp", "messenger", "instagram"),
      allowNull: false,
    },
    external_account_id: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    display_name: {
      type: DataTypes.STRING(150),
      allowNull: true,
    },
    encrypted_access_token: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    verify_token: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    is_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["channel", "external_account_id"],
      },
    ],
  },
);
