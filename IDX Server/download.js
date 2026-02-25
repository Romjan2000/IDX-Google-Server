const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const readline = require('readline');
require('dotenv').config();

// --- Configuration ---
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const GDRIVE_FOLDER_ID = process.env.GDRIVE_FOLDER_ID;
const WORLD_DIR = process.env.WORLD_DIR || './world';

// Ensure the Google Drive Folder ID is set
if (!GDRIVE_FOLDER_ID) {
    console.error("❌ ERROR: GDRIVE_FOLDER_ID is missing in your .env file!");
    process.exit(1);
}

// 1. Authenticate with Google Drive
const auth = new google.auth.GoogleAuth({
    keyFile: CREDENTIALS_PATH,
    scopes: ['https://www.googleapis.com/auth/drive'],
});

const drive = google.drive({ version: 'v3', auth });

// --- Helper for Console Input ---
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const askQuestion = (query) => new Promise(resolve => rl.question(query, resolve));

// --- Main Download Function ---
async function downloadAndRestoreWorld() {
    try {
        console.log("🔍 Authenticating with Google Drive...");
        const authClient = await auth.getClient();

        console.log("🔍 Searching for backups in your Google Drive folder...");

        // 2. Find the latest backup
        const res = await drive.files.list({
            q: `'${GDRIVE_FOLDER_ID}' in parents and mimeType='application/zip'`,
            orderBy: 'createdTime desc',
            fields: 'files(id, name, createdTime, size)',
            pageSize: 5 // Get top 5 just in case
        });

        const files = res.data.files;

        if (files.length === 0) {
            console.log("❌ No backup zip files found in your Google Drive folder.");
            process.exit(0);
        }

        // Display recent backups
        console.log("\n📦 Found these recent backups:");
        files.forEach((file, index) => {
            const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
            const date = new Date(file.createdTime).toLocaleString();
            console.log(`  [${index + 1}] ${file.name} (${sizeMB} MB) - Date: ${date}`);
        });

        // 3. Ask user which one to restore (default to 1)
        let selection = await askQuestion("\n❓ Which backup do you want to restore? (Enter 1-5, or press Enter for latest [1]): ");
        selection = parseInt(selection) || 1;

        if (selection < 1 || selection > files.length) {
            console.log("❌ Invalid selection. Exiting.");
            process.exit(1);
        }

        const selectedFile = files[selection - 1];
        console.log(`\n✅ You selected: ${selectedFile.name}`);

        // 4. Confirm overwrite
        const confirm = await askQuestion(`\n⚠️ WARNING: This will DELETE AND REPLACE your current server configuration and world with the backup.\nAre you sure you want to proceed? (y/N): `);

        if (confirm.toLowerCase() !== 'y') {
            console.log("🛑 Restoration cancelled.");
            process.exit(0);
        }

        rl.close();

        // 5. Download the file
        const tempZipPath = path.join(__dirname, 'temp_backup_restore.zip');
        console.log(`\n⏳ Downloading '${selectedFile.name}' from Google Drive... Please wait.`);

        const dest = fs.createWriteStream(tempZipPath);

        const response = await drive.files.get(
            { fileId: selectedFile.id, alt: 'media' },
            { responseType: 'stream' }
        );

        await new Promise((resolve, reject) => {
            response.data
                .on('end', () => {
                    console.log("✅ Download complete.");
                    resolve();
                })
                .on('error', err => {
                    console.error("❌ Error downloading file.", err);
                    reject(err);
                })
                .pipe(dest);
        });

        // 6. Delete existing world folder (optional safety cleanup)
        console.log(`🗑️  Deleting existing '${WORLD_DIR}' folder to ensure clean extraction...`);
        if (fs.existsSync(WORLD_DIR)) {
            fs.rmSync(WORLD_DIR, { recursive: true, force: true });
        }

        // 7. Extract the ZIP to root directory
        console.log(`📦 Extracting downloaded backup to the root directory...`);
        const zip = new AdmZip(tempZipPath);

        // Extract everything directly to the current directory
        zip.extractAllTo(__dirname, true);

        console.log(`✅ Extraction complete!`);

        // 8. Cleanup
        console.log(`🧹 Cleaning up temporary downloaded zip...`);
        fs.unlinkSync(tempZipPath);

        console.log(`\n🎉 SERVER RESTORATION COMPLETE! 🎉`);
        console.log(`You can now start your server using 'npm start' or 'bash start.sh'.\n`);

    } catch (error) {
        console.error("❌ An error occurred during the restoration process:", error.message);
        if (error.code === 404) {
            console.error("\nMake sure your GDRIVE_FOLDER_ID is correct and the Service Account email is shared with the folder!");
        }
    }
}

// Run the script
downloadAndRestoreWorld();
