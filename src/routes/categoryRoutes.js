import { Router } from "express";

import requireAdmin from "../middlewares/requireAdmin.js";

import * as categoryController from "../controllers/categoryController.js";

const router = Router();

router.get("/", requireAdmin, categoryController.categoryPage);
router.get("/data", requireAdmin, categoryController.listCategories);
router.get("/:id", requireAdmin, categoryController.getCategory);
router.post("/", requireAdmin, categoryController.createCategory);
router.patch("/:id", requireAdmin, categoryController.updateCategory);
router.delete("/:id", requireAdmin, categoryController.deleteCategory);

export default router;
