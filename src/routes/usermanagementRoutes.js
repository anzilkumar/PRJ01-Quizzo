import { Router } from "express";

import requireAdmin from "../middlewares/requireAdmin.js";

import adminController from "../controllers/adminController.js";

const router = Router();

router.get("/", requireAdmin, adminController.users);
router.get("/:id", requireAdmin, adminController.userDetail);

export default router;
