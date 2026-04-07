require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const cloudinary = require('cloudinary').v2;

const app = express();
const PORT = process.env.PORT || 5055; 

// Cloudinary Configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Middleware
app.use(cors());
app.use((req, res, next) => {
    // Crucial for allowing local files (file://) to reach the local server in modern Chrome
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    next();
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve the frontend app directly from the server (solves most CORS/origin issues)
app.use(express.static(__dirname));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Ensure uploads directory exists (Temporary)
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir);
}

// Database Setup (SQLite)
const dataDir = path.join(__dirname, '.data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir);
}
const db = new sqlite3.Database(path.join(dataDir, 'poko.db'), (err) => {
    if (err) {
        console.error('Error connecting to database:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        db.run(`CREATE TABLE IF NOT EXISTS tracks (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL,
            audioUrl TEXT NOT NULL,
            coverUrl TEXT,
            uploadedBy TEXT,
            createdAt TEXT
        )`);
        db.run(`CREATE TABLE IF NOT EXISTS users (
            email TEXT PRIMARY KEY,
            uid TEXT NOT NULL,
            lastSeen TEXT
        )`);
    }
});

// Multer Storage Configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 50 * 1024 * 1024 } // 50MB max file size
});

// --- Endpoints ---

// 0.1 Status check
app.get('/api/status', (req, res) => {
    res.json({ status: 'online', database: 'connected' });
});

// 0.2 Sync User (Login/Signup)
app.post('/api/login', (req, res) => {
    const { email, uid } = req.body;
    if (!email || !uid) return res.status(400).json({ error: 'Email and UID required' });

    const lastSeen = new Date().toISOString();
    const sql = `INSERT INTO users (email, uid, lastSeen) VALUES (?, ?, ?) 
                 ON CONFLICT(email) DO UPDATE SET lastSeen = excluded.lastSeen`;
    
    db.run(sql, [email, uid, lastSeen], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'User synced successfully', email });
    });
});

// 0.3 Get all users (Registered Community)
app.get('/api/users', (req, res) => {
    db.all("SELECT email, lastSeen FROM users ORDER BY lastSeen DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// 1. Get all tracks
app.get('/api/tracks', (req, res) => {
    const sql = "SELECT * FROM tracks ORDER BY createdAt DESC";
    db.all(sql, [], (err, rows) => {
        if (err) {
            console.error('Error fetching tracks:', err.message);
            return res.status(500).json({ error: err.message });
        }
        res.json(rows);
    });
});

// 2. Upload a new track
app.post('/api/upload', upload.fields([{ name: 'audio' }, { name: 'cover' }]), async (req, res) => {
    console.log('--- New Cloud Upload Request ---');
    
    const { title, artist, uploadedBy } = req.body;
    const audioFile = req.files['audio'] ? req.files['audio'][0] : null;
    const coverFile = req.files['cover'] ? req.files['cover'][0] : null;

    if (!audioFile) {
        return res.status(400).json({ error: 'Audio file is required' });
    }

    try {
        console.log(`Uploading "${title}" to Cloudinary...`);

        // 1. Upload Audio to Cloudinary
        const audioResult = await cloudinary.uploader.upload(audioFile.path, {
            resource_type: "video", // Required for audio files
            folder: "poko_music/audio"
        });
        const audioUrl = audioResult.secure_url;

        // 2. Upload Cover to Cloudinary (if exists)
        let coverUrl = null;
        if (coverFile) {
            const coverResult = await cloudinary.uploader.upload(coverFile.path, {
                folder: "poko_music/covers"
            });
            coverUrl = coverResult.secure_url;
        }

        // 3. Save to Database
        const id = Date.now().toString();
        const createdAt = new Date().toISOString();
        const sql = "INSERT INTO tracks (id, title, artist, audioUrl, coverUrl, uploadedBy, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)";
        const params = [id, title, artist, audioUrl, coverUrl, uploadedBy, createdAt];

        db.run(sql, params, function(err) {
            // Clean up temporary local files
            if (fs.existsSync(audioFile.path)) fs.unlinkSync(audioFile.path);
            if (coverFile && fs.existsSync(coverFile.path)) fs.unlinkSync(coverFile.path);

            if (err) {
                console.error('Database Error:', err.message);
                return res.status(500).json({ error: 'Database save failed' });
            }

            console.log(`Successfully uploaded to Cloudinary: ${title}`);
            res.status(201).json({
                message: 'Track uploaded to cloud successfully',
                track: { id, title, artist, audioUrl, coverUrl, uploadedBy, createdAt }
            });
        });

    } catch (error) {
        console.error('Cloudinary Upload Error:', error);
        // Clean up even on failure
        if (audioFile && fs.existsSync(audioFile.path)) fs.unlinkSync(audioFile.path);
        if (coverFile && fs.existsSync(coverFile.path)) fs.unlinkSync(coverFile.path);
        
        res.status(500).json({ error: 'Cloud upload failed: ' + error.message });
    }
});



// 3. Delete a track
app.delete('/api/tracks/:id', (req, res) => {
    const { id } = req.params;
    console.log(`--- Delete request for track: ${id} ---`);
    
    db.run("DELETE FROM tracks WHERE id = ?", id, function(err) {
        if (err) {
            console.error('Delete Error:', err.message);
            return res.status(500).json({ error: err.message });
        }
        console.log(`Track ${id} deleted from database.`);
        res.json({ message: 'Deleted successfully from database.' });
    });
});

// 4. Force Download Redirect
app.get('/api/download/:id', (req, res) => {
    const { id } = req.params;
    db.get("SELECT audioUrl, title FROM tracks WHERE id = ?", [id], (err, row) => {
        if (err || !row) return res.status(404).send('Track not found');
        
        console.log(`Redirecting download for "${row.title}" to Cloudinary...`);
        
        // Add Cloudinary's fl_attachment flag to force the browser to download instead of play
        let downloadUrl = row.audioUrl;
        if (downloadUrl.includes('/upload/')) {
            // Sanitize tracking title for filename
            const safeTitle = encodeURIComponent(row.title.replace(/[^a-zA-Z0-9 -]/g, '').trim());
            downloadUrl = downloadUrl.replace('/upload/', `/upload/fl_attachment:${safeTitle}/`);
        }
        
        res.redirect(downloadUrl);
    });
});

// Start Server
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`
  🚀 POKO SERVER IS ONLINE!
  -----------------------------------------
  URL: http://localhost:${PORT}
  Port: ${PORT}
  Database: SQLite Connected
  -----------------------------------------
  `);
});

// Handle Server Errors (e.g., Port Conflicts)
server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.error(`\n❌ ERROR: Port ${PORT} is already in use.`);
        console.error(`   A "ghost process" is likely holding the port.`);
        console.error(`   Please terminate any existing Node.js processes or change the PORT in .env\n`);
        process.exit(1);
    } else {
        console.error('SERVER ERROR:', error);
    }
});
