import bcrypt from "bcrypt";
import { createHash } from "node:crypto";

import User from "../models/user.js";

import { normalizeName, validateName, validatePassword, validatePasswordConfirmation, validateSignup } from "../validators/signupValidation.js";

import { AUTH_COOKIE_NAME, createAuthToken, getAuthCookieMaxAge, getAuthCookieOptions, } from "../utils/authToken.js";

import { cancelOtp, createEmailVerificationOtp, ensureEmailVerificationOtp, getOtpState, resendOtp, verifyEmailOtp, } from "../services/otp.js";
import { ensurePersonalReferralCode } from "../services/referralCode.js";
import { updateUserLastLogin } from "../services/userAuth.js";

const getEmailOtpFlowCookie = (email) =>
    `quizzo_email_otp_${createHash("sha256")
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

const getCookie = (req, name) =>
    req.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`))
        ?.slice(name.length + 1) || "";

const getLogin = (req, res) => {
    res.render("pages/user/auth/login");
};

const getSignup = (req, res) => {
    res.render("pages/user/auth/signup");
};

const postLogin = async (req, res) => {
    const wantsJson = req.get("Accept")?.includes("application/json");
    const sendLoginError = (status, message, email) => {
        if (wantsJson) {
            return res.status(status).json({
                success: false,
                message,
            });
        }
        return res.status(status).render("pages/user/auth/login", {
            error: message,
            prefillEmail: email,
        });
    };
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    const password =
        typeof req.body?.password === "string" ? req.body.password : "";

    if (!email || !password) {
        return sendLoginError(
            400,
            "Email address and password are required.",
            email,
        );
    }

    try {
        const user = await User.findOne({ email }).select("+password");

        if (!user) {
            return sendLoginError(
                404,
                "No account found with this email address. Please create your Quizzo account.",
                email,
            );
        }

        if (
            !user.password ||
            !(await bcrypt.compare(password, user.password))
        ) {
            return sendLoginError(401, "Invalid email or password.", email);
        }

        if (user.status === "pending" && !user.isEmailVerified) {
            const flowToken = await ensureEmailVerificationOtp(user);
            res.cookie(
                getEmailOtpFlowCookie(email),
                flowToken,
                otpFlowCookieOptions(),
            );
            if (wantsJson) {
                return res.json({
                    success: true,
                    verificationRequired: true,
                    redirect: "/verify-email",
                });
            }
            return res.redirect("/verify-email");
        }

        if (user.status !== "active") {
            return sendLoginError(
                403,
                "This account is not eligible to sign in.",
                email,
            );
        }

        await ensurePersonalReferralCode(user._id);
        await updateUserLastLogin(user._id);
        res.cookie(AUTH_COOKIE_NAME, createAuthToken(user), {
            ...getAuthCookieOptions(),
            maxAge: getAuthCookieMaxAge(),
        });
        if (wantsJson) {
            return res.json({ success: true, redirect: "/home" });
        }
        return res.redirect("/home");
    } catch {
        return sendLoginError(
            500,
            "Unable to sign in right now. Please try again.",
            email,
        );
    }
};

const postSignup = async (req, res) => {
    try {
        // 1. Validate submitted data
        const { valid, values, errors } = validateSignup(req.body);

        if (!valid) {
            return res.status(400).json({
                success: false,
                message: "Please correct the submitted information.",
                errors,
            });
        }

        // 2. Check for an existing account
        const existingUser = await User.findOne({ email: values.email });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email address already exists.",
            });
        }

        // 3. Hash the password
        const hashedPassword = await bcrypt.hash(values.password, 12);

        // 4. Create pending user
        const user = await User.create({
            name: values.name,
            email: values.email,
            password: hashedPassword,
        });
        // 5. Generate and send verification OTP
        try {
            const flowToken = await createEmailVerificationOtp(user);
            res.cookie(
                getEmailOtpFlowCookie(values.email),
                flowToken,
                otpFlowCookieOptions(),
            );
        } catch (error) {
            // Remove the pending account if OTP initiation fails.
            try {
                await User.deleteOne({
                    _id: user._id,
                    status: "pending",
                    isEmailVerified: false,
                });
            } catch {
                // Preserve the OTP initiation error if pending-user cleanup fails.
            }

            throw error;
        }

        // 6. Send response
        return res.status(201).json({
            success: true,
            message: "Verification code sent to your email.",
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "An account with this email address already exists.",
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to complete signup. Please try again.",
        });
    }
};

const getVerifyEmail = (req, res) => {
    res.render("pages/user/auth/verify-email");
};

const getEmailOtpState = async (req, res) => {
    const startedAt = Date.now();
    try {
        const state = await getOtpState(
            req.query.email,
            "email-verification",
            getCookie(req, getEmailOtpFlowCookie(req.query.email)),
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

const postResendEmailOtp = async (req, res) => {
    const startedAt = Date.now();
    try {
        const email = req.body?.email;
        const result = await resendOtp(
            email,
            "email-verification",
            getCookie(req, getEmailOtpFlowCookie(email)),
        );
        if (result.success && result.flowToken)
            res.cookie(
                getEmailOtpFlowCookie(email),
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
                    "Unable to send a new verification code. Your current code remains valid.",
            });
    }
};

const postCancelEmailOtp = async (req, res) => {
    try {
        const email = req.body?.email;
        await cancelOtp(
            email,
            "email-verification",
            getCookie(req, getEmailOtpFlowCookie(email)),
        );
        res.clearCookie(getEmailOtpFlowCookie(email), {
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

const postVerifyEmail = async (req, res) => {
    try {
        const { email, otp } = req.body;

        const result = await verifyEmailOtp(email, otp);

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: result.message,
            });
        }

        const normalizedEmail =
            typeof email === "string" ? email.trim().toLowerCase() : "";
        const user = await User.findOne({
            email: normalizedEmail,
            status: "active",
            isEmailVerified: true,
        });

        if (!user) {
            return res.status(500).json({
                success: false,
                message: "Unable to verify your email. Please try again.",
            });
        }

        await updateUserLastLogin(user._id);
        res.cookie(AUTH_COOKIE_NAME, createAuthToken(user), {
            ...getAuthCookieOptions(),
            maxAge: getAuthCookieMaxAge(),
        });
        res.clearCookie(getEmailOtpFlowCookie(normalizedEmail), {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "strict",
            path: "/",
        });

        return res.status(200).json({
            success: true,
            message: result.message,
        });
    } catch (error) {
        console.error("Email verification error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to verify your email. Please try again.",
        });
    }
};

const getHome = (req, res) => {
    res.render("pages/user/home/main-hero", {
        currentPath: req.path,
        user: req.user,
    });
};

const getContest = (req, res) => {
    res.render("pages/user/contest/main-hero", {
        currentPath: req.path,
    });
};

const getQuiz = (req, res) => {
    res.render("pages/user/quiz/main-hero", {
        currentPath: req.path,
    });
};

const getProfile = async (req, res) => {
    res.render("pages/user/profile/main-hero", {
        currentPath: "/profile",
        profile: {
            ...req.user,
            performance: {
                quizzes: req.user.performance?.quickQuizzesTaken ?? 0,
                contests: req.user.performance?.contestsAttempted ?? 0,
                certificates: req.user.performance?.certificatesEarned ?? 0,
            },
        },
    });
};

const getEditProfile = (req, res) => {
    res.render("pages/user/profile/edit-profile", {
        currentPath: "/profile/edit",
        profile: req.user,
        pendingEmail:
            typeof req.query?.pendingEmail === "string"
                ? req.query.pendingEmail
                : "",
        resumeEmail:
            typeof req.query?.pendingEmail === "string"
                ? req.query.pendingEmail
                : "",
        resumeEmailChange: req.query?.resumeEmailChange === "1",
        operationSuccess: req.query?.accountSuccess === "email" ? "Your email address has been updated." : req.query?.accountSuccess === "password" ? "Your password has been changed." : "",
    });
};

const postEditProfile = async (req, res) => {
    const name = normalizeName(req.body?.name);
    const nameError = validateName(name);
    if (nameError) {
        return res.status(400).json({
            success: false,
            message: nameError,
            errors: { name: nameError },
        });
    }

    try {
        const user = await User.findOneAndUpdate(
            { _id: req.user._id, status: "active", isEmailVerified: true },
            { $set: { name } },
            {
                new: true,
                runValidators: true,
                select: "name email profilePicture referralCode walletBalance performance",
            },
        ).lean();
        if (!user)
            return res
                .status(404)
                .json({
                    success: false,
                    message: "Your account could not be found.",
                });
        return res.json({
            success: true,
            message: "Profile updated successfully.",
            user,
        });
    } catch {
        return res
            .status(500)
            .json({
                success: false,
                message: "Unable to update your profile right now.",
            });
    }
};

const getProfileChangePassword = (req, res) => {
    res.render("pages/user/profile/change-password", {
        currentPath: "/profile/change-password",
    });
};

const postProfileChangePassword = async (req, res) => {
    const currentPassword =
        typeof req.body?.currentPassword === "string"
            ? req.body.currentPassword
            : "";
    const newPassword =
        typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const confirmPassword =
        typeof req.body?.confirmPassword === "string"
            ? req.body.confirmPassword
            : "";
    if (!currentPassword)
        return res
            .status(400)
            .json({
                success: false,
                field: "currentPassword",
                message: "Enter your current password.",
            });
    const passwordError = validatePassword(newPassword);
    if (passwordError)
        return res
            .status(400)
            .json({
                success: false,
                field: "newPassword",
                message: passwordError,
            });
    const confirmationError = validatePasswordConfirmation(confirmPassword, newPassword);
    if (confirmationError)
        return res
            .status(400)
            .json({
                success: false,
                field: "confirmPassword",
                message: confirmationError,
            });
    try {
        const user = await User.findOne({
            _id: req.user._id,
            status: "active",
            isEmailVerified: true,
        }).select("+password");
        if (!user?.password)
            return res
                .status(400)
                .json({
                    success: false,
                    field: "currentPassword",
                    message: "This account does not have a password to change.",
                });
        if (!(await bcrypt.compare(currentPassword, user.password)))
            return res
                .status(400)
                .json({
                    success: false,
                    field: "currentPassword",
                    message: "Your current password is incorrect.",
                });
        if (currentPassword === newPassword)
            return res
                .status(400)
                .json({
                    success: false,
                    field: "newPassword",
                    message:
                        "Choose a password different from your current password.",
                });
        const password = await bcrypt.hash(newPassword, 12);
        const changedAt = new Date();
        const result = await User.updateOne(
            { _id: user._id, password: user.password, status: "active" },
            { $set: { password, passwordChangedAt: changedAt } },
        );
        if (result.modifiedCount !== 1)
            return res
                .status(409)
                .json({
                    success: false,
                    message:
                        "Your password changed during this request. Reload and try again.",
                });
        return res.json({
            success: true,
            message: "Your password has been updated.",
            redirect: "/profile/edit?accountSuccess=password",
        });
    } catch {
        return res
            .status(500)
            .json({
                success: false,
                message:
                    "Unable to update your password right now. Please try again.",
            });
    }
};

const logout = (req, res) => {
    res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
    return res.redirect("/");
};

export default {
    getLogin,
    getSignup,
    postSignup,
    postLogin,
    postVerifyEmail,
    getVerifyEmail,
    getEmailOtpState,
    postResendEmailOtp,
    postCancelEmailOtp,
    getHome,
    getContest,
    getQuiz,
    getProfile,
    getEditProfile,
    postEditProfile,
    getProfileChangePassword,
    postProfileChangePassword,
    logout,
};
