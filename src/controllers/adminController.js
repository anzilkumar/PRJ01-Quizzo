import bcrypt from "bcrypt";

import { findAdminProfileById, findAdminWithPasswordById, saveAdmin } from "../repositories/adminRepository.js";
import { aggregateUserStatusCounts, countUsers, countUsersReferredBy, findAdminUserDetail, findAdminUserListing, findUserReferrerName } from "../repositories/userRepository.js";

import { validatePassword } from "../validators/signupValidation.js";

import { ADMIN_COOKIE_NAME, ADMIN_RECOVERY_COOKIE, ADMIN_RESET_COOKIE, adminAuthCookieMaxAge, adminCookieOptions, adminFlowCookieOptions, adminResetCookieOptions, clearAdminCookie, createAdminAuthToken, readCookie, } from "../utils/adminAuthToken.js";

import { getAdminByEmail, validateEmail } from "../services/adminAuth.js";
import { completeAdminForgotPasswordReset, createAdminForgotPasswordOtp, getAdminForgotPasswordOtpState, hasValidAdminForgotPasswordAuthorization, resendAdminForgotPasswordOtp, verifyAdminForgotPasswordOtp, } from "../services/otp.js";

const sendError = (res, status, message) =>
    res.status(status).json({ success: false, message });

const login = (req, res) => {
    res.render("pages/admin/auth/login");
};

const postLogin = async (req, res) => {
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    const password =
        typeof req.body?.password === "string" ? req.body.password : "";
    const rememberMe =
        req.body?.rememberMe === true || req.body?.rememberMe === "on";
    try {
        const emailError = validateEmail(email);
        if (emailError) return sendError(res, 400, emailError);
        const admin = await getAdminByEmail(email, { includePassword: true });
        if (!admin || !(await bcrypt.compare(password, admin.password)))
            return sendError(res, 401, "Invalid email or password.");
        admin.lastLoginAt = new Date();
        await saveAdmin(admin);
        res.cookie(
            ADMIN_COOKIE_NAME,
            createAdminAuthToken(admin, { rememberMe }),
            {
                ...adminCookieOptions(),
                maxAge: adminAuthCookieMaxAge(rememberMe),
            },
        );
        return res.json({ success: true, redirect: "/admin/dashboard" });
    } catch {
        return sendError(
            res,
            500,
            "Unable to sign in right now. Please try again.",
        );
    }
};

const postProfilePassword = async (req, res) => {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    const passwordError = validatePassword(
        typeof newPassword === "string" ? newPassword : "",
    );
    if (passwordError) return sendError(res, 400, passwordError);
    if (newPassword !== confirmPassword)
        return sendError(res, 400, "Passwords do not match.");
    const admin = await findAdminWithPasswordById(req.admin.id);
    if (
        !admin ||
        !(await bcrypt.compare(currentPassword || "", admin.password))
    )
        return sendError(res, 401, "Current password is incorrect.");
    if (await bcrypt.compare(newPassword, admin.password))
        return res.status(400).json({ success: false, field: "newPassword", message: "Your new password must be different from your current password." });
    admin.password = await bcrypt.hash(newPassword, 12);
    admin.passwordChangedAt = new Date();
    await saveAdmin(admin);
    clearAdminCookie(res);
    return res.json({
        success: true,
        message: "Password updated. Sign in again with your new password.",
        redirect: "/admin",
    });
};

const postForgotPassword = async (req, res) => {
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    const emailError = validateEmail(email);
    if (emailError) return sendError(res, 400, emailError);
    const generic = {
        success: true,
        message:
            "If an eligible admin account exists for this email, a recovery code has been sent.",
        redirect: "/admin/verify-code",
    };
    try {
        const admin = await getAdminByEmail(email);
        if (admin) {
            const flowToken = await createAdminForgotPasswordOtp(admin);
            res.cookie(
                ADMIN_RECOVERY_COOKIE,
                flowToken,
                adminFlowCookieOptions(),
            );
        } else {
            res.clearCookie(ADMIN_RECOVERY_COOKIE, adminFlowCookieOptions());
        }
    } catch {
        res.clearCookie(ADMIN_RECOVERY_COOKIE, adminFlowCookieOptions());
    }
    return res.json(generic);
};

const postResendCode = async (req, res) => {
    try {
        const result = await resendAdminForgotPasswordOtp(
            req.body?.email,
            readCookie(req, ADMIN_RECOVERY_COOKIE),
        );
        return res.status(result.success ? 200 : result.status).json(result);
    } catch {
        return sendError(
            res,
            503,
            "Unable to send a new recovery code. Please try again.",
        );
    }
};

const getVerifyCodeState = async (req, res) => {
    try {
        const state = await getAdminForgotPasswordOtpState(
            req.query?.email,
            readCookie(req, ADMIN_RECOVERY_COOKIE),
        );
        return res.json({ success: true, state });
    } catch {
        return sendError(
            res,
            503,
            "Unable to load recovery status. Please try again.",
        );
    }
};

const postVerifyCode = async (req, res) => {
    const otp = Array.isArray(req.body?.otp)
        ? req.body.otp.join("")
        : String(req.body?.otp || "");
    const email =
        typeof req.body?.email === "string"
            ? req.body.email.trim().toLowerCase()
            : "";
    try {
        const result = await verifyAdminForgotPasswordOtp(
            email,
            otp,
            readCookie(req, ADMIN_RECOVERY_COOKIE),
        );
        if (!result.success) return sendError(res, 400, result.message);
        res.clearCookie(ADMIN_RECOVERY_COOKIE, adminFlowCookieOptions());
        res.cookie(
            ADMIN_RESET_COOKIE,
            result.resetToken,
            adminResetCookieOptions(),
        );
        return res.json({ success: true, redirect: "/admin/change-password" });
    } catch {
        return sendError(
            res,
            500,
            "Unable to verify your code right now. Please try again.",
        );
    }
};

const postResetPassword = async (req, res) => {
    const { newPassword, confirmPassword } = req.body || {};
    const passwordError = validatePassword(
        typeof newPassword === "string" ? newPassword : "",
    );
    if (passwordError) return sendError(res, 400, passwordError);
    if (newPassword !== confirmPassword)
        return sendError(res, 400, "Passwords do not match.");
    try {
        const reset = await completeAdminForgotPasswordReset(
            readCookie(req, ADMIN_RESET_COOKIE),
            newPassword,
        );
        if (reset === "PASSWORD_REUSE")
            return res.status(400).json({ success: false, field: "newPassword", message: "Your new password must be different from your current password." });
        if (!reset)
            return sendError(
                res,
                403,
                "Password reset authorization is invalid or expired. Please request a new code.",
            );
        res.clearCookie(ADMIN_RESET_COOKIE, adminResetCookieOptions());
        res.clearCookie(ADMIN_RECOVERY_COOKIE, adminFlowCookieOptions());
        return res.json({
            success: true,
            message: "Your password has been reset successfully.",
            redirect: "/admin",
        });
    } catch {
        return sendError(
            res,
            500,
            "Unable to reset your password right now. Please try again.",
        );
    }
};

const requireResetAuthorization = async (req, res, next) => {
    try {
        const valid = await hasValidAdminForgotPasswordAuthorization(
            readCookie(req, ADMIN_RESET_COOKIE),
        );
        return valid ? next() : res.redirect("/admin/forgot-password");
    } catch (error) {
        return next(error);
    }
};

const forgotPassword = (req, res) => {
    res.render("pages/admin/auth/forgot-password");
};

const verifyCode = (req, res) => {
    res.render("pages/admin/auth/verify-code");
};

const changePassword = (req, res) => {
    res.render("pages/admin/auth/change-password");
};

const profile = async (req, res) => {
    const admin = await findAdminProfileById(req.admin.id);
    return res.render("pages/admin/account/profile", {
        page: {
            title: "Profile",
            nav: "profile",
            eyebrow: "ACCOUNT SETTINGS",
            intro: "Manage your admin account details.",
        },
        adminProfile: {
            name: admin.name,
            email: admin.email,
            initials: admin.name?.[0]?.toUpperCase() || "A",
        },
    });
};

const dashboard = (req, res) =>
    res.render("pages/admin/dashboard/main-hero", {
        page: {
            title: "Overview",
            nav: "overview",
            eyebrow: "WORKSPACE OVERVIEW",
            intro: "Monitor the Quizzo workspace.",
        },
        statistics: {},
        revenueSeries: [],
        recentActivity: [],
        focusItems: [],
    });

const listPage = (res, page, columns) =>
    res.render("pages/admin/list", {
        page: { ...page, columns, rows: [], type: page.type || page.nav },
    });

const quizzes = (req, res) =>
    listPage(
        res,
        {
            title: "Quizzes",
            nav: "quizzes",
            eyebrow: "QUIZ MANAGEMENT",
            intro: "Manage, monitor and organize your quizzes.",
            type: "quizzes",
        },
        ["Quiz", "Category", "Questions", "Status"],
    );

const users = async (req, res) => {
    const allowedStatuses = new Set(["active", "deactivated", "suspended"]);
    const status = allowedStatuses.has(req.query.status) ? req.query.status : "";
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const sortFields = { name: "name", email: "email", status: "status", quizzes: "performance.quickQuizzesTaken", contests: "performance.contestsAttempted", certificates: "performance.certificatesEarned", createdAt: "createdAt" };
    const sortBy = Object.hasOwn(sortFields, req.query.sortBy) ? req.query.sortBy : "createdAt";
    const order = req.query.order === "asc" ? 1 : -1;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = 8;
    const filter = {
        isEmailVerified: true,
        status: { $in: ["active", "suspended", "deactivated"] },
    };
    if (status) filter.status = status;
    if (search) { const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); filter.$or = [{ name: { $regex: escaped, $options: "i" } }, { email: { $regex: escaped, $options: "i" } }]; }
    const [total, statistics] = await Promise.all([
        countUsers(filter),
        aggregateUserStatusCounts(),
    ]);
    const totals = Object.fromEntries(statistics.map((row) => [row._id, row.count]));
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(page, totalPages);
    const registeredUsers = await findAdminUserListing({
        filter,
        sort: { [sortFields[sortBy]]: order, _id: 1 },
        skip: (currentPage - 1) * limit,
        limit,
    });

    return res.render("pages/admin/list", {
        page: {
            title: "Users",
            nav: "users",
            eyebrow: "USER MANAGEMENT",
            intro: "Manage and monitor registered users.",
            type: "users",
        },
        users: registeredUsers.map((user) => ({
            id: String(user._id),
            name: user.name,
            email: user.email,
            status: user.status,
            quizzes: user.performance?.quickQuizzesTaken ?? null,
            contests: user.performance?.contestsAttempted ?? null,
            certificates: user.performance?.certificatesEarned ?? null,
        })),
        statistics: { total: Object.values(totals).reduce((sum, count) => sum + count, 0), active: totals.active || 0, suspended: totals.suspended || 0 },
        listing: { search, status, sortBy, order: order === 1 ? "asc" : "desc", page: currentPage, limit, total, totalPages },
    });
};

const competitions = (req, res) =>
    listPage(
        res,
        {
            title: "Contests",
            nav: "contests",
            eyebrow: "CONTEST MANAGEMENT",
            intro: "Manage and monitor platform contests.",
            type: "competitions",
        },
        ["Contest", "Participants", "Schedule", "Status"],
    );

const categories = (req, res) =>
    listPage(
        res,
        {
            title: "Categories",
            nav: "categories",
            eyebrow: "CATEGORY DIRECTORY",
            intro: "Browse the categories used across Quizzo.",
            type: "categories",
        },
        ["Category", "Description", "Status"],
    );

const certificates = (req, res) =>
    listPage(
        res,
        {
            title: "Certificates",
            nav: "certificates",
            eyebrow: "CERTIFICATE DIRECTORY",
            intro: "View certificate records and their current status.",
            type: "certificates",
        },
        ["Certificate", "Recipient", "Issued", "Status"],
    );

const feedback = (req, res) =>
    listPage(
        res,
        {
            title: "Feedback and Complaints",
            nav: "feedback",
            eyebrow: "COMMUNITY FEEDBACK",
            intro: "Browse feedback and complaint submissions.",
            type: "feedback",
        },
        ["Subject", "Submitted by", "Date", "Status"],
    );

const sales = (req, res) =>
    res.render("pages/admin/sales-revenue/main-hero", {
        page: {
            title: "Sales & Revenue",
            nav: "sales",
            eyebrow: "FINANCIAL OVERVIEW",
            intro: "Monitor revenue, transactions and financial performance.",
        },
        summary: {},
        revenueSeries: [],
        transactions: [],
    });

const quizDetail = (req, res) =>
    res.render("pages/admin/detail", {
        page: {
            title: "Quiz Details",
            nav: "quizzes",
            kind: "quiz",
            eyebrow: "QUIZ MANAGEMENT",
            intro: "View and manage quiz information.",
            fields: [
                ["Category", "—"],
                ["Questions", "—"],
                ["Status", "—"],
            ],
            recordId: req.params.id,
        },
    });

const userDetail = async (req, res) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.id)) return res.status(404).render("pages/errors/404");
    const user = await findAdminUserDetail(req.params.id);
    if (!user) return res.status(404).render("pages/errors/404");
    const [referredCount, referrer] = await Promise.all([
        countUsersReferredBy(user._id),
        user.referredBy ? findUserReferrerName(user.referredBy) : null,
    ]);
    const lastActiveLabel = (() => {
        if (!user.lastLoginAt) return "Unavailable";
        const seconds = Math.max(0, Math.floor((Date.now() - new Date(user.lastLoginAt).getTime()) / 1000));
        if (seconds < 60) return "just now";
        const units = [[31536000, "year"], [2592000, "month"], [604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]];
        const [size, name] = units.find(([size]) => seconds >= size) || [60, "minute"];
        const count = Math.floor(seconds / size);
        return `${count} ${name}${count === 1 ? "" : "s"} ago`;
    })();
    const returnQuery = new URLSearchParams(Object.entries(req.query || {}).filter(([key, value]) => ["search", "status", "sortBy", "order", "page", "limit"].includes(key) && typeof value === "string" && value.length <= 100)).toString();
    return res.render("pages/admin/user-manage/profile", { page: { title: user.name, nav: "users", eyebrow: "USER PROFILE", intro: "Account details and activity overview.", hideHeading: true }, user: { ...user, referredByName: referrer?.name || "—", referredCount }, lastActiveLabel, returnQuery });
};

const competitionDetail = (req, res) =>
    res.render("pages/admin/detail", {
        page: {
            title: "Competition Details",
            nav: "contests",
            kind: "competition",
            eyebrow: "COMPETITION MANAGEMENT",
            intro: "View and manage competition information.",
            fields: [
                ["Participants", "—"],
                ["Schedule", "—"],
                ["Status", "—"],
            ],
            recordId: req.params.id,
        },
    });

const form = (type, title, nav, req, res) =>
    res.render("pages/admin/form", {
        page: {
            title,
            nav,
            kind: type,
            eyebrow: `${type.toUpperCase()} MANAGEMENT`,
            intro: `${title} and manage ${type} information.`,
        },
        type,
        categories: [],
    });

const quizForm = (req, res) =>
    form(
        "quiz",
        req.path.endsWith("/new") ? "Create a Quiz" : "Edit a Quiz",
        "quizzes",
        req,
        res,
    );

const competitionForm = (req, res) =>
    form(
        "competition",
        req.path.endsWith("/new")
            ? "Create a Competition"
            : "Edit a Competition",
        "contests",
        req,
        res,
    );

const logout = (req, res) => {
    clearAdminCookie(res);
    return res.json({ success: true, redirect: "/admin" });
};

export default {
    login,
    postLogin,
    postProfilePassword,
    postForgotPassword,
    postResendCode,
    getVerifyCodeState,
    postVerifyCode,
    postResetPassword,
    requireResetAuthorization,
    forgotPassword,
    verifyCode,
    changePassword,
    profile,
    dashboard,
    logout,

    quizzes,
    users,
    competitions,
    categories,
    certificates,
    feedback,
    sales,
    quizDetail,
    userDetail,
    competitionDetail,
    quizForm,
    competitionForm,
};
