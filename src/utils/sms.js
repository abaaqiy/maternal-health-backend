// src/utils/sms.js — Termii version
const TERMII_API_KEY = process.env.TERMII_API_KEY;
const TERMII_SENDER_ID = process.env.TERMII_SENDER_ID || "MamaCare";
const TERMII_URL = "https://api.ng.termii.com/api/sms/send";

export const sendSms = async (toPhone, otp, purpose) => {
  if (!TERMII_API_KEY) {
    console.log(`[SMS-DEV] To ${toPhone}: Your MamaCare+ code is ${otp}`);
    return true;
  }

  const message =
    purpose === "RESET_PASSWORD"
      ? `Your MamaCare+ password reset code is ${otp}. Expires in 15 minutes.`
      : `Your MamaCare+ verification code is ${otp}. Expires in 10 minutes.`;

  try {
    const response = await fetch(TERMII_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: toPhone,
        from: TERMII_SENDER_ID,
        sms: message,
        type: "plain",
        channel: "dnd",        // ← Use DND for OTPs (bypasses Do-Not-Disturb)
        api_key: TERMII_API_KEY,
      }),
    });

    const data = await response.json();
    if (data.code === "ok") {
      console.log(`[SMS] Sent to ${toPhone} via Termii`);
      return true;
    }
    console.error("[SMS] Termii error:", data.message);
    return false;
  } catch (err) {
    console.error("[SMS] Termii request failed:", err.message);
    return false;
  }
};