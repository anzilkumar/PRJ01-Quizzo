import { Router } from "express";

import authRoutes from "./authRoutes.js";
import passwordRoutes from "./passwordRoutes.js";
import adminRoutes from "./adminRoutes.js";
import categoryRoutes from "./categoryRoutes.js";
import usermanagementRoutes from "./usermanagementRoutes.js";
import userprofileRoutes from "./userprofileRoutes.js";

const router = Router();

router.use("/", authRoutes);
router.use("/", passwordRoutes);
router.use("/", userprofileRoutes);
router.use("/admin", adminRoutes);
router.use("/admin/users", usermanagementRoutes);
router.use("/admin/categories", categoryRoutes);

export default router;
