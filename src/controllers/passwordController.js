import User from "../models/user.js";
import { createHash } from "node:crypto";

import { cancelOtp, completeForgotPasswordReset, createForgotPasswordOtp, getOtpState, resendOtp, hasValidForgotPasswordAuthorization, verifyForgotPasswordOtp, } from "../services/otp.js";
import { validateEmail, validatePassword, } from "../validators/signupValidation.js";

const RESET_COOKIE = "quizzo_password_reset";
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

const getCookie = (req, name) =>
    req.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`))
        ?.slice(name.length + 1) || "";

const getForgotPassword = (req, res) =>
    res.render("pages/user/password/forgot-password");

const getVerifyCode = (req, res) =>
    res.render("pages/user/password/verify-code");

const getForgotPasswordOtpState = async (req, res) => {
    const startedAt = Date.now();
    try {
        const state = await getOtpState(
            req.query.email,
            "forgot-password",
            getCookie(req, getOtpFlowCookie(req.query.email)),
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
        const email = req.body?.email;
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
        const email = req.body?.email;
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
        const resetToken = getCookie(req, RESET_COOKIE);
        if (!(await hasValidForgotPasswordAuthorization(resetToken))) {
            return res.redirect("/forgot-password");
        }
        return res.render("pages/user/password/change-password");
    } catch (error) {
        return next(error);
    }
};

const postForgotPassword = async (req, res) => {
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    const emailError = validateEmail(email);
    if (emailError) {
        return res.status(400).json({ success: false, message: emailError });
    }

    try {
        const user = await User.findOne({
            email,
            $or: [
                { status: "active", isEmailVerified: true },
                { status: "pending", isEmailVerified: false },
            ],
            password: { $exists: true, $ne: null },
        }).select("+password");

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
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    try {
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
        );
        if (!reset) {
            return res.status(403).json({
                success: false,
                message:
                    "Your password reset authorization is invalid or expired. Please request a new code.",
            });
        }

        res.clearCookie(RESET_COOKIE, resetCookieOptions());
        return res.json({
            success: true,
            message: "Your password has been reset successfully.",
            redirect: "/",
        });
    } catch {
        return res.status(500).json({
            success: false,
            message:
                "Unable to reset your password right now. Please try again.",
        });
    }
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
};
