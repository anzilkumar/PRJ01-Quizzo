import jwt from "jsonwebtoken";

export const ADMIN_COOKIE_NAME = "quizzo_admin_auth";
export const ADMIN_RECOVERY_COOKIE = "quizzo_admin_recovery";
export const ADMIN_RESET_COOKIE = "quizzo_admin_reset";
const ACCESS_SECONDS = 60 * 60;

const secret = () => {
    const value = process.env.JWT_ACCESS_SECRET;
    if (!value || value.length < 32) throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters.");
    return value;
};

export const adminCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
});

export const adminFlowCookieOptions = () => ({
    ...adminCookieOptions(), sameSite: "strict", maxAge: 15 * 60 * 1000,
});

export const adminResetCookieOptions = () => ({
    ...adminCookieOptions(), sameSite: "strict", maxAge: 10 * 60 * 1000,
});

export const readCookie = (req, name) =>
    req.headers.cookie?.split(";").map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";

export const clearAdminCookie = (res) => res.clearCookie(ADMIN_COOKIE_NAME, adminCookieOptions());

export const createAdminAuthToken = (admin, { rememberMe = false } = {}) => jwt.sign(
    { role: "admin" }, secret(), {
        subject: admin._id.toString(), issuer: "quizzo", algorithm: "HS256",
        expiresIn: rememberMe ? 30 * 24 * 60 * 60 : ACCESS_SECONDS,
    },
);

export const verifyAdminAuthToken = (token) => jwt.verify(token, secret(), {
    issuer: "quizzo", algorithms: ["HS256"],
});

export const adminAuthCookieMaxAge = (rememberMe = false) =>
    (rememberMe ? 30 * 24 * 60 * 60 : ACCESS_SECONDS) * 1000;
