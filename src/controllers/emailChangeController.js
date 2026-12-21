import { clearLegacyEmailChangeState, findEmailChangeActiveUser, findEmailChangePageUser } from "../repositories/userRepository.js";
import { cancelActiveEmailChange, completeEmailChange, getActiveEmailChange, adoptLegacyEmailChange, resendEmailChangeCode, sendNewEmailCode, startEmailChange, verifyEmailChangeStage } from "../services/emailChange.js";
import { getEmailChangeOtpRecord } from "../services/otp.js";
import { normalizeEmail, validateEmail } from "../validators/signupValidation.js";

const CURRENT_PROOF_COOKIE = "quizzo_email_change_current";
const CURRENT_OTP_COOKIE = "quizzo_email_change_current_otp";
const NEW_OTP_COOKIE = "quizzo_email_change_new_otp";
const cookieOptions = (maxAge = 15 * 60 * 1000) => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge });

const readCookie = (req, name) => req.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";
const clearFlowCookies = (res) => [CURRENT_PROOF_COOKIE, CURRENT_OTP_COOKIE, NEW_OTP_COOKIE].forEach((name) => res.clearCookie(name, cookieOptions()));
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const stepFor = (operation) => ({ current_email_pending: "current-otp", current_email_verified: "new-email", new_email_pending: "new-otp", new_email_verified: "confirm" })[operation?.state] || "current-send";

const getPage = async (req, res, next) => {
    try {
        const user = await findEmailChangeActiveUser(req.user._id);
        if (!user) return res.redirect("/");
        let operation = await getActiveEmailChange(user._id);
        if (!operation) {
            const legacy = await findEmailChangePageUser(user._id);
            operation = await adoptLegacyEmailChange({ user: legacy, currentProof: readCookie(req, CURRENT_PROOF_COOKIE), currentOtpToken: readCookie(req, CURRENT_OTP_COOKIE), newOtpToken: readCookie(req, NEW_OTP_COOKIE) });
            if (!operation && legacy?.emailChangeOperationId) await clearLegacyEmailChangeState({ userId: user._id, operationId: legacy.emailChangeOperationId, operationExpiresAt: legacy.emailChangeOperationExpiresAt });
        }
        if (operation?.expiresAt <= new Date()) {
            await cancelActiveEmailChange(user._id, operation.operationId);
            operation = null;
            clearFlowCookies(res);
        }
        const currentEmail = operation?.originalEmail || user.email;
        const proposedEmail = operation?.proposedEmail || normalizeEmail(req.query.email);
        let currentResendAvailableAt = "";
        let newResendAvailableAt = "";
        if (operation?.state === "current_email_pending") {
            const found = await getEmailChangeOtpRecord(currentEmail, "email-change-current", readCookie(req, CURRENT_OTP_COOKIE), user._id, operation.operationId);
            if (found?.record && !found.record.isUsed) currentResendAvailableAt = (found.record.resendBlockedUntil || new Date((found.record.lastResendAt || found.record.createdAt).getTime() + 45_000)).toISOString();
            else currentResendAvailableAt = new Date().toISOString();
        }
        if (operation?.state === "new_email_pending") {
            const found = await getEmailChangeOtpRecord(proposedEmail, "email-change-new", readCookie(req, NEW_OTP_COOKIE), user._id, operation.operationId);
            if (found?.record && !found.record.isUsed) newResendAvailableAt = (found.record.resendBlockedUntil || new Date((found.record.lastResendAt || found.record.createdAt).getTime() + 45_000)).toISOString();
            else newResendAvailableAt = new Date().toISOString();
        }
        return res.render("pages/user/profile/change-email", { currentPath: "/profile/change-email", currentEmail, proposedEmail, initialStep: stepFor(operation), currentResendAvailableAt, newResendAvailableAt, serverTime: new Date().toISOString() });
    } catch (error) { return next(error); }
};

const postStart = async (req, res) => {
    try {
        const result = await startEmailChange(req.user._id);
        if (result.error === "ACCOUNT_MISSING") return fail(res, 404, "Your account could not be found.");
        if (result.error === "LEGACY_ACTIVE") return fail(res, 409, "An email change is already in progress. Reload this page to resume or cancel it.");
        if (result.error === "ALREADY_ACTIVE") return fail(res, 409, "An email change is already in progress. Resume or cancel it before starting another.");
        clearFlowCookies(res);
        res.cookie(CURRENT_OTP_COOKIE, result.otp.flowToken, cookieOptions());
        return res.json({ success: true, message: `Verification code sent to ${result.user.email}.`, email: result.user.email, resendAvailableAt: result.otp.resendAvailableAt, serverTime: result.otp.serverTime });
    } catch (error) {
        if (error.code === 11000) return fail(res, 409, "An email change is already in progress. Resume or cancel it before starting another.");
        return fail(res, 500, "Unable to send a verification code right now. Please try again.");
    }
};

const postVerifyCurrent = async (req, res) => {
    const operation = await getActiveEmailChange(req.user._id);
    const token = readCookie(req, CURRENT_OTP_COOKIE);
    if (!operation || operation.state !== "current_email_pending") return fail(res, 400, "This email change has expired. Start again.");
    try {
        const result = await verifyEmailChangeStage({ operation, email: operation.originalEmail, purpose: "email-change-current", flowToken: token, submittedOtp: req.body?.otp });
        if (!result.success) return fail(res, 400, result.message);
        res.cookie(CURRENT_PROOF_COOKIE, result.flowToken, cookieOptions());
        res.clearCookie(CURRENT_OTP_COOKIE, cookieOptions());
        return res.json({ success: true, message: "Current email verified. You can now verify your new email." });
    } catch { return fail(res, 500, "Unable to verify the code right now. Please try again."); }
};

const postSendNew = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const emailError = validateEmail(email);
    if (emailError) return res.status(400).json({ success: false, field: "email", message: emailError });
    const operation = await getActiveEmailChange(req.user._id);
    const user = await findEmailChangeActiveUser(req.user._id);
    if (!operation || !user) return fail(res, 400, "This email change has expired. Start again.");
    try {
        const result = await sendNewEmailCode({ operation, proposedEmail: email, user });
        const errors = { EXPIRED: [400, "This email change has expired. Start again."], CURRENT_UNVERIFIED: [403, "Verify your current email before continuing."], SAME_EMAIL: [400, "Enter an email address different from your current one."], DUPLICATE_EMAIL: [409, "An account already uses that email address."], OPERATION_ALREADY_PENDING: [409, "This email change already has another email address pending."] };
        if (result.error) return fail(res, ...(errors[result.error] || [409, "Unable to continue this email change."]));
        res.cookie(NEW_OTP_COOKIE, result.otp.flowToken, cookieOptions());
        return res.json({ success: true, message: `Verification code sent to ${email}.`, email, resendAvailableAt: result.otp.resendAvailableAt, serverTime: result.otp.serverTime });
    } catch (error) {
        if (error.code === 11000) return fail(res, 409, "A verification request is already active. Please wait and try again.");
        return fail(res, 500, "Unable to send a verification code right now. Please try again.");
    }
};

const postVerifyNew = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const emailError = validateEmail(email);
    if (emailError) return res.status(400).json({ success: false, field: "email", message: emailError });
    const operation = await getActiveEmailChange(req.user._id);
    const token = readCookie(req, NEW_OTP_COOKIE);
    if (!operation || operation.state !== "new_email_pending" || operation.proposedEmail !== email) return fail(res, 400, "Request a verification code for this email address first.");
    try {
        const result = await verifyEmailChangeStage({ operation, email, purpose: "email-change-new", flowToken: token, submittedOtp: req.body?.otp });
        if (!result.success) return fail(res, 400, result.message);
        return res.json({ success: true, message: "New email verified. Confirm to save it to your account." });
    } catch { return fail(res, 500, "Unable to verify the code right now. Please try again."); }
};

const postConfirm = async (req, res) => {
    const operation = await getActiveEmailChange(req.user._id);
    if (!operation || operation.state !== "new_email_verified") return fail(res, 403, "Both email verification steps must be completed before confirming the change.");
    try {
        const result = await completeEmailChange({ operation });
        if (!result.success && result.error === "DUPLICATE") return fail(res, 409, "An account already uses that email address.");
        if (!result.success) return fail(res, 403, "This email change is no longer active. Start again.");
        clearFlowCookies(res);
        return res.json({ success: true, message: "Your email address has been updated.", email: result.email, redirect: "/profile/edit?accountSuccess=email" });
    } catch { return fail(res, 500, "Unable to confirm your email change. Your current email has not been changed."); }
};

const postResend = async (req, res) => {
    const stage = req.body?.stage;
    const operation = await getActiveEmailChange(req.user._id);
    if (!operation) return fail(res, 410, "This email change has expired. Start again.");
    const user = await findEmailChangeActiveUser(req.user._id);
    if (!user) return fail(res, 404, "Your account could not be found.");
    const token = stage === "current" ? readCookie(req, CURRENT_OTP_COOKIE) : readCookie(req, NEW_OTP_COOKIE);
    try {
        const result = await resendEmailChangeCode(operation, stage, normalizeEmail(req.body?.email), token, user);
        if (!result.success) return res.status(result.status || 400).json(result);
        res.cookie(stage === "current" ? CURRENT_OTP_COOKIE : NEW_OTP_COOKIE, result.flowToken, cookieOptions());
        return res.json(result);
    } catch { return fail(res, 503, "Unable to send a new verification code right now."); }
};

const postCancel = async (req, res) => {
    const cancelled = await cancelActiveEmailChange(req.user._id);
    if (!cancelled) return fail(res, 409, "This email change is no longer active.");
    clearFlowCookies(res);
    return res.json({ success: true });
};

export default { getPage, postStart, postVerifyCurrent, postSendNew, postVerifyNew, postConfirm, postResend, postCancel };
