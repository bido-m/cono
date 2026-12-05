import crypto from "node:crypto";
import config from "./config.js";

const PUSHER_TIMEOUT_MS = 3000;

/**
 * Emits a real-time event to Pusher via REST API using Node built-ins.
 * Silently skips or logs on failure so core requests are never blocked.
 */
export const emitInboxEvent = async (
  eventName,
  data,
  channelName = "inbox-updates",
) => {
  const { PUSHER_APP_ID, PUSHER_KEY, PUSHER_SECRET, PUSHER_CLUSTER } = config;
  if (!PUSHER_APP_ID || !PUSHER_KEY || !PUSHER_SECRET || !PUSHER_CLUSTER) {
    return { sent: false, skipped: true };
  }

  try {
    const body = JSON.stringify({
      name: eventName,
      channels: [channelName],
      data: JSON.stringify(data),
    });

    const bodyMd5 = crypto.createHash("md5").update(body).digest("hex");
    const timestamp = Math.floor(Date.now() / 1000);
    const path = `/apps/${PUSHER_APP_ID}/events`;
    const queryString = `auth_key=${PUSHER_KEY}&auth_timestamp=${timestamp}&auth_version=1.0&body_md5=${bodyMd5}`;
    const stringToSign = `POST\n${path}\n${queryString}`;
    const signature = crypto
      .createHmac("sha256", PUSHER_SECRET)
      .update(stringToSign)
      .digest("hex");

    const url = `https://api-${PUSHER_CLUSTER}.pusher.com${path}?${queryString}&auth_signature=${signature}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(PUSHER_TIMEOUT_MS),
    });

    if (!res.ok) {
      console.error("Pusher emit failed:", res.status);
      return { sent: false, status: res.status };
    }
    return { sent: true };
  } catch (error) {
    console.error("Pusher emit error (non-blocking):", error?.message || error);
    return { sent: false, error: error?.message };
  }
};
