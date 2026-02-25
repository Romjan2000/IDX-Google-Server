const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
require('dotenv').config();

// --- Configuration ---
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const GDRIVE_FOLDER_ID = process.env.GDRIVE_FOLDER_ID;

// Ensure the Google Drive Folder ID is set
if (!GDRIVE_FOLDER_ID || GDRIVE_FOLDER_ID === 'your_gdrive_folder_id_here') {
    console.log("\n[Auto-Restore] ⚠️ GDRIVE_FOLDER_ID is missing or default in .env.");
    console.log("[Auto-Restore] Assuming this is a completely fresh server setup. Starting without restoring...");
    process.exit(0); // Exit cleanly so start.sh proceeds to start the Vanilla server
}

// 1. Authenticate with Google Drive
const auth = new google.auth.GoogleAuth({
    keyFile: CREDENTIALS_PATH,
    scopes: ['https://www.googleapis.com/auth/drive'],
});

const drive = google.drive({ version: 'v3', auth });

// --- Main Auto-Restore Function ---
async function autoRestoreWorld() {
    try {
        console.log("\n[Auto-Restore] 🔍 Authenticating with Google Drive...");
        const authClient = await auth.getClient();

        console.log("[Auto-Restore] 🔍 Searching for backups...");

        // 2. Find the latest backup
        const res = await drive.files.list({
            q: `'${GDRIVE_FOLDER_ID}' in parents and mimeType='application/zip'`,
            orderBy: 'createdTime desc',
            fields: 'files(id, name, createdTime, size)',
            pageSize: 1 // Only need the most recent one
        });

        const files = res.data.files;

        if (files.length === 0) {
            console.log("\n[Auto-Restore] ⚠️ No backup zip files found in your Google Drive folder. Assuming fresh install.");
            process.exit(0); // Exit cleanly so start.sh can continue with a bare server
        }

        const selectedFile = files[0]; // Always take the most recent
        const sizeMB = (selectedFile.size / (1024 * 1024)).toFixed(2);
        console.log(`\n[Auto-Restore] ✅ Latest Backup Found: ${selectedFile.name} (${sizeMB} MB)`);

        // 3. Download the file
        const tempZipPath = path.join(__dirname, 'temp_backup_restore.zip');
        console.log(`[Auto-Restore] ⏳ Downloading '${selectedFile.name}' from Google Drive... Please wait.`);

        const dest = fs.createWriteStream(tempZipPath);

        const response = await drive.files.get(
            { fileId: selectedFile.id, alt: 'media' },
            { responseType: 'stream' }
        );

        await new Promise((resolve, reject) => {
            response.data
                .on('end', () => {
                    console.log(`[Auto-Restore] ✅ Download complete.`);
                    resolve();
                })
                .on('error', err => {
                    console.error("[Auto-Restore] ❌ Error downloading file.", err);
                    reject(err);
                })
                .pipe(dest);
        });

        // 4. Extract the ZIP
        console.log(`[Auto-Restore] 📦 Extracting backup directly to root directory...`);
        const zip = new AdmZip(tempZipPath);

        // Extract everything directly to the current directory
        zip.extractAllTo(__dirname, true);

        console.log(`[Auto-Restore] ✅ Extraction complete!`);

        // 5. Cleanup
        console.log(`[Auto-Restore] 🧹 Cleaning up temporary zip file...`);
        fs.unlinkSync(tempZipPath);

        console.log(`\n🎉 [Auto-Restore] SERVER RESTORED AUTOMATICALLY! 🎉\n`);

    } catch (error) {
        if (error.code === 404 || error.message.includes('drive')) {
            console.log("\n[Auto-Restore] ⚠️ Google Drive or backup folder not found/accessible.");
            console.log("[Auto-Restore] Assuming this is a completely fresh server setup. Starting without restoring...");
            process.exit(0); // Exit cleanly
        } else if (error.message.includes('No key or keyFile')) {
            console.log("\n[Auto-Restore] ⚠️ credentials.json is missing or invalid.");
            console.log("[Auto-Restore] Assuming this is a completely fresh server setup. Starting without restoring...");
            process.exit(0); // Exit cleanly
        } else {
            console.error("[Auto-Restore] ❌ An unexpected error occurred:", error.message);
            process.exit(1); // Real error
        }
    }
}

// Run the script
autoRestoreWorld();
