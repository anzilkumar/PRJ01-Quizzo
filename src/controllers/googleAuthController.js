import { randomBytes, timingSafeEqual } from "node:crypto";

import { getAuthenticatedUser } from "../middlewares/requireUser.js";

import { AUTH_COOKIE_NAME, createAuthToken, getAuthCookieMaxAge, getAuthCookieOptions, } from "../utils/authToken.js";

import { createGoogleOAuthClient, GOOGLE_STATE_COOKIE, GOOGLE_STATE_MAX_AGE_MS, resolveGoogleUser, validateGoogleIdentity, } from "../services/googleAuth.js";
import { updateUserLastLogin } from "../services/userAuth.js";
import { ensurePersonalReferralCode } from "../services/referralCode.js";

const getFlow = (value) => (value === "signup" || value === "login" ? value : null);
const getReturnPath = (flow) => (flow === "signup" ? "/signup" : "/");
const clearStateCookie = (res) =>
    res.clearCookie(GOOGLE_STATE_COOKIE, getAuthCookieOptions());

const authErrorRedirect = (res, flow, code) =>
    res.redirect(`${getReturnPath(flow)}?googleError=${encodeURIComponent(code)}`);

const startGoogleAuth = (req, res, next) => {
    try {
        const flow = getFlow(req.query.flow);
        if (!flow) return authErrorRedirect(res, "login", "failed");
        return getAuthenticatedUser(req, res).then((user) => {
            if (user) return res.redirect("/home");
            return beginGoogleAuth(flow, res, next);
        }).catch(next);
    } catch (error) {
        return next(error);
    }
};

const beginGoogleAuth = (flow, res, next) => {
    try {
        const state = randomBytes(32).toString("base64url");
        const nonce = randomBytes(32).toString("base64url");
        const client = createGoogleOAuthClient();
        const url = client.generateAuthUrl({
            access_type: "online",
            prompt: "select_account",
            scope: ["openid", "email", "profile"],
            state,
            nonce,
        });

        res.cookie(GOOGLE_STATE_COOKIE, `${state}.${nonce}.${flow}`, {
            ...getAuthCookieOptions(),
            maxAge: GOOGLE_STATE_MAX_AGE_MS,
        });
        return res.redirect(url);
    } catch (error) {
        return next(error);
    }
};

const googleCallback = async (req, res, next) => {
    const cookieValue = req.headers.cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${GOOGLE_STATE_COOKIE}=`))
        ?.slice(GOOGLE_STATE_COOKIE.length + 1);
    const [expectedState, expectedNonce, flowValue] =
        typeof cookieValue === "string" ? cookieValue.split(".") : [];
    const flow = getFlow(flowValue);

    clearStateCookie(res);

    if (req.query.error) {
        return authErrorRedirect(res, flow, "cancelled");
    }

    const actualState = typeof req.query.state === "string" ? req.query.state : "";
    const expectedBuffer = Buffer.from(expectedState || "");
    const actualBuffer = Buffer.from(actualState);
    if (
        !expectedBuffer.length ||
        expectedBuffer.length !== actualBuffer.length ||
        !timingSafeEqual(expectedBuffer, actualBuffer)
    ) {
        return authErrorRedirect(res, flow, "failed");
    }

    if (!flow) return authErrorRedirect(res, "login", "failed");

    try {
        if (await getAuthenticatedUser(req, res)) return res.redirect("/home");
    } catch (error) {
        return next(error);
    }

    if (typeof req.query.code !== "string" || !req.query.code) {
        return authErrorRedirect(res, flow, "failed");
    }

    try {
        const client = createGoogleOAuthClient();
        const { tokens } = await client.getToken(req.query.code);
        if (!tokens.id_token) throw new Error("GOOGLE_IDENTITY_INVALID");

        const ticket = await client.verifyIdToken({
            idToken: tokens.id_token,
            audience: process.env.GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload();
        if (!payload || payload.nonce !== expectedNonce) {
            throw new Error("GOOGLE_IDENTITY_INVALID");
        }

        const identity = validateGoogleIdentity(payload);
        const user = await resolveGoogleUser(identity, flow);
        await ensurePersonalReferralCode(user._id);
        await updateUserLastLogin(user._id);
        res.cookie(AUTH_COOKIE_NAME, createAuthToken(user), {
            ...getAuthCookieOptions(),
            maxAge: getAuthCookieMaxAge(),
        });
        return res.redirect("/home");
    } catch (error) {
        if (error.message === "GOOGLE_ACCOUNT_ALREADY_EXISTS") {
            return authErrorRedirect(res, flow, "account_exists");
        }
        if (error.message === "GOOGLE_ACCOUNT_NOT_FOUND") {
            return authErrorRedirect(res, flow, "signup_required");
        }
        if (error.message === "GOOGLE_ACCOUNT_NOT_LINKED") {
            return authErrorRedirect(res, flow, "not_google_linked");
        }
        if (error.message === "GOOGLE_ACCOUNT_UNAVAILABLE") {
            return authErrorRedirect(res, flow, "unavailable");
        }
        if (error.code === 11000) {
            return authErrorRedirect(res, flow, "account_exists");
        }
        if (error.message === "GOOGLE_IDENTITY_INVALID") {
            return authErrorRedirect(res, flow, "failed");
        }
        return next(error);
    }
};

export default { startGoogleAuth, googleCallback };
