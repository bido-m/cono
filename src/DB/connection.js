import { Sequelize } from "sequelize";
import pg from "pg";
import "dotenv/config";

export const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: "postgres",
  dialectModule: pg,
  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: true,
    },
  },
  pool: {
    max: 5,
    min: 0,
    idle: 10000,
    acquire: 15000,
  },
  logging: false,
});

export const DBconn = async () => {
  try {
    await sequelize.authenticate();
    console.log("DB Authenticated Successfully");
  } catch (err) {
    console.error("Failed to connect or sync DB:", err);
  }
};
