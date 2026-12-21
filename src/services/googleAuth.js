import { OAuth2Client } from "google-auth-library";

import { createGoogleUser, deleteGoogleUserById, findUserById, userExistsByEmail } from "../repositories/userRepository.js";
import { createProviderIdentity, findProviderIdentity } from "../repositories/authProviderRepository.js";

import { ensurePersonalReferralCode } from "./referralCode.js";

export const GOOGLE_STATE_COOKIE = "quizzo_google_state";
export const GOOGLE_STATE_MAX_AGE_MS = 10 * 60 * 1000;

export const getGoogleOAuthConfig = () => {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } =
        process.env;

    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
        throw new Error("Google authentication is not fully configured.");
    }

    let redirectUri;
    try {
        const parsedRedirectUri = new URL(GOOGLE_REDIRECT_URI);
        if (
            !["http:", "https:"].includes(parsedRedirectUri.protocol) ||
            parsedRedirectUri.username ||
            parsedRedirectUri.password
        ) {
            throw new Error("invalid redirect URI");
        }
        redirectUri = parsedRedirectUri.toString();
    } catch {
        throw new Error("GOOGLE_REDIRECT_URI must be a valid absolute URL.");
    }

    return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri };
};

export const createGoogleOAuthClient = () => {
    const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig();
    return new OAuth2Client(clientId, clientSecret, redirectUri);
};

export const validateGoogleIdentity = (payload) => {
    if (
        !payload ||
        typeof payload.sub !== "string" ||
        !payload.sub ||
        typeof payload.email !== "string" ||
        !payload.email ||
        payload.email_verified !== true
    ) {
        throw new Error("GOOGLE_IDENTITY_INVALID");
    }

    return {
        providerUserId: payload.sub,
        email: payload.email.trim().toLowerCase(),
        name:
            typeof payload.name === "string" && payload.name.trim()
                ? payload.name.trim()
                : payload.email.split("@")[0],
        picture: typeof payload.picture === "string" ? payload.picture : null,
    };
};

export const resolveGoogleUser = async (identity, flow) => {
    if (flow !== "signup" && flow !== "login") {
        throw new Error("GOOGLE_AUTH_INTENT_INVALID");
    }

    const providerIdentity = await findProviderIdentity({
        provider: "google",
        providerUserId: identity.providerUserId,
    });

    if (providerIdentity) {
        if (flow === "signup") throw new Error("GOOGLE_ACCOUNT_ALREADY_EXISTS");
        const user = await findUserById(providerIdentity.userId);
        if (!user || user.status !== "active" || !user.isEmailVerified) {
            throw new Error("GOOGLE_ACCOUNT_UNAVAILABLE");
        }
        return user;
    }

    // A matching email is never sufficient proof to link an existing account.
    if (await userExistsByEmail(identity.email)) {
        throw new Error(flow === "signup" ? "GOOGLE_ACCOUNT_ALREADY_EXISTS" : "GOOGLE_ACCOUNT_NOT_LINKED");
    }

    if (flow === "login") throw new Error("GOOGLE_ACCOUNT_NOT_FOUND");

    let user;
    try {
        user = await createGoogleUser({
            name: identity.name,
            email: identity.email,
            profilePicture: identity.picture,
            status: "active",
            isEmailVerified: true,
            emailVerifiedAt: new Date(),
        });

        await ensurePersonalReferralCode(user._id);

        await createProviderIdentity({
            userId: user._id,
            provider: "google",
            providerUserId: identity.providerUserId,
            providerEmail: identity.email,
        });
    } catch (error) {
        if (error.code === 11000) throw new Error("GOOGLE_ACCOUNT_ALREADY_EXISTS", { cause: error });
        if (user) await deleteGoogleUserById(user._id).catch(() => {});
        throw error;
    }

    return user;
};
