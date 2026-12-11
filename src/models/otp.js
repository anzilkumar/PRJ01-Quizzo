import mongoose from "mongoose";

const otpSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: function () { return this.purpose !== "admin-forgot-password"; },
        },

        adminId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Admin",
            required: function () { return this.purpose === "admin-forgot-password"; },
        },

        otpHash: {
            type: String,
            required: true,
        },

        deliveryStatus: {
            type: String,
            enum: ["pending", "sent", "failed"],
            default: "pending",
        },

        purpose: {
            type: String,
            required: true,
            enum: ["email-verification", "forgot-password", "update-password", "admin-forgot-password", "email-change-current", "email-change-new"],
        },

        operationId: { type: String, default: null, select: false },

        expiresAt: {
            type: Date,
            required: true,
        },

        lastResendAt: {
            type: Date,
            default: null,
        },

        resendCount: {
            type: Number,
            default: 0,
            min: 0,
        },

        resendBlockedUntil: {
            type: Date,
            default: null,
        },

        attempts: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },

        isUsed: {
            type: Boolean,
            default: false,
        },

        verifiedAt: { type: Date, default: null, select: false },

        resetVerifiedAt: {
            type: Date,
            default: null,
        },

        resetTokenHash: {
            type: String,
            default: null,
            select: false,
        },

        resetExpiresAt: {
            type: Date,
            default: null,
        },

        cleanupAt: {
            type: Date,
            required: true,
        },
    },
    { timestamps: true },
);

otpSchema.pre("validate", function () {
    if (this.purpose === "admin-forgot-password" && this.userId) {
        this.invalidate("userId", "Admin recovery records cannot reference a user.");
    }
    if (this.purpose !== "admin-forgot-password" && this.adminId) {
        this.invalidate("adminId", "User OTP records cannot reference an admin.");
    }
});

otpSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index(
    { email: 1, purpose: 1 },
    {
        unique: true,
        partialFilterExpression: { isUsed: false },
        name: "one_unused_otp_per_email_purpose",
    },
);
otpSchema.index({ userId: 1, operationId: 1, purpose: 1, isUsed: 1 });

const Otp = mongoose.model("Otp", otpSchema);

export default Otp;
