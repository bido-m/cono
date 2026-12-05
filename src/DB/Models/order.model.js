import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const orderModel = sequelize.define(
  "order",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    tracking_code: {
      type: DataTypes.STRING(20),
      allowNull: false,
      unique: true,
    },
    source: {
      type: DataTypes.ENUM(
        "web",
        "whatsapp",
        "messenger",
        "instagram",
        "in_branch",
      ),
      defaultValue: "web",
      allowNull: false,
    },
    branch_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    order_type: {
      type: DataTypes.ENUM("delivery", "pickup"),
      allowNull: false,
    },
    full_name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    phone: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    reserve_phone: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    address_details: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    delivery_zone_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    kitchen_notes: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    order_status: {
      type: DataTypes.ENUM(
        "received",
        "in preparation",
        "out for delivery",
        "delivered",
        "cancelled",
      ),
      defaultValue: "received",
      allowNull: false,
    },
    subtotal: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
    },
    discount_amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
    },
    delivery_fee: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
    },
    total_amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0,
    },
  },
  {
    timestamps: true,
  },
);
