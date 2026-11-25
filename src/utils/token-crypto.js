const crypto = require("crypto");

const env = require("../config/env");

const ALGORITHM = "aes-256-gcm";

function getKey() {
  const key = process.env.MOODLE_TOKEN_ENCRYPTION_KEY;

  if (!key || !/^[0-9a-f]{64}$/i.test(key)) {
    throw new Error(
      "MOODLE_TOKEN_ENCRYPTION_KEY must be 64 hex characters"
    );
  }

  return Buffer.from(key, "hex");
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    ALGORITHM,
    getKey(),
    iv
  );

  let encrypted = cipher.update(token, "utf8", "hex");
  encrypted += cipher.final("hex");

  return {
    encryptedToken: encrypted,
    tokenIv: iv.toString("hex"),
    tokenTag: cipher.getAuthTag().toString("hex"),
  };
}

function decryptToken(data) {
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getKey(),
    Buffer.from(data.tokenIv, "hex")
  );

  decipher.setAuthTag(
    Buffer.from(data.tokenTag, "hex")
  );

  let decrypted = decipher.update(
    data.encryptedToken,
    "hex",
    "utf8"
  );

  decrypted += decipher.final("utf8");

  return decrypted;
}

module.exports = {
  encryptToken,
  decryptToken,
};
