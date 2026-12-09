import "dotenv/config";
import connectDB from "./src/config/db.js";
import app from "./src/app.js";
import { provisionAdminAccounts } from "./src/services/adminAuth.js";

const PORT = process.env.PORT || 3200;

const startServer = async () => {
    try {
        await connectDB();
        await provisionAdminAccounts();

        app.listen(PORT, () => {
            console.log(`Quizzo server running on port ${PORT}`);
        });
    } catch (error) {
        console.error("Application startup failed:", error.message);
        process.exit(1);
    }
};

startServer();
