import Otp from "../models/otp.js";

// Pass-through persistence methods retain Mongoose query/result semantics while
// allowing workflow services to own filters, options, and transaction sessions.
export const findOtp = filter => Otp.findOne(filter);
export const updateOtp = (filter, update, options) => Otp.updateOne(filter, update, options);
export const updateOtps = (filter, update, options) => Otp.updateMany(filter, update, options);

export const findOtpStateRecord = ({ recordId, email, purpose }) => Otp.findOne({
    _id: recordId,
    email,
    purpose,
    isUsed: false,
    deliveryStatus: "sent",
});

export const findAdminForgotPasswordOtpStateRecord = ({ recordId, email }) => Otp.findOne({
    _id: recordId,
    email,
    purpose: "admin-forgot-password",
    isUsed: false,
    deliveryStatus: "sent",
    adminId: { $ne: null },
});

export const cancelOtpRecord = ({ recordId, email, purpose }) => Otp.updateOne(
    { _id: recordId, email, purpose, isUsed: false },
    { $set: { isUsed: true } },
);

export const findOtpForResend = ({ recordId, email, purpose }) => Otp.findOne({
    _id: recordId,
    email,
    purpose,
    isUsed: false,
});

export const otpRecordExistsById = recordId => Otp.exists({ _id: recordId });

export const findRenewedOtpRecord = ({ email, purpose }) => Otp.findOne({
    email,
    purpose,
    isUsed: false,
    deliveryStatus: "sent",
});

export const reserveOtpResend = ({ recordId, reservationAt, cooldownMs }) => Otp.updateOne(
    {
        _id: recordId,
        isUsed: false,
        deliveryStatus: "sent",
        $or: [
            { resendBlockedUntil: null },
            { resendBlockedUntil: { $lte: reservationAt } },
        ],
    },
    {
        $set: {
            resendBlockedUntil: new Date(reservationAt.getTime() + cooldownMs),
            lastResendAt: reservationAt,
        },
    },
);

export const restoreOtpResendReservation = ({ recordId, reservationAt, lastResendAt, resendBlockedUntil }) =>
    Otp.updateOne(
        { _id: recordId, isUsed: false, lastResendAt: reservationAt },
        { $set: { lastResendAt, resendBlockedUntil } },
    );

export const activateResentOtp = ({ recordId, reservationAt, otpHash, expiresAt, activatedAt, cooldownMs }) =>
    Otp.updateOne(
        {
            _id: recordId,
            isUsed: false,
            deliveryStatus: "sent",
            lastResendAt: reservationAt,
        },
        {
            $set: {
                otpHash,
                expiresAt,
                cleanupAt: expiresAt,
                lastResendAt: activatedAt,
                resendBlockedUntil: new Date(activatedAt.getTime() + cooldownMs),
                attempts: 0,
            },
            $inc: { resendCount: 1 },
        },
    );

export const findUnusedOtpByEmailPurpose = ({ email, purpose }) => Otp.findOne({ email, purpose, isUsed: false });
export const expireOtpIfDue = ({ otpId, requestedAt }) => Otp.updateOne(
    { _id: otpId, isUsed: false, expiresAt: { $lte: requestedAt } },
    { $set: { isUsed: true } },
);
export const createOtpRecord = values => Otp.create(values);
export const updatePendingOtpDelivery = ({ otpId, deliveryStatus, isUsed, values }) => Otp.updateOne(
    { _id: otpId, deliveryStatus, isUsed },
    { $set: values },
);
export const failUnusedOtpDelivery = ({ otpId, filter = {} }) => Otp.updateOne(
    { _id: otpId, isUsed: false, ...filter },
    { $set: { deliveryStatus: "failed", isUsed: true } },
);
export const invalidateUserPasswordChangeOtps = ({ userId, purpose }) => Otp.updateMany(
    { userId, purpose },
    { $set: { isUsed: true, resetTokenHash: null, resetVerifiedAt: null, resetExpiresAt: null } },
);
export const findPasswordChangeOtp = filter => Otp.findOne(filter);
export const incrementOtpAttempts = filter => Otp.updateOne(filter, { $inc: { attempts: 1 } });
export const verifyOtpAndSetResetAuthorization = ({ filter, values }) => Otp.updateOne(filter, { $set: values });
export const hasOtpResetAuthorization = filter => Otp.exists(filter);
export const reservePasswordChangeOtpResend = ({ filter, reservationAt, cooldownMs }) => Otp.updateOne(
    filter,
    { $set: { lastResendAt: reservationAt, resendBlockedUntil: new Date(reservationAt.getTime() + cooldownMs) } },
);
export const activatePasswordChangeOtpResend = ({ filter, otpHash, expiresAt, sentAt, cooldownMs }) => Otp.updateOne(
    filter,
    { $set: { otpHash, expiresAt, cleanupAt: expiresAt, attempts: 0, lastResendAt: sentAt, resendBlockedUntil: new Date(sentAt.getTime() + cooldownMs) }, $inc: { resendCount: 1 } },
);

export const findValidForgotPasswordOtpForUser = ({ userId, email }) => Otp.findOne({
    userId,
    email,
    purpose: "forgot-password",
    deliveryStatus: "sent",
    isUsed: false,
    expiresAt: { $gt: new Date() },
    attempts: { $lt: 5 },
}).select("_id");

export const invalidateEmailChangeOtpsForUser = userId => Otp.updateMany(
    {
        userId,
        purpose: { $in: ["email-change-current", "email-change-new"] },
        isUsed: false,
    },
    { $set: { isUsed: true } },
);

export const invalidateConfirmedEmailChangeOtps = ({ userId, operationId, now, session }) =>
    Otp.updateMany(
        {
            userId,
            operationId,
            purpose: { $in: ["email-change-current", "email-change-new"] },
        },
        { $set: { isUsed: true, cleanupAt: now } },
        { session },
    );

export const findVerifiedEmailChangeOtp = ({ userId, operationId, purpose, session }) => {
    let query = Otp.findOne({ userId, operationId, purpose, deliveryStatus: "sent", isUsed: true, verifiedAt: { $ne: null } }).select("+verifiedAt");
    if (session) query = query.session(session);
    return query;
};

export const findEmailChangeOtpForRequestRecovery = ({ userId, operationId, purpose, email }) => Otp.findOne({ userId, operationId, purpose, email }).sort({ createdAt: -1 });

export const consumeEmailVerificationOtp = ({ otpId, session }) => Otp.updateOne(
    {
        _id: otpId,
        isUsed: false,
        attempts: { $lt: 5 },
        expiresAt: { $gt: new Date() },
    },
    { $set: { isUsed: true } },
    { session },
);

export const findAuthenticatedPasswordResetOtp = ({ purpose, userId, resetTokenHash }) =>
    Otp.findOne({
        purpose,
        userId,
        isUsed: true,
        resetTokenHash,
        resetVerifiedAt: { $ne: null },
        resetExpiresAt: { $gt: new Date() },
    }).select("+resetTokenHash");

export const findForgotPasswordResetOtp = ({ resetTokenHash, expectedUserId }) =>
    Otp.findOne({
        purpose: "forgot-password",
        isUsed: true,
        resetTokenHash,
        resetVerifiedAt: { $ne: null },
        resetExpiresAt: { $gt: new Date() },
        ...(expectedUserId ? { userId: expectedUserId } : {}),
    }).select("+resetTokenHash");

export const consumePasswordResetOtp = ({ filter, values, session }) =>
    Otp.updateOne(filter, { $set: values }, { session });

export const findAdminPasswordResetOtp = resetTokenHash => Otp.findOne({
    purpose: "admin-forgot-password",
    isUsed: true,
    resetTokenHash,
    resetVerifiedAt: { $ne: null },
    resetExpiresAt: { $gt: new Date() },
    adminId: { $ne: null },
}).select("+resetTokenHash");

export const consumeAdminPasswordResetOtp = ({ filter, values, session }) =>
    Otp.updateOne(filter, { $set: values }, { session });
