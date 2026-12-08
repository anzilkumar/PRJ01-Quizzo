import jwt from "jsonwebtoken";

export const AUTH_COOKIE_NAME = "quizzo_auth";
const AUTH_TOKEN_LIFETIME_SECONDS = 60 * 60;

const getJwtSecret = () => {
    const secret = process.env.JWT_ACCESS_SECRET;

    if (!secret || secret.length < 32) {
        throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters.");
    }

    return secret;
};

export const getAuthCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
});

export const createAuthToken = (user) =>
    jwt.sign({}, getJwtSecret(), {
        subject: user._id.toString(),
        issuer: "quizzo",
        expiresIn: AUTH_TOKEN_LIFETIME_SECONDS,
        algorithm: "HS256",
    });

export const verifyAuthToken = (token) =>
    jwt.verify(token, getJwtSecret(), {
        issuer: "quizzo",
        algorithms: ["HS256"],
    });

export const getAuthCookieMaxAge = () => AUTH_TOKEN_LIFETIME_SECONDS * 1000;
