import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import appRoutes from "./routes/indexRoutes.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

app.use(appRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
