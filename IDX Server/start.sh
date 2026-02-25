#!/bin/bash

# ==========================================
# Minecraft Google IDX Auto-Start Script
# ==========================================

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${CYAN}=================================================${NC}"
echo -e "${CYAN}  Minecraft Fabric Server & Backup Automation    ${NC}"
echo -e "${CYAN}=================================================${NC}"

# Configuration: Adjust these as needed
MINECRAFT_VERSION="1.21.1" 
FABRIC_LOADER_VERSION="0.16.5" 
INSTALLER_VERSION="1.0.1"

# Automatically accept the EULA
echo "eula=true" > eula.txt

# --- 0. Initial Setup ---
if [ ! -f "fabric-server-launch.jar" ]; then
    echo -e "\n${YELLOW}[0/5] Initializing Server Files...${NC}"
    echo "Downloading Fabric Installer..."
    wget -O fabric-installer.jar "https://maven.fabricmc.net/net/fabricmc/fabric-installer/$INSTALLER_VERSION/fabric-installer-$INSTALLER_VERSION.jar"
    
    echo "Installing Fabric Server..."
    java -jar fabric-installer.jar server -mcversion $MINECRAFT_VERSION -loader $FABRIC_LOADER_VERSION -downloadMinecraft
    
    rm fabric-installer.jar
    echo -e "${GREEN}✓ Fabric server installed.${NC}"
fi

# Ensure npm dependencies are installed
if [ ! -d "node_modules" ]; then
    echo -e "\n${YELLOW}[0.5/5] Installing Node.js dependencies...${NC}"
    npm install
fi

# --- 1. Automated World Restoration Check ---
echo -e "\n${YELLOW}[1/5] Checking for existing server data...${NC}"
if [ ! -d "world" ]; then
    echo -e "${YELLOW}⚠️ 'world' folder not found. Assuming fresh server environment.${NC}"
    echo -e "${CYAN}Attempting to automatically restore latest Google Drive backup...${NC}"
    
    # Run the auto-restore script
    node auto-restore.js
    
    # Check if the node script succeeded
    if [ $? -ne 0 ]; then
        echo -e "${YELLOW}⚠️ Auto-restore failed or stopped. See errors above. Assuming fresh start...${NC}"
    fi
else
    echo -e "${GREEN}✓ Existing 'world' folder found. Skipping auto-restore.${NC}"
fi

# --- 2. Start Backup Bot ---
echo -e "\n${YELLOW}[2/5] Starting Backup & Auto-Save Bot...${NC}"
nohup npm start > bot.log 2>&1 &
BOT_PID=$!
echo -e "${GREEN}✓ Bot running in background (PID: $BOT_PID)${NC}"

# --- 3. Setup & Start Playit.gg ---
echo -e "\n${YELLOW}[3/5] Initializing Playit.gg Tunnel...${NC}"
if [ ! -f "playit" ]; then
    echo -e "Downloading playit.gg..."
    wget -O playit "https://github.com/playit-cloud/playit-agent/releases/latest/download/playit-linux-amd64"
    chmod +x playit
fi

nohup ./playit --secret_path playit.toml > playit.log 2>&1 &
PLAYIT_PID=$!
echo -e "${GREEN}✓ Playit running in background (PID: $PLAYIT_PID)${NC}"

echo -e "${CYAN}========================================================================${NC}"
echo -e "${CYAN}  Important: If this is your first time, check playit.log for your    ${NC}"
echo -e "${CYAN}  claim link! Run 'cat playit.log' in another terminal to find it!    ${NC}"
echo -e "${CYAN}========================================================================${NC}"

# --- 4. Display System Resources ---
echo -e "\n${YELLOW}[4/5] Checking Google IDX System Resources...${NC}"
echo -e "${CYAN}-------------------------------------------------${NC}"
# Disk Space (Root mount)
DISK_FREE=$(df -h / | awk 'NR==2 {print $4}')
DISK_TOTAL=$(df -h / | awk 'NR==2 {print $2}')
echo -e "${GREEN}💿 Disk Space:${NC} ${DISK_FREE} Free / ${DISK_TOTAL} Total"

# Memory (awk parsing free -m)
if command -v free >/dev/null 2>&1; then
    RAM_FREE=$(free -m | awk 'NR==2{print $7}')
    RAM_TOTAL=$(free -m | awk 'NR==2{print $2}')
    echo -e "${GREEN}🧠 Available RAM:${NC} ${RAM_FREE}MB / ${RAM_TOTAL}MB"
else
    echo -e "${GREEN}🧠 Available RAM:${NC} (Command 'free' unavailable in this container)"
fi

# CPU Processors
CPU_CORES=$(nproc)
echo -e "${GREEN}⚙️ CPU Cores:${NC} ${CPU_CORES} threads available"
echo -e "${CYAN}-------------------------------------------------${NC}"

# --- 5. Start Minecraft Server ---
echo -e "\n${YELLOW}[5/5] Starting Minecraft Server...${NC}"
echo -e "${CYAN}=================================================${NC}"
echo -e "${GREEN}Server is starting in foreground. Type 'stop' to exit.${NC}\n"

java -Xmx4096M -Xms1024M -jar fabric-server-launch.jar nogui

# --- Cleanup ---
echo -e "\n${RED}Minecraft Server closed. Stopping all background services...${NC}"
kill $BOT_PID 2>/dev/null
kill $PLAYIT_PID 2>/dev/null
echo -e "${GREEN}All services successfully shut down.${NC}"
