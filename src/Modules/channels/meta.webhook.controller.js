import cloudinary from "../../services/media.config.js";
import config from "../../utils/config.js";
import { verifyMetaSignature } from "../../utils/crypto.js";
import {
  handleAiTurn,
  updateMessageDeliveryStatus,
} from "../ai/ai.session.service.js";
import { dispatchOutboundMessage } from "./channel.dispatcher.js";
import {
  findActiveChannelConnection,
  findConnectionByVerifyToken,
} from "./channel.service.js";

const MEDIA_DOWNLOAD_TIMEOUT_MS = 8000;
const CLOUDINARY_TIMEOUT_MS = 6000;

const cleanMimeType = (mime = "") =>
  String(mime).split(";")[0].trim().toLowerCase();

const mapMetaDeliveryStatus = (status) => {
  const allowed = new Set(["sent", "delivered", "read", "failed"]);
  return allowed.has(status) ? status : null;
};

const extractWhatsAppMessage = (msg, externalAccountId, contactsMap) => {
  const senderId = msg.from;
  const customerName = contactsMap.get(senderId) || null;
  let text = "";
  let mediaRef = null;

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
        text = `موقع العميل على الخريطة: https://maps.google.com/?q=${latitude},${longitude}${label ? ` (${label})` : ""}`;
      }
      break;
    case "audio":
      if (msg.audio?.id) {
        mediaRef = {
          kind: "whatsapp_id",
          id: msg.audio.id,
          mimetype: cleanMimeType(msg.audio.mime_type || "audio/ogg"),
        };
      }
      break;
    case "image":
      if (msg.image?.id) {
        mediaRef = {
          kind: "whatsapp_id",
          id: msg.image.id,
          mimetype: cleanMimeType(msg.image.mime_type || "image/jpeg"),
        };
        text = msg.image.caption || "";
      }
      break;
    default:
      return null;
  }

  if (!text && !mediaRef) return null;
  return {
    channel: "whatsapp",
    externalAccountId,
    senderId,
    customerName,
    externalMessageId: msg.id,
    text,
    mediaRef,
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
        }
      : null;
  }

  const msg = event.message;
  if (!msg) return null;

  let text = msg.text || "";
  let mediaRef = null;

  for (const att of msg.attachments || []) {
    if (att.type === "location" && att.payload?.coordinates) {
      const { lat, long } = att.payload.coordinates;
      text = `${text ? `${text}\n` : ""}موقع العميل: https://maps.google.com/?q=${lat},${long}`;
    } else if (
      (att.type === "audio" || att.type === "image") &&
      att.payload?.url &&
      !mediaRef
    ) {
      mediaRef = {
        kind: "direct_url",
        url: att.payload.url,
        messageId: msg.mid,
        mimetype: att.type === "audio" ? "audio/mp4" : "image/jpeg",
      };
    }
  }

  if (!text && !mediaRef) return null;
  return {
    channel,
    externalAccountId,
    senderId,
    customerName: null,
    externalMessageId: msg.mid,
    text,
    mediaRef,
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

  return { messages, statuses };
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

    if (headerMime.startsWith("audio/") || headerMime.startsWith("image/")) {
      resolvedMime = headerMime;
    } else if (headerMime === "video/mp4" && resolvedMime?.startsWith("audio/")) {
      resolvedMime = "audio/mp4";
    }

    const arrayBuf = await fileRes.arrayBuffer();
    if (!arrayBuf.byteLength) return null;

    return {
      buffer: Buffer.from(arrayBuf),
      mimetype: resolvedMime,
    };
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

  const turn = await handleAiTurn({
    message: item.text,
    media,
    mediaUploadPromise,
    sessionId: item.senderId,
    externalMessageId: item.externalMessageId,
    customerName: item.customerName,
    businessSlug: conn.aiConfig?.slug || "default",
    mode: "customer",
    channel: item.channel,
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
