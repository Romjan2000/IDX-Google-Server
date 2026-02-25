# Complete Google IDX Minecraft Server Setup Guide 🎮

Welcome to your fully automated Minecraft Fabric Server! This system features automatic `gdown` installation, adjustable RCON auto-saves, and automatic Google Drive backups (which delete themselves from the local server after uploading to save space!).

---

## 🚀 Step 1: Initial Setup

1. **Upload this folder to GitHub:** Take this entire folder and push it to a new repository on your GitHub account.
2. **Import to Google IDX:** 
   - Go to [Google IDX](https://idx.dev/).
   - Click **"Import a repo"** and paste your GitHub link.
   - Let IDX build the environment. *Wait for the terminal to appear.*

*(Note: IDX will automatically install Java 21, Node.js 20, Python `gdown`, and `wget` for you thanks to the `.idx/dev.nix` file).*

---

## ⚙️ Step 2: Configure Google Drive Auto-Backups

The server will automatically zip and securely upload your server files to protect against IDX space resets. 

1. **Get Google Credentials:** You need a `credentials.json` file from Google Cloud (Service Account with Google Drive API Enabled). 
2. **Place `credentials.json`**: Upload your `credentials.json` directly into this main folder (next to `start.sh`).
3. **Set the `.env` configuration:**
   - Locate the `.env.example` file and rename it to `.env`.
   - Open `.env` and fill it out:
     - `GDRIVE_FOLDER_ID`: Go to your Google Drive in a browser, open the folder where you want backups to go, and copy the string at the end of the URL.
     - `SAVE_INTERVAL_MINUTES`: How often to `/save-all` when players are online (Default: 2).
     - `BACKUP_INTERVAL_MINUTES`: How often to zip and upload everything to Google Drive (Default: 10).

---

## 📥 Step 3: Restoring an Old Backup (Optional)

If your Google IDX workspace is ever deleted or resets, your world is safe in Google Drive! 

**Automatic Restore:**
When you run `start.sh`, the bot checks if a `world` folder exists. If it *doesn't*, it automatically tries to download and extract your latest backup from the Google Drive `GDRIVE_FOLDER_ID` associated with your `credentials.json`.

**Manual Restore (Using `gdown`):**
Because `gdown` is pre-installed via the Nix environment, you can quickly download any zip file from Google Drive manually if needed:
```bash
gdown "https://drive.google.com/uc?id=YOUR_FILE_ID_HERE"
```
You can then extract the downloaded file using:
```bash
unzip downloaded_file.zip
```

---

## ▶️ Step 4: Starting the Server

1. Open a new terminal in the bottom panel of Google IDX.
2. Run the master start script:
   ```bash
   bash start.sh
   ```
   **What this does:**
   - Automatically downloads and installs the Fabric 1.21.1 server block.
   - Runs `npm install` for the backup bot.
   - Attempts auto-restore from Google Drive if your `world` is missing.
   - Starts the Auto-Save & Backup background bot.
   - Starts `playit.gg` in the background.
   - Starts your Minecraft server with 4GB of RAM!

---

## 🌐 Step 5: Inviting Friends (Playit.gg)

Because Google IDX doesn't allow standard game server port forwarding, we use Playit for a guaranteed IP.

1. Once the server starts running, open a **second terminal window** by clicking the '+' icon.
2. Check the Playit logs to get your personal claim link:
   ```bash
   cat playit.log
   ```
3. Look for a line that starts with `https://playit.gg/claim/` and click it. 
4. Playit will open in your browser and assign you a permanent public connection address (e.g., `xyz.auto.playit.gg`).
5. Give that address to your friends to connect!

*(The server will maintain your old playit IP as long as you keep the `playit.toml` file safe, which is automatically included in your Google Drive backups!).*

---

### *How the Backup System Works Correctly*
The index file `index.js` follows a strict `Zip -> Upload -> Delete Local Zip` sequence. 
Every X minutes (based on `BACKUP_INTERVAL_MINUTES`), the script performs a `save-all`, generates `full-server-backup-TIMESTAMP.zip`, uploads it instantly using your Service API key to Google Drive, and then **immediately runs `fs.unlinkSync()` to delete the local `{backupFileName}`** so your IDX environment space never fills up! It retains a maximum of 5 copies on the Cloud Drive.
