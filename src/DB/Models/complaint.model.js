import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const complaintModel = sequelize.define(
  "complaint",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    ticket_code: {
      type: DataTypes.STRING(20),
      allowNull: false,
      unique: true,
    },
    branch_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    order_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    source: {
      type: DataTypes.ENUM("web", "whatsapp", "messenger", "instagram"),
      defaultValue: "web",
      allowNull: false,
    },
    customer_name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    phone: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    category: {
      type: DataTypes.STRING(50),
      defaultValue: "other",
      allowNull: false,
    },
    priority: {
      type: DataTypes.ENUM("low", "medium", "high", "urgent"),
      defaultValue: "medium",
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("open", "in_review", "resolved", "escalated", "closed"),
      defaultValue: "open",
      allowNull: false,
    },
    resolution_note: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    timestamps: true,
  },
);
