require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId, ServerApiVersion } = require('mongodb');

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// MongoDB Connection
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.qam3y.mongodb.net/?retryWrites=true&w=majority`;
const client = new MongoClient(uri, {
    serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true }
});

// Global variables for collections
let usersCollection, claimsCollection;

async function run() {
    try {
        await client.connect();
        console.log("Connected to MongoDB!");

        const db = client.db('gamingLeaderboard');
        usersCollection = db.collection('users');
        claimsCollection = db.collection('claims');

        await usersCollection.createIndex({ totalPoints: -1 });
        await claimsCollection.createIndex({ claimedAt: -1 });

        console.log("Database collections initialized");

        app.listen(port, () => console.log(`Server running on port ${port}`));
    } catch (err) {
        console.error("MongoDB connection failed:", err);
        process.exit(1);
    }
}

run().catch(console.error);

// Get all users
app.get('/api/users', async (req, res) => {
    try {
        console.log("Fetching users from database...");
        const users = await usersCollection.find().sort({ totalPoints: -1 }).toArray();
        const leaderboard = users.map((u, i) => ({ ...u, rank: i + 1 }));
        res.json({ success: true, users: leaderboard });
    } catch (err) {
        console.error("Error fetching users:", err);
        res.status(500).json({ success: false, error: "Failed to fetch users" });
    }
});

// Add user
app.post('/api/users', async (req, res) => {
    try {
        const { name } = req.body;
        if (!name?.trim()) return res.status(400).json({ success: false, error: "Name is required" });

        const exists = await usersCollection.findOne({ name: { $regex: new RegExp(`^${name.trim()}$`, 'i') } });
        if (exists) return res.status(400).json({ success: false, error: "User already exists" });

        const newUser = { name: name.trim(), totalPoints: 0, createdAt: new Date() };
        const result = await usersCollection.insertOne(newUser);
        res.json({ success: true, user: { ...newUser, _id: result.insertedId } });
    } catch (err) {
        console.error("Error adding user:", err);
        res.status(500).json({ success: false, error: "Failed to add user" });
    }
});

// Claim points endpoint - ETA FIX KORA
app.post('/claims', async (req, res) => {
    try {
        console.log("📨 Claim points request received:", {
            body: req.body,
            headers: req.headers,
            timestamp: new Date().toISOString()
        });

        const { userId } = req.body;
        
        if (!userId) {
            console.log("❌ User ID is required");
            return res.status(400).json({ success: false, error: "User ID is required" });
        }

        // Check if collections are available
        if (!usersCollection || !claimsCollection) {
            console.log("❌ Database collections not initialized");
            return res.status(500).json({ success: false, error: "Database not connected" });
        }

        const points = Math.floor(Math.random() * 10) + 1;
        console.log(`🎯 Awarding ${points} points to user ${userId}`);

        // Verify user exists first
        const existingUser = await usersCollection.findOne({ _id: new ObjectId(userId) });
        if (!existingUser) {
            console.log("❌ User not found with ID:", userId);
            return res.status(404).json({ success: false, error: "User not found" });
        }

        // Update user totalPoints
        const user = await usersCollection.findOneAndUpdate(
            { _id: new ObjectId(userId) },
            { $inc: { totalPoints: points } },
            { 
                returnDocument: 'after',
                projection: { name: 1, totalPoints: 1 } // Only return needed fields
            }
        );

        if (!user.value) {
            console.log("❌ User update failed for ID:", userId);
            return res.status(500).json({ success: false, error: "Failed to update user" });
        }

        console.log("✅ User updated successfully:", user.value);

        // Add to claim history
        const claimData = {
            userId: new ObjectId(userId),
            userName: user.value.name,
            pointsAwarded: points,
            claimedAt: new Date()
        };

        const claimResult = await claimsCollection.insertOne(claimData);
        console.log("✅ Claim recorded with ID:", claimResult.insertedId);

        res.json({ 
            success: true, 
            pointsAwarded: points, 
            user: user.value,
            claimId: claimResult.insertedId
        });

    } catch (err) {
        console.error("❌ Error claiming points:", {
            error: err.message,
            stack: err.stack,
            timestamp: new Date().toISOString()
        });
        
        res.status(500).json({ 
            success: false, 
            error: "Failed to claim points",
            details: process.env.NODE_ENV === 'development' ? err.message : undefined
        });
    }
});

// Claim history endpoint - ETA FIX KORA
app.get('/claims', async (req, res) => {
    try {
        console.log("Fetching claim history...");
        
        // Check if database collections are initialized
        if (!claimsCollection) {
            console.error("claimsCollection is not defined - Database not connected");
            return res.status(500).json({ 
                success: false, 
                error: "Database not connected. Please check server connection." 
            });
        }

        // Fetch claim history from database
        const history = await claimsCollection
            .find({})
            .sort({ claimedAt: -1 }) // Sort by latest claims first
            .limit(50) // Limit to 50 most recent claims
            .toArray();

        console.log("Fetched claim history:", history.length, "records");

        // Return success response with history data
        res.json({ 
            success: true, 
            history: history,
            count: history.length,
            message: `Found ${history.length} claim records`
        });
        
    } catch (err) {
        console.error("Failed to fetch claim history:", err);
        res.status(500).json({ 
            success: false, 
            error: "Failed to fetch claim history from database",
            details: err.message 
        });
    }
});

// Delete user
app.delete('/api/users/:id', async (req, res) => {
    try {
        const userId = req.params.id;
        const result = await usersCollection.deleteOne({ _id: new ObjectId(userId) });
        if (result.deletedCount === 0)
            return res.status(404).json({ success: false, error: "User not found" });
        res.json({ success: true });
    } catch (err) {
        console.error("Error deleting user:", err);
        res.status(500).json({ success: false, error: "Failed to delete user" });
    }
});

// Update user (name)
app.put('/api/users/:id', async (req, res) => {
    try {
        const userId = req.params.id;
        const { name } = req.body;

        if (!name?.trim()) {
            return res.status(400).json({ success: false, error: "Name is required" });
        }

        const result = await usersCollection.updateOne(
            { _id: new ObjectId(userId) },
            { $set: { name: name.trim() } }
        );

        if (result.modifiedCount > 0) {
            res.json({ success: true, modifiedCount: result.modifiedCount });
        } else {
            res.status(404).json({ success: false, error: "User not found or no changes made" });
        }
    } catch (err) {
        console.error("Error updating user:", err);
        res.status(500).json({ success: false, error: "Failed to update user" });
    }
});

// Health check
app.get('/health', (req, res) => {
    console.log("Health check received");
    res.json({ 
        status: 'OK', 
        timestamp: new Date().toISOString(),
        dbConnected: !!usersCollection && !!claimsCollection
    });
});

// Test endpoint to check if server is working
app.get('/test', (req, res) => {
    res.json({ message: "Server is working!", timestamp: new Date().toISOString() });
});