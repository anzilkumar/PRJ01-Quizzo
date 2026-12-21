import { updateActiveVerifiedUserLastLogin } from "../repositories/userRepository.js";

export const updateUserLastLogin = async (userId) => {
    const result = await updateActiveVerifiedUserLastLogin(userId);

    if (result.matchedCount !== 1) {
        throw new Error("AUTHENTICATED_USER_NOT_FOUND");
    }
};
