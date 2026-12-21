import mongoose from "mongoose";

const emailChangeSchema = new mongoose.Schema(
    {
        operationId: { type: String, required: true, unique: true, immutable: true },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
        activeUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
        originalEmail: { type: String, required: true, lowercase: true, trim: true, immutable: true },
        proposedEmail: { type: String, default: null, lowercase: true, trim: true },
        state: {
            type: String,
            required: true,
            enum: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified", "completed", "cancelled", "expired"],
            default: "current_email_pending",
        },
        expiresAt: { type: Date, required: true },
        currentEmailVerifiedAt: { type: Date, default: null },
        newEmailVerifiedAt: { type: Date, default: null },
        newEmailRequestId: { type: String, default: null, select: false },
        completedAt: { type: Date, default: null },
        cancelledAt: { type: Date, default: null },
        version: { type: Number, default: 0, min: 0 },
    },
    { timestamps: true },
);

emailChangeSchema.pre("validate", function () {
    if (["new_email_pending", "new_email_verified", "completed"].includes(this.state) && !this.proposedEmail) {
        this.invalidate("proposedEmail", "A proposed email is required after current-email verification.");
    }
    if (this.state === "completed" && !this.completedAt) this.invalidate("completedAt", "Completed email changes require a completion time.");
    if (this.state === "cancelled" && !this.cancelledAt) this.invalidate("cancelledAt", "Cancelled email changes require a cancellation time.");
});

emailChangeSchema.index(
    { activeUserId: 1 },
    { unique: true, partialFilterExpression: { activeUserId: { $type: "objectId" } }, name: "one_active_email_change_per_user" },
);
emailChangeSchema.index({ userId: 1, state: 1, expiresAt: 1 });
emailChangeSchema.index({ state: 1, expiresAt: 1 });

const EmailChange = mongoose.model("EmailChange", emailChangeSchema);

export default EmailChange;
