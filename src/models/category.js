import mongoose from "mongoose";

const slugBase = (name) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category";

const categorySchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 50 },
    code: { type: String, uppercase: true, maxlength: 2 },
    slug: { type: String, required: true, unique: true },
    isActive: { type: Boolean, default: true },
}, { timestamps: true });

categorySchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

// The unique index arbitrates concurrent creations and renames.
categorySchema.statics.slugBase = slugBase;
categorySchema.pre("validate", function () {
    if (!this.slug || (this.isModified("name") && !this.isModified("slug"))) {
        this.slug = slugBase(this.name || "");
    }
});

export default mongoose.model("Category", categorySchema);




