import { Op } from "sequelize";
import { channelConnectionModel } from "../../DB/Models/channelConnection.model.js";
import { aiConfigModel } from "../../DB/Models/aiConfig.model.js";
import { AppError } from "../../utils/AppError.js";
import { decryptSecret, encryptSecret } from "../../utils/crypto.js";
import { delCacheByPrefix, withCache } from "../../utils/ttlCache.js";

const CHANNEL_CACHE_TTL_MS = 60_000;

export const sanitizeConnection = (row) => {
  if (!row) return null;
  const json = typeof row.toJSON === "function" ? row.toJSON() : row;
  const { encrypted_access_token, ...safeFields } = json;
  return {
    ...safeFields,
    has_token: Boolean(encrypted_access_token),
  };
};

/**
 * Resolves an active channel connection (with decrypted token) using in-memory cache.
 */
export const findActiveChannelConnection = async ({
  channel,
  externalAccountId = null,
  aiConfigId = null,
} = {}) => {
  if (!channel || channel === "web") return null;

  const cacheKey = `ch:${channel}:${externalAccountId || aiConfigId || "default"}`;
  return await withCache(cacheKey, CHANNEL_CACHE_TTL_MS, async () => {
    const where = { channel, is_active: true };
    if (externalAccountId) {
      where.external_account_id = String(externalAccountId);
    } else if (aiConfigId) {
      where[Op.or] = [{ ai_config_id: aiConfigId }, { ai_config_id: null }];
    }

    const row = await channelConnectionModel.findOne({
      where,
      include: [
        {
          model: aiConfigModel,
          as: "aiConfig",
          attributes: ["id", "slug", "is_active"],
        },
      ],
      order: [
        ["ai_config_id", "ASC"],
        ["updatedAt", "DESC"],
      ],
    });

    if (!row) return null;
    const json = row.toJSON();
    return {
      ...json,
      access_token: decryptSecret(json.encrypted_access_token),
    };
  });
};

export const findConnectionByVerifyToken = async (verifyToken) => {
  if (!verifyToken) return null;
  return await channelConnectionModel.findOne({
    where: { verify_token: String(verifyToken), is_active: true },
    attributes: ["id", "channel", "external_account_id"],
  });
};

export const upsertChannelConnectionService = async (payload = {}) => {
  const {
    ai_config_id = null,
    channel,
    external_account_id,
    display_name = null,
    access_token,
    verify_token,
    is_active = true,
  } = payload;

  if (ai_config_id) {
    const cfg = await aiConfigModel.findByPk(ai_config_id, {
      attributes: ["id"],
    });
    if (!cfg) throw new AppError(404, "إعداد الذكاء الاصطناعي المحدد غير موجود");
  }

  const existing = await channelConnectionModel.findOne({
    where: { channel, external_account_id: String(external_account_id).trim() },
  });

  if (!existing) {
    if (!access_token || !verify_token) {
      throw new AppError(400, "access_token و verify_token مطلوبين عند ربط قناة جديدة");
    }
    const created = await channelConnectionModel.create({
      ai_config_id,
      channel,
      external_account_id: String(external_account_id).trim(),
      display_name,
      encrypted_access_token: encryptSecret(access_token),
      verify_token,
      is_active,
    });
    delCacheByPrefix("ch:");
    return sanitizeConnection(created);
  }

  existing.set({
    ...(ai_config_id !== undefined && { ai_config_id }),
    ...(display_name !== undefined && { display_name }),
    ...(access_token && { encrypted_access_token: encryptSecret(access_token) }),
    ...(verify_token && { verify_token }),
    ...(is_active !== undefined && { is_active }),
  });

  await existing.save();
  delCacheByPrefix("ch:");
  return sanitizeConnection(existing);
};

export const listChannelConnectionsService = async () => {
  const rows = await channelConnectionModel.findAll({
    include: [
      {
        model: aiConfigModel,
        as: "aiConfig",
        attributes: ["id", "slug", "business_name"],
      },
    ],
    order: [["createdAt", "DESC"]],
  });
  return rows.map(sanitizeConnection);
};

export const toggleChannelConnectionService = async (id, is_active) => {
  const row = await channelConnectionModel.findByPk(id);
  if (!row) throw new AppError(404, "اتصال القناة غير موجود");
  row.is_active = Boolean(is_active);
  await row.save();
  delCacheByPrefix("ch:");
  return sanitizeConnection(row);
};
