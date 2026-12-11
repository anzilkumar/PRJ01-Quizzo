import bcrypt from "bcrypt";

import Admin from "../models/admin.js";

import { validateEmail } from "../validators/signupValidation.js";

const parseAdminAccounts = () => {
    const raw = process.env.ADMIN_ACCOUNTS;
    if (!raw?.trim())
        throw new Error(
            "ADMIN_ACCOUNTS is required and must contain a JSON array of admin accounts.",
        );
    let accounts;
    try {
        accounts = JSON.parse(raw);
    } catch {
        throw new Error(
            "ADMIN_ACCOUNTS must be valid JSON containing an array of admin accounts.",
        );
    }
    if (!Array.isArray(accounts) || accounts.length === 0)
        throw new Error(
            "ADMIN_ACCOUNTS must contain at least one admin account.",
        );

    const seen = new Set();
    return accounts.map((account, index) => {
        const item =
            account && typeof account === "object" && !Array.isArray(account)
                ? account
                : {};
        const name =
            typeof item.name === "string"
                ? item.name.trim().replace(/ +/g, " ")
                : "";
        const email =
            typeof item.email === "string"
                ? item.email.trim().toLowerCase()
                : "";
        const password = typeof item.password === "string" ? item.password : "";
        const n = index + 1;
        if (!name || name.length > 50)
            throw new Error(
                `ADMIN_ACCOUNTS entry ${n} must have a name of 1 to 50 characters.`,
            );
        if (validateEmail(email))
            throw new Error(
                `ADMIN_ACCOUNTS entry ${n} must have a valid email address.`,
            );
        if (password.length < 8 || password.length > 72 || /\s/.test(password))
            throw new Error(
                `ADMIN_ACCOUNTS entry ${n} must have a password of 8 to 72 characters with no spaces.`,
            );
        if (seen.has(email))
            throw new Error(
                `ADMIN_ACCOUNTS contains duplicate email addresses (entry ${n}).`,
            );
        seen.add(email);
        return { name, email, password };
    });
};

export const provisionAdminAccounts = async () => {
    const accounts = parseAdminAccounts();
    for (const account of accounts) {
        if (await Admin.exists({ email: account.email })) continue;
        const password = await bcrypt.hash(account.password, 12);
        try {
            await Admin.create({
                name: account.name,
                email: account.email,
                password,
            });
        } catch (error) {
            if (error.code !== 11000) throw error;
            // A concurrent startup may have created the same normalized email.
        }
    }
};

export const getAdminByEmail = (email, { includePassword = false } = {}) => {
    let query = Admin.findOne({
        email: String(email || "")
            .trim()
            .toLowerCase(),
    });
    if (includePassword) query = query.select("+password");
    return query;
};

export { validateEmail };
