import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beforeEach, after, test } from "node:test";
import santa from "../netlify/functions/santa.mjs";

const secret = randomBytes(32).toString("hex");
const envKeys = ["SECRET_SANTA_SECRET", "SECRET_SANTA_KEY_ENV", "EXISTING_APP_SECRET", "VITE_UNSAFE"];
const oldEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
beforeEach(() => {
  for (const key of envKeys) delete process.env[key];
  process.env.SECRET_SANTA_SECRET = secret;
});
after(() => {
  for (const key of envKeys) {
    if (oldEnv[key] === undefined) delete process.env[key];
    else process.env[key] = oldEnv[key];
  }
});

const payload = { action: "draw", drawName: " Natal 🎄 ", participants: [" João ", "Bia", "Cacá", "Dani"] };

function post(body) {
  return santa(new Request("https://santa.example/.netlify/functions/santa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function draw() {
  const response = await post(payload);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()).links;
}

test("every URL reveals exactly one distinct assignment, with no self-draw", async () => {
  const links = await draw();
  assert.deepEqual(links.map(({ name }) => name), ["João", "Bia", "Cacá", "Dani"]);
  const receivers = [];
  for (const { name, token } of links) {
    assert.match(token, /^v1\.[A-Za-z0-9_-]+$/);
    assert.ok(!Buffer.from(token.slice(3), "base64url").includes(Buffer.from("Natal 🎄")));
    const response = await post({ action: "result", token });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ["drawName", "giver", "receiver"]);
    assert.equal(data.drawName, "Natal 🎄");
    assert.equal(data.giver, name);
    assert.notEqual(data.receiver, name);
    receivers.push(data.receiver);
  }
  assert.deepEqual(receivers.sort(), links.map(({ name }) => name).sort());
});

test("fresh nonces, modified tokens and old link IDs", async () => {
  const [{ token }] = await draw();
  const [{ token: next }] = await draw();
  const bytes = Buffer.from(token.slice(3), "base64url");
  assert.notDeepEqual(bytes.subarray(0, 12), Buffer.from(next.slice(3), "base64url").subarray(0, 12));
  bytes[bytes.length - 1] ^= 1;
  for (const invalid of ["v1." + bytes.toString("base64url"), token + "=", "v2." + token.slice(3), "result_old", "v1.", null]) {
    const response = await post({ action: "result", token: invalid });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "Link de resultado inválido ou indisponível." });
  }
});

test("uses an existing private secret by its original name", async () => {
  delete process.env.SECRET_SANTA_SECRET;
  process.env.SECRET_SANTA_KEY_ENV = "EXISTING_APP_SECRET";
  process.env.EXISTING_APP_SECRET = secret;
  const [{ token }] = await draw();
  assert.equal((await post({ action: "result", token })).status, 200);
  process.env.EXISTING_APP_SECRET = randomBytes(32).toString("hex");
  assert.equal((await post({ action: "result", token })).status, 400);
});

test("fails closed without a suitable private secret", async () => {
  delete process.env.SECRET_SANTA_SECRET;
  assert.equal((await post(payload)).status, 503);
  process.env.SECRET_SANTA_SECRET = "short";
  assert.equal((await post(payload)).status, 503);
  process.env.SECRET_SANTA_KEY_ENV = "VITE_UNSAFE";
  process.env.VITE_UNSAFE = secret;
  assert.equal((await post(payload)).status, 503);
});

test("rejects empty, duplicate and oversized input", async () => {
  for (const participants of [["A", "B"], [" João ", "JOÃO", "B"], ["A", "B", " "], ["A", "B", 3],
    ["A", "B", "C".repeat(101)], Array(101).fill("Pessoa")]) {
    assert.equal((await post({ ...payload, participants })).status, 400);
  }
  assert.equal((await post({ ...payload, drawName: " " })).status, 400);
  assert.equal((await post({ ...payload, drawName: "X".repeat(128 * 1024) })).status, 413);
});
