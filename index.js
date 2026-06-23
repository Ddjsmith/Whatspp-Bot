require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { Telegraf } = require('telegraf');
const { exec } = require('child_process');
const fs = require('fs');

// ============================================
// 1. CLEANUP & VALIDATION
// ============================================

console.log('🧹 Cleaning up old processes...');
try {
    exec('pkill -f "chrome.*wwebjs_auth"', () => {});
    // Remove session lock files if they exist
    const sessionPath = '.wwebjs_auth/session';
    if (fs.existsSync(sessionPath)) {
        const lockFiles = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'];
        lockFiles.forEach(file => {
            const filePath = `${sessionPath}/${file}`;
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log(`🗑️ Removed lock file: ${file}`);
            }
        });
    }
} catch (e) {
    console.log('Cleanup skipped or already done');
}

// ============================================
// 2. ENVIRONMENT VARIABLES
// ============================================

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const MY_TELEGRAM_CHAT_ID = process.env.MY_TELEGRAM_CHAT_ID;

// Validate environment variables
if (!TELEGRAM_TOKEN) {
    console.error('❌ TELEGRAM_TOKEN is missing in .env file!');
    console.log('💡 Please add: TELEGRAM_TOKEN=your_bot_token');
    process.exit(1);
}

if (!MY_TELEGRAM_CHAT_ID) {
    console.warn('⚠️ MY_TELEGRAM_CHAT_ID is missing. Messages will not be forwarded!');
    console.log('💡 Send /start to your bot to get your chat ID');
}

console.log(`📝 TELEGRAM_TOKEN: ${TELEGRAM_TOKEN ? '✅ Set' : '❌ Missing'}`);
console.log(`📝 MY_TELEGRAM_CHAT_ID: ${MY_TELEGRAM_CHAT_ID || '❌ Missing'}`);

// ============================================
// 3. TELEGRAM BOT INITIALIZATION
// ============================================

const bot = new Telegraf(TELEGRAM_TOKEN, {
    telegram: {
        timeout: 60000,  // 60 seconds timeout for slow connections
        retryAfter: 5000,
        retryAttempts: 3,
        apiRoot: 'https://api.telegram.org'
    }
});

// Test Telegram connection
async function testTelegramConnection() {
    console.log('🔍 Testing Telegram connection...');
    try {
        const botInfo = await bot.telegram.getMe();
        console.log(`✅ Telegram bot connected: @${botInfo.username} (ID: ${botInfo.id})`);
        console.log(`✅ Bot can join groups: ${botInfo.can_join_groups}`);
        return true;
    } catch (error) {
        console.error('❌ Failed to connect to Telegram:', error.message);
        console.log('💡 Check your internet connection or token validity');
        return false;
    }
}

// ============================================
// 4. WHATSAPP CLIENT INITIALIZATION
// ============================================

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--disable-gpu',
            '--disable-features=TranslateUI',
            '--disable-ipc-flooding-protection',
            '--disable-blink-features=AutomationControlled'
        ],
        headless: true,
        timeout: 120000,  // 2 minutes timeout
        ignoreHTTPSErrors: true,
        defaultViewport: null
    }
});

// ============================================
// 5. GLOBAL VARIABLES
// ============================================

let messageCount = 0;
const startTime = Date.now();
let isForwardingEnabled = true;

// ============================================
// 6. TELEGRAM COMMANDS
// ============================================

// /start - Get your chat ID
bot.command('start', (ctx) => {
    const currentChatId = ctx.chat.id;
    const username = ctx.from.username || 'User';
    
    ctx.reply(
        `👋 *Hello ${username}!*\n\n` +
        `📌 *Your Telegram Chat ID is:* \`${currentChatId}\`\n\n` +
        `Please save this in your .env file as:\n` +
        `\`MY_TELEGRAM_CHAT_ID=${currentChatId}\`\n\n` +
        `📱 Commands:\n` +
        `/status - Check bot health\n` +
        `/toggle - Enable/disable forwarding\n` +
        `/stats - View message statistics`,
        { parse_mode: 'Markdown' }
    );
});

// /status - Check bot health
bot.command('status', async (ctx) => {
    const uptime = Math.floor((Date.now() - startTime) / 1000);
    const hours = Math.floor(uptime / 3600);
    const minutes = Math.floor((uptime % 3600) / 60);
    const seconds = uptime % 60;
    
    const status = `📊 *Bot Status*\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `✅ WhatsApp: Connected\n` +
        `📨 Forwarded: ${messageCount} messages\n` +
        `🔄 Forwarding: ${isForwardingEnabled ? '✅ Enabled' : '❌ Disabled'}\n` +
        `🆔 Chat ID: ${MY_TELEGRAM_CHAT_ID || '❌ Not Set'}\n` +
        `⏱️ Uptime: ${hours}h ${minutes}m ${seconds}s\n` +
        `━━━━━━━━━━━━━━━━━━━\n` +
        `🤖 Bot: @${ctx.botInfo.username}\n` +
        `🕐 Server: ${new Date().toLocaleString()}`;
    
    ctx.reply(status, { parse_mode: 'Markdown' });
});

// /toggle - Enable/disable forwarding
bot.command('toggle', (ctx) => {
    isForwardingEnabled = !isForwardingEnabled;
    const status = isForwardingEnabled ? '✅ ENABLED' : '❌ DISABLED';
    ctx.reply(
        `🔄 *Message Forwarding: ${status}*\n` +
        `Messages will ${isForwardingEnabled ? 'now' : 'not'} be forwarded to Telegram.`,
        { parse_mode: 'Markdown' }
    );
    console.log(`🔄 Forwarding toggled to: ${isForwardingEnabled}`);
});

// /stats - Show statistics
bot.command('stats', (ctx) => {
    const uptime = Math.floor((Date.now() - startTime) / 1000);
    const hours = Math.floor(uptime / 3600);
    const minutes = Math.floor((uptime % 3600) / 60);
    
    ctx.reply(
        `📈 *Statistics*\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📨 Total forwarded: ${messageCount}\n` +
        `⏱️ Uptime: ${hours}h ${minutes}m\n` +
        `🔄 Forwarding: ${isForwardingEnabled ? '✅ On' : '❌ Off'}\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📱 WhatsApp: Connected ✅\n` +
        `🤖 Telegram: Online ✅`,
        { parse_mode: 'Markdown' }
    );
});

// ============================================
// 7. TELEGRAM SEND HELPER WITH RETRY
// ============================================

async function sendToTelegram(text, retries = 3) {
    if (!MY_TELEGRAM_CHAT_ID) {
        console.log("❌ Cannot forward: MY_TELEGRAM_CHAT_ID is missing");
        return false;
    }
    
    if (!isForwardingEnabled) {
        console.log('⏸️ Forwarding is disabled, skipping message');
        return false;
    }
    
    for (let i = 0; i < retries; i++) {
        try {
            await bot.telegram.sendMessage(MY_TELEGRAM_CHAT_ID, text, {
                parse_mode: 'Markdown',
                disable_web_page_preview: true
            });
            return true;
        } catch (error) {
            console.log(`⚠️ Telegram send attempt ${i + 1}/${retries} failed: ${error.message}`);
            
            // Don't retry if it's a chat not found error
            if (error.message.includes('chat not found')) {
                console.log('💡 MY_TELEGRAM_CHAT_ID is invalid! Please update it.');
                return false;
            }
            
            // Don't retry if it's a bot blocked error
            if (error.message.includes('bot was blocked')) {
                console.log('💡 The bot was blocked by the user!');
                return false;
            }
            
            if (i < retries - 1) {
                const waitTime = 2000 * (i + 1);
                console.log(`⏳ Waiting ${waitTime}ms before retry...`);
                await new Promise(resolve => setTimeout(resolve, waitTime));
            }
        }
    }
    
    console.log(`❌ Failed to send to Telegram after ${retries} attempts`);
    return false;
}

// ============================================
// 8. WHATSAPP EVENT HANDLERS
// ============================================

// QR Code Handler
client.on('qr', (qr) => {
    console.log('📱 SCAN THIS QR CODE WITH WHATSAPP:');
    console.log('📲 Open WhatsApp → Settings → Linked Devices → Link a Device');
    qrcode.generate(qr, { small: true });
    console.log('⏳ Waiting for QR scan...');
});

// Ready Handler
client.on('ready', async () => {
    console.log('✅ WhatsApp Client is fully connected!');
    
    // Get client info
    try {
        const info = client.info;
        if (info) {
            console.log(`📱 Connected as: ${info.pushname} (${info.me.user})`);
            console.log(`📱 WhatsApp Platform: ${info.platform}`);
        }
    } catch (error) {
        console.log('Could not get client info');
    }
    
    // Send startup notification to Telegram
    const startupMsg = 
        `✅ *Bot is online and ready!*\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📱 WhatsApp: Connected\n` +
        `🤖 Telegram: @${(await bot.telegram.getMe()).username}\n` +
        `🔄 Forwarding: ${isForwardingEnabled ? 'Enabled ✅' : 'Disabled ❌'}\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📊 Send /status for more info`;
    
    const success = await sendToTelegram(startupMsg);
    if (success) {
        console.log('✅ Startup notification sent to Telegram');
    } else {
        console.log('⚠️ Could not send startup notification to Telegram');
    }
});

// Message Handler
client.on('message', async (msg) => {
    try {
        // Skip messages from yourself
        if (msg.fromMe) {
            console.log('⏭️ Skipping self-message');
            return;
        }
        
        // Skip if forwarding is disabled
        if (!isForwardingEnabled) {
            console.log('⏸️ Forwarding is disabled, skipping message');
            return;
        }
        
        // Get sender info
        let senderName = 'Unknown';
        let senderNumber = msg.from;
        try {
            const contact = await msg.getContact();
            senderName = contact.pushname || contact.name || msg.from;
            senderNumber = msg.from;
        } catch (error) {
            console.log('Could not get contact info, using message data');
        }
        
        // Get message details
        const msgType = msg.type || 'unknown';
        const timestamp = new Date().toLocaleString();
        
        console.log(`📩 New message from ${senderName} (${senderNumber})`);
        console.log(`📝 Type: ${msgType} | Time: ${timestamp}`);
        
        // Format message for Telegram
        let forwardText = `📱 *New WhatsApp Message*\n`;
        forwardText += `━━━━━━━━━━━━━━━\n`;
        forwardText += `👤 *From:* ${senderName}\n`;
        forwardText += `📱 *Number:* ${senderNumber}\n`;
        forwardText += `🕐 *Time:* ${timestamp}\n`;
        forwardText += `━━━━━━━━━━━━━━━\n`;
        
        // Handle different message types
        if (msgType === 'chat' || msgType === 'text') {
            const text = msg.body || 'Empty message';
            forwardText += `💬 *Message:*\n${text}`;
            console.log(`📝 Message text: ${text.substring(0, 50)}${text.length > 50 ? '...' : ''}`);
            
        } else if (msgType === 'image') {
            forwardText += `🖼️ *Type:* Image`;
            forwardText += `\n📝 *Caption:* ${msg.body || 'No caption'}`;
            console.log('📸 Received image message');
            
            // Try to download and send image
            try {
                const media = await msg.downloadMedia();
                if (media && media.data) {
                    console.log('📥 Image downloaded, sending to Telegram...');
                    const caption = `📸 Image from ${senderName}`;
                    await bot.telegram.sendPhoto(MY_TELEGRAM_CHAT_ID, {
                        source: Buffer.from(media.data, 'base64')
                    }, { caption });
                    console.log('✅ Image sent to Telegram');
                    // Don't send the text separately if we sent the image
                    return;
                }
            } catch (mediaError) {
                console.error('❌ Failed to send image:', mediaError.message);
                forwardText += `\n⚠️ *Note:* Image could not be downloaded.`;
            }
            
        } else if (msgType === 'video') {
            forwardText += `🎬 *Type:* Video`;
            forwardText += `\n📝 *Caption:* ${msg.body || 'No caption'}`;
            console.log('🎬 Received video message');
            
            try {
                const media = await msg.downloadMedia();
                if (media && media.data) {
                    console.log('📥 Video downloaded, sending to Telegram...');
                    const caption = `🎬 Video from ${senderName}`;
                    await bot.telegram.sendVideo(MY_TELEGRAM_CHAT_ID, {
                        source: Buffer.from(media.data, 'base64')
                    }, { caption });
                    console.log('✅ Video sent to Telegram');
                    return;
                }
            } catch (mediaError) {
                console.error('❌ Failed to send video:', mediaError.message);
                forwardText += `\n⚠️ *Note:* Video could not be downloaded.`;
            }
            
        } else if (msgType === 'audio' || msgType === 'ptt') {
            forwardText += `🎵 *Type:* Voice/Audio`;
            forwardText += `\n📝 *Caption:* ${msg.body || 'No caption'}`;
            console.log('🎵 Received audio message');
            
            try {
                const media = await msg.downloadMedia();
                if (media && media.data) {
                    console.log('📥 Audio downloaded, sending to Telegram...');
                    const caption = `🎵 Audio from ${senderName}`;
                    await bot.telegram.sendAudio(MY_TELEGRAM_CHAT_ID, {
                        source: Buffer.from(media.data, 'base64')
                    }, { caption });
                    console.log('✅ Audio sent to Telegram');
                    return;
                }
            } catch (mediaError) {
                console.error('❌ Failed to send audio:', mediaError.message);
                forwardText += `\n⚠️ *Note:* Audio could not be downloaded.`;
            }
            
        } else if (msgType === 'document') {
            const filename = msg.filename || 'document';
            forwardText += `📄 *Type:* Document`;
            forwardText += `\n📎 *File:* ${filename}`;
            forwardText += `\n📝 *Caption:* ${msg.body || 'No caption'}`;
            console.log(`📄 Received document: ${filename}`);
            
            try {
                const media = await msg.downloadMedia();
                if (media && media.data) {
                    console.log('📥 Document downloaded, sending to Telegram...');
                    const caption = `📄 Document from ${senderName}`;
                    await bot.telegram.sendDocument(MY_TELEGRAM_CHAT_ID, {
                        source: Buffer.from(media.data, 'base64'),
                        filename: filename
                    }, { caption });
                    console.log('✅ Document sent to Telegram');
                    return;
                }
            } catch (mediaError) {
                console.error('❌ Failed to send document:', mediaError.message);
                forwardText += `\n⚠️ *Note:* Document could not be downloaded.`;
            }
            
        } else {
            // Unknown message type
            forwardText += `📨 *Type:* ${msgType}`;
            if (msg.body) {
                forwardText += `\n📝 *Preview:* ${msg.body.substring(0, 100)}`;
            }
            console.log(`📨 Unknown message type: ${msgType}`);
        }
        
        // Send the text notification (if we haven't already sent media)
        const success = await sendToTelegram(forwardText);
        if (success) {
            messageCount++;
            console.log(`✅ Message forwarded to Telegram (#${messageCount})`);
        } else {
            console.log('❌ Failed to forward message to Telegram');
        }
        
    } catch (error) {
        console.error('❌ Error processing WhatsApp message:', error);
        
        // Send error notification to Telegram
        const errorMsg = 
            `⚠️ *Error Processing Message*\n` +
            `━━━━━━━━━━━━━━━\n` +
            `❌ ${error.message}\n` +
            `📱 Check the server logs for details.`;
        
        await sendToTelegram(errorMsg);
    }
});

// Disconnected Handler
client.on('disconnected', (reason) => {
    console.error('❌ WhatsApp Disconnected:', reason);
    
    const msg = 
        `⚠️ *WhatsApp Disconnected!*\n` +
        `━━━━━━━━━━━━━━━\n` +
        `📱 Reason: ${reason}\n` +
        `🔄 Attempting to reconnect...\n` +
        `💡 If this persists, restart the bot.`;
    
    sendToTelegram(msg);
});

// Auth Failure Handler
client.on('auth_failure', (msg) => {
    console.error('❌ WhatsApp Authentication Failed:', msg);
    
    const errorMsg = 
        `⚠️ *WhatsApp Authentication Failed!*\n` +
        `━━━━━━━━━━━━━━━\n` +
        `❌ ${msg}\n` +
        `📱 Please restart the bot and scan the QR code again.`;
    
    sendToTelegram(errorMsg);
});


// 9. PROCESS HANDLING

// Graceful Shutdown
process.on('SIGINT', async () => {
    console.log('\n🛑 Received SIGINT. Shutting down gracefully...');
    
    const shutdownMsg = '🛑 Bot is shutting down...';
    await sendToTelegram(shutdownMsg);
    
    await client.destroy();
    console.log('✅ Clean shutdown complete');
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('\n🛑 Received SIGTERM. Shutting down gracefully...');
    await client.destroy();
    console.log('✅ Clean shutdown complete');
    process.exit(0);
});

// Unhandled Rejection Handler
process.on('unhandledRejection', (error) => {
    console.error('❌ Unhandled rejection:', error);
});

// Uncaught Exception Handler
process.on('uncaughtException', (error) => {
    console.error('❌ Uncaught exception:', error);
    // Don't exit, let the bot try to continue
});


// 10. STARTUP

console.log('\n🚀 Starting services... Please wait...');
console.log(`📂 Working directory: ${process.cwd()}`);
console.log(`📅 Started at: ${new Date().toLocaleString()}`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

// Test Telegram connection
testTelegramConnection().then(isConnected => {
    if (!isConnected) {
        console.log('\n⚠️ Telegram connection test failed!');
        console.log('💡 Messages may not be forwarded until this is fixed.');
        console.log('💡 Check your internet connection and bot token.\n');
    }
    
    // Launch Telegram bot
    bot.launch()
        .then(() => {
            console.log('✅ Telegram bot launched successfully');
        })
        .catch(err => {
            console.error('❌ Failed to launch Telegram bot:', err);
            console.log('💡 Will continue with WhatsApp connection');
        });
    
    // Initialize WhatsApp client
    client.initialize()
        .then(() => {
            console.log('✅ WhatsApp client initialized');
        })
        .catch(err => {
            console.error('❌ Failed to initialize WhatsApp client:', err);
            console.log('💡 Check if the session folder is accessible');
        });
});

console.log('\n📱 To get your Telegram Chat ID:');
console.log('   1. Open Telegram');
console.log('   2. Find your bot (@ThosimBot)');
console.log('   3. Send /start');
console.log('   4. Copy the chat ID shown\n');

console.log('📱 WhatsApp Status:');
console.log('   QR code will appear in the terminal');
console.log('   Scan it with WhatsApp on your phone');
console.log('   Go to Settings → Linked Devices → Link a Device\n');

console.log('🎯 Bot is starting...');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');


// 11. PM2 COMPATIBILITY


// Keep the process alive (for PM2)
console.log('✅ Bot is running. Press Ctrl+C to stop.');