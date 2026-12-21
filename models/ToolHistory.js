const mongoose = require("mongoose");

const toolHistorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    tool: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tool",
      default: null,
    },
    toolName: {
      type: String,
      required: true,
      trim: true,
    },
    toolSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    toolImage: {
      type: String,
      default: "",
    },
    action: {
      type: String,
      enum: ["assigned", "renewed", "extended", "removed"],
      required: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    previousExpiresAt: {
      type: Date,
      default: null,
    },
    isLegacyOrigin: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

toolHistorySchema.index({ user: 1, startedAt: -1 });

module.exports = mongoose.model("ToolHistory", toolHistorySchema);
