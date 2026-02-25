require('dotenv').config();
const { Rcon } = require('rcon-client');
const { google } = require('googleapis');
const archiver = require('archiver');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

// --- Configuration ---
const RCON_HOST = process.env.RCON_HOST || '127.0.0.1';
const RCON_PORT = parseInt(process.env.RCON_PORT) || 25575;
const RCON_PASSWORD = process.env.RCON_PASSWORD || 'Romjan2000';

const GDRIVE_FOLDER_ID = process.env.GDRIVE_FOLDER_ID;

const SAVE_INTERVAL_MS = (parseInt(process.env.SAVE_INTERVAL_MINUTES) || 2) * 60 * 1000;
const BACKUP_INTERVAL_MS = (parseInt(process.env.BACKUP_INTERVAL_MINUTES) || 10) * 60 * 1000;
const MAX_BACKUPS = 5;

let rconClient = null;

// --- State Variables ---
let playersOnline = 0;
let timeSinceLastSave = 0;
let timeSinceLastBackup = 0;
let timeSinceLastStats = 0;
let isServerEmpty = true; // Assume empty until proven otherwise
let pendingFinalBackup = false; // Flag to trigger one last backup after everyone leaves

// --- Files & Folders to Backup ---
const ITEMS_TO_BACKUP = [
    'world',
    'mods',
    'config',
    'server.properties',
    'server.jar',
    'ops.json',
    'eula.txt',
    'index.js',
    'download.js',
    'package.json',
    'package-lock.json',
    'start.sh',
    '.env',
    '.env.example',
    'credentials.json',
    'playit.toml'
];

/**
 * Connects to the Minecraft RCON server
 */
async function connectRcon() {
    try {
        rconClient = await Rcon.connect({
            host: RCON_HOST,
            port: RCON_PORT,
            password: RCON_PASSWORD,
            timeout: 5000
        });
        console.log(`[RCON] Successfully connected to ${RCON_HOST}:${RCON_PORT}`);

        rconClient.on('end', () => {
            console.log('[RCON] Connection closed. Reconnecting in 5 seconds...');
            rconClient = null;
            setTimeout(connectRcon, 5000);
        });

        rconClient.on('error', (err) => {
            console.error('[RCON] Connection error:', err.message);
            rconClient = null;
        });

    } catch (e) {
        console.error('[RCON] Failed to connect:', e.message, '- Retrying in 5 seconds...');
        setTimeout(connectRcon, 5000);
    }
}

/**
 * Polls the server to check how many players are online
 */
async function checkPlayerCount() {
    if (!rconClient) return;

    try {
        const response = await rconClient.send('list');
        // Example response: "There are 1 of a max of 20 players online: PlayerName"
        const match = response.match(/There are (\d+)/);

        if (match && match[1]) {
            const currentPlayers = parseInt(match[1], 10);

            // State Transition: Someone joined an empty server
            if (isServerEmpty && currentPlayers > 0) {
                console.log(`\n[Activity] Player(s) joined! Total online: ${currentPlayers}. Resuming saves & backups...`);
                isServerEmpty = false;
                pendingFinalBackup = false;
            }

            // State Transition: Everyone left the server
            if (!isServerEmpty && currentPlayers === 0) {
                console.log(`\n[Activity] All players left. Scheduling one final save & backup...`);
                isServerEmpty = true;
                pendingFinalBackup = true;
            }

            playersOnline = currentPlayers;
        }
    } catch (e) {
        console.error('[Player Check] Error running list command:', e);
    }
}

/**
 * Logs current CPU, RAM, and Disk space
 */
function logSystemResources() {
    try {
        const totalMem = (os.totalmem() / 1024 / 1024 / 1024).toFixed(2);
        const freeMem = (os.freemem() / 1024 / 1024 / 1024).toFixed(2);
        const usedMem = (totalMem - freeMem).toFixed(2);

        exec('df -h /', (error, stdout) => {
            let diskInfo = "Unknown";
            if (!error && stdout) {
                const lines = stdout.split('\n');
                if (lines.length > 1) {
                    const parts = lines[1].trim().split(/\s+/);
                    if (parts.length >= 5) {
                        diskInfo = `${parts[3]} Free / ${parts[1]} Total (${parts[4]} Used)`;
                    }
                }
            }

            console.log(`\n[System Resources] 🧠 RAM: ${usedMem}GB / ${totalMem}GB | 💿 Disk: ${diskInfo}\n`);
        });
    } catch (e) {
        // Ignore errors to not disrupt server logic
    }
}

/**
 * Issues the 'save-all' command via RCON
 */
async function autoSave() {
    if (rconClient) {
        try {
            await rconClient.send('save-all');
            console.log(`[${new Date().toLocaleTimeString()}] [Auto-Save] Saved the game.`);
        } catch (e) {
            console.error('[Auto-Save] Error running save-all:', e);
        }
    } else {
        console.log(`[${new Date().toLocaleTimeString()}] [Auto-Save] Skipped (RCON not connected)`);
    }
}

/**
 * Zips specified files and directories into an output file
 */
function createFullServerZip(outPath) {
    return new Promise((resolve, reject) => {
        const output = fs.createWriteStream(outPath);
        const archive = archiver('zip', { zlib: { level: 9 } });

        output.on('close', () => resolve(outPath));
        archive.on('error', (err) => reject(err));

        archive.pipe(output);

        // Add each item to the archive if it exists
        ITEMS_TO_BACKUP.forEach(item => {
            const itemPath = path.join(__dirname, item);
            if (fs.existsSync(itemPath)) {
                const stat = fs.statSync(itemPath);
                if (stat.isDirectory()) {
                    archive.directory(itemPath, item); // Maintain folder structure
                } else {
                    archive.file(itemPath, { name: item });
                }
            } else {
                console.log(`[Zip Warning] '${item}' not found, skipping...`);
            }
        });

        archive.finalize();
    });
}

/**
 * Verifies Google Drive Authentication
 */
function getDriveService() {
    if (!fs.existsSync('credentials.json')) {
        throw new Error('credentials.json not found! You must provide a Google Service Account JSON key.');
    }

    const auth = new google.auth.GoogleAuth({
        keyFile: 'credentials.json',
        scopes: ['https://www.googleapis.com/auth/drive'],
    });
    return google.drive({ version: 'v3', auth });
}

/**
 * Performs the backup process: Zip -> Upload -> Cleanup old backups -> Delete local Zip
 */
async function performBackup() {
    console.log(`\n[${new Date().toLocaleTimeString()}] [Backup] Starting full server backup...`);

    if (!GDRIVE_FOLDER_ID) {
        console.error('[Backup] GDRIVE_FOLDER_ID missing from .env! Aborting backup.');
        return;
    }

    let drive;
    try {
        drive = getDriveService();
    } catch (e) {
        console.error(`[Backup] Failed to init Google Drive: ${e.message}`);
        return;
    }

    // 1. Disable saving during backup to prevent chunk corruption
    if (rconClient) {
        try {
            await rconClient.send('save-off');
            await rconClient.send('save-all');
            console.log('[Backup] RCON: save-off and save-all flush completed.');
        } catch (e) {
            console.error('[Backup] RCON Error:', e);
        }
    }

    const timestamp = Date.now();
    const backupFileName = `full-server-backup-${timestamp}.zip`;
    const backupFilePath = path.join(__dirname, backupFileName);

    try {
        // 2. Zip the full server
        console.log(`[Backup] Zipping server files (Compression Level 9)...`);
        await createFullServerZip(backupFilePath);
        console.log(`[Backup] Zip complete: ${backupFileName}`);

        // 3. Upload to Google Drive
        console.log(`[Backup] Uploading to Google Drive...`);
        const fileMetadata = {
            name: backupFileName,
            parents: [GDRIVE_FOLDER_ID]
        };
        const media = {
            mimeType: 'application/zip',
            body: fs.createReadStream(backupFilePath)
        };

        const uploadRes = await drive.files.create({
            resource: fileMetadata,
            media: media,
            fields: 'id'
        });

        console.log(`[Backup] Upload successful. Google Drive File ID: ${uploadRes.data.id}`);

        // 4. Enforce Maximum Backups Limit
        console.log(`[Backup] Checking for old backups (Limit: ${MAX_BACKUPS})...`);
        const listRes = await drive.files.list({
            q: `parents in '${GDRIVE_FOLDER_ID}' and name contains 'full-server-backup-' and trashed = false`,
            orderBy: 'createdTime desc',
            fields: 'files(id, name)'
        });

        const existingBackups = listRes.data.files;
        if (existingBackups && existingBackups.length > MAX_BACKUPS) {
            const backupsToDelete = existingBackups.slice(MAX_BACKUPS);
            for (const oldBackup of backupsToDelete) {
                console.log(`[Backup] Deleting old backup: ${oldBackup.name}`);
                await drive.files.delete({ fileId: oldBackup.id });
            }
        } else {
            console.log(`[Backup] No old backups to delete (${existingBackups.length}/${MAX_BACKUPS} stored).`);
        }

    } catch (error) {
        console.error('[Backup] Critical error during backup sequence:', error);
    } finally {
        // Cleanup local zip
        if (fs.existsSync(backupFilePath)) {
            fs.unlinkSync(backupFilePath);
            console.log('[Backup] Cleaned up local zip file.');
        }

        // Re-enable saving
        if (rconClient) {
            try {
                await rconClient.send('save-on');
                console.log('[Backup] RCON: save-on command sent.');
            } catch (e) {
                console.error('[Backup] RCON Error re-enabling save:', e);
            }
        }
        console.log(`[${new Date().toLocaleTimeString()}] [Backup] Sequence finished.\n`);
    }
}

/**
 * Main Game Loop Timer
 * Runs every 60 seconds (1 minute) to orchestrate everything
 */
async function tick() {
    // 1. Check players online
    await checkPlayerCount();

    // 2. Handle smart triggers
    if (playersOnline > 0 || pendingFinalBackup) {
        timeSinceLastSave += 60 * 1000;
        timeSinceLastBackup += 60 * 1000;

        // Auto Save Trigger
        if (timeSinceLastSave >= SAVE_INTERVAL_MS || pendingFinalBackup) {
            await autoSave();
            timeSinceLastSave = 0;
        }

        // Backup Trigger
        if (timeSinceLastBackup >= BACKUP_INTERVAL_MS || pendingFinalBackup) {
            await performBackup();
            timeSinceLastBackup = 0;

            // If this was the final backup requested because everyone left, turn off the flag
            if (pendingFinalBackup) {
                console.log(`[Activity] Final save & backup complete. Server is now dormant.`);
                pendingFinalBackup = false;
            }
        }
    }

    // 3. System Activity Logging (Runs every 5 minutes regardless of players to confirm bot life)
    timeSinceLastStats += 60 * 1000;
    if (timeSinceLastStats >= 5 * 60 * 1000) {
        logSystemResources();
        timeSinceLastStats = 0;
    }
}

// --- Main Execution ---
console.log('--- Minecraft Auto-Save & Drive Backup Bot ---');
console.log(`Active Save Interval: ${SAVE_INTERVAL_MS / 1000 / 60}m (While players online)`);
console.log(`Active Backup Interval: ${BACKUP_INTERVAL_MS / 1000 / 60}m (While players online)`);
console.log(`Max Retained Backups: ${MAX_BACKUPS}`);
console.log(`Backing up: Full Server Configuration (World, Mods, Settings, Playit Tunnel)\n`);

// Start RCON Connection
connectRcon();

// Start main orchestration loop running every 1 minute
setInterval(tick, 60 * 1000);
