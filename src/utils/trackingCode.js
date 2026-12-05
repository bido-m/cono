import { QueryTypes } from "sequelize";
import { sequelize } from "../DB/connection.js";

/**
 * Generates an atomic prefixed sequential code from a PostgreSQL sequence.
 * @param {string} sequenceName
 * @param {string} prefix - Prefix such as "ORD-" or "CMP-".
 * @param {object} [options]
 * @param {import("sequelize").Transaction} [options.transaction]
 * @returns {Promise<string>}
 */
export const nextPrefixedCode = async (
  sequenceName,
  prefix,
  { transaction } = {},
) => {
  const [row] = await sequelize.query(`SELECT nextval(:seq) AS num`, {
    replacements: { seq: sequenceName },
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });
  return `${prefix}${row.num}`;
};

/**
 * Normalizes a human-entered code into UPPERCASE PREFIX + number (e.g. "1001" -> "ORD-1001").
 * @param {string} rawCode
 * @param {string} prefix - Prefix ending with "-", e.g. "ORD-" or "CMP-".
 * @returns {string}
 */
export const normalizePrefixedCode = (rawCode, prefix) => {
  if (typeof rawCode !== "string") return "";
  const cleaned = rawCode.trim().replace(/^#+/, "").toUpperCase();
  if (!cleaned) return "";
  if (cleaned.startsWith(prefix)) return cleaned;

  const barePrefix = prefix.replace(/-$/, "");
  if (
    cleaned.startsWith(barePrefix) &&
    /^\d+$/.test(cleaned.slice(barePrefix.length))
  ) {
    return `${prefix}${cleaned.slice(barePrefix.length)}`;
  }

  return /^\d+$/.test(cleaned) ? `${prefix}${cleaned}` : cleaned;
};
