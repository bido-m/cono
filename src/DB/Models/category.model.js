import { DataTypes } from "sequelize";
import { sequelize } from "../connection.js";

export const categoryModel = sequelize.define(
  "category",
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
    },
    branch_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
  },
  {
    timestamps: true,
  },
);
