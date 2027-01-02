import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true, moduleCache: false });
const {
  DEFAULT_TELEGRAM_SETTINGS,
  normalizeTelegramSettings,
  parseTelegramSettings,
  serializeTelegramSettings,
  telegramUsesAccount,
  telegramUsesBot,
} = await jiti.import("./telegram-settings.ts");

test("Telegram settings offer three integration modes: bot, account and both", () => {
  assert.equal(telegramUsesBot("bot"), true);
  assert.equal(telegramUsesAccount("bot"), false);
  assert.equal(telegramUsesBot("account"), false);
  assert.equal(telegramUsesAccount("account"), true);
  assert.equal(telegramUsesBot("both"), true);
  assert.equal(telegramUsesAccount("both"), true);
  assert.deepEqual(DEFAULT_TELEGRAM_SETTINGS, {
    enabled: false,
    mode: "bot",
    botToken: "",
    allowedChatIds: "",
    apiId: "",
    apiHash: "",
    phone: "",
    session: "",
  });
});

test("Telegram settings normalize partial, invalid and oversized stored values", () => {
  const settings = normalizeTelegramSettings({
    enabled: true,
    mode: "account",
    botToken: 1,
    allowedChatIds: "1,2",
    apiId: 123,
    apiHash: "h".repeat(300),
    phone: "+7900",
    session: "s".repeat(9000),
  });
  assert.equal(settings.enabled, true);
  assert.equal(settings.mode, "account");
  assert.equal(settings.botToken, "");
  assert.equal(settings.allowedChatIds, "1,2");
  assert.equal(settings.apiId, "");
  assert.equal(settings.apiHash.length, 256);
  assert.equal(settings.phone, "+7900");
  assert.equal(settings.session.length, 8192);
  assert.equal(normalizeTelegramSettings({ mode: "nope" }).mode, "bot");
  assert.deepEqual(parseTelegramSettings("{bad"), DEFAULT_TELEGRAM_SETTINGS);
  assert.deepEqual(parseTelegramSettings(serializeTelegramSettings(settings)), settings);
});
