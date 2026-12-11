import User from "../models/user.js";

export const updateUserLastLogin = async (userId) => {
    const result = await User.updateOne(
        { _id: userId, status: "active", isEmailVerified: true },
        { $set: { lastLoginAt: new Date() } },
    );

    if (result.matchedCount !== 1) {
        throw new Error("AUTHENTICATED_USER_NOT_FOUND");
    }
};
