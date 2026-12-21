import { randomInt } from "node:crypto";
import { assignReferralCodeIfMissing, findActiveVerifiedUserReferralCode, referralCodeExists } from "../repositories/userRepository.js";

export const createReferralCodeCandidate = () =>
    `QZ-${String.fromCharCode(65 + randomInt(26))}${String.fromCharCode(65 + randomInt(26))}${String(randomInt(1000)).padStart(3, "0")}`;

export const allocateUniqueReferralCode = async ({ session, attempts = 20 } = {}) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const code = createReferralCodeCandidate();
        if (!(await referralCodeExists(code, session))) return code;
    }
    throw new Error("Unable to allocate a unique referral code.");
};

export const ensurePersonalReferralCode = async (userId) => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const code = await allocateUniqueReferralCode();
        try {
            const result = await assignReferralCodeIfMissing(userId, code);
            if (result.modifiedCount) return code;
        } catch (error) {
            if (error.code !== 11000) throw error;
        }
        const user = await findActiveVerifiedUserReferralCode(userId);
        if (!user) return null;
        if (user.referralCode) return user.referralCode;
    }
    throw new Error("Unable to allocate a unique referral code.");
};
