import Otp from "../models/otp.js";
import { invalidateConfirmedEmailChangeOtps, invalidateEmailChangeOtpsForUser } from "../repositories/otpRepository.js";
import { cancelEmailChange, confirmEmailChange, emailExistsForAnotherUser, findDuplicateEmailForConfirmation, findEmailChangeActiveUser, findEmailChangeConfirmationUser, findEmailChangePageUser, findEmailChangeUser, reserveEmailChange, setEmailChangeProposedEmail } from "../repositories/userRepository.js";

import { normalizeEmail, validateEmail } from "../validators/signupValidation.js";
import { createEmailChangeOtp, getEmailChangeOtpRecord, newEmailChangeOperationId, resendEmailChangeOtp, verifyEmailChangeOtp, } from "../services/otp.js";

const CURRENT_PROOF_COOKIE = "quizzo_email_change_current";
const CURRENT_OTP_COOKIE = "quizzo_email_change_current_otp";
const NEW_OTP_COOKIE = "quizzo_email_change_new_otp";

const cookieOptions = (maxAge = 15 * 60 * 1000) => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge,
});

const readCookie = (req, name) =>
    req.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`))
        ?.slice(name.length + 1) || "";

const clearFlowCookies = (res) =>
    [CURRENT_PROOF_COOKIE, CURRENT_OTP_COOKIE, NEW_OTP_COOKIE].forEach((name) =>
        res.clearCookie(name, cookieOptions()),
    );

const fail = (res, status, message) =>
    res.status(status).json({ success: false, message });

const operationExpired = (user) =>
    !user?.emailChangeOperationExpiresAt ||
    user.emailChangeOperationExpiresAt <= new Date();

const getPage = async (req, res) => {
    const user = await findEmailChangePageUser(req.user._id);
    const queryEmail = normalizeEmail(req.query.email);
    let proposedEmail = queryEmail;
    let initialStep = "current-send";
    let currentResendAvailableAt = "";
    let newResendAvailableAt = "";
    const serverTime = new Date().toISOString();
    const canResume =
        !operationExpired(user) &&
        (!queryEmail ||
            !user.emailChangeProposedEmail ||
            queryEmail === user.emailChangeProposedEmail);
    if (canResume) {
        const proof = await checkCurrentProof(req, user);
        if (proof) {
            proposedEmail = user.emailChangeProposedEmail || queryEmail;
            const newToken = readCookie(req, NEW_OTP_COOKIE);
            const foundNew =
                proposedEmail && newToken
                    ? await getEmailChangeOtpRecord(
                          proposedEmail,
                          "email-change-new",
                          newToken,
                          user._id,
                          proof.operationId,
                      )
                    : null;
            if (
                foundNew?.record?.verifiedAt &&
                foundNew.record.deliveryStatus === "sent"
            ) {
                initialStep = "confirm";
            } else if (
                foundNew?.record &&
                !foundNew.record.isUsed &&
                foundNew.record.deliveryStatus === "sent"
            ) {
                initialStep = "new-otp";
                newResendAvailableAt = (
                    foundNew.record.resendBlockedUntil ||
                    new Date(
                        (
                            foundNew.record.lastResendAt ||
                            foundNew.record.createdAt
                        ).getTime() + 45_000,
                    )
                ).toISOString();
            } else {
                initialStep = "new-email";
            }
        } else {
            const currentToken = readCookie(req, CURRENT_OTP_COOKIE);
            const foundCurrent = currentToken
                ? await getEmailChangeOtpRecord(
                      user.email,
                      "email-change-current",
                      currentToken,
                      user._id,
                      user.emailChangeOperationId,
                  )
                : null;
            if (
                foundCurrent?.record &&
                !foundCurrent.record.isUsed &&
                foundCurrent.record.deliveryStatus === "sent"
            ) {
                initialStep = "current-otp";
                currentResendAvailableAt = (
                    foundCurrent.record.resendBlockedUntil ||
                    new Date(
                        (
                            foundCurrent.record.lastResendAt ||
                            foundCurrent.record.createdAt
                        ).getTime() + 45_000,
                    )
                ).toISOString();
            }
        }
    }
    return res.render("pages/user/profile/change-email", {
        currentPath: "/profile/change-email",
        currentEmail: user?.email || req.user.email,
        proposedEmail,
        initialStep,
        currentResendAvailableAt,
        newResendAvailableAt,
        serverTime,
    });
};

const postStart = async (req, res) => {
    const user = await findEmailChangeActiveUser(req.user._id);
    if (!user) return fail(res, 404, "Your account could not be found.");
    const operationId = newEmailChangeOperationId();
    const reserved = await reserveEmailChange({ userId: user._id, email: user.email, operationId, expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
    if (reserved.modifiedCount !== 1)
        return fail(
            res,
            409,
            "Your account changed. Reload the page and try again.",
        );
    await invalidateEmailChangeOtpsForUser(user._id);
    clearFlowCookies(res);
    try {
        const sent = await createEmailChangeOtp(
            user,
            user.email,
            "email-change-current",
            operationId,
        );
        res.cookie(CURRENT_OTP_COOKIE, sent.flowToken, cookieOptions());
        return res.json({
            success: true,
            message: `Verification code sent to ${user.email}.`,
            email: user.email,
            resendAvailableAt: sent.resendAvailableAt,
            serverTime: sent.serverTime,
        });
    } catch (error) {
        if (error.code === 11000)
            return fail(
                res,
                409,
                "A verification request is already active. Please wait and try again.",
            );
        return fail(
            res,
            500,
            "Unable to send a verification code right now. Please try again.",
        );
    }
};

const postVerifyCurrent = async (req, res) => {
    const user = await findEmailChangeUser(req.user._id);
    const token = readCookie(req, CURRENT_OTP_COOKIE);
    if (
        !user ||
        user.status !== "active" ||
        !user.isEmailVerified ||
        !user.emailChangeOperationId ||
        operationExpired(user) ||
        !token
    )
        return fail(res, 400, "This email change has expired. Start again.");
    try {
        const result = await verifyEmailChangeOtp(
            user.email,
            req.body?.otp,
            "email-change-current",
            token,
            user._id,
            user.emailChangeOperationId,
            user.emailChangeOperationExpiresAt,
        );
        if (!result.success) return fail(res, 400, result.message);
        res.cookie(CURRENT_PROOF_COOKIE, result.flowToken, cookieOptions());
        res.clearCookie(CURRENT_OTP_COOKIE, cookieOptions());
        return res.json({
            success: true,
            message:
                "Current email verified. You can now verify your new email.",
        });
    } catch {
        return fail(
            res,
            500,
            "Unable to verify the code right now. Please try again.",
        );
    }
};

const checkCurrentProof = async (req, user) => {
    const proof = readCookie(req, CURRENT_PROOF_COOKIE);
    if (!user?.emailChangeOperationId || operationExpired(user) || !proof)
        return null;
    const found = await getEmailChangeOtpRecord(
        user.email,
        "email-change-current",
        proof,
        user._id,
        user.emailChangeOperationId,
    );
    if (!found?.record?.verifiedAt) return null;
    return { proof, operationId: user.emailChangeOperationId };
};

const postSendNew = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const emailError = validateEmail(email);
    if (emailError) return res.status(400).json({ success: false, field: "email", message: emailError });
    const user = await findEmailChangeUser(req.user._id);
    if (!user || user.status !== "active" || !user.isEmailVerified)
        return fail(res, 404, "Your account could not be found.");
    if (operationExpired(user))
        return fail(res, 400, "This email change has expired. Start again.");
    const proof = await checkCurrentProof(req, user);
    if (!proof)
        return fail(res, 403, "Verify your current email before continuing.");
    if (email === user.email)
        return fail(
            res,
            400,
            "Enter an email address different from your current one.",
        );
    if (await emailExistsForAnotherUser(email, user._id))
        return fail(res, 409, "An account already uses that email address.");
    const proposed = await setEmailChangeProposedEmail({ userId: user._id, email: user.email, operationId: proof.operationId, proposedEmail: email, now: new Date() });
    if (proposed.modifiedCount !== 1)
        return fail(res, 409, "Your email change expired. Start again.");
    try {
        const sent = await createEmailChangeOtp(
            user,
            email,
            "email-change-new",
            proof.operationId,
        );
        res.cookie(NEW_OTP_COOKIE, sent.flowToken, cookieOptions());
        return res.json({
            success: true,
            message: `Verification code sent to ${email}.`,
            email,
            resendAvailableAt: sent.resendAvailableAt,
            serverTime: sent.serverTime,
        });
    } catch (error) {
        if (error.code === 11000)
            return fail(
                res,
                409,
                "A verification request is already active. Please wait and try again.",
            );
        return fail(
            res,
            500,
            "Unable to send a verification code right now. Please try again.",
        );
    }
};

const postVerifyNew = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const emailError = validateEmail(email);
    if (emailError) return res.status(400).json({ success: false, field: "email", message: emailError });
    const user = await findEmailChangeUser(req.user._id);
    if (!user || user.status !== "active" || !user.isEmailVerified)
        return fail(res, 404, "Your account could not be found.");
    if (operationExpired(user))
        return fail(res, 400, "This email change has expired. Start again.");
    const proof = await checkCurrentProof(req, user);
    if (!proof)
        return fail(res, 403, "Verify your current email before continuing.");
    const token = readCookie(req, NEW_OTP_COOKIE);
    if (user.emailChangeProposedEmail !== email)
        return fail(
            res,
            400,
            "Request a verification code for this email address first.",
        );
    if (await emailExistsForAnotherUser(email, user._id))
        return fail(res, 409, "An account already uses that email address.");
    try {
        const result = await verifyEmailChangeOtp(
            email,
            req.body?.otp,
            "email-change-new",
            token,
            user._id,
            proof.operationId,
            user.emailChangeOperationExpiresAt,
        );
        if (!result.success) return fail(res, 400, result.message);
        return res.json({
            success: true,
            message: "New email verified. Confirm to save it to your account.",
        });
    } catch (error) {
        if (error.code === 11000)
            return fail(
                res,
                409,
                "An account already uses that email address.",
            );
        return fail(
            res,
            500,
            "Unable to update your email right now. Please try again.",
        );
    }
};

const postConfirm = async (req, res) => {
    const currentProof = readCookie(req, CURRENT_PROOF_COOKIE);
    const newOtpToken = readCookie(req, NEW_OTP_COOKIE);
    let session;
    try {
        session = await Otp.startSession();
        let confirmedEmail = "";
        await session.withTransaction(async () => {
            const now = new Date();
            const user = await findEmailChangeConfirmationUser({ userId: req.user._id, now, session });
            if (!user || !currentProof || !newOtpToken)
                throw new Error("EMAIL_CHANGE_OPERATION_INVALID");
            const currentVerification = await getEmailChangeOtpRecord(
                user.email,
                "email-change-current",
                currentProof,
                user._id,
                user.emailChangeOperationId,
                session,
            );
            if (
                !currentVerification?.record?.verifiedAt ||
                currentVerification.record.deliveryStatus !== "sent"
            )
                throw new Error("EMAIL_CHANGE_CURRENT_UNVERIFIED");
            const newVerification = await getEmailChangeOtpRecord(
                user.emailChangeProposedEmail,
                "email-change-new",
                newOtpToken,
                user._id,
                user.emailChangeOperationId,
                session,
            );
            if (
                !newVerification?.record?.verifiedAt ||
                newVerification.record.deliveryStatus !== "sent"
            )
                throw new Error("EMAIL_CHANGE_NEW_UNVERIFIED");
            const duplicate = await findDuplicateEmailForConfirmation({ email: user.emailChangeProposedEmail, userId: user._id, session });
            if (duplicate) throw new Error("EMAIL_CHANGE_DUPLICATE");
            const updated = await confirmEmailChange({ userId: user._id, email: user.email, operationId: user.emailChangeOperationId, proposedEmail: user.emailChangeProposedEmail, now, session });
            if (updated.modifiedCount !== 1)
                throw new Error("EMAIL_CHANGE_OPERATION_INVALID");
            const invalidated = await invalidateConfirmedEmailChangeOtps({
                userId: user._id,
                operationId: user.emailChangeOperationId,
                now,
                session,
            });
            if (invalidated.acknowledged !== true)
                throw new Error("EMAIL_CHANGE_OTP_INVALIDATION_FAILED");
            confirmedEmail = user.emailChangeProposedEmail;
        });
        clearFlowCookies(res);
        return res.json({
            success: true,
            message: "Your email address has been updated.",
            email: confirmedEmail,
            redirect: "/profile/edit?accountSuccess=email",
        });
    } catch (error) {
        if (error.code === 11000 || error.message === "EMAIL_CHANGE_DUPLICATE")
            return fail(
                res,
                409,
                "An account already uses that email address.",
            );
        if (
            [
                "EMAIL_CHANGE_OPERATION_INVALID",
                "EMAIL_CHANGE_CURRENT_UNVERIFIED",
                "EMAIL_CHANGE_NEW_UNVERIFIED",
            ].includes(error.message)
        )
            return fail(
                res,
                403,
                "Both email verification steps must be completed before confirming the change.",
            );
        return fail(
            res,
            500,
            "Unable to confirm your email change. Your current email has not been changed.",
        );
    } finally {
        if (session) await session.endSession();
    }
};

const postResend = async (req, res) => {
    const stage = req.body?.stage;
    const user = await findEmailChangeUser(req.user._id);
    if (!user || !user.emailChangeOperationId || operationExpired(user))
        return fail(res, 400, "This email change has expired. Start again.");
    try {
        let result;
        if (stage === "current") {
            const token = readCookie(req, CURRENT_OTP_COOKIE);
            result = await resendEmailChangeOtp(
                user.email,
                "email-change-current",
                token,
                user._id,
                user.emailChangeOperationId,
            );
        } else if (stage === "new") {
            const proof = await checkCurrentProof(req, user);
            const email = normalizeEmail(req.body?.email);
            const emailError = validateEmail(email);
            if (emailError) return res.status(400).json({ success: false, field: "email", message: emailError });
            if (!proof)
                return fail(
                    res,
                    403,
                    "Verify your current email before continuing.",
                );
            if (user.emailChangeProposedEmail !== email)
                return fail(
                    res,
                    400,
                    "Request a verification code for this email address first.",
                );
            const token = readCookie(req, NEW_OTP_COOKIE);
            result = await resendEmailChangeOtp(
                email,
                "email-change-new",
                token,
                user._id,
                proof.operationId,
            );
        } else return fail(res, 400, "Invalid verification stage.");
        if (!result.success)
            return res.status(result.status || 400).json({
                success: false,
                message: result.message,
                ...(result.resendAvailableAt
                    ? { resendAvailableAt: result.resendAvailableAt }
                    : {}),
                ...(result.serverTime ? { serverTime: result.serverTime } : {}),
            });
        return res.json(result);
    } catch {
        return fail(
            res,
            500,
            "Unable to resend a verification code right now.",
        );
    }
};

const postCancel = async (req, res) => {
    await cancelEmailChange(req.user._id);
    await invalidateEmailChangeOtpsForUser(req.user._id);
    clearFlowCookies(res);
    return res.json({ success: true });
};

export default {
    getPage,
    postStart,
    postVerifyCurrent,
    postSendNew,
    postVerifyNew,
    postConfirm,
    postResend,
    postCancel,
};
