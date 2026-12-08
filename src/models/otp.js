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
            required: true,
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
            enum: ["email-verification", "forgot-password", "update-password"],
        },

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

otpSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });
otpSchema.index(
    { email: 1, purpose: 1 },
    {
        unique: true,
        partialFilterExpression: { isUsed: false },
        name: "one_unused_otp_per_email_purpose",
    },
);

const Otp = mongoose.model("Otp", otpSchema);

export default Otp;
