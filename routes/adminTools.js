const express = require("express");
const router = express.Router();

const User = require("../models/User");
const Tool = require("../models/Tool");
const UserTool = require("../models/UserTool");
const ToolHistory = require("../models/ToolHistory");

const adminAuth = require("../middleware/adminAuth");
const Tutorial = require("../models/Tutorial");
const {
  getUsersWithToolSummaries,
  backfillLegacyHistoryIfNeeded,
} = require("../utils/userToolsHelper");

function serializeAdminTool(tool) {
  const value = tool.toObject();
  value.cookies = tool.revealCookies();
  return value;
}

// ✅ GET tools (Admin UI)
router.get("/tools", adminAuth, async (req, res) => {
  try {
    // If specific query, return only active tools, otherwise return all
    const filter = req.query.activeOnly === "true" ? { active: true } : {};
    const tools = await Tool.find(filter)
      .select("name slug image accessUrl active description +cookies")
      .sort({ name: 1 });

    return res.json({ tools: tools.map(serializeAdminTool) });
  } catch (err) {
    console.error("GET /admin/tools error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ GET a user's assigned tools (by username) (optional but useful for Admin UI)
router.get("/user-tools/:username", adminAuth, async (req, res) => {
  try {
    const username = (req.params.username || "").toLowerCase().trim();
    if (!username) return res.status(400).json({ message: "Username required" });

    const user = await User.findOne({ username }).select("_id username name");
    if (!user) return res.status(404).json({ message: "User not found" });

    const rows = await UserTool.find({ user: user._id })
      .populate("tool", "name slug image accessUrl")
      .sort({ createdAt: -1 });

    const tools = rows.map((r) => ({
      id: r._id,
      status: r.status,
      expiresAt: r.expiresAt,
      tool: r.tool,
    }));

    return res.json({ user, tools });
  } catch (err) {
    console.error("GET /admin/user-tools/:username error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ Assign tool to user (create OR update)
router.post("/assign-tool", adminAuth, async (req, res) => {
  try {
    const { username, toolSlug, expiresAt } = req.body;

    if (!username || !toolSlug || !expiresAt) {
      return res.status(400).json({ message: "username, toolSlug, expiresAt required" });
    }

    const u = username.toLowerCase().trim();
    const slug = toolSlug.toLowerCase().trim();

    // ✅ validate date
    const exp = new Date(expiresAt);
    if (Number.isNaN(exp.getTime())) {
      return res.status(400).json({ message: "Invalid expiresAt date" });
    }

    const user = await User.findOne({ username: u });
    if (!user) return res.status(404).json({ message: "User not found" });

    const tool = await Tool.findOne({ slug });
    if (!tool) return res.status(404).json({ message: "Tool not found" });

    const existing = await UserTool.findOne({ user: user._id, tool: tool._id });
    const now = new Date();
    let action = "assigned";
    let previousExpiresAt = null;

    if (existing) {
      previousExpiresAt = existing.expiresAt;
      const wasExpired =
        existing.status === "expired" ||
        (existing.expiresAt ? new Date(existing.expiresAt) <= now : false);
      action = wasExpired ? "renewed" : "extended";

      await backfillLegacyHistoryIfNeeded(existing, user, tool, now);
    }

    // create/update
    const record = await UserTool.findOneAndUpdate(
      { user: user._id, tool: tool._id },
      { user: user._id, tool: tool._id, expiresAt: exp, status: "active" },
      { new: true, upsert: true }
    );

    await ToolHistory.create({
      user: user._id,
      tool: tool._id,
      toolName: tool.name,
      toolSlug: tool.slug,
      toolImage: tool.image || "",
      action,
      startedAt: now,
      expiresAt: record.expiresAt,
      previousExpiresAt,
    });

    return res.json({
      message: "Tool assigned successfully",
      action,
      username: user.username,
      tool: tool.name,
      toolSlug: tool.slug,
      expiresAt: record.expiresAt,
      recordId: record._id,
    });
  } catch (err) {
    console.error("POST /admin/assign-tool error:", err);

    // handle duplicate edge cases safely
    if (err.code === 11000) {
      return res.status(409).json({ message: "Already assigned (duplicate)" });
    }

    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ Unassign / remove tool from user (Admin UI)
router.delete("/unassign-tool", adminAuth, async (req, res) => {
  try {
    const { username, toolSlug } = req.body;

    if (!username || !toolSlug) {
      return res.status(400).json({ message: "username and toolSlug required" });
    }

    const u = username.toLowerCase().trim();
    const slug = toolSlug.toLowerCase().trim();

    const user = await User.findOne({ username: u });
    if (!user) return res.status(404).json({ message: "User not found" });

    const tool = await Tool.findOne({ slug });
    if (!tool) return res.status(404).json({ message: "Tool not found" });

    const deleted = await UserTool.findOneAndDelete({
      user: user._id,
      tool: tool._id,
    });

    if (!deleted) {
      return res.status(404).json({ message: "Assignment not found" });
    }

    const now = new Date();
    await backfillLegacyHistoryIfNeeded(deleted, user, tool, now);

    await ToolHistory.create({
      user: user._id,
      tool: tool._id,
      toolName: tool.name,
      toolSlug: tool.slug,
      toolImage: tool.image || "",
      action: "removed",
      startedAt: now,
      expiresAt: deleted.expiresAt,
      previousExpiresAt: deleted.expiresAt,
    });

    return res.json({
      message: "Tool unassigned successfully",
      username: user.username,
      tool: tool.name,
      toolSlug: tool.slug,
    });
  } catch (err) {
    console.error("DELETE /admin/unassign-tool error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ GET users with their assigned tools (for Admin UI table)
router.get("/users-with-tools", adminAuth, async (req, res) => {
  try {
    const users = await getUsersWithToolSummaries();
    return res.json({ users });
  } catch (err) {
    console.error("GET /admin/users-with-tools error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ CREATE tool
router.post("/tools", adminAuth, async (req, res) => {
  try {
    const { name, description, slug, image, accessUrl, cookies, active } = req.body;
    if (!name) return res.status(400).json({ message: "Tool name is required" });

    const toolSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

    const tool = new Tool({
      name,
      description: description || "",
      slug: toolSlug,
      image: image || "",
      accessUrl: accessUrl || "",
      cookies: cookies || "",
      active: active !== undefined ? active : true,
    });

    await tool.save();
    return res.status(201).json({ message: "Tool created successfully", tool: serializeAdminTool(tool) });
  } catch (err) {
    console.error("POST /admin/tools error:", err);
    if (err.code === 11000) {
      return res.status(400).json({ message: "Tool with this slug or name already exists" });
    }
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ UPDATE tool
router.put("/tools/:id", adminAuth, async (req, res) => {
  try {
    const { name, description, slug, image, accessUrl, cookies, active } = req.body;
    const tool = await Tool.findById(req.params.id).select('+cookies');
    if (!tool) return res.status(404).json({ message: "Tool not found" });

    if (name !== undefined) tool.name = name;
    if (description !== undefined) tool.description = description;
    if (slug !== undefined) tool.slug = slug;
    if (image !== undefined) tool.image = image;
    if (accessUrl !== undefined) tool.accessUrl = accessUrl;
    if (cookies !== undefined) tool.cookies = cookies;
    if (active !== undefined) tool.active = active;
    await tool.save();

    return res.json({ message: "Tool updated successfully", tool: serializeAdminTool(tool) });
  } catch (err) {
    console.error("PUT /admin/tools/:id error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ✅ DELETE tool
router.delete("/tools/:id", adminAuth, async (req, res) => {
  try {
    const tool = await Tool.findByIdAndDelete(req.params.id);
    if (!tool) return res.status(404).json({ message: "Tool not found" });
    return res.json({ message: "Tool deleted successfully" });
  } catch (err) {
    console.error("DELETE /admin/tools/:id error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

const multer = require("multer");
const cloudinary = require("cloudinary").v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB limit for extension files
  },
});

// Helper to upload raw file to Cloudinary
const uploadRawToCloudinary = (buffer, filename) => {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      {
        folder: "ansari-tools/extensions",
        resource_type: "raw",
        public_id: `extension-${Date.now()}-${filename.replace(/\.[^/.]+$/, "")}`
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      }
    ).end(buffer);
  });
};

// ✅ POST upload extension file
router.post("/upload-extension", adminAuth, upload.single("extensionFile"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Please select a file to upload" });
    }

    // Upload memory buffer to Cloudinary
    const result = await uploadRawToCloudinary(req.file.buffer, req.file.originalname);
    const fileUrl = result.secure_url;

    // Find the tutorial configuration (singleton)
    let tutorial = await Tutorial.findOne();
    if (!tutorial) {
      tutorial = new Tutorial();
    }

    tutorial.extensionFileUrl = fileUrl;
    await tutorial.save();

    return res.json({
      message: "Extension file uploaded successfully!",
      fileUrl,
    });
  } catch (err) {
    console.error("Upload error:", err);
    return res.status(500).json({ message: "Failed to upload file to storage.", error: err.message });
  }
});

module.exports = router;
