const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPlanHistoryItems } = require("../utils/userToolsHelper");

test("splits legacy UserTool createdAt and updatedAt when renewed prior to ToolHistory", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");
  const legacyRows = [
    {
      _id: "ut1",
      createdAt: new Date("2026-06-06T10:00:00.000Z"),
      updatedAt: new Date("2026-12-06T10:00:00.000Z"),
      expiresAt: new Date("2027-01-06T10:00:00.000Z"),
      tool: { name: "ChatGPT", slug: "chatgpt", image: "" },
    },
  ];

  const items = buildPlanHistoryItems([], legacyRows, now);
  assert.equal(items.length, 2);

  assert.equal(items[0].action, "renewed");
  assert.equal(items[0].status, "active");
  assert.equal(items[0].durationDays, 31);

  assert.equal(items[1].action, "assigned");
  assert.equal(items[1].isLegacyOrigin, true);
  assert.equal(items[1].status, "prior");
});

test("tracks full multi-month assignment, expiry, and renewal sequence for same tool", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");
  const historyRows = [
    {
      _id: "h1",
      toolName: "ChatGPT",
      toolSlug: "chatgpt",
      action: "assigned",
      startedAt: new Date("2026-09-01T00:00:00.000Z"),
      expiresAt: new Date("2026-10-01T00:00:00.000Z"),
    },
    {
      _id: "h2",
      toolName: "ChatGPT",
      toolSlug: "chatgpt",
      action: "renewed",
      startedAt: new Date("2026-10-05T00:00:00.000Z"),
      expiresAt: new Date("2026-11-05T00:00:00.000Z"),
    },
    {
      _id: "h3",
      toolName: "ChatGPT",
      toolSlug: "chatgpt",
      action: "renewed",
      startedAt: new Date("2026-12-06T00:00:00.000Z"),
      expiresAt: new Date("2027-01-06T00:00:00.000Z"),
    },
  ];

  const items = buildPlanHistoryItems(historyRows, [], now);
  assert.equal(items.length, 3);
  assert.equal(items[0].id, "h3");
  assert.equal(items[0].status, "active");
  assert.equal(items[0].action, "renewed");

  assert.equal(items[1].id, "h2");
  assert.equal(items[1].status, "expired");
  assert.equal(items[1].action, "renewed");

  assert.equal(items[2].id, "h1");
  assert.equal(items[2].status, "expired");
  assert.equal(items[2].action, "assigned");
});

test("marks term ended early when admin removes assignment before expiry", () => {
  const now = new Date("2026-12-21T12:00:00.000Z");
  const historyRows = [
    {
      _id: "h1",
      toolName: "Grammarly",
      toolSlug: "grammarly",
      action: "assigned",
      startedAt: new Date("2026-12-20T00:00:00.000Z"),
      expiresAt: new Date("2027-01-20T00:00:00.000Z"),
    },
    {
      _id: "h2",
      toolName: "Grammarly",
      toolSlug: "grammarly",
      action: "removed",
      startedAt: new Date("2026-12-21T00:00:00.000Z"),
      expiresAt: new Date("2027-01-20T00:00:00.000Z"),
    },
  ];

  const items = buildPlanHistoryItems(historyRows, [], now);
  assert.equal(items.length, 2);
  assert.equal(items[0].action, "removed");
  assert.equal(items[0].status, "removed");
  assert.equal(items[1].action, "assigned");
  assert.equal(items[1].status, "ended");
});
