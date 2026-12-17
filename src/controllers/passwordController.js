import User from "../models/user.js";
import Otp from "../models/otp.js";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cancelOtp, completeForgotPasswordReset, createForgotPasswordOtp, getOtpState, resendOtp, hasValidForgotPasswordAuthorization, verifyForgotPasswordOtp, createAuthenticatedPasswordChangeOtp, getAuthenticatedPasswordChangeOtpState, resendAuthenticatedPasswordChangeOtp, verifyAuthenticatedPasswordChangeOtp, hasValidAuthenticatedPasswordChangeAuthorization, completeAuthenticatedPasswordChange, } from "../services/otp.js";
import { normalizeEmail, validateEmail, validatePassword, validatePasswordConfirmation, } from "../validators/signupValidation.js";

const RESET_COOKIE = "quizzo_password_reset";
const RESET_CONTEXT_COOKIE = "quizzo_password_reset_context";
const PROFILE_PASSWORD_OTP_COOKIE = "quizzo_profile_password_otp";
const PROFILE_PASSWORD_RESET_COOKIE = "quizzo_profile_password_reset";
const getOtpFlowCookie = (email) =>
    `quizzo_recovery_otp_${createHash("sha256")
        .update(typeof email === "string" ? email.trim().toLowerCase() : "")
        .digest("hex")
        .slice(0, 16)}`;

const otpFlowCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 15 * 60 * 1000,
});

const resetCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
});

const resetContextCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
});

const resetContextSignature = (userId) => {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret || secret.length < 32) return "";
    return createHmac("sha256", secret)
        .update(`quizzo:forgot-password-context:profile:${userId}`)
        .digest("hex");
};

const getCookie = (req, name) =>
    req.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`))
        ?.slice(name.length + 1) || "";

const getResetContext = (req) => {
    const [context, boundUserId, suppliedSignature] = getCookie(req, RESET_CONTEXT_COOKIE).split(".");
    const authenticatedUserId = req.user?._id?.toString();
    const expectedSignature = authenticatedUserId ? resetContextSignature(authenticatedUserId) : "";
    if (context !== "profile" || !authenticatedUserId || boundUserId !== authenticatedUserId || !expectedSignature || !/^[a-f0-9]{64}$/.test(suppliedSignature || "")) {
        return "login";
    }
    const supplied = Buffer.from(suppliedSignature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected)
        ? "profile"
        : "login";
};

const setResetContext = (res, userId, maxAge) => {
    const normalizedUserId = userId?.toString();
    const signature = normalizedUserId ? resetContextSignature(normalizedUserId) : "";
    if (!signature) return false;
    res.cookie(RESET_CONTEXT_COOKIE, `profile.${normalizedUserId}.${signature}`, {
        ...resetContextCookieOptions(),
        maxAge,
    });
    return true;
};

const refreshProfileResetContext = (req, res, maxAge = 30 * 60 * 1000) => {
    if (getResetContext(req) === "profile") {
        setResetContext(res, req.user._id, maxAge);
    }
};

const clearResetContext = (res) =>
    res.clearCookie(RESET_CONTEXT_COOKIE, resetContextCookieOptions());

const getProfileBoundEmail = async (req, submittedEmail, includePassword = false) => {
    if (getResetContext(req) !== "profile") return { resetContext: "login" };
    const user = await findProfileRecoveryUser(req.user._id, includePassword);
    if (!user) {
        return {
            resetContext: "profile",
            status: 401,
            message: "Your session expired. Please sign in and try again.",
        };
    }
    const registeredEmail = normalizeEmail(user.email);
    if (normalizeEmail(submittedEmail) !== registeredEmail) {
        return {
            resetContext: "profile",
            status: 400,
            field: "email",
            message: "Enter the email address registered to your account.",
        };
    }
    return { resetContext: "profile", user, email: registeredEmail };
};

const findProfileRecoveryUser = (userId, includePassword = false) =>
    User.findOne({ _id: userId, status: "active", isEmailVerified: true })
        .select(includePassword ? "email +password" : "email");

const getForgotPassword = async (req, res, next) => {
    try {
        let resetContext = "login";
        let registeredEmail = "";
        if (req.query?.context === "profile" && req.user) {
            const user = await findProfileRecoveryUser(req.user._id);
            if (user && setResetContext(res, user._id, 30 * 60 * 1000)) {
                resetContext = "profile";
                registeredEmail = normalizeEmail(user.email);
            }
        }
        if (resetContext !== "profile") clearResetContext(res);
        return res.render("pages/user/password/forgot-password", {
            resetContext,
            registeredEmail,
        });
    } catch (error) {
        return next(error);
    }
};

const getVerifyCode = async (req, res, next) => {
    try {
        let resetContext = getResetContext(req);
        let registeredEmail = "";
        if (resetContext === "profile") {
            const user = await findProfileRecoveryUser(req.user._id);
            if (user) registeredEmail = normalizeEmail(user.email);
            else resetContext = "login";
        }
        if (resetContext !== "profile") clearResetContext(res);
        else refreshProfileResetContext(req, res);
        return res.render("pages/user/password/verify-code", {
            resetContext,
            registeredEmail,
        });
    } catch (error) {
        return next(error);
    }
};

const getForgotPasswordOtpState = async (req, res) => {
    const startedAt = Date.now();
    try {
        const email = getResetContext(req) === "profile"
            ? normalizeEmail(req.user.email)
            : req.query.email;
        const state = await getOtpState(
            email,
            "forgot-password",
            getCookie(req, getOtpFlowCookie(email)),
        );
        const serverTime = Date.now();
        return res.json({
            success: true,
            state: {
                ...state,
                serverTime: new Date(serverTime).toISOString(),
                serverProcessingMs: serverTime - startedAt,
            },
        });
    } catch {
        return res
            .status(500)
            .json({
                success: false,
                message: "Unable to load verification status.",
            });
    }
};

const postResendForgotPasswordOtp = async (req, res) => {
    const startedAt = Date.now();
    try {
        const bound = await getProfileBoundEmail(req, req.body?.email);
        if (bound.message) return res.status(bound.status).json({ success: false, message: bound.message, ...(bound.field ? { field: bound.field } : {}) });
        const email = bound.resetContext === "profile" ? bound.email : req.body?.email;
        refreshProfileResetContext(req, res);
        const result = await resendOtp(
            email,
            "forgot-password",
            getCookie(req, getOtpFlowCookie(email)),
        );
        if (result.success && result.flowToken)
            res.cookie(
                getOtpFlowCookie(email),
                result.flowToken,
                otpFlowCookieOptions(),
            );
        const { flowToken, ...response } = result;
        const serverTime = Date.now();
        return res
            .status(result.success ? 200 : result.status)
            .json({
                ...response,
                serverTime: new Date(serverTime).toISOString(),
                serverProcessingMs: serverTime - startedAt,
            });
    } catch {
        return res
            .status(503)
            .json({
                success: false,
                message:
                    "Unable to send a new recovery code. Your current code remains valid.",
            });
    }
};

const postCancelForgotPasswordOtp = async (req, res) => {
    try {
        const bound = await getProfileBoundEmail(req, req.body?.email);
        if (bound.message) return res.status(bound.status).json({ success: false, message: bound.message, ...(bound.field ? { field: bound.field } : {}) });
        const email = bound.resetContext === "profile" ? bound.email : req.body?.email;
        await cancelOtp(
            email,
            "forgot-password",
            getCookie(req, getOtpFlowCookie(email)),
        );
        res.clearCookie(getOtpFlowCookie(email), {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/",
        });
        return res.json({ success: true });
    } catch {
        return res.status(500).json({ success: false });
    }
};

const getChangePassword = async (req, res, next) => {
    try {
        const resetContext = getResetContext(req);
        const resetToken = getCookie(req, RESET_COOKIE);
        if (!(await hasValidForgotPasswordAuthorization(
            resetToken,
            resetContext === "profile" ? req.user._id : null,
        ))) {
            return res.redirect(
                resetContext === "profile"
                    ? "/forgot-password?context=profile"
                    : "/forgot-password",
            );
        }
        refreshProfileResetContext(req, res, 10 * 60 * 1000);
        return res.render("pages/user/password/change-password", {
            resetContext,
        });
    } catch (error) {
        return next(error);
    }
};

const postForgotPassword = async (req, res) => {
    try {
        const bound = await getProfileBoundEmail(req, req.body?.email, true);
        if (bound.message) {
            return res.status(bound.status).json({
                success: false,
                ...(bound.field ? { field: bound.field } : {}),
                message: bound.message,
            });
        }

        let email;
        let user;
        if (bound.resetContext === "profile") {
            email = bound.email;
            user = bound.user;
            refreshProfileResetContext(req, res);
        } else {
            email = typeof req.body?.email === "string"
                ? req.body.email.trim().toLowerCase()
                : "";
            const emailError = validateEmail(email);
            if (emailError) {
                return res.status(400).json({ success: false, message: emailError });
            }
            user = await User.findOne({
                email,
                $or: [
                    { status: "active", isEmailVerified: true },
                    { status: "pending", isEmailVerified: false },
                ],
                password: { $exists: true, $ne: null },
            }).select("+password");
            clearResetContext(res);
        }

        const flowToken = user?.password
            ? await createForgotPasswordOtp(user)
            : null;
        if (flowToken)
            res.cookie(
                getOtpFlowCookie(email),
                flowToken,
                otpFlowCookieOptions(),
            );
        else
            res.clearCookie(getOtpFlowCookie(email), {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "strict",
                path: "/",
            });
        return res.json({
            success: true,
            message:
                "If an eligible account exists for this email, a recovery code has been sent.",
        });
    } catch {
        // Keep the response identical for unknown accounts and mail failures.
        return res.json({
            success: true,
            message:
                "If an eligible account exists for this email, a recovery code has been sent.",
        });
    }
};

const postVerifyCode = async (req, res) => {
    try {
        const bound = await getProfileBoundEmail(req, req.body?.email);
        if (bound.message) {
            return res.status(bound.status).json({
                success: false,
                message: bound.message,
            });
        }
        const email = bound.resetContext === "profile"
            ? bound.email
            : typeof req.body?.email === "string"
                ? req.body.email.trim().toLowerCase()
                : "";
        if (bound.resetContext === "profile") {
            const accountOtp = await Otp.findOne({
                userId: bound.user._id,
                email,
                purpose: "forgot-password",
                deliveryStatus: "sent",
                isUsed: false,
                expiresAt: { $gt: new Date() },
                attempts: { $lt: 5 },
            }).select("_id");
            if (!accountOtp) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid or expired verification code.",
                });
            }
        }
        const result = await verifyForgotPasswordOtp(email, req.body?.otp);
        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: result.message,
            });
        }

        res.cookie(RESET_COOKIE, result.resetToken, {
            ...resetCookieOptions(),
            maxAge: 10 * 60 * 1000,
        });
        refreshProfileResetContext(req, res, 10 * 60 * 1000);
        res.clearCookie(getOtpFlowCookie(email), {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/",
        });
        return res.json({ success: true, redirect: "/change-password" });
    } catch {
        return res.status(500).json({
            success: false,
            message: "Unable to verify your code right now. Please try again.",
        });
    }
};

const postChangePassword = async (req, res) => {
    const resetContext = getResetContext(req);
    const newPassword =
        typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword =
        typeof req.body?.confirmPassword === "string"
            ? req.body.confirmPassword
            : "";
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
        return res.status(400).json({
            success: false,
            field: "newPassword",
            message: passwordError,
        });
    }
    if (!confirmPassword || confirmPassword !== newPassword) {
        return res.status(400).json({
            success: false,
            field: "confirmPassword",
            message: "Passwords do not match.",
        });
    }

    try {
        const reset = await completeForgotPasswordReset(
            getCookie(req, RESET_COOKIE),
            newPassword,
            resetContext === "profile" ? req.user._id : null,
        );
        if (!reset) {
            return res.status(403).json({
                success: false,
                message:
                    "Your password reset authorization is invalid or expired. Please request a new code.",
            });
        }

        res.clearCookie(RESET_COOKIE, resetCookieOptions());
        clearResetContext(res);
        return res.json({
            success: true,
            message: "Your password has been reset successfully.",
            redirect:
                resetContext === "profile"
                    ? "/profile/edit?accountSuccess=password"
                    : "/",
        });
    } catch {
        return res.status(500).json({
            success: false,
            message:
                "Unable to reset your password right now. Please try again.",
        });
    }
};

const postStartProfilePasswordChange = async (req, res) => {
    try {
        const user = await User.findOne({ _id: req.user._id, status: "active", isEmailVerified: true }).select("email status isEmailVerified +password");
        if (!user?.password) return res.status(400).json({ success: false, message: "This account does not have a password to change." });
        res.clearCookie(PROFILE_PASSWORD_OTP_COOKIE, otpFlowCookieOptions());
        res.clearCookie(PROFILE_PASSWORD_RESET_COOKIE, resetCookieOptions());
        const { flowToken } = await createAuthenticatedPasswordChangeOtp(user);
        res.cookie(PROFILE_PASSWORD_OTP_COOKIE, flowToken, otpFlowCookieOptions());
        const state = await getAuthenticatedPasswordChangeOtpState(user, flowToken);
        return res.json({ success: true, email: user.email, ...state });
    } catch {
        return res.status(503).json({ success: false, message: "Unable to send a verification code right now. Please try again." });
    }
};

const postVerifyProfilePasswordOtp = async (req, res) => {
    try {
        const user = await User.findOne({ _id: req.user._id, status: "active", isEmailVerified: true }).select("email status isEmailVerified");
        if (!user || user.status !== "active" || !user.isEmailVerified) return res.status(404).json({ success: false, message: "Your account could not be found." });
        const result = await verifyAuthenticatedPasswordChangeOtp(user, getCookie(req, PROFILE_PASSWORD_OTP_COOKIE), req.body?.otp);
        if (!result.success) return res.status(400).json(result);
        res.clearCookie(PROFILE_PASSWORD_OTP_COOKIE, otpFlowCookieOptions());
        res.cookie(PROFILE_PASSWORD_RESET_COOKIE, result.resetToken, { ...resetCookieOptions(), maxAge: 10 * 60 * 1000 });
        return res.json({ success: true });
    } catch {
        return res.status(500).json({ success: false, message: "Unable to verify the code right now. Please try again." });
    }
};

const postConfirmProfilePasswordChange = async (req, res) => {
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword = typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";
    const passwordError = validatePassword(newPassword);
    if (passwordError) return res.status(400).json({ success: false, field: "newPassword", message: passwordError });
    const confirmationError = validatePasswordConfirmation(confirmPassword, newPassword);
    if (confirmationError) return res.status(400).json({ success: false, field: "confirmPassword", message: confirmationError });
    try {
        const resetToken = getCookie(req, "quizzo_profile_password_reset");
        if (!(await hasValidAuthenticatedPasswordChangeAuthorization(resetToken, req.user._id))) return res.status(403).json({ success: false, message: "Your verification has expired. Request a new code." });
        const changed = await completeAuthenticatedPasswordChange(resetToken, newPassword, req.user._id);
        if (!changed) return res.status(403).json({ success: false, message: "Your verification has expired. Request a new code." });
        res.clearCookie(PROFILE_PASSWORD_RESET_COOKIE, resetCookieOptions());
        return res.json({ success: true, redirect: "/profile/edit?accountSuccess=password" });
    } catch {
        return res.status(500).json({ success: false, message: "Unable to update your password right now. Please try again." });
    }
};

const postResendProfilePasswordOtp = async (req, res) => {
    try {
        const user = await User.findOne({ _id: req.user._id, status: "active", isEmailVerified: true }).select("email status isEmailVerified");
        if (!user || user.status !== "active" || !user.isEmailVerified) return res.status(404).json({ success: false, message: "Your account could not be found." });
        const result = await resendAuthenticatedPasswordChangeOtp(user, getCookie(req, PROFILE_PASSWORD_OTP_COOKIE));
        return res.status(result.success ? 200 : result.status).json(result);
    } catch {
        return res.status(503).json({ success: false, message: "Unable to send a new verification code. Please try again." });
    }
};

const getProfilePasswordChange = async (req, res, next) => {
    try {
        const user = await User.findOne({ _id: req.user._id, status: "active", isEmailVerified: true }).select("email status isEmailVerified");
        if (!user) return res.redirect("/");
        const resetToken = getCookie(req, PROFILE_PASSWORD_RESET_COOKIE);
        let initialStage = "send";
        let otpState = null;
        if (await hasValidAuthenticatedPasswordChangeAuthorization(resetToken, user._id)) {
            initialStage = "password";
        } else {
            otpState = await getAuthenticatedPasswordChangeOtpState(user, getCookie(req, PROFILE_PASSWORD_OTP_COOKIE));
            if (otpState?.active) initialStage = "otp";
        }
        return res.render("pages/user/profile/change-password", { currentPath: "/profile/change-password", profilePasswordStage: initialStage, profilePasswordEmail: user.email, profilePasswordOtpState: otpState });
    } catch (error) { return next(error); }
};

export default {
    getForgotPassword,
    getVerifyCode,
    getForgotPasswordOtpState,
    postResendForgotPasswordOtp,
    postCancelForgotPasswordOtp,
    getChangePassword,
    postForgotPassword,
    postVerifyCode,
    postChangePassword,
    postStartProfilePasswordChange,
    postVerifyProfilePasswordOtp,
    postConfirmProfilePasswordChange,
    postResendProfilePasswordOtp,
    getProfilePasswordChange,
};
