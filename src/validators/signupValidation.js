const SPECIAL_CHARACTERS = new Set(
    Array.from("!@#$%^&*(),.?\":{}|<>_-+=/\\[]~`;'"),
);
const EMAIL_LOCAL_CHARACTERS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;

const asString = (value) => (typeof value === "string" ? value : "");

export const normalizeName = (value) => asString(value).trim().replace(/ +/g, " ");
export const normalizeEmail = (value) => asString(value).trim().toLowerCase();
export const normalizeReferralCode = (value) => asString(value).trim().toUpperCase();

export const validateName = (name) => {
    if (!name) return "Full name is required.";
    if (name.length < 3) return "Name must be at least 3 letters.";
    if (name.length > 50) return "Name must be no more than 50 letters.";
    if (!/^[A-Za-z]{3,50}(?: [A-Za-z]+)*$/.test(name)) {
        return "Use English letters only, with single spaces between words.";
    }
    return null;
};

export const validatePasswordConfirmation = (confirmation, password) => {
    if (!confirmation) return "Please confirm your password.";
    if (/\s/.test(confirmation))
        return "Password confirmation cannot contain spaces.";
    if (confirmation !== password) return "Passwords do not match.";
    return null;
};

const validateEmail = (email) => {
    if (!email) return "Email address is required.";
    if (/\s/.test(email)) return "Email address cannot contain spaces.";

    const atIndex = email.indexOf("@");
    if (atIndex < 0 || atIndex !== email.lastIndexOf("@")) {
        return "Enter an email with one @ symbol.";
    }

    const local = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);
    if (local.length < 5 || local.length > 64) {
        return "Email username must be between 5 and 64 characters.";
    }
    if (
        local.startsWith(".") ||
        local.endsWith(".") ||
        local.includes("..") ||
        !EMAIL_LOCAL_CHARACTERS.test(local)
    ) {
        return "Enter a valid email username.";
    }

    const labels = domain.split(".");
    if (
        labels.length < 2 ||
        labels.some(
            (label) =>
                !label ||
                label.length > 63 ||
                !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
        )
    ) {
        return "Enter a valid email domain.";
    }
    if (!/^[a-z]{2,63}$/.test(labels.at(-1))) {
        return "Email domain must have a valid ending, such as .com.";
    }
    return null;
};

const validatePassword = (password) => {
    if (!password) return "Password is required.";
    const requirements = [];
    if (password.length < 8) requirements.push("at least 8 characters");
    if (!/[A-Z]/.test(password)) requirements.push("one uppercase letter");
    if (!/[a-z]/.test(password)) requirements.push("one lowercase letter");
    if (!/[0-9]/.test(password)) requirements.push("one number");
    if (
        !Array.from(password).some((character) =>
            SPECIAL_CHARACTERS.has(character),
        )
    ) {
        requirements.push("one special character");
    }
    if (/\s/.test(password)) requirements.push("no spaces");
    return requirements.length
        ? `Password needs ${requirements.join(", ")}.`
        : null;
};

const validateReferralCode = (referralCode) => {
    if (!referralCode) return null;
    return /^QZ-[A-Z]{2}\d{3}$/.test(referralCode)
        ? null
        : "Referral code must use the format QZ-AB123.";
};

export { validateEmail, validatePassword };

/**
 * Normalize and validate signup input without changing the supplied request data.
 * @returns {{ valid: boolean, values: { name: string, email: string, password: string, referralCode: string }, errors: Record<string, string> }}
 */
export const validateSignup = (input) => {
    const source =
        input && typeof input === "object" && !Array.isArray(input)
            ? input
            : {};
    const values = {
        name: normalizeName(source.name),
        email: normalizeEmail(source.email),
        password: asString(source.password),
        referralCode: normalizeReferralCode(source.referralCode),
    };
    const errors = {};

    const nameError = validateName(values.name);
    if (nameError) errors.name = nameError;

    const emailError = validateEmail(values.email);
    if (emailError) errors.email = emailError;

    const passwordError = validatePassword(values.password);
    if (passwordError) errors.password = passwordError;

    const referralCodeError = validateReferralCode(values.referralCode);
    if (referralCodeError) errors.referralCode = referralCodeError;

    return { valid: Object.keys(errors).length === 0, values, errors };
};

export default validateSignup;
