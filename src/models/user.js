import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        emailChangeOperationId: { type: String, default: null, select: false },
        emailChangeOperationExpiresAt: { type: Date, default: null, select: false },
        emailChangeProposedEmail: { type: String, default: null, lowercase: true, trim: true, select: false },

        password: {
            type: String,
            select: false,
        },

        isEmailVerified: {
            type: Boolean,
            default: false,
        },

        emailVerifiedAt: {
            type: Date,
            default: null,
        },

        profilePicture: {
            type: String,
            default: null,
        },

        profilePicturePublicId: {
            type: String,
            default: null,
        },

        status: {
            type: String,
            enum: ["pending", "active", "suspended", "deactivated"],
            default: "pending",
        },

        referralCode: {
            type: String,
            default: null,
            trim: true,
            uppercase: true,
        },

        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        walletBalance: {
            type: Number,
            default: 0,
            min: 0,
        },

        performance: {
            quickQuizzesTaken: {
                type: Number,
                default: 0,
                min: 0,
                validate: {
                    validator: Number.isInteger,
                    message: "{PATH} must be a non-negative integer.",
                },
            },
            contestsAttempted: {
                type: Number,
                default: 0,
                min: 0,
                validate: {
                    validator: Number.isInteger,
                    message: "{PATH} must be a non-negative integer.",
                },
            },
            certificatesEarned: {
                type: Number,
                default: 0,
                min: 0,
                validate: {
                    validator: Number.isInteger,
                    message: "{PATH} must be a non-negative integer.",
                },
            },
        },

        lastLoginAt: {
            type: Date,
            default: null,
        },

        passwordChangedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true },
);

userSchema.index(
    { referralCode: 1 },
    {
        unique: true,
        partialFilterExpression: { referralCode: { $type: "string" } },
    },
);

const User = mongoose.model("User", userSchema);

export default User;
