import Otp from "../models/otp.js";
import { cancelEmailChangeOperation, completeEmailChange as completeEmailChangeOperation, createEmailChange, expireEmailChangeOperation, expireEmailChangesForUser, findActiveEmailChangeForUser, findEmailChangeByOperationAndOwner, finishNewEmailRequest, transitionEmailChange } from "../repositories/emailChangeRepository.js";
import { clearLegacyEmailChangeState, emailExistsForAnotherUser, findDuplicateEmailForConfirmation, findEmailChangeActiveUser, findEmailChangePageUser, updateUserEmailForChange } from "../repositories/userRepository.js";
import { findEmailChangeOtpForRequestRecovery, findVerifiedEmailChangeOtp, invalidateConfirmedEmailChangeOtps, invalidateEmailChangeOtpsForUser } from "../repositories/otpRepository.js";
import { createEmailChangeOtp, getEmailChangeOtpRecord, newEmailChangeOperationId, resendEmailChangeOtp, verifyEmailChangeOtp } from "./otp.js";

const ACTIVE_STATES = new Set(["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"]);
const ACTIVE_WINDOW_MS = 30 * 60 * 1000;

export const getActiveEmailChange = async (userId) => {
    const now = new Date();
    await expireEmailChangesForUser({ userId, now });
    return findActiveEmailChangeForUser({ userId, now });
};

export const adoptLegacyEmailChange = async ({ user, currentProof, currentOtpToken, newOtpToken }) => {
    if (!user?.emailChangeOperationId || !user.emailChangeOperationExpiresAt || user.emailChangeOperationExpiresAt <= new Date()) return null;
    let currentVerified = null;
    const currentFound = await getEmailChangeOtpRecord(user.email, "email-change-current", currentProof, user._id, user.emailChangeOperationId);
    if (currentFound?.record?.verifiedAt && currentFound.record.deliveryStatus === "sent") currentVerified = currentFound.record;
    let state = "current_email_pending";
    let newVerified = null;
    let newOtp = null;
    if (currentVerified) state = "current_email_verified";
    if (currentVerified && user.emailChangeProposedEmail) {
        const found = await getEmailChangeOtpRecord(user.emailChangeProposedEmail, "email-change-new", newOtpToken, user._id, user.emailChangeOperationId);
        newOtp = found?.record;
        if (newOtp?.verifiedAt && newOtp.deliveryStatus === "sent") newVerified = newOtp;
        state = newVerified ? "new_email_verified" : "new_email_pending";
    }
    if (!currentVerified && currentOtpToken) {
        const found = await getEmailChangeOtpRecord(user.email, "email-change-current", currentOtpToken, user._id, user.emailChangeOperationId);
        if (!found?.record || found.record.deliveryStatus !== "sent" || found.record.isUsed) state = "current_email_pending";
    }
    try {
        return await createEmailChange({
            operationId: user.emailChangeOperationId,
            userId: user._id,
            activeUserId: user._id,
            originalEmail: user.email,
            proposedEmail: user.emailChangeProposedEmail || null,
            state,
            expiresAt: user.emailChangeOperationExpiresAt,
            currentEmailVerifiedAt: currentVerified?.verifiedAt || null,
            newEmailVerifiedAt: newVerified?.verifiedAt || null,
        });
    } catch (error) {
        if (error.code === 11000) return findActiveEmailChangeForUser({ userId: user._id });
        throw error;
    }
};

export const startEmailChange = async (userId) => {
    const user = await findEmailChangeActiveUser(userId);
    if (!user) return { error: "ACCOUNT_MISSING" };
    const now = new Date();
    const legacy = await findEmailChangePageUser(userId);
    if (legacy?.emailChangeOperationId && legacy.emailChangeOperationExpiresAt > now) return { error: "LEGACY_ACTIVE" };
    if (legacy?.emailChangeOperationId) await clearLegacyEmailChangeState({ userId, operationId: legacy.emailChangeOperationId, operationExpiresAt: legacy.emailChangeOperationExpiresAt });
    await expireEmailChangesForUser({ userId, now });
    if (await findActiveEmailChangeForUser({ userId, now })) return { error: "ALREADY_ACTIVE" };
    const operationId = newEmailChangeOperationId();
    const operation = await createEmailChange({ operationId, userId, activeUserId: userId, originalEmail: user.email, state: "current_email_pending", expiresAt: new Date(now.getTime() + ACTIVE_WINDOW_MS) });
    try {
        await invalidateEmailChangeOtpsForUser(userId);
        const otp = await createEmailChangeOtp(user, user.email, "email-change-current", operationId);
        return { operation, user, otp };
    } catch (error) {
        await cancelEmailChangeOperation({ operationId, userId, now: new Date() }).catch(() => {});
        throw error;
    }
};

export const verifyEmailChangeStage = async ({ operation, email, purpose, flowToken, submittedOtp }) => {
    const expectedState = purpose === "email-change-current" ? "current_email_pending" : "new_email_pending";
    const nextState = purpose === "email-change-current" ? "current_email_verified" : "new_email_verified";
    let session;
    try {
        session = await Otp.startSession();
        let result;
        await session.withTransaction(async () => {
            const current = await findEmailChangeByOperationAndOwner({ operationId: operation.operationId, userId: operation.userId, session });
            if (!current || current.state !== expectedState || current.expiresAt <= new Date()) throw new Error("EMAIL_CHANGE_STATE_INVALID");
            result = await verifyEmailChangeOtp(email, submittedOtp, purpose, flowToken, operation.userId, operation.operationId, operation.expiresAt, session);
            if (!result.success) return;
            const now = new Date();
            const transitioned = await transitionEmailChange({ operationId: operation.operationId, userId: operation.userId, expectedState, nextState, values: purpose === "email-change-current" ? { currentEmailVerifiedAt: now } : { newEmailVerifiedAt: now, newEmailRequestId: null }, now, session });
            if (transitioned.modifiedCount !== 1) throw new Error("EMAIL_CHANGE_STATE_INVALID");
        });
        return result || { success: false, message: "This email change has expired. Start again." };
    } catch (error) {
        if (error.message === "EMAIL_CHANGE_STATE_INVALID") return { success: false, message: "This email change is no longer active. Start again." };
        throw error;
    } finally { if (session) await session.endSession(); }
};

export const sendNewEmailCode = async ({ operation, proposedEmail, user }) => {
    if (!ACTIVE_STATES.has(operation.state) || operation.expiresAt <= new Date()) return { error: "EXPIRED" };
    if (operation.state === "current_email_pending") return { error: "CURRENT_UNVERIFIED" };
    if (proposedEmail === operation.originalEmail) return { error: "SAME_EMAIL" };
    if (await emailExistsForAnotherUser(proposedEmail, operation.userId)) return { error: "DUPLICATE_EMAIL" };
    if (operation.state === "new_email_verified") return { error: "OPERATION_ALREADY_PENDING" };
    if (operation.state === "new_email_pending") return { error: "OPERATION_ALREADY_PENDING" };
    const requestId = newEmailChangeOperationId();
    if (operation.state === "current_email_verified") {
        const moved = await transitionEmailChange({ operationId: operation.operationId, userId: operation.userId, expectedState: "current_email_verified", nextState: "new_email_pending", values: { proposedEmail, newEmailVerifiedAt: null, newEmailRequestId: requestId } });
        if (moved.modifiedCount !== 1) return { error: "EXPIRED" };
    }
    let otpCreated = false;
    try {
        const otp = await createEmailChangeOtp(user, proposedEmail, "email-change-new", operation.operationId);
        otpCreated = true;
        if (operation.state === "current_email_verified") {
            const finished = await finishNewEmailRequest({ operationId: operation.operationId, userId: operation.userId, requestId });
            if (finished.modifiedCount !== 1) {
                return { error: "EXPIRED" };
            }
        }
        return { otp };
    } catch (error) {
        if (!otpCreated) await transitionEmailChange({ operationId: operation.operationId, userId: operation.userId, expectedState: "new_email_pending", nextState: "current_email_verified", expectedValues: { newEmailRequestId: requestId }, values: { proposedEmail: null, newEmailVerifiedAt: null, newEmailRequestId: null } }).catch(() => {});
        throw error;
    }
};

export const resendEmailChangeCode = async (operation, stage, email, flowToken, user) => {
    if (!["current", "new"].includes(stage)) return { success: false, status: 400, message: "Invalid verification stage." };
    const expectedState = stage === "current" ? "current_email_pending" : "new_email_pending";
    if (!operation || operation.state !== expectedState || operation.expiresAt <= new Date()) return { success: false, status: 410, message: "This email change has expired. Start again." };
    const purpose = stage === "current" ? "email-change-current" : "email-change-new";
    const targetEmail = stage === "current" ? operation.originalEmail : operation.proposedEmail;
    if (!targetEmail || (stage === "new" && email !== targetEmail)) return { success: false, status: 400, message: "Request a verification code for this email address first." };
    if (stage === "new" && operation.newEmailRequestId) {
        const requestOtp = await findEmailChangeOtpForRequestRecovery({ userId: operation.userId, operationId: operation.operationId, purpose, email: targetEmail });
        if (!requestOtp || !["sent", "failed"].includes(requestOtp.deliveryStatus)) return { success: false, status: 409, message: "The verification code request is still processing. Please try again shortly." };
        const released = await finishNewEmailRequest({ operationId: operation.operationId, userId: operation.userId, requestId: operation.newEmailRequestId });
        if (released.modifiedCount !== 1) return { success: false, status: 409, message: "The email change moved to another step. Reload and try again." };
        if (requestOtp.deliveryStatus === "failed") return { success: true, ...(await createEmailChangeOtp(user, targetEmail, purpose, operation.operationId)) };
    }
    const found = await getEmailChangeOtpRecord(targetEmail, purpose, flowToken, operation.userId, operation.operationId);
    if (!found?.record) return { success: true, ...(await createEmailChangeOtp(user, targetEmail, purpose, operation.operationId)) };
    return resendEmailChangeOtp(targetEmail, purpose, flowToken, operation.userId, operation.operationId);
};

export const completeEmailChange = async ({ operation }) => {
    let session;
    try {
        session = await Otp.startSession();
        let confirmedEmail = "";
        await session.withTransaction(async () => {
            const now = new Date();
            const current = await findEmailChangeByOperationAndOwner({ operationId: operation.operationId, userId: operation.userId, session });
            if (!current || current.state !== "new_email_verified" || current.expiresAt <= now || !current.activeUserId) throw new Error("EMAIL_CHANGE_STATE_INVALID");
            const currentProofRecord = await findVerifiedEmailChangeOtp({ userId: current.userId, operationId: current.operationId, purpose: "email-change-current", session });
            const newOtpRecord = await findVerifiedEmailChangeOtp({ userId: current.userId, operationId: current.operationId, purpose: "email-change-new", session });
            if (!currentProofRecord || !newOtpRecord) throw new Error("EMAIL_CHANGE_VERIFICATION_INVALID");
            const duplicate = await findDuplicateEmailForConfirmation({ email: current.proposedEmail, userId: current.userId, session });
            if (duplicate) throw new Error("EMAIL_CHANGE_DUPLICATE");
            const updated = await updateUserEmailForChange({ userId: current.userId, originalEmail: current.originalEmail, proposedEmail: current.proposedEmail, session });
            if (updated.modifiedCount !== 1) throw new Error("EMAIL_CHANGE_USER_CHANGED");
            const completed = await completeEmailChangeOperation({ operationId: current.operationId, userId: current.userId, now, session });
            if (completed.modifiedCount !== 1) throw new Error("EMAIL_CHANGE_STATE_INVALID");
            const invalidated = await invalidateConfirmedEmailChangeOtps({ userId: current.userId, operationId: current.operationId, now, session });
            if (!invalidated.acknowledged) throw new Error("EMAIL_CHANGE_OTP_INVALIDATION_FAILED");
            await clearLegacyEmailChangeState({ userId: current.userId, operationId: current.operationId, operationExpiresAt: current.expiresAt, session });
            confirmedEmail = current.proposedEmail;
        });
        return { success: true, email: confirmedEmail };
    } catch (error) {
        if (["EMAIL_CHANGE_STATE_INVALID", "EMAIL_CHANGE_VERIFICATION_INVALID", "EMAIL_CHANGE_USER_CHANGED"].includes(error.message)) return { success: false, error: "INVALID" };
        if (error.code === 11000 || error.message === "EMAIL_CHANGE_DUPLICATE") return { success: false, error: "DUPLICATE" };
        throw error;
    } finally { if (session) await session.endSession(); }
};

export const cancelActiveEmailChange = async (userId, operationId) => {
    const operation = operationId
        ? await findEmailChangeByOperationAndOwner({ operationId, userId })
        : await findActiveEmailChangeForUser({ userId });
    if (operation && ACTIVE_STATES.has(operation.state)) {
        const session = await Otp.startSession();
        try {
            await session.withTransaction(async () => {
                const now = new Date();
                if (operation.expiresAt <= now) {
                    const expired = await expireEmailChangeOperation({ operationId: operation.operationId, userId, now, session });
                    if (expired.modifiedCount !== 1) throw new Error("EMAIL_CHANGE_CANCEL_CONFLICT");
                } else {
                    const cancelled = await cancelEmailChangeOperation({ operationId: operation.operationId, userId, now, session });
                    if (cancelled.modifiedCount !== 1) {
                        const retryNow = new Date();
                        if (operation.expiresAt > retryNow) throw new Error("EMAIL_CHANGE_CANCEL_CONFLICT");
                        const expired = await expireEmailChangeOperation({ operationId: operation.operationId, userId, now: retryNow, session });
                        if (expired.modifiedCount !== 1) throw new Error("EMAIL_CHANGE_CANCEL_CONFLICT");
                    }
                }
                const invalidated = await invalidateConfirmedEmailChangeOtps({ userId, operationId: operation.operationId, now, session });
                if (!invalidated.acknowledged) throw new Error("EMAIL_CHANGE_OTP_INVALIDATION_FAILED");
                await clearLegacyEmailChangeState({ userId, operationId: operation.operationId, operationExpiresAt: operation.expiresAt, session });
            });
        } catch (error) {
            if (error.message === "EMAIL_CHANGE_CANCEL_CONFLICT") return false;
            throw error;
        } finally { await session.endSession(); }
    } else if (!operation) {
        const legacy = await findEmailChangePageUser(userId);
        if (legacy?.emailChangeOperationId) {
            await invalidateEmailChangeOtpsForUser(userId);
            await clearLegacyEmailChangeState({ userId, operationId: legacy.emailChangeOperationId, operationExpiresAt: legacy.emailChangeOperationExpiresAt });
        }
    }
    return true;
};
