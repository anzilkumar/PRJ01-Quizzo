import mongoose from "mongoose";

const connectDB = async () => {
    if (!process.env.MONGO_URI) {
        throw new Error(
            "MONGO_URI is missing from env configuration or it is empty.",
        );
    }

    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("mongodb connected successfully");
    } catch (error) {
        console.error(
            "mongodb connection failed. Check your database configuration and availability.",
        );
        process.exit(1);
    }
};

export default connectDB;
