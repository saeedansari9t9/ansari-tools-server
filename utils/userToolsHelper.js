const User = require("../models/User");
const UserTool = require("../models/UserTool");
const ToolHistory = require("../models/ToolHistory");

async function getUsersWithToolSummaries() {
  const now = new Date();

  const [users, rows] = await Promise.all([
    User.find({})
      .select("-password")
      .sort({ createdAt: -1 })
      .lean(),
    UserTool.find({})
      .populate("tool", "name slug image accessUrl")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const toolsByUserId = new Map();

  for (const row of rows) {
    const uid = row.user ? String(row.user) : "";
    if (!uid) continue;

    if (!toolsByUserId.has(uid)) {
      toolsByUserId.set(uid, []);
    }

    const isExpired =
      row.status === "expired" ||
      (row.expiresAt ? new Date(row.expiresAt) <= now : false);

    toolsByUserId.get(uid).push({
      id: row._id,
      status: row.status,
      expiresAt: row.expiresAt,
      isExpired,
      tool: row.tool
        ? {
            _id: row.tool._id,
            name: row.tool.name,
            slug: row.tool.slug,
            image: row.tool.image,
            accessUrl: row.tool.accessUrl,
          }
        : null,
    });
  }

  return users.map((u) => {
    const assigned = toolsByUserId.get(String(u._id)) || [];
    const activeCount = assigned.filter(
      (a) => a.status === "active" && !a.isExpired
    ).length;
    const expiredCount = assigned.filter(
      (a) => a.status === "expired" || a.isExpired
    ).length;

    const summary = {
      total: assigned.length,
      active: activeCount,
      expired: expiredCount,
      none: assigned.length === 0,
    };

    return {
      ...u,
      tools: assigned,
      toolSummary: summary,
      summary,
    };
  });
}

async function backfillLegacyHistoryIfNeeded(userToolDoc, user, tool, now = new Date()) {
  if (!userToolDoc) return;
  const hasHistory = await ToolHistory.exists({
    user: user._id,
    toolSlug: tool.slug,
  });
  if (hasHistory) return;

  const createdAt = userToolDoc.createdAt ? new Date(userToolDoc.createdAt) : now;
  const updatedAt = userToolDoc.updatedAt ? new Date(userToolDoc.updatedAt) : createdAt;
  const wasUpdatedLater = updatedAt.getTime() - createdAt.getTime() > 5 * 60 * 1000;

  if (wasUpdatedLater) {
    await ToolHistory.create([
      {
        user: user._id,
        tool: tool._id,
        toolName: tool.name,
        toolSlug: tool.slug,
        toolImage: tool.image || "",
        action: "assigned",
        startedAt: createdAt,
        expiresAt: null,
        isLegacyOrigin: true,
        createdAt,
      },
      {
        user: user._id,
        tool: tool._id,
        toolName: tool.name,
        toolSlug: tool.slug,
        toolImage: tool.image || "",
        action: "renewed",
        startedAt: updatedAt,
        expiresAt: userToolDoc.expiresAt,
        isLegacyOrigin: false,
        createdAt: updatedAt,
      },
    ]);
    return;
  }

  await ToolHistory.create({
    user: user._id,
    tool: tool._id,
    toolName: tool.name,
    toolSlug: tool.slug,
    toolImage: tool.image || "",
    action: "assigned",
    startedAt: createdAt,
    expiresAt: userToolDoc.expiresAt,
    isLegacyOrigin: false,
    createdAt,
  });
}

function buildPlanHistoryItems(historyRows, userToolRows, nowInput = new Date()) {
  const now = new Date(nowInput);
  const seenSlugs = new Set(
    historyRows.map((h) => (h.toolSlug || h.tool?.slug || "").toLowerCase()).filter(Boolean)
  );

  const combined = historyRows.map((h) => ({
    id: String(h._id),
    toolName: h.tool?.name || h.toolName || "Tool",
    toolSlug: (h.tool?.slug || h.toolSlug || "").toLowerCase(),
    toolImage: h.tool?.image || h.toolImage || "",
    action: h.action,
    startedAt: h.startedAt || h.createdAt,
    expiresAt: h.expiresAt || null,
    previousExpiresAt: h.previousExpiresAt || null,
    isLegacyOrigin: Boolean(h.isLegacyOrigin),
  }));

  for (const ut of userToolRows) {
    const slug = (ut.tool?.slug || "").toLowerCase();
    if (!slug || seenSlugs.has(slug)) continue;

    const createdAt = ut.createdAt ? new Date(ut.createdAt) : null;
    const updatedAt = ut.updatedAt ? new Date(ut.updatedAt) : createdAt;
    const wasUpdatedLater =
      createdAt && updatedAt && updatedAt.getTime() - createdAt.getTime() > 5 * 60 * 1000;

    if (wasUpdatedLater) {
      combined.push({
        id: `legacy-origin-${ut._id}`,
        toolName: ut.tool?.name || "Tool",
        toolSlug: slug,
        toolImage: ut.tool?.image || "",
        action: "assigned",
        startedAt: createdAt,
        expiresAt: null,
        previousExpiresAt: null,
        isLegacyOrigin: true,
      });
      combined.push({
        id: `legacy-${ut._id}`,
        toolName: ut.tool?.name || "Tool",
        toolSlug: slug,
        toolImage: ut.tool?.image || "",
        action: "renewed",
        startedAt: updatedAt,
        expiresAt: ut.expiresAt,
        previousExpiresAt: null,
        isLegacyOrigin: false,
      });
    } else {
      combined.push({
        id: `legacy-${ut._id}`,
        toolName: ut.tool?.name || "Tool",
        toolSlug: slug,
        toolImage: ut.tool?.image || "",
        action: "assigned",
        startedAt: createdAt || updatedAt,
        expiresAt: ut.expiresAt,
        previousExpiresAt: null,
        isLegacyOrigin: false,
      });
    }
  }

  const bySlug = new Map();
  for (const item of combined) {
    const key = item.toolSlug || item.id;
    if (!bySlug.has(key)) bySlug.set(key, []);
    bySlug.get(key).push(item);
  }

  const actionRank = { assigned: 0, renewed: 1, extended: 2, removed: 3 };
  const annotated = [];
  for (const items of bySlug.values()) {
    items.sort((a, b) => {
      const diff = new Date(a.startedAt) - new Date(b.startedAt);
      if (diff !== 0) return diff;
      return (actionRank[a.action] ?? 9) - (actionRank[b.action] ?? 9);
    });

    for (let i = 0; i < items.length; i += 1) {
      const current = items[i];
      const next = items[i + 1];
      const expDate = current.expiresAt ? new Date(current.expiresAt) : null;
      const startDate = current.startedAt ? new Date(current.startedAt) : null;

      let status = "active";
      if (current.isLegacyOrigin) {
        status = "prior";
      } else if (current.action === "removed") {
        status = "removed";
      } else if (
        next &&
        next.action === "removed" &&
        expDate &&
        new Date(next.startedAt) < expDate
      ) {
        status = "ended";
      } else if (
        next &&
        next.action === "extended" &&
        expDate &&
        new Date(next.startedAt) < expDate
      ) {
        status = "updated";
      } else if (!expDate || expDate <= now) {
        status = "expired";
      } else if (next) {
        status = "expired";
      }

      const durationDays =
        current.action !== "removed" && !current.isLegacyOrigin && startDate && expDate && expDate > startDate
          ? Math.max(1, Math.round((expDate - startDate) / (1000 * 60 * 60 * 24)))
          : null;

      annotated.push({
        ...current,
        status,
        durationDays,
      });
    }
  }

  annotated.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  return annotated;
}

module.exports = {
  getUsersWithToolSummaries,
  backfillLegacyHistoryIfNeeded,
  buildPlanHistoryItems,
};
