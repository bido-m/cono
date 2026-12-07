import cloudinary from "../../services/media.config.js";
import config from "../../utils/config.js";
import { verifyMetaSignature } from "../../utils/crypto.js";
import {
  enrichLocationContext,
  unwrapMetaRedirectUrl,
} from "../../utils/location.js";
import {
  handleAiTurn,
  updateMessageDeliveryStatus,
} from "../ai/ai.session.service.js";
import {
  dispatchOutboundMessage,
  sendTypingIndicator,
} from "./channel.dispatcher.js";
import {
  findActiveChannelConnection,
  findConnectionByVerifyToken,
} from "./channel.service.js";

const MEDIA_DOWNLOAD_TIMEOUT_MS = 8000;
const CLOUDINARY_TIMEOUT_MS = 6000;

const cleanMimeType = (mime = "") =>
  String(mime).split(";")[0].trim().toLowerCase();

/**
 * Inspects leading binary magic bytes so mislabeled CDNs (e.g. application/octet-stream, video/mp4)
 * still resolve to the exact audio/image MIME type accepted by Gemini.
 */
export const sniffMediaMimeType = (buffer, expectedKind = null) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  // Images
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return "image/png";
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  const head4 = buffer.subarray(0, 4).toString("ascii");
  if (head4 === "GIF8") return "image/gif";
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return "image/bmp";
  if (head4 === "RIFF" && buffer.length >= 12) {
    const tag = buffer.subarray(8, 12).toString("ascii");
    if (tag === "WEBP") return "image/webp";
    if (tag === "WAVE") return "audio/wav";
  }

  // Audio formats
  if (head4 === "OggS") return "audio/ogg";
  if (head4 === "fLaC") return "audio/flac";
  if (head4 === "#!AM") return "audio/amr";
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return "audio/webm";
  }
  if (buffer.subarray(0, 3).toString("ascii") === "ID3") return "audio/mpeg";
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    // ADTS AAC frame headers have layer bits 00 (0xF0/0xF8/0xF1/0xF9); MP3 has layer != 00
    return (buffer[1] & 0xf6) === 0xf0 ? "audio/aac" : "audio/mpeg";
  }

  // ISO BMFF containers (MP4 / M4A / HEIC)
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
    if (["heic", "heix", "hevc", "mif1", "msf1"].includes(brand)) {
      return "image/heic";
    }
    if (expectedKind !== "image") {
      return brand === "m4a " ? "audio/m4a" : "audio/mp4";
    }
  }

  return null;
};

const coalesceSameTurnMessages = (items = []) => {
  const merged = [];
  for (const item of items) {
    const prev = merged[merged.length - 1];
    const sameSender =
      prev &&
      prev.channel === item.channel &&
      prev.externalAccountId === item.externalAccountId &&
      prev.senderId === item.senderId;

    if (sameSender && (!prev.mediaRef || !item.mediaRef)) {
      prev.text = [prev.text, item.text].filter(Boolean).join("\n");
      prev.mediaRef = item.mediaRef || prev.mediaRef;
      prev.locationCoords = [
        ...(prev.locationCoords || []),
        ...(item.locationCoords || []),
      ];
      prev.externalMessageId = item.externalMessageId || prev.externalMessageId;
      prev.replyToExternalMessageId =
        prev.replyToExternalMessageId || item.replyToExternalMessageId || null;
      prev.customerName = prev.customerName || item.customerName;
    } else {
      merged.push({ ...item });
    }
  }
  return merged;
};

const mapMetaDeliveryStatus = (status) => {
  const allowed = new Set(["sent", "delivered", "read", "failed"]);
  return allowed.has(status) ? status : null;
};

const extractWhatsAppMessage = (msg, externalAccountId, contactsMap) => {
  const senderId = msg.from;
  const customerName = contactsMap.get(senderId) || null;
  let text = "";
  let mediaRef = null;
  const locationCoords = [];

  switch (msg.type) {
    case "text":
      text = msg.text?.body || "";
      break;
    case "interactive":
      text =
        msg.interactive?.button_reply?.title ||
        msg.interactive?.list_reply?.title ||
        "";
      break;
    case "button":
      text = msg.button?.text || msg.button?.payload || "";
      break;
    case "location":
      if (msg.location) {
        const { latitude, longitude, address, name } = msg.location;
        const label = [name, address].filter(Boolean).join(" - ");
        if (latitude != null && longitude != null) {
          locationCoords.push({
            lat: Number(latitude),
            lng: Number(longitude),
            label: label || null,
          });
        }
        text = `موقع العميل على الخريطة: https://maps.google.com/?q=${latitude},${longitude}${label ? ` (${label})` : ""}`;
      }
      break;
    case "audio":
      if (msg.audio?.id) {
        mediaRef = {
          kind: "whatsapp_id",
          expectedKind: "audio",
          id: msg.audio.id,
          mimetype: cleanMimeType(msg.audio.mime_type || "audio/ogg"),
        };
      }
      break;
    case "image":
      if (msg.image?.id) {
        mediaRef = {
          kind: "whatsapp_id",
          expectedKind: "image",
          id: msg.image.id,
          mimetype: cleanMimeType(msg.image.mime_type || "image/jpeg"),
        };
        text = msg.image.caption || "";
      }
      break;
    case "sticker":
      if (msg.sticker?.id) {
        mediaRef = {
          kind: "whatsapp_id",
          expectedKind: "image",
          id: msg.sticker.id,
          mimetype: cleanMimeType(msg.sticker.mime_type || "image/webp"),
        };
      }
      break;
    case "document":
      if (msg.document?.id) {
        const docMime = cleanMimeType(msg.document.mime_type || "");
        if (docMime.startsWith("image/") || docMime.startsWith("audio/")) {
          mediaRef = {
            kind: "whatsapp_id",
            expectedKind: docMime.startsWith("audio/") ? "audio" : "image",
            id: msg.document.id,
            mimetype: docMime,
          };
          text = msg.document.caption || "";
        }
      }
      break;
    default:
      return null;
  }

  if (!text && !mediaRef && locationCoords.length === 0) return null;
  return {
    channel: "whatsapp",
    externalAccountId,
    senderId,
    customerName,
    externalMessageId: msg.id,
    replyToExternalMessageId: msg.context?.id || null,
    text,
    mediaRef,
    locationCoords,
  };
};

const extractPageEvent = (event, channel, externalAccountId) => {
  // Ignore bot/admin echo callbacks so bot never replies to itself
  if (event.message?.is_echo) return null;

  const senderId = event.sender?.id;
  if (!senderId) return null;

  if (event.postback) {
    const text = event.postback.title || event.postback.payload || "";
    return text
      ? {
          channel,
          externalAccountId,
          senderId,
          customerName: null,
          externalMessageId: event.postback.mid || `pb_${senderId}_${event.timestamp}`,
          text,
          mediaRef: null,
          locationCoords: [],
        }
      : null;
  }

  const msg = event.message;
  if (!msg) return null;

  let text = msg.text || "";
  let mediaRef = null;
  const locationCoords = [];
  let hasUnsupportedPin = false;

  for (const att of msg.attachments || []) {
    const rawAttUrl = att.payload?.url ? unwrapMetaRedirectUrl(att.payload.url) : null;
    if (att.type === "location") {
      const lat = att.payload?.coordinates?.lat ?? att.payload?.lat;
      const lng =
        att.payload?.coordinates?.long ??
        att.payload?.coordinates?.lng ??
        att.payload?.long ??
        att.payload?.lng;
      const rawLabel = [att.title || att.payload?.title, att.payload?.address]
        .filter(Boolean)
        .join(" - ");
      const meaningfulLabel =
        rawLabel && !/^(?:pinned\s*location|location|موقع\s*مثبت)$/i.test(rawLabel.trim())
          ? rawLabel
          : "";
      if (lat != null && lng != null) {
        locationCoords.push({
          lat: Number(lat),
          lng: Number(lng),
          label: meaningfulLabel || null,
        });
        text = `${text ? `${text}\n` : ""}موقع العميل: https://maps.google.com/?q=${lat},${lng}${meaningfulLabel ? ` (${meaningfulLabel})` : ""}`;
      } else if (rawAttUrl || meaningfulLabel) {
        text = `${text ? `${text}\n` : ""}موقع العميل: ${[meaningfulLabel, rawAttUrl].filter(Boolean).join(" - ")}`;
      } else {
        hasUnsupportedPin = true;
      }
    } else if (att.type === "share" || att.type === "template" || att.type === "xma") {
      const shareTitle = att.title || att.payload?.title;
      const cleanShareTitle =
        shareTitle && !/^(?:pinned\s*location|location|attachment unavailable)$/i.test(shareTitle.trim())
          ? shareTitle
          : null;
      const shareText = [cleanShareTitle, rawAttUrl]
        .filter(Boolean)
        .join(" - ");
      if (shareText) {
        text = `${text ? `${text}\n` : ""}${shareText}`;
      } else {
        hasUnsupportedPin = true;
      }
    } else if (att.type === "fallback") {
      const fbTitle = att.title || att.payload?.title;
      const cleanTitle =
        fbTitle && !/attachment unavailable|pinned\s*location|location/i.test(fbTitle)
          ? fbTitle
          : null;
      const fbParts = [cleanTitle, rawAttUrl].filter(Boolean).join(" - ");
      if (fbParts) {
        text = `${text ? `${text}\n` : ""}${fbParts}`;
      } else {
        hasUnsupportedPin = true;
      }
    } else if (
      (att.type === "audio" || att.type === "image" || att.type === "file") &&
      att.payload?.url &&
      !mediaRef
    ) {
      mediaRef = {
        kind: "direct_url",
        expectedKind: att.type === "file" ? null : att.type,
        url: att.payload.url,
        messageId: msg.mid,
        mimetype:
          att.type === "audio"
            ? "audio/mp4"
            : att.type === "image"
              ? "image/jpeg"
              : null,
      };
    } else if (!["sticker", "like_heart"].includes(att.type)) {
      const altText = [att.title || att.payload?.title, rawAttUrl]
        .filter((v) => v && !/^(?:pinned\s*location|location)$/i.test(String(v).trim()))
        .join(" - ");
      if (altText) {
        text = `${text ? `${text}\n` : ""}${altText}`;
      } else {
        console.warn("Unhandled page attachment:", att.type, att.payload ? Object.keys(att.payload) : []);
        hasUnsupportedPin = true;
      }
    }
  }

  // Instagram DM strips coordinates on native pinned location shares (is_unsupported / empty fallback)
  if (!text && !mediaRef && locationCoords.length === 0 && (msg.is_unsupported || hasUnsupportedPin)) {
    text = "[أرسل العميل موقعاً مثبتاً أو مرفقاً لم تشارك المنصة إحداثياته]";
  }

  if (!text && !mediaRef && locationCoords.length === 0) return null;
  return {
    channel,
    externalAccountId,
    senderId,
    customerName: null,
    externalMessageId: msg.mid,
    replyToExternalMessageId: msg.reply_to?.mid || null,
    text,
    mediaRef,
    locationCoords,
  };
};

/**
 * Pure payload normalizer for Meta Cloud/Graph webhooks (WhatsApp, Messenger, Instagram).
 * Separates user messages from read/delivery status callbacks so both can be processed appropriately.
 */
export const normalizeMetaWebhookPayload = (body = {}) => {
  const messages = [];
  const statuses = [];

  if (body.object === "whatsapp_business_account") {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const externalAccountId = value.metadata?.phone_number_id;
        if (!externalAccountId) continue;

        const contactsMap = new Map(
          (value.contacts || []).map((c) => [c.wa_id, c.profile?.name]),
        );

        for (const st of value.statuses || []) {
          const delivery_status = mapMetaDeliveryStatus(st.status);
          if (st.id && delivery_status) {
            statuses.push({
              externalMessageId: st.id,
              delivery_status,
              delivery_error: st.errors?.[0]?.message || null,
            });
          }
        }

        for (const msg of value.messages || []) {
          const parsed = extractWhatsAppMessage(
            msg,
            externalAccountId,
            contactsMap,
          );
          if (parsed) messages.push(parsed);
        }
      }
    }
    return { messages, statuses };
  }

  if (body.object === "page" || body.object === "instagram") {
    const channel = body.object === "instagram" ? "instagram" : "messenger";
    for (const entry of body.entry || []) {
      const externalAccountId = entry.id;
      if (!externalAccountId) continue;

      for (const event of entry.messaging || []) {
        if (event.delivery?.mids) {
          for (const mid of event.delivery.mids) {
            statuses.push({
              externalMessageId: mid,
              delivery_status: "delivered",
              delivery_error: null,
            });
          }
        }

        if (event.read?.mid) {
          statuses.push({
            externalMessageId: event.read.mid,
            delivery_status: "read",
            delivery_error: null,
          });
        }

        const parsed = extractPageEvent(event, channel, externalAccountId);
        if (parsed) messages.push(parsed);
      }
    }
  }

  return { messages: coalesceSameTurnMessages(messages), statuses };
};

const isFacebookGraphUrl = (rawUrl) => {
  try {
    return new URL(rawUrl).hostname === "graph.facebook.com";
  } catch {
    return false;
  }
};

const isTextContentType = (res) =>
  cleanMimeType(res.headers.get("content-type") || "").startsWith("text/");

const fetchBinary = async (url, { accessToken = null } = {}) => {
  const headers = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return await fetch(url, {
    headers,
    signal: AbortSignal.timeout(MEDIA_DOWNLOAD_TIMEOUT_MS),
  });
};

const resolveAttachmentFallbackUrl = async (messageId, accessToken) => {
  if (!messageId || !accessToken) return null;
  const res = await fetch(
    `https://graph.facebook.com/${config.META_GRAPH_VERSION}/${messageId}/attachments`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(MEDIA_DOWNLOAD_TIMEOUT_MS),
    },
  );
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  const att = body?.data?.[0];
  return (
    att?.audio_data?.url ||
    att?.image_data?.url ||
    att?.file_url ||
    att?.url ||
    null
  );
};

export const downloadMetaMedia = async (mediaRef, accessToken) => {
  if (!mediaRef || !accessToken) return null;

  try {
    let downloadUrl = mediaRef.url;
    let resolvedMime = mediaRef.mimetype;
    let sendBearer = mediaRef.kind === "whatsapp_id";

    if (mediaRef.kind === "whatsapp_id") {
      const metaRes = await fetch(
        `https://graph.facebook.com/${config.META_GRAPH_VERSION}/${mediaRef.id}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(MEDIA_DOWNLOAD_TIMEOUT_MS),
        },
      );
      if (!metaRes.ok) {
        console.error("WhatsApp media lookup failed:", metaRes.status);
        return null;
      }
      const metaData = await metaRes.json();
      downloadUrl = metaData?.url;
      if (metaData?.mime_type) {
        resolvedMime = cleanMimeType(metaData.mime_type);
      }
    } else if (downloadUrl) {
      sendBearer = isFacebookGraphUrl(downloadUrl);
    }

    if (!downloadUrl) return null;

    let fileRes = await fetchBinary(downloadUrl, {
      accessToken: sendBearer ? accessToken : null,
    });

    // Edge CDN (e.g. lookaside.fbsbx.com) may reject or return an HTML gate; retry via Graph attachment API
    if (
      (!fileRes.ok || isTextContentType(fileRes)) &&
      mediaRef.kind === "direct_url" &&
      mediaRef.messageId
    ) {
      const fallbackUrl = await resolveAttachmentFallbackUrl(
        mediaRef.messageId,
        accessToken,
      );
      if (fallbackUrl) {
        fileRes = await fetchBinary(fallbackUrl, {
          accessToken: isFacebookGraphUrl(fallbackUrl) ? accessToken : null,
        });
      }
    }

    if (!fileRes.ok) {
      console.error("Meta media binary fetch failed:", fileRes.status);
      return null;
    }

    const headerMime = cleanMimeType(fileRes.headers.get("content-type") || "");
    if (headerMime.startsWith("text/")) {
      console.error("Meta media returned non-binary content-type:", headerMime);
      return null;
    }

    const arrayBuf = await fileRes.arrayBuffer();
    if (!arrayBuf.byteLength) return null;

    const buffer = Buffer.from(arrayBuf);
    const sniffedMime = sniffMediaMimeType(buffer, mediaRef.expectedKind);
    if (sniffedMime) {
      resolvedMime = sniffedMime;
    } else if (headerMime.startsWith("audio/") || headerMime.startsWith("image/")) {
      resolvedMime = headerMime;
    } else if (headerMime === "video/mp4" && mediaRef.expectedKind === "audio") {
      resolvedMime = "audio/mp4";
    }

    if (
      !resolvedMime ||
      (!resolvedMime.startsWith("audio/") && !resolvedMime.startsWith("image/"))
    ) {
      console.warn("Unsupported Meta media MIME type:", headerMime || resolvedMime);
      return null;
    }

    return { buffer, mimetype: resolvedMime };
  } catch (error) {
    console.error("Meta media download error:", error?.message || error);
    return null;
  }
};

const uploadBufferToCloudinarySafe = (buffer, mimetype) => {
  if (!buffer || !config.CLOUDINARY_CLOUD_NAME) {
    return Promise.resolve(null);
  }

  const uploadPromise = new Promise((resolve) => {
    const resourceType = mimetype?.startsWith("audio/") ? "video" : "image";
    const stream = cloudinary.uploader.upload_stream(
      { folder: "cono-inbox", resource_type: resourceType },
      (err, result) => {
        if (err) {
          console.error("Cloudinary inbox upload error:", err.message);
          return resolve(null);
        }
        return resolve(result?.secure_url || null);
      },
    );
    stream.end(buffer);
  });

  const timeoutPromise = new Promise((resolve) =>
    setTimeout(() => resolve(null), CLOUDINARY_TIMEOUT_MS),
  );

  return Promise.race([uploadPromise, timeoutPromise]);
};

const processIncomingMessage = async (item) => {
  const conn = await findActiveChannelConnection({
    channel: item.channel,
    externalAccountId: item.externalAccountId,
  });

  if (!conn) {
    console.warn(
      `No active channel connection for ${item.channel}:${item.externalAccountId}`,
    );
    return;
  }

  let media = null;
  let mediaUploadPromise = null;

  if (item.mediaRef) {
    media = await downloadMetaMedia(item.mediaRef, conn.access_token);
    if (media?.buffer) {
      mediaUploadPromise = uploadBufferToCloudinarySafe(
        media.buffer,
        media.mimetype,
      );
    } else if (!item.text?.trim()) {
      console.warn(
        `Unable to download media for ${item.channel}:${item.externalMessageId}`,
      );
      await dispatchOutboundMessage({
        channel: item.channel,
        externalAccountId: item.externalAccountId,
        aiConfigId: conn.ai_config_id,
        externalUserId: item.senderId,
        text: "عذراً، تعذر تحميل المقطع الصوتي أو الصورة. من فضلك أعد إرسالها أو اكتب طلبك نصياً وسأساعدك فوراً.",
      });
      return;
    }
  }

  const enrichedText = await enrichLocationContext({
    text: item.text,
    coordsList: item.locationCoords,
  });

  const turn = await handleAiTurn({
    message: enrichedText,
    media,
    mediaUploadPromise,
    sessionId: item.senderId,
    externalMessageId: item.externalMessageId,
    replyToExternalMessageId: item.replyToExternalMessageId || null,
    customerName: item.customerName,
    businessSlug: conn.aiConfig?.slug || "default",
    mode: "customer",
    channel: item.channel,
    onProcessingStart: () =>
      sendTypingIndicator({
        channel: item.channel,
        externalAccountId: item.externalAccountId,
        aiConfigId: conn.ai_config_id,
        externalUserId: item.senderId,
        messageId: item.externalMessageId,
      }),
  });

  if (turn.skipped || !turn.reply) return;

  const dispatch = await dispatchOutboundMessage({
    channel: item.channel,
    externalAccountId: item.externalAccountId,
    aiConfigId: conn.ai_config_id,
    externalUserId: item.senderId,
    text: turn.reply,
    attachments: turn.attachments || [],
  });

  if (turn.assistant_message_id) {
    await updateMessageDeliveryStatus({
      messageId: turn.assistant_message_id,
      delivery_status: dispatch.delivery_status,
      delivery_error: dispatch.delivery_error,
      newExternalMessageId: dispatch.external_message_id,
    });
  }
};

export const verifyMetaWebhook = async (req, res, next) => {
  try {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (mode !== "subscribe" || !token) {
      return res.sendStatus(403);
    }

    if (config.META_VERIFY_TOKEN && token === config.META_VERIFY_TOKEN) {
      return res.status(200).send(String(challenge || ""));
    }

    const conn = await findConnectionByVerifyToken(token);
    if (conn) {
      return res.status(200).send(String(challenge || ""));
    }

    return res.sendStatus(403);
  } catch (error) {
    next(error);
  }
};

export const handleMetaWebhook = async (req, res) => {
  const sigHeader = req.headers["x-hub-signature-256"];
  if (config.META_APP_SECRET) {
    if (!verifyMetaSignature(req.rawBody, sigHeader)) {
      return res.sendStatus(403);
    }
  } else if (config.NODE_ENV === "production") {
    console.error("META_APP_SECRET is required in production to verify webhooks");
    return res.sendStatus(403);
  }

  try {
    const { messages, statuses } = normalizeMetaWebhookPayload(req.body);

    // Process status updates (✓ / ✓✓ / read / failed) and incoming messages concurrently & isolated
    const results = await Promise.allSettled([
      ...statuses.map((st) => updateMessageDeliveryStatus(st)),
      ...messages.map((msg) => processIncomingMessage(msg)),
    ]);

    for (const r of results) {
      if (r.status === "rejected") {
        console.error(
          "Meta webhook task failed:",
          r.reason?.message || r.reason,
        );
      }
    }

    return res.status(200).send("EVENT_RECEIVED");
  } catch (error) {
    console.error("Meta webhook processing error:", error?.message || error);
    return res.status(200).send("EVENT_RECEIVED");
  }
};
