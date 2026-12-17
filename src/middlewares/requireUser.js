import User from "../models/user.js";
import { AUTH_COOKIE_NAME, getAuthCookieOptions, verifyAuthToken } from "../utils/authToken.js";

const getAuthCookie = (cookieHeader) => {
    const cookie = cookieHeader
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${AUTH_COOKIE_NAME}=`));

    return cookie ? cookie.slice(AUTH_COOKIE_NAME.length + 1) : "";
};

const redirectToLogin = (res, clearCookie = true) => {
    if (clearCookie) res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
    return res.redirect("/");
};

export const getAuthenticatedUser = async (req, res) => {
    const token = getAuthCookie(req.headers.cookie);
    if (!token) return null;

    let payload;
    try {
        payload = verifyAuthToken(token);
    } catch {
        res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
        return null;
    }

    if (typeof payload?.sub !== "string" || payload.role === "admin") {
        res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
        return null;
    }

    const user = await User.findOne({
        _id: payload.sub,
        status: "active",
        isEmailVerified: true,
    })
        .select("name email profilePicture referralCode walletBalance performance")
        .lean();

    if (!user) {
        res.clearCookie(AUTH_COOKIE_NAME, getAuthCookieOptions());
        return null;
    }

    return user;
};

export const noStore = (req, res, next) => {
    res.set("Cache-Control", "no-store");
    return next();
};

const requireUser = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
        const user = await getAuthenticatedUser(req, res);
        if (!user) return redirectToLogin(res, false);

        req.user = user;
        return next();
    } catch (error) {
        return next(error);
    }
};

export const optionalUser = async (req, res, next) => {
    try {
        const user = await getAuthenticatedUser(req, res);
        if (user) req.user = user;
        return next();
    } catch (error) {
        return next(error);
    }
};

export const redirectAuthenticatedUser = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
        const user = await getAuthenticatedUser(req, res);
        if (user) return res.redirect("/home");
        return next();
    } catch (error) {
        return next(error);
    }
};

export default requireUser;
