import mongoose from "mongoose";
import Category from "../models/category.js";
import Admin from "../models/admin.js";
import User from "../models/user.js";
import Otp from "../models/otp.js";
import AuthProvider from "../models/authProvider.js";

// Register each owning model and its verified reference path when implemented.
const contentReferences = { contests: null, quizzes: null };

export async function categoryUsage(ids) {
    const result = new Map(ids.map(id => [String(id), { contests: null, quizzes: null }]));
    await Promise.all(Object.entries(contentReferences).map(async ([kind, reference]) => {
        if (!reference || !ids.length) return;
        const { model, path } = reference;
        const groups = await model.aggregate([
            { $match: { [path]: { $in: ids } } },
            { $group: { _id: "$" + path, count: { $sum: 1 } } },
        ]);
        for (const usage of result.values()) usage[kind] = 0;
        for (const group of groups) {
            const usage = result.get(String(group._id));
            if (usage) usage[kind] = group.count;
        }
    }));
    return result;
}

export async function canDeleteCategory(usage) {
    if (Object.values(usage).some(count => typeof count === "number" && count > 0)) return false;
    if (Object.values(usage).every(count => count === 0)) return true;
    // Missing modules are safe to treat as absent only in a database containing
    // exclusively the known non-content collections and categories.
    const known = new Set([Category, Admin, User, Otp, AuthProvider].map(model => model.collection.name));
    try {
        const collections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
        return collections.every(collection => known.has(collection.name));
    } catch {
        return false;
    }
}


