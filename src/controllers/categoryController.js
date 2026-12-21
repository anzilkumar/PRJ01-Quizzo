import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import Category from "../models/category.js";
import {
    createCategoryDocument,
    deleteCategoryById,
    findCategoriesSorted,
    findCategoryById,
    findCategoryName,
    saveCategory as persistCategory,
} from "../repositories/categoryRepository.js";
import { categoryUsage, canDeleteCategory } from "../services/categoryUsage.js";
import { parseCategoryName, isManualCategoryCode, categoryCodeError } from "../public/js/shared/category.js";

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validId = id => /^[a-f\d]{24}$/i.test(id);
const duplicate = "A category with this name already exists.";
function invalid(message) {
    const error = new Error(message);
    error.categoryInput = true;
    throw error;
}

function readValues(body, creating = false) {
    const values = {};
    if (creating || Object.hasOwn(body, "name")) {
        if (typeof body.name !== "string") invalid("Category name is required.");
        const parsed = parseCategoryName(body.name);
        if (parsed.error) invalid(parsed.error);
        values.name = parsed.name;
        values.code = parsed.code;
    }
    if (Object.hasOwn(body, "code")) {
        if (!isManualCategoryCode(body.code)) {
            invalid(categoryCodeError);
        }
        values.code = body.code.toUpperCase();
    }
    if (creating) values.isActive = true;
    else if (Object.hasOwn(body, "isActive")) {
        if (typeof body.isActive !== "boolean") throw new Error("Active status must be a boolean.");
        values.isActive = body.isActive;
    }
    return values;
}

async function saveCategory(category, values) {
    const renamed = values.name !== undefined && values.name !== category.name;
    if (values.name !== undefined) {
        const existing = await findCategoryName(values.name);
        if (existing && String(existing._id) !== String(category._id)) throw new Error(duplicate);
    }
    Object.assign(category, values);
    if (renamed || category.isNew) category.slug = Category.slugBase(category.name);
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            await persistCategory(category);
            return;
        } catch (error) {
            if (error.code !== 11000) throw error;
            if (error.keyPattern?.name) throw new Error(duplicate);
            if (!error.keyPattern?.slug) throw error;
            category.slug = Category.slugBase(category.name) + "-" + randomUUID().slice(0, 8);
        }
    }
    throw new Error("Unable to generate a unique category slug. Please try again.");
}

function handleError(res, error) {
    if (error.categoryInput) return fail(res, 400, error.message);
    if (error.message === duplicate || error.message === "Category name is required." ||
        error.message === "Category name must be at most 50 characters." ||
        error.message === "Active status must be a boolean.") return fail(res, 400, error.message);
    if (error.code === 11000) return fail(res, 409, duplicate);
    return fail(res, 500, "Unable to complete the category request. Please try again.");
}

export const categoryPage = (req, res) => res.render("pages/admin/categories/main-hero", {
    page: { title: "Category Management", nav: "categories", hideHeading: true },
});

export async function listCategories(req, res) {
    try {
        const rows = await findCategoriesSorted();
        const usage = await categoryUsage(rows.map(row => row._id));
        const deletion = await canDeleteCategory({ contests: null, quizzes: null });
        return res.json({ success: true, categories: rows.map(row => ({
            ...row, usage: usage.get(String(row._id)),
            canDelete: Object.values(usage.get(String(row._id))).every(n => n === 0) ||
                (deletion && !Object.values(usage.get(String(row._id))).some(n => typeof n === "number" && n > 0)),
        })) });
    } catch (error) { return handleError(res, error); }
}

export async function getCategory(req, res) {
    try {
        if (!validId(req.params.id)) return fail(res, 400, "Invalid category ID.");
        const category = await findCategoryById(req.params.id, { lean: true });
        if (!category) return fail(res, 404, "Category not found.");
        const usage = (await categoryUsage([category._id])).get(String(category._id));
        return res.json({ success: true, category: { ...category, usage, canDelete: await canDeleteCategory(usage) } });
    } catch (error) { return handleError(res, error); }
}

export async function createCategory(req, res) {
    try {
        const values = readValues(req.body || {}, true);
        await saveCategory(createCategoryDocument(), values);
        return res.status(201).json({ success: true, message: "Category created." });
    } catch (error) { return handleError(res, error); }
}

export async function updateCategory(req, res) {
    try {
        if (!validId(req.params.id)) return fail(res, 400, "Invalid category ID.");
        const values = readValues(req.body || {});
        const category = await findCategoryById(req.params.id);
        if (!category) return fail(res, 404, "Category not found.");
        await saveCategory(category, values);
        return res.json({ success: true, message: "Category updated." });
    } catch (error) { return handleError(res, error); }
}

export async function deleteCategory(req, res) {
    try {
        if (!validId(req.params.id)) return fail(res, 400, "Invalid category ID.");
        const category = await findCategoryById(req.params.id, { lean: true });
        if (!category) return fail(res, 404, "Category not found.");
        const usage = (await categoryUsage([category._id])).get(String(category._id));
        if (!(await canDeleteCategory(usage))) return fail(res, 409, "Category is in use or usage cannot be verified.");
        await deleteCategoryById(category._id);
        return res.json({ success: true, message: "Category deleted." });
    } catch (error) { return handleError(res, error); }
}

