import Category from "../models/category.js";

const nameCollation = { locale: "en", strength: 2 };

export const createCategoryDocument = () => new Category();

export const findCategoryName = name => Category.findOne({ name })
    .collation(nameCollation)
    .select("_id")
    .lean();

export const saveCategory = category => category.save();

export const findCategoriesSorted = () => Category.find()
    .sort({ name: 1, _id: 1 })
    .collation(nameCollation)
    .lean();

export const findCategoryById = (id, { lean = false } = {}) => {
    const query = Category.findById(id);
    return lean ? query.lean() : query;
};

export const deleteCategoryById = id => Category.deleteOne({ _id: id });
