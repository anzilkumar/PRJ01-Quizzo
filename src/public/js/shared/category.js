export function categoryInitials(name) {
    const words = name.trim().split(/\s+/);
    return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

export function categoryCode(category) {
    return category.code || categoryInitials(category.name);
}

export const isManualCategoryCode = code => typeof code === "string" && /^[A-Za-z]{1,2}$/.test(code);
export const categoryCodeError = "Use 1 or 2 letters inside the brackets, like (Q) or (QZ).";

export function parseCategoryName(input) {
    const normalized = input.trim().replace(/\s+/g, " ");
    const match = normalized.match(/^(.*?)\s*\(([A-Za-z]{1,2})\)\s*$/);
    const name = (match ? match[1] : normalized).trim().replace(/\s+/g, " ");
    const code = match ? match[2].toUpperCase() : null;
    let error = "";
    if (!name && match) error = "Enter a category name before the code.";
    else if (!match && /\([^()]*\)\s*$|\([^()]*$/.test(normalized)) {
        // A trailing single token or empty group looks like an attempted code.
        const group = normalized.match(/\(([^()]*)\)\s*$/);
        if (!group || group[1].trim().length <= 4 || !/\s/.test(group[1].trim())) {
            error = categoryCodeError;
        }
    }
    if (!error && !name) error = "Category name is required.";
    if (!error && (input.length > 50 || name.length > 50)) error = "Category name must be at most 50 characters.";
    return { name, code: code || (name ? categoryInitials(name) : ""), explicit: Boolean(match), error };
}
