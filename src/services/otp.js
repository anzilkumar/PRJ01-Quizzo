import {
    createHmac,
    randomBytes,
    randomUUID,
    timingSafeEqual,
} from "node:crypto";
import bcrypt from "bcrypt";

import User from "../models/user.js";
import Admin from "../models/admin.js";
import Otp from "../models/otp.js";

import generateOtp from "../utils/otpGenerator.js";
import sendOtpEmail from "../utils/emailSender.js";
import { allocateUniqueReferralCode } from "./referralCode.js";

const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;

const createFlowToken = (recordId, email, purpose) => {
    const id = recordId.toString();
    const signature = createHmac("sha256", process.env.OTP_SECRET)
        .update(`otp-flow:${purpose}:${email.trim().toLowerCase()}:${id}`)
        .digest("hex");
    return `${id}.${signature}`;
};

const getFlowRecordId = (email, purpose, token) => {
    const normalizedEmail =
        typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!normalizedEmail || typeof token !== "string") return null;
    const match = token.match(/^([a-f\d]{24})\.([a-f\d]{64})$/i);
    if (!match) return null;
    const expected = createHmac("sha256", process.env.OTP_SECRET)
        .update(`otp-flow:${purpose}:${normalizedEmail}:${match[1]}`)
        .digest("hex");
    const providedBuffer = Buffer.from(match[2], "hex");
    const expectedBuffer = Buffer.from(expected, "hex");
    return providedBuffer.length === expectedBuffer.length &&
        timingSafeEqual(providedBuffer, expectedBuffer)
        ? match[1]
        : null;
};

const getOtpState = async (email, purpose, flowToken) => {
    const normalizedEmail =
        typeof email === "string" ? email.trim().toLowerCase() : "";
    if (
        !normalizedEmail ||
        !["email-verification", "forgot-password"].includes(purpose)
    )
        return null;
    const recordId = getFlowRecordId(normalizedEmail, purpose, flowToken);
    const now = new Date();
    if (!recordId)
        return {
            serverTime: now.toISOString(),
            expiresAt: null,
            resendAvailableAt: null,
            active: false,
        };
    const record = await Otp.findOne({
        _id: recordId,
        email: normalizedEmail,
        purpose,
        isUsed: false,
        deliveryStatus: "sent",
    });
    if (!record)
        return {
            serverTime: now.toISOString(),
            expiresAt: null,
            resendAvailableAt: null,
            active: false,
        };
    return {
        serverTime: now.toISOString(),
        expiresAt: record.expiresAt.toISOString(),
        resendAvailableAt: (
            record.resendBlockedUntil ||
            new Date(
                (record.lastResendAt || record.createdAt).getTime() +
                    OTP_RESEND_COOLDOWN_MS,
            )
        ).toISOString(),
        active: record.expiresAt > now,
    };
};

const getAdminForgotPasswordOtpState = async (emailInput, flowToken) => {
    const email =
        typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const now = new Date();
    const recordId = getFlowRecordId(email, "admin-forgot-password", flowToken);
    if (!recordId)
        return {
            serverTime: now.toISOString(),
            expiresAt: null,
            resendAvailableAt: null,
            active: false,
        };
    const record = await Otp.findOne({
        _id: recordId,
        email,
        purpose: "admin-forgot-password",
        isUsed: false,
        deliveryStatus: "sent",
        adminId: { $ne: null },
    });
    if (!record)
        return {
            serverTime: now.toISOString(),
            expiresAt: null,
            resendAvailableAt: null,
            active: false,
        };
    return {
        serverTime: now.toISOString(),
        expiresAt: record.expiresAt.toISOString(),
        resendAvailableAt: (
            record.resendBlockedUntil ||
            new Date(
                (record.lastResendAt || record.createdAt).getTime() +
                    OTP_RESEND_COOLDOWN_MS,
            )
        ).toISOString(),
        active: record.expiresAt > now,
    };
};

const cancelOtp = async (email, purpose, flowToken) => {
    const normalizedEmail =
        typeof email === "string" ? email.trim().toLowerCase() : "";
    const recordId = getFlowRecordId(normalizedEmail, purpose, flowToken);
    if (!recordId) return false;
    const result = await Otp.updateOne(
        { _id: recordId, email: normalizedEmail, purpose, isUsed: false },
        { $set: { isUsed: true } },
    );
    return result.modifiedCount > 0;
};

const resendOtp = async (email, purpose, flowToken) => {
    const normalizedEmail =
        typeof email === "string" ? email.trim().toLowerCase() : "";
    if (
        !normalizedEmail ||
        !["email-verification", "forgot-password"].includes(purpose)
    ) {
        return {
            success: false,
            status: 400,
            message: "Invalid verification request.",
        };
    }

    const now = new Date();
    const recordId = getFlowRecordId(normalizedEmail, purpose, flowToken);
    if (!recordId)
        return {
            success: false,
            status: 400,
            message:
                "This verification request is no longer available. Please start again.",
        };
    let record = await Otp.findOne({
        _id: recordId,
        email: normalizedEmail,
        purpose,
        isUsed: false,
    });
    if (!record) {
        if (await Otp.exists({ _id: recordId }))
            return {
                success: false,
                status: 404,
                message:
                    "This verification request is no longer active. Please start again.",
            };
        const userFilter =
            purpose === "email-verification"
                ? {
                      email: normalizedEmail,
                      status: "pending",
                      isEmailVerified: false,
                  }
                : {
                      email: normalizedEmail,
                      $or: [
                          { status: "active", isEmailVerified: true },
                          { status: "pending", isEmailVerified: false },
                      ],
                      password: { $exists: true, $ne: null },
                  };
        const user = await User.findOne(userFilter).select("+password");
        if (!user)
            return {
                success: false,
                status: 404,
                message:
                    "No active verification request was found. Please start again.",
            };
        try {
            if (purpose === "email-verification")
                await createEmailVerificationOtp(user);
            else await createForgotPasswordOtp(user);
        } catch (error) {
            if (error.code !== 11000) throw error;
        }
        const renewedRecord = await Otp.findOne({
            email: normalizedEmail,
            purpose,
            isUsed: false,
            deliveryStatus: "sent",
        });
        if (!renewedRecord)
            return {
                success: false,
                status: 409,
                message:
                    "The code request could not be completed. Please try again.",
            };
        const renewedFlowToken = createFlowToken(
            renewedRecord._id,
            normalizedEmail,
            purpose,
        );
        return {
            success: true,
            ...(await getOtpState(normalizedEmail, purpose, renewedFlowToken)),
            flowToken: renewedFlowToken,
        };
    }
    const cooldownEndsAt =
        record.resendBlockedUntil ||
        new Date(
            (record.lastResendAt || record.createdAt).getTime() +
                OTP_RESEND_COOLDOWN_MS,
        );
    if (cooldownEndsAt > now) {
        return {
            success: false,
            status: 429,
            message: "Please wait before requesting another code.",
            resendAvailableAt: cooldownEndsAt.toISOString(),
        };
    }

    // Reserve the current OTP record so simultaneous tabs cannot send competing codes.
    const reservationAt = new Date();
    const reserved = await Otp.updateOne(
        {
            _id: record._id,
            isUsed: false,
            deliveryStatus: "sent",
            $or: [
                { resendBlockedUntil: null },
                { resendBlockedUntil: { $lte: reservationAt } },
            ],
        },
        {
            $set: {
                resendBlockedUntil: new Date(
                    reservationAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
                lastResendAt: reservationAt,
            },
        },
    );
    if (reserved.modifiedCount !== 1) {
        const latest = await getOtpState(normalizedEmail, purpose, flowToken);
        return {
            success: false,
            status: 429,
            message:
                "A code request is already processing or the resend cooldown is active.",
            resendAvailableAt: latest?.resendAvailableAt,
        };
    }

    let otp;
    try {
        otp = generateOtp();
        const mailOptions =
            purpose === "forgot-password"
                ? {
                      heading: "Reset your password",
                      message:
                          "Use this code to reset your Quizzo password. If you did not request a reset, you can ignore this email.",
                      subject: "Quizzo — Password Reset Code",
                      previewText:
                          "Quizzo As you requested, a new OTP has been sent. If you didn't request this code, you can ignore this email.",
                  }
                : {
                      previewText:
                          "Quizzo As you requested, a new OTP has been sent. If you didn't request this code, you can ignore this email.",
                  };
        await sendOtpEmail(normalizedEmail, otp, mailOptions);
    } catch (error) {
        await Otp.updateOne(
            { _id: record._id, isUsed: false, lastResendAt: reservationAt },
            {
                $set: {
                    lastResendAt: record.lastResendAt || null,
                    resendBlockedUntil: record.resendBlockedUntil || null,
                },
            },
        ).catch(() => {});
        throw error;
    }

    const activatedAt = new Date();
    const expiresAt = new Date(
        activatedAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
    );
    const activated = await Otp.updateOne(
        {
            _id: record._id,
            isUsed: false,
            deliveryStatus: "sent",
            lastResendAt: reservationAt,
        },
        {
            $set: {
                otpHash: hashOtp(otp),
                expiresAt,
                cleanupAt: expiresAt,
                lastResendAt: activatedAt,
                resendBlockedUntil: new Date(
                    activatedAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
                attempts: 0,
            },
            $inc: { resendCount: 1 },
        },
    );
    if (activated.modifiedCount !== 1) {
        return {
            success: false,
            status: 409,
            message:
                "The code request could not be completed. Please try again.",
        };
    }
    return {
        success: true,
        serverTime: activatedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        resendAvailableAt: new Date(
            activatedAt.getTime() + OTP_RESEND_COOLDOWN_MS,
        ).toISOString(),
        flowToken,
    };
};

const hashOtp = (otp) => {
    const secret = process.env.OTP_SECRET;

    if (!secret) {
        throw new Error("OTP_SECRET is not configured.");
    }

    return createHmac("sha256", secret).update(otp).digest("hex");
};

const createEmailChangeOtp = async (user, email, purpose, operationId) => {
    if (!["email-change-current", "email-change-new"].includes(purpose))
        throw new Error("Invalid email change purpose.");
    const normalizedEmail = email.trim().toLowerCase();
    const now = new Date();
    await Otp.updateMany(
        { userId: user._id, purpose, isUsed: false },
        { $set: { isUsed: true } },
    );
    const otp = generateOtp();
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);
    const record = await Otp.create({
        email: normalizedEmail,
        userId: user._id,
        operationId,
        otpHash: hashOtp(otp),
        purpose,
        deliveryStatus: "pending",
        expiresAt,
        cleanupAt: expiresAt,
    });
    try {
        await sendOtpEmail(normalizedEmail, otp, {
            heading:
                purpose === "email-change-current"
                    ? "Confirm your current email"
                    : "Verify your new email",
            message:
                purpose === "email-change-current"
                    ? "Use this code to confirm your current Quizzo email before changing it."
                    : "Use this code to verify the new email address for your Quizzo account.",
            subject:
                purpose === "email-change-current"
                    ? "Quizzo — Confirm Current Email"
                    : "Quizzo — Verify New Email",
            expiryMinutes: OTP_EXPIRY_MINUTES,
        });
        const sentAt = new Date();
        const expires = new Date(
            sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
        );
        await Otp.updateOne(
            { _id: record._id, isUsed: false, deliveryStatus: "pending" },
            {
                $set: {
                    deliveryStatus: "sent",
                    expiresAt: expires,
                    cleanupAt: expires,
                    lastResendAt: sentAt,
                    resendBlockedUntil: new Date(
                        sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                    ),
                },
            },
        );
        return {
            flowToken: createFlowToken(record._id, normalizedEmail, purpose),
            serverTime: sentAt.toISOString(),
            expiresAt: expires.toISOString(),
            resendAvailableAt: new Date(
                sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
            ).toISOString(),
        };
    } catch (error) {
        await Otp.updateOne(
            { _id: record._id },
            { $set: { deliveryStatus: "failed", isUsed: true } },
        ).catch(() => {});
        throw error;
    }
};

const getEmailChangeOtpRecord = async (
    email,
    purpose,
    flowToken,
    userId,
    operationId,
    session,
) => {
    const normalizedEmail =
        typeof email === "string" ? email.trim().toLowerCase() : "";
    const id = getFlowRecordId(normalizedEmail, purpose, flowToken);
    if (!id) return null;
    const filter = {
        _id: id,
        email: normalizedEmail,
        purpose,
        userId,
        operationId,
    };
    const query = Otp.findOne(filter);
    query.select("+verifiedAt");
    if (session) query.session(session);
    const record = await query;
    return record ? { record, filter } : null;
};

const verifyEmailChangeOtp = async (
    email,
    submittedOtp,
    purpose,
    flowToken,
    userId,
    operationId,
    retainUntil,
) => {
    if (typeof submittedOtp !== "string" || !/^\d{6}$/.test(submittedOtp))
        return { success: false, message: "Enter a valid six-digit code." };
    const found = await getEmailChangeOtpRecord(
        email,
        purpose,
        flowToken,
        userId,
        operationId,
    );
    const { record, filter } = found || {};
    if (!record || record.isUsed || record.deliveryStatus !== "sent")
        return {
            success: false,
            message:
                "This verification code is no longer active. Request a new code.",
        };
    if (record.expiresAt <= new Date())
        return {
            success: false,
            message: "Verification code has expired. Request a new code.",
        };
    if (record.attempts >= 5)
        return {
            success: false,
            message:
                "Maximum verification attempts reached. Request a new code.",
        };
    const submitted = Buffer.from(hashOtp(submittedOtp), "hex");
    const stored = Buffer.from(record.otpHash, "hex");
    if (
        submitted.length !== stored.length ||
        !timingSafeEqual(submitted, stored)
    ) {
        await Otp.updateOne(
            { ...filter, isUsed: false, attempts: { $lt: 5 } },
            { $inc: { attempts: 1 } },
        );
        return {
            success: false,
            message: "Incorrect or invalid OTP. Try again.",
        };
    }
    const verifiedAt = new Date();
    const consumed = await Otp.updateOne(
        {
            ...filter,
            isUsed: false,
            deliveryStatus: "sent",
            attempts: { $lt: 5 },
            expiresAt: { $gt: verifiedAt },
        },
        {
            $set: {
                isUsed: true,
                verifiedAt,
                ...(retainUntil ? { cleanupAt: retainUntil } : {}),
            },
        },
    );
    return consumed.modifiedCount === 1
        ? { success: true, flowToken }
        : {
              success: false,
              message:
                  "This verification code is no longer active. Request a new code.",
          };
};

const resendEmailChangeOtp = async (
    email,
    purpose,
    flowToken,
    userId,
    operationId,
) => {
    const found = await getEmailChangeOtpRecord(
        email,
        purpose,
        flowToken,
        userId,
        operationId,
    );
    const { record, filter } = found || {};
    if (!record || record.isUsed || record.deliveryStatus !== "sent")
        return {
            success: false,
            status: 400,
            message:
                "This verification request is no longer active. Request a new code.",
        };
    const now = new Date();
    const availableAt =
        record.resendBlockedUntil ||
        new Date(
            (record.lastResendAt || record.createdAt).getTime() +
                OTP_RESEND_COOLDOWN_MS,
        );
    if (availableAt > now)
        return {
            success: false,
            status: 429,
            message: "Please wait before requesting another code.",
            resendAvailableAt: availableAt.toISOString(),
            serverTime: now.toISOString(),
        };
    const reservationAt = new Date();
    const reserved = await Otp.updateOne(
        {
            ...filter,
            isUsed: false,
            deliveryStatus: "sent",
            $or: [
                { resendBlockedUntil: null },
                { resendBlockedUntil: { $lte: reservationAt } },
            ],
        },
        {
            $set: {
                lastResendAt: reservationAt,
                resendBlockedUntil: new Date(
                    reservationAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
            },
        },
    );
    if (reserved.modifiedCount !== 1)
        return {
            success: false,
            status: 429,
            message: "Please wait before requesting another code.",
        };
    let otp;
    try {
        otp = generateOtp();
        await sendOtpEmail(record.email, otp, {
            heading:
                purpose === "email-change-current"
                    ? "Confirm your current email"
                    : "Verify your new email",
            message: "Use this code to continue your Quizzo email change.",
            subject: "Quizzo — Email Change Verification",
            expiryMinutes: OTP_EXPIRY_MINUTES,
        });
    } catch (error) {
        await Otp.updateOne(
            { _id: record._id, lastResendAt: reservationAt },
            {
                $set: {
                    lastResendAt: record.lastResendAt || null,
                    resendBlockedUntil: record.resendBlockedUntil || null,
                },
            },
        ).catch(() => {});
        throw error;
    }
    const sentAt = new Date();
    const expiresAt = new Date(
        sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
    );
    const updated = await Otp.updateOne(
        { ...filter, isUsed: false, lastResendAt: reservationAt },
        {
            $set: {
                otpHash: hashOtp(otp),
                expiresAt,
                cleanupAt: expiresAt,
                attempts: 0,
                lastResendAt: sentAt,
                resendBlockedUntil: new Date(
                    sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
            },
            $inc: { resendCount: 1 },
        },
    );
    if (updated.modifiedCount !== 1)
        return {
            success: false,
            status: 409,
            message:
                "The code request could not be completed. Please try again.",
        };
    return {
        success: true,
        flowToken,
        serverTime: sentAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        resendAvailableAt: new Date(
            sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
        ).toISOString(),
    };
};

const newEmailChangeOperationId = () => randomUUID();

const createEmailVerificationOtp = async (user) => {
    let otp;
    let otpHash;

    try {
        otp = generateOtp();
    } catch (error) {
        throw error;
    }

    try {
        otpHash = hashOtp(otp);
    } catch (error) {
        throw error;
    }

    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    let otpRecord;
    try {
        otpRecord = await Otp.create({
            email: user.email,
            userId: user._id,
            otpHash,
            purpose: "email-verification",
            deliveryStatus: "pending",
            expiresAt,
            cleanupAt: expiresAt,
        });
    } catch (error) {
        throw error;
    }

    try {
        await sendOtpEmail(user.email, otp, {
            previewText:
                "Quizzo Verify your email Use the verification code below to continue. Enter this code in Quizzo to complete your verification.",
        });

        const activatedAt = new Date();
        const validUntil = new Date(
            activatedAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
        );
        await Otp.updateOne(
            { _id: otpRecord._id, deliveryStatus: "pending", isUsed: false },
            {
                $set: {
                    deliveryStatus: "sent",
                    expiresAt: validUntil,
                    cleanupAt: validUntil,
                    lastResendAt: activatedAt,
                    resendBlockedUntil: new Date(
                        activatedAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                    ),
                },
            },
        );

        return createFlowToken(otpRecord._id, user.email, "email-verification");
    } catch (error) {
        try {
            await Otp.updateOne(
                { _id: otpRecord._id },
                {
                    $set: {
                        deliveryStatus: "failed",
                        isUsed: true,
                    },
                },
            );
        } catch {
            // Preserve the original email or delivery-status error.
        }

        throw error;
    }
};

const ensureEmailVerificationOtp = async (user) => {
    const otpFilter = {
        email: user.email,
        purpose: "email-verification",
        isUsed: false,
    };
    const existingOtp = await Otp.findOne(otpFilter);
    const now = new Date();

    if (existingOtp && existingOtp.expiresAt > now)
        return createFlowToken(
            existingOtp._id,
            user.email,
            "email-verification",
        );

    if (existingOtp) {
        await Otp.updateOne(
            {
                _id: existingOtp._id,
                isUsed: false,
                expiresAt: { $lte: now },
            },
            { $set: { isUsed: true } },
        );
    }

    try {
        return await createEmailVerificationOtp(user);
    } catch (error) {
        if (error.code === 11000) {
            const currentOtp = await Otp.findOne(otpFilter);
            if (currentOtp && currentOtp.expiresAt > new Date())
                return createFlowToken(
                    currentOtp._id,
                    user.email,
                    "email-verification",
                );
        }
        throw error;
    }
};

const verifyEmailOtp = async (email, submittedOtp) => {
    // 1. Validate input
    if (
        typeof email !== "string" ||
        typeof submittedOtp !== "string" ||
        !/^\d{6}$/.test(submittedOtp)
    ) {
        return {
            success: false,
            message: "Invalid verification details.",
        };
    }

    const normalizedEmail = email.trim().toLowerCase();

    // 2. Find the OTP record
    const otpRecord = await Otp.findOne({
        email: normalizedEmail,
        purpose: "email-verification",
        deliveryStatus: "sent",
        isUsed: false,
    });

    if (!otpRecord) {
        return {
            success: false,
            message: "Invalid or unavailable verification code.",
        };
    }

    // 3. Check expiration
    if (otpRecord.expiresAt <= new Date()) {
        return {
            success: false,
            message: "Verification code has expired.",
        };
    }

    // 4. Check attempt limit
    if (otpRecord.attempts >= 5) {
        return {
            success: false,
            message: "Maximum verification attempts reached.",
        };
    }

    // 5. Hash and compare submitted OTP
    const submittedHash = hashOtp(submittedOtp);

    const submittedHashBuffer = Buffer.from(submittedHash, "hex");
    const storedHashBuffer = Buffer.from(otpRecord.otpHash, "hex");

    const isOtpValid =
        submittedHashBuffer.length === storedHashBuffer.length &&
        timingSafeEqual(submittedHashBuffer, storedHashBuffer);

    if (!isOtpValid) {
        await Otp.updateOne(
            {
                _id: otpRecord._id,
                isUsed: false,
                attempts: { $lt: 5 },
            },
            {
                $inc: { attempts: 1 },
            },
        );

        return {
            success: false,
            message: "Invaild or expired verification code.",
        };
    }

    const session = await Otp.startSession();

    try {
        for (
            let allocationAttempt = 0;
            allocationAttempt < 8;
            allocationAttempt += 1
        ) {
            try {
                await session.withTransaction(async () => {
                    // Consume the OTP only if it is still unused.
                    const otpUpdate = await Otp.updateOne(
                        {
                            _id: otpRecord._id,
                            isUsed: false,
                            attempts: { $lt: 5 },
                            expiresAt: { $gt: new Date() },
                        },
                        {
                            $set: { isUsed: true },
                        },
                        { session },
                    );

                    if (otpUpdate.modifiedCount !== 1) {
                        throw new Error("OTP_VERIFICATION_FAILED");
                    }

                    const pendingUser = await User.findOne({
                        _id: otpRecord.userId,
                        email: normalizedEmail,
                        status: "pending",
                        isEmailVerified: false,
                    })
                        .select("referralCode")
                        .session(session);
                    if (!pendingUser) throw new Error("USER_ACTIVATION_FAILED");

                    let referralCode = pendingUser.referralCode;
                    if (!referralCode) {
                        referralCode = await allocateUniqueReferralCode({
                            session,
                        });
                    }

                    // Activate the account and persist its personal code together.
                    const userUpdate = await User.updateOne(
                        {
                            _id: otpRecord.userId,
                            email: normalizedEmail,
                            status: "pending",
                            isEmailVerified: false,
                        },
                        {
                            $set: {
                                status: "active",
                                isEmailVerified: true,
                                emailVerifiedAt: new Date(),
                                referralCode,
                            },
                        },
                        { session },
                    );

                    if (userUpdate.modifiedCount !== 1) {
                        throw new Error("USER_ACTIVATION_FAILED");
                    }
                });
                break;
            } catch (error) {
                if (error.code === 11000 && allocationAttempt < 7) continue;
                throw error;
            }
        }

        return {
            success: true,
            message: "Email verified successfully.",
        };
    } catch (error) {
        if (
            error.message === "OTP_VERIFICATION_FAILED" ||
            error.message === "USER_ACTIVATION_FAILED"
        ) {
            return {
                success: false,
                message: "Verification failed. Please try again.",
            };
        }

        throw error;
    } finally {
        await session.endSession();
    }
};

const createForgotPasswordOtp = async (user) => {
    const existingOtp = await Otp.findOne({
        email: user.email,
        purpose: "forgot-password",
        isUsed: false,
    });
    const requestedAt = new Date();
    if (existingOtp && existingOtp.expiresAt > requestedAt)
        return createFlowToken(existingOtp._id, user.email, "forgot-password");
    if (existingOtp) {
        await Otp.updateOne(
            {
                _id: existingOtp._id,
                isUsed: false,
                expiresAt: { $lte: requestedAt },
            },
            { $set: { isUsed: true } },
        );
    }

    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
    const otpRecord = await Otp.create({
        email: user.email,
        userId: user._id,
        otpHash: hashOtp(otp),
        purpose: "forgot-password",
        deliveryStatus: "pending",
        expiresAt,
        cleanupAt: expiresAt,
    });

    try {
        await sendOtpEmail(user.email, otp, {
            heading: "Reset your password",
            message:
                "Use this code to reset your Quizzo password. If you did not request a reset, you can ignore this email.",
            subject: "Quizzo — Password Reset Code",
            previewText:
                "Quizzo Reset your password Use this code to reset your Quizzo password. If you did not request a reset, you can ignore this email.",
        });
        const activatedAt = new Date();
        const validUntil = new Date(
            activatedAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
        );
        await Otp.updateOne(
            { _id: otpRecord._id, deliveryStatus: "pending", isUsed: false },
            {
                $set: {
                    deliveryStatus: "sent",
                    expiresAt: validUntil,
                    cleanupAt: validUntil,
                    lastResendAt: activatedAt,
                    resendBlockedUntil: new Date(
                        activatedAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                    ),
                },
            },
        );
        return createFlowToken(otpRecord._id, user.email, "forgot-password");
    } catch (error) {
        await Otp.updateOne(
            { _id: otpRecord._id, isUsed: false },
            { $set: { deliveryStatus: "failed", isUsed: true } },
        ).catch(() => {});
        throw error;
    }
};

const AUTH_PASSWORD_CHANGE_PURPOSE = "authenticated-password-change";

const createAuthenticatedPasswordChangeOtp = async (user) => {
    const operationId = randomUUID();
    // Invalidate only earlier authenticated password-change operations for this user.
    await Otp.updateMany(
        { userId: user._id, purpose: AUTH_PASSWORD_CHANGE_PURPOSE },
        { $set: { isUsed: true, resetTokenHash: null, resetVerifiedAt: null, resetExpiresAt: null } },
    );
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
    const record = await Otp.create({
        email: user.email, userId: user._id, operationId, otpHash: hashOtp(otp),
        purpose: AUTH_PASSWORD_CHANGE_PURPOSE, deliveryStatus: "pending", expiresAt, cleanupAt: expiresAt,
    });
    try {
        await sendOtpEmail(user.email, otp, {
            heading: "Verify your password change",
            message: "Use this code to verify your password change. If you did not request this, you can ignore this email.",
            subject: "Quizzo — Password Change Verification Code",
            previewText: "Verify your Quizzo password change with this code.",
        });
        const sentAt = new Date();
        const validUntil = new Date(sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);
        await Otp.updateOne({ _id: record._id, userId: user._id, operationId, deliveryStatus: "pending", isUsed: false }, {
            $set: { deliveryStatus: "sent", expiresAt: validUntil, cleanupAt: validUntil, lastResendAt: sentAt, resendBlockedUntil: new Date(sentAt.getTime() + OTP_RESEND_COOLDOWN_MS) },
        });
        return { flowToken: createFlowToken(record._id, user.email, AUTH_PASSWORD_CHANGE_PURPOSE), operationId };
    } catch (error) {
        await Otp.updateOne({ _id: record._id, userId: user._id, operationId, isUsed: false }, { $set: { deliveryStatus: "failed", isUsed: true } }).catch(() => {});
        throw error;
    }
};

const getAuthenticatedPasswordChangeOtpState = async (user, flowToken) => {
    const now = new Date();
    const recordId = getFlowRecordId(user.email, AUTH_PASSWORD_CHANGE_PURPOSE, flowToken);
    const record = recordId ? await Otp.findOne({ _id: recordId, userId: user._id, email: user.email, purpose: AUTH_PASSWORD_CHANGE_PURPOSE, deliveryStatus: "sent", isUsed: false }) : null;
    if (!record) return { serverTime: now.toISOString(), expiresAt: null, resendAvailableAt: null, active: false };
    return {
        serverTime: now.toISOString(), expiresAt: record.expiresAt.toISOString(),
        resendAvailableAt: (record.resendBlockedUntil || new Date((record.lastResendAt || record.createdAt).getTime() + OTP_RESEND_COOLDOWN_MS)).toISOString(),
        active: record.expiresAt > now, operationId: record.operationId,
    };
};

const resendAuthenticatedPasswordChangeOtp = async (user, flowToken) => {
    const recordId = getFlowRecordId(user.email, AUTH_PASSWORD_CHANGE_PURPOSE, flowToken);
    const record = recordId ? await Otp.findOne({ _id: recordId, userId: user._id, email: user.email, purpose: AUTH_PASSWORD_CHANGE_PURPOSE, deliveryStatus: "sent", isUsed: false }) : null;
    if (!record) return { success: false, status: 410, message: "Your verification has expired. Request a new code." };
    const now = new Date();
    const cooldownEnd = record.resendBlockedUntil || new Date((record.lastResendAt || record.createdAt).getTime() + OTP_RESEND_COOLDOWN_MS);
    if (cooldownEnd > now) return { success: false, status: 429, message: "Please wait before requesting another code.", resendAvailableAt: cooldownEnd.toISOString() };
    const reservationAt = now;
    const reserved = await Otp.updateOne({ _id: record._id, userId: user._id, operationId: record.operationId, isUsed: false, deliveryStatus: "sent", $or: [{ resendBlockedUntil: null }, { resendBlockedUntil: { $lte: reservationAt } }] }, { $set: { lastResendAt: reservationAt, resendBlockedUntil: new Date(reservationAt.getTime() + OTP_RESEND_COOLDOWN_MS) } });
    if (reserved.modifiedCount !== 1) return { success: false, status: 429, message: "A code request is already processing or the resend cooldown is active." };
    const otp = generateOtp();
    try {
        await sendOtpEmail(user.email, otp, { heading: "Verify your password change", message: "Use this code to verify your password change. If you did not request this, you can ignore this email.", subject: "Quizzo — Password Change Verification Code", previewText: "Verify your Quizzo password change with this code." });
    } catch (error) {
        await Otp.updateOne({ _id: record._id, isUsed: false, lastResendAt: reservationAt }, { $set: { lastResendAt: record.lastResendAt || null, resendBlockedUntil: record.resendBlockedUntil || null } }).catch(() => {});
        throw error;
    }
    const sentAt = new Date();
    const expiresAt = new Date(sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);
    const updated = await Otp.updateOne({ _id: record._id, userId: user._id, operationId: record.operationId, isUsed: false, deliveryStatus: "sent", lastResendAt: reservationAt }, { $set: { otpHash: hashOtp(otp), expiresAt, cleanupAt: expiresAt, attempts: 0, lastResendAt: sentAt, resendBlockedUntil: new Date(sentAt.getTime() + OTP_RESEND_COOLDOWN_MS) }, $inc: { resendCount: 1 } });
    if (updated.modifiedCount !== 1) return { success: false, status: 409, message: "The code request could not be completed. Please try again." };
    return { success: true, ...(await getAuthenticatedPasswordChangeOtpState(user, flowToken)) };
};

const verifyAuthenticatedPasswordChangeOtp = async (user, flowToken, submittedOtp) => {
    if (typeof submittedOtp !== "string" || !/^\d{6}$/.test(submittedOtp)) return { success: false, message: "Invalid or expired verification code." };
    const recordId = getFlowRecordId(user.email, AUTH_PASSWORD_CHANGE_PURPOSE, flowToken);
    const record = recordId ? await Otp.findOne({ _id: recordId, userId: user._id, email: user.email, purpose: AUTH_PASSWORD_CHANGE_PURPOSE, deliveryStatus: "sent", isUsed: false }) : null;
    if (!record || record.expiresAt <= new Date() || record.attempts >= 5) return { success: false, message: "Invalid or expired verification code." };
    const supplied = Buffer.from(hashOtp(submittedOtp), "hex");
    const stored = Buffer.from(record.otpHash, "hex");
    if (supplied.length !== stored.length || !timingSafeEqual(supplied, stored)) {
        await Otp.updateOne({ _id: record._id, userId: user._id, operationId: record.operationId, isUsed: false, attempts: { $lt: 5 } }, { $inc: { attempts: 1 } });
        return { success: false, message: "Invalid or expired verification code." };
    }
    const resetToken = randomBytes(32).toString("hex");
    const resetExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const verified = await Otp.updateOne({ _id: record._id, userId: user._id, operationId: record.operationId, purpose: AUTH_PASSWORD_CHANGE_PURPOSE, isUsed: false, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } }, { $set: { isUsed: true, resetVerifiedAt: new Date(), resetTokenHash: hashOtp(resetToken), resetExpiresAt, cleanupAt: resetExpiresAt } });
    return verified.modifiedCount === 1 ? { success: true, resetToken, operationId: record.operationId } : { success: false, message: "Invalid or expired verification code." };
};

const hasValidAuthenticatedPasswordChangeAuthorization = async (resetToken, userId) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken)) return false;
    return Boolean(await Otp.exists({ purpose: AUTH_PASSWORD_CHANGE_PURPOSE, userId, isUsed: true, resetTokenHash: hashOtp(resetToken), resetVerifiedAt: { $ne: null }, resetExpiresAt: { $gt: new Date() } }));
};

const completeAuthenticatedPasswordChange = async (resetToken, newPassword, userId) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken)) return false;
    const resetTokenHash = hashOtp(resetToken);
    const record = await Otp.findOne({ purpose: AUTH_PASSWORD_CHANGE_PURPOSE, userId, isUsed: true, resetTokenHash, resetVerifiedAt: { $ne: null }, resetExpiresAt: { $gt: new Date() } }).select("+resetTokenHash");
    if (!record) return false;
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    const session = await Otp.startSession();
    try {
        await session.withTransaction(async () => {
            const consumed = await Otp.updateOne({ _id: record._id, userId, operationId: record.operationId, purpose: AUTH_PASSWORD_CHANGE_PURPOSE, isUsed: true, resetTokenHash, resetExpiresAt: { $gt: new Date() } }, { $set: { resetTokenHash: null, resetVerifiedAt: null, resetExpiresAt: null } }, { session });
            if (consumed.modifiedCount !== 1) throw new Error("AUTH_PASSWORD_CHANGE_AUTHORIZATION_INVALID");
            const changed = await User.updateOne({ _id: userId, email: record.email, status: "active", isEmailVerified: true, password: { $exists: true, $ne: null } }, { $set: { password: hashedPassword, passwordChangedAt: new Date() } }, { session });
            if (changed.modifiedCount !== 1) throw new Error("AUTH_PASSWORD_CHANGE_USER_INELIGIBLE");
        });
        return true;
    } catch (error) {
        if (["AUTH_PASSWORD_CHANGE_AUTHORIZATION_INVALID", "AUTH_PASSWORD_CHANGE_USER_INELIGIBLE"].includes(error.message)) return false;
        throw error;
    } finally { await session.endSession(); }
};

const verifyForgotPasswordOtp = async (email, submittedOtp) => {
    if (
        typeof email !== "string" ||
        typeof submittedOtp !== "string" ||
        !/^\d{6}$/.test(submittedOtp)
    ) {
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    }
    const normalizedEmail = email.trim().toLowerCase();
    const otpRecord = await Otp.findOne({
        email: normalizedEmail,
        purpose: "forgot-password",
        deliveryStatus: "sent",
        isUsed: false,
    });
    if (
        !otpRecord ||
        otpRecord.expiresAt <= new Date() ||
        otpRecord.attempts >= 5
    ) {
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    }

    const submittedHash = Buffer.from(hashOtp(submittedOtp), "hex");
    const storedHash = Buffer.from(otpRecord.otpHash, "hex");
    const valid =
        submittedHash.length === storedHash.length &&
        timingSafeEqual(submittedHash, storedHash);
    if (!valid) {
        await Otp.updateOne(
            { _id: otpRecord._id, isUsed: false, attempts: { $lt: 5 } },
            { $inc: { attempts: 1 } },
        );
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    }

    const resetToken = randomBytes(32).toString("hex");
    const resetExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const update = await Otp.updateOne(
        {
            _id: otpRecord._id,
            purpose: "forgot-password",
            isUsed: false,
            attempts: { $lt: 5 },
            expiresAt: { $gt: new Date() },
        },
        {
            $set: {
                isUsed: true,
                resetVerifiedAt: new Date(),
                resetTokenHash: hashOtp(resetToken),
                resetExpiresAt,
                cleanupAt: resetExpiresAt,
            },
        },
    );
    if (update.modifiedCount !== 1)
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    return { success: true, resetToken };
};

const completeForgotPasswordReset = async (resetToken, newPassword, expectedUserId = null) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken))
        return false;
    const resetTokenHash = hashOtp(resetToken);
    const otpRecord = await Otp.findOne({
        purpose: "forgot-password",
        isUsed: true,
        resetTokenHash,
        resetVerifiedAt: { $ne: null },
        resetExpiresAt: { $gt: new Date() },
        ...(expectedUserId ? { userId: expectedUserId } : {}),
    }).select("+resetTokenHash");
    if (!otpRecord) return false;

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    const session = await Otp.startSession();
    try {
        await session.withTransaction(async () => {
            const consumed = await Otp.updateOne(
                {
                    _id: otpRecord._id,
                    purpose: "forgot-password",
                    isUsed: true,
                    resetTokenHash,
                    resetExpiresAt: { $gt: new Date() },
                    ...(expectedUserId ? { userId: expectedUserId } : {}),
                },
                {
                    $set: {
                        resetTokenHash: null,
                        resetExpiresAt: null,
                        resetVerifiedAt: null,
                    },
                },
                { session },
            );
            if (consumed.modifiedCount !== 1)
                throw new Error("RESET_AUTHORIZATION_INVALID");

            const userUpdate = await User.updateOne(
                {
                    _id: otpRecord.userId,
                    email: otpRecord.email,
                    $or: [
                        { status: "active", isEmailVerified: true },
                        { status: "pending", isEmailVerified: false },
                    ],
                    password: { $exists: true, $ne: null },
                },
                {
                    $set: {
                        password: hashedPassword,
                        passwordChangedAt: new Date(),
                    },
                },
                { session },
            );
            if (userUpdate.modifiedCount !== 1)
                throw new Error("RESET_USER_INELIGIBLE");
        });
        return true;
    } catch (error) {
        if (
            ["RESET_AUTHORIZATION_INVALID", "RESET_USER_INELIGIBLE"].includes(
                error.message,
            )
        )
            return false;
        throw error;
    } finally {
        await session.endSession();
    }
};

const hasValidForgotPasswordAuthorization = async (resetToken, expectedUserId = null) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken))
        return false;
    return Boolean(
        await Otp.exists({
            purpose: "forgot-password",
            isUsed: true,
            resetTokenHash: hashOtp(resetToken),
            resetExpiresAt: { $gt: new Date() },
            ...(expectedUserId ? { userId: expectedUserId } : {}),
        }),
    );
};

const createAdminForgotPasswordOtp = async (admin) => {
    const email = admin.email.trim().toLowerCase();
    const requestedAt = new Date();
    const filter = {
        email,
        adminId: admin._id,
        purpose: "admin-forgot-password",
        isUsed: false,
    };
    const existing = await Otp.findOne(filter);
    if (
        existing &&
        existing.expiresAt > requestedAt &&
        existing.deliveryStatus === "sent"
    ) {
        return createFlowToken(existing._id, email, "admin-forgot-password");
    }
    if (existing)
        await Otp.updateOne(
            { _id: existing._id, isUsed: false },
            { $set: { isUsed: true } },
        );

    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
    const record = await Otp.create({
        email,
        adminId: admin._id,
        otpHash: hashOtp(otp),
        purpose: "admin-forgot-password",
        deliveryStatus: "pending",
        expiresAt,
        cleanupAt: expiresAt,
    });
    try {
        await sendOtpEmail(email, otp, {
            heading: "Admin password reset",
            message:
                "Use this code to reset your Quizzo admin password. If you did not request a reset, you can ignore this email.",
            expiryMinutes: OTP_EXPIRY_MINUTES,
            subject: "Quizzo — Admin Password Reset Code",
        });
        const sentAt = new Date();
        const validUntil = new Date(
            sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
        );
        await Otp.updateOne(
            { _id: record._id, deliveryStatus: "pending", isUsed: false },
            {
                $set: {
                    deliveryStatus: "sent",
                    expiresAt: validUntil,
                    cleanupAt: validUntil,
                    lastResendAt: sentAt,
                    resendBlockedUntil: new Date(
                        sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                    ),
                },
            },
        );
        return createFlowToken(record._id, email, "admin-forgot-password");
    } catch (error) {
        await Otp.updateOne(
            { _id: record._id, isUsed: false },
            { $set: { deliveryStatus: "failed", isUsed: true } },
        ).catch(() => {});
        throw error;
    }
};

const resendAdminForgotPasswordOtp = async (emailInput, flowToken) => {
    const email =
        typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
    const id = getFlowRecordId(email, "admin-forgot-password", flowToken);
    if (!id)
        return {
            success: false,
            status: 400,
            message:
                "This recovery request is no longer active. Please start again.",
        };
    const record = await Otp.findOne({
        _id: id,
        email,
        purpose: "admin-forgot-password",
        isUsed: false,
        deliveryStatus: "sent",
    });
    if (!record || !record.adminId)
        return {
            success: false,
            status: 400,
            message:
                "This recovery request is no longer active. Please start again.",
        };
    const now = new Date();
    const availableAt =
        record.resendBlockedUntil ||
        new Date(
            (record.lastResendAt || record.createdAt).getTime() +
                OTP_RESEND_COOLDOWN_MS,
        );
    if (availableAt > now)
        return {
            success: false,
            status: 429,
            message: "Please wait before requesting another code.",
            resendAvailableAt: availableAt.toISOString(),
            serverTime: now.toISOString(),
        };
    const reservedAt = new Date();
    const reservation = await Otp.updateOne(
        {
            _id: id,
            isUsed: false,
            deliveryStatus: "sent",
            $or: [
                { resendBlockedUntil: null },
                { resendBlockedUntil: { $lte: now } },
            ],
        },
        {
            $set: {
                lastResendAt: reservedAt,
                resendBlockedUntil: new Date(
                    reservedAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
            },
        },
    );
    if (reservation.modifiedCount !== 1) {
        const latest = await getAdminForgotPasswordOtpState(email, flowToken);
        return {
            success: false,
            status: 429,
            message: "Please wait before requesting another code.",
            resendAvailableAt: latest?.resendAvailableAt,
            serverTime: latest?.serverTime,
        };
    }
    let otp;
    try {
        otp = generateOtp();
        await sendOtpEmail(email, otp, {
            heading: "Admin password reset",
            message: "Use this code to reset your Quizzo admin password.",
            expiryMinutes: OTP_EXPIRY_MINUTES,
        });
    } catch (error) {
        await Otp.updateOne(
            { _id: id, lastResendAt: reservedAt },
            {
                $set: {
                    lastResendAt: record.lastResendAt || null,
                    resendBlockedUntil: record.resendBlockedUntil || null,
                },
            },
        ).catch(() => {});
        throw error;
    }
    const sentAt = new Date();
    const expiresAt = new Date(
        sentAt.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000,
    );
    await Otp.updateOne(
        { _id: id, isUsed: false, lastResendAt: reservedAt },
        {
            $set: {
                otpHash: hashOtp(otp),
                expiresAt,
                cleanupAt: expiresAt,
                lastResendAt: sentAt,
                resendBlockedUntil: new Date(
                    sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
                ),
                attempts: 0,
            },
            $inc: { resendCount: 1 },
        },
    );
    return {
        success: true,
        message: "A new verification code has been sent.",
        resendAvailableAt: new Date(
            sentAt.getTime() + OTP_RESEND_COOLDOWN_MS,
        ).toISOString(),
        serverTime: sentAt.toISOString(),
    };
};

const verifyAdminForgotPasswordOtp = async (
    emailInput,
    submittedOtp,
    flowToken,
) => {
    if (
        typeof emailInput !== "string" ||
        typeof submittedOtp !== "string" ||
        !/^\d{6}$/.test(submittedOtp)
    )
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    const email = emailInput.trim().toLowerCase();
    const recordId = getFlowRecordId(email, "admin-forgot-password", flowToken);
    if (!recordId)
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    const record = await Otp.findOne({
        _id: recordId,
        email,
        purpose: "admin-forgot-password",
        deliveryStatus: "sent",
        isUsed: false,
    });
    if (
        !record ||
        !record.adminId ||
        record.expiresAt <= new Date() ||
        record.attempts >= 5
    )
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    const submitted = Buffer.from(hashOtp(submittedOtp), "hex");
    const stored = Buffer.from(record.otpHash, "hex");
    if (
        submitted.length !== stored.length ||
        !timingSafeEqual(submitted, stored)
    ) {
        await Otp.updateOne(
            { _id: record._id, isUsed: false, attempts: { $lt: 5 } },
            { $inc: { attempts: 1 } },
        );
        return {
            success: false,
            message: "Invalid or expired verification code.",
        };
    }
    const resetToken = randomBytes(32).toString("hex");
    const resetExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const consumed = await Otp.updateOne(
        {
            _id: record._id,
            email,
            adminId: record.adminId,
            purpose: "admin-forgot-password",
            isUsed: false,
            attempts: { $lt: 5 },
            expiresAt: { $gt: new Date() },
        },
        {
            $set: {
                isUsed: true,
                resetVerifiedAt: new Date(),
                resetTokenHash: hashOtp(resetToken),
                resetExpiresAt,
                cleanupAt: resetExpiresAt,
            },
        },
    );
    return consumed.modifiedCount === 1
        ? { success: true, resetToken }
        : { success: false, message: "Invalid or expired verification code." };
};

const hasValidAdminForgotPasswordAuthorization = async (resetToken) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken))
        return false;
    const record = await Otp.findOne({
        purpose: "admin-forgot-password",
        isUsed: true,
        resetTokenHash: hashOtp(resetToken),
        resetVerifiedAt: { $ne: null },
        resetExpiresAt: { $gt: new Date() },
        adminId: { $ne: null },
    })
        .select("adminId")
        .lean();
    return Boolean(record && (await Admin.exists({ _id: record.adminId })));
};

const completeAdminForgotPasswordReset = async (resetToken, newPassword) => {
    if (typeof resetToken !== "string" || !/^[a-f0-9]{64}$/.test(resetToken))
        return false;
    const resetTokenHash = hashOtp(resetToken);
    const otpRecord = await Otp.findOne({
        purpose: "admin-forgot-password",
        isUsed: true,
        resetTokenHash,
        resetVerifiedAt: { $ne: null },
        resetExpiresAt: { $gt: new Date() },
        adminId: { $ne: null },
    }).select("+resetTokenHash");
    if (!otpRecord) return false;
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    const changedAt = new Date();
    const session = await Otp.startSession();
    try {
        await session.withTransaction(async () => {
            const consumed = await Otp.updateOne(
                {
                    _id: otpRecord._id,
                    purpose: "admin-forgot-password",
                    adminId: otpRecord.adminId,
                    isUsed: true,
                    resetTokenHash,
                    resetExpiresAt: { $gt: new Date() },
                },
                {
                    $set: {
                        resetTokenHash: null,
                        resetExpiresAt: null,
                        resetVerifiedAt: null,
                    },
                },
                { session },
            );
            if (consumed.modifiedCount !== 1)
                throw new Error("ADMIN_RESET_AUTHORIZATION_INVALID");
            const updated = await Admin.updateOne(
                { _id: otpRecord.adminId, email: otpRecord.email },
                {
                    $set: {
                        password: hashedPassword,
                        passwordChangedAt: changedAt,
                    },
                },
                { session },
            );
            if (updated.modifiedCount !== 1)
                throw new Error("ADMIN_RESET_ACCOUNT_MISSING");
        });
        return true;
    } catch (error) {
        if (
            [
                "ADMIN_RESET_AUTHORIZATION_INVALID",
                "ADMIN_RESET_ACCOUNT_MISSING",
            ].includes(error.message)
        )
            return false;
        throw error;
    } finally {
        await session.endSession();
    }
};

export {
    hashOtp,
    getOtpState,
    cancelOtp,
    resendOtp,
    createEmailVerificationOtp,
    ensureEmailVerificationOtp,
    verifyEmailOtp,
    createForgotPasswordOtp,
    createAuthenticatedPasswordChangeOtp,
    getAuthenticatedPasswordChangeOtpState,
    resendAuthenticatedPasswordChangeOtp,
    verifyAuthenticatedPasswordChangeOtp,
    hasValidAuthenticatedPasswordChangeAuthorization,
    completeAuthenticatedPasswordChange,
    verifyForgotPasswordOtp,
    completeForgotPasswordReset,
    hasValidForgotPasswordAuthorization,
    createAdminForgotPasswordOtp,
    getAdminForgotPasswordOtpState,
    resendAdminForgotPasswordOtp,
    verifyAdminForgotPasswordOtp,
    hasValidAdminForgotPasswordAuthorization,
    completeAdminForgotPasswordReset,
    createEmailChangeOtp,
    verifyEmailChangeOtp,
    resendEmailChangeOtp,
    getEmailChangeOtpRecord,
    newEmailChangeOperationId,
};
