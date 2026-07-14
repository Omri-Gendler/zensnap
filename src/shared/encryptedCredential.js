import { DEFAULT_ANTHROPIC_MODEL } from "./config.js";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

export async function decryptTeamCredential({ encryptedCredential, password }) {
  if (!encryptedCredential?.enabled) {
    throw new Error("Team credential is not configured in this extension build.");
  }

  if (!password) {
    throw new Error("Enter the team password to sign in.");
  }

  const salt = base64ToBytes(encryptedCredential.salt);
  const iv = base64ToBytes(encryptedCredential.iv);
  const ciphertext = base64ToBytes(encryptedCredential.ciphertext);
  const key = await deriveKey(password, salt, encryptedCredential.iterations);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);

  return TEXT_DECODER.decode(plaintext);
}

export async function encryptTeamCredential({ apiKey, password, iterations = 250000, salt, iv }) {
  if (!apiKey || !password) {
    throw new Error("API key and password are required.");
  }

  const saltBytes = salt || crypto.getRandomValues(new Uint8Array(16));
  const ivBytes = iv || crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, saltBytes, iterations);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes },
    key,
    TEXT_ENCODER.encode(apiKey)
  );

  return {
    enabled: true,
    provider: "anthropic",
    model: DEFAULT_ANTHROPIC_MODEL,
    kdf: "PBKDF2-SHA-256",
    iterations,
    salt: bytesToBase64(saltBytes),
    iv: bytesToBase64(ivBytes),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext))
  };
}

async function deriveKey(password, salt, iterations) {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    TEXT_ENCODER.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256"
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function base64ToBytes(base64) {
  if (!base64) {
    return new Uint8Array();
  }

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
