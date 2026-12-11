import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomInt } from "node:crypto";

const VERSION = "v1.";
const AAD = Buffer.from("secret-santa/result/v1");
const NONCE_SIZE = 12;
const TAG_SIZE = 16;
const MAX_TOKEN = 4096;
const MAX_NAME = 100;
const MAX_DRAW_NAME = 120;
const MAX_PARTICIPANTS = 100;

function encryptionKey() {
  // Reuse a private runtime secret by name without ever exposing it to Vite.
  const name = process.env.SECRET_SANTA_KEY_ENV ?? "SECRET_SANTA_SECRET";
  const secret = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^VITE_/i.test(name)
    ? process.env[name]
    : undefined;
  if (!secret || Buffer.byteLength(secret.trim()) < 32) {
    throw new Error("A strong server-side secret is required");
  }
  return Buffer.from(hkdfSync("sha256", secret, "secret-santa", AAD, 32));
}

function encrypt(result, key) {
  const nonce = randomBytes(NONCE_SIZE);
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_SIZE });
  cipher.setAAD(AAD);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(result), "utf8"), cipher.final()]);
  return VERSION + Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function cleanText(value, limit) {
  if (typeof value !== "string") return "";
  const clean = value.trim();
  return clean.length <= limit ? clean : "";
}

function decrypt(token, key) {
  const encoded = token.slice(VERSION.length);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error("Malformed link");
  const bytes = Buffer.from(encoded, "base64url");
  if (bytes.length <= NONCE_SIZE + TAG_SIZE || bytes.toString("base64url") !== encoded) {
    throw new Error("Malformed link");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, NONCE_SIZE), {
    authTagLength: TAG_SIZE,
  });
  decipher.setAAD(AAD);
  decipher.setAuthTag(bytes.subarray(NONCE_SIZE, NONCE_SIZE + TAG_SIZE));
  const plaintext = Buffer.concat([decipher.update(bytes.subarray(NONCE_SIZE + TAG_SIZE)), decipher.final()]);
  const { drawName, giver, receiver } = JSON.parse(plaintext.toString("utf8"));
  if (!cleanText(drawName, MAX_DRAW_NAME) || !cleanText(giver, MAX_NAME) || !cleanText(receiver, MAX_NAME)) {
    throw new Error("Invalid result");
  }
  return { drawName, giver, receiver };
}

function drawReceivers(participants) {
  // Fisher–Yates + rejection gives an unbiased draw among all no-self permutations.
  for (let attempt = 0; attempt < 100; attempt++) {
    const receivers = [...participants];
    for (let i = receivers.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [receivers[i], receivers[j]] = [receivers[j], receivers[i]];
    }
    if (receivers.every((name, i) => name !== participants[i])) return receivers;
  }
  throw new Error("Could not draw a valid permutation");
}

function json(status, data, extra = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}

export default async function santa(request) {
  if (request.method !== "POST") return json(405, { error: "Método não permitido." }, { Allow: "POST" });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json(415, { error: "Formato inválido." });
  }
  let body;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 128 * 1024) return json(413, { error: "Requisição muito grande." });
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "Requisição inválida." });
  }

  if (body?.action === "draw") {
    const drawName = cleanText(body.drawName, MAX_DRAW_NAME);
    if (!drawName) return json(400, { error: "Digite um nome para o sorteio (até 120 caracteres)." });
    if (!Array.isArray(body.participants) || body.participants.length < 3 || body.participants.length > MAX_PARTICIPANTS) {
      return json(400, { error: "Informe de 3 a 100 participantes." });
    }
    const participants = body.participants.map((name) => cleanText(name, MAX_NAME));
    if (participants.some((name) => !name)) {
      return json(400, { error: "Cada participante precisa de um nome de até 100 caracteres." });
    }
    const names = new Set(participants.map((name) => name.normalize("NFC").toLocaleLowerCase("pt-BR")));
    if (names.size !== participants.length) {
      return json(400, { error: "Use nomes diferentes para cada participante." });
    }
    try {
      const key = encryptionKey();
      const receivers = drawReceivers(participants);
      return json(200, {
        links: participants.map((giver, i) => ({
          name: giver,
          token: encrypt({ drawName, giver, receiver: receivers[i] }, key),
        })),
      });
    } catch {
      return json(503, { error: "Não foi possível realizar o sorteio agora. Tente novamente mais tarde." });
    }
  }

  if (body?.action === "result") {
    const { token } = body;
    const invalid = () => json(400, { error: "Link de resultado inválido ou indisponível." });
    if (typeof token !== "string" || !token.startsWith(VERSION) || token.length > MAX_TOKEN) return invalid();
    let key;
    try {
      key = encryptionKey();
    } catch {
      return json(503, { error: "Resultado temporariamente indisponível. Tente novamente mais tarde." });
    }
    try {
      return json(200, decrypt(token, key));
    } catch {
      return invalid();
    }
  }

  return json(400, { error: "Requisição inválida." });
}
