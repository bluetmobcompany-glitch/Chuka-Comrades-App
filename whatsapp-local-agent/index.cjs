require('dotenv').config();

const os = require('node:os');
const path = require('node:path');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const endpoint = process.env.WHATSAPP_AGENT_URL;
const bridgeToken = process.env.WHATSAPP_LOCAL_BRIDGE_TOKEN;

if (!endpoint || !bridgeToken || bridgeToken.length < 32 || bridgeToken.startsWith('replace-')) {
  console.error('Set WHATSAPP_AGENT_URL and a strong WHATSAPP_LOCAL_BRIDGE_TOKEN in whatsapp-local-agent/.env first.');
  process.exit(1);
}

let client;
let restartTimer;
let restarting = false;
let retryDelay = 5000;
const authDataPath = path.join(process.env.LOCALAPPDATA || os.homedir(), 'ChukaHostelWhatsAppAuth');

function scheduleRestart(failedClient, reason) {
  if (restartTimer || restarting || process.exitCode) return;
  console.error(`WhatsApp client stopped (${reason}). Restarting in ${Math.round(retryDelay / 1000)} seconds…`);
  restartTimer = setTimeout(async () => {
    restartTimer = undefined;
    restarting = true;
    try {
      try { await failedClient?.destroy(); } catch { /* the browser may already be closed */ }
      if (client === failedClient && !process.exitCode) startClient();
    } finally {
      restarting = false;
    }
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 60000);
}

function startClient() {
  const activeClient = new Client({
    authStrategy: new LocalAuth({ clientId: 'chuka-hostel-search', dataPath: authDataPath }),
    authTimeoutMs: 90000,
    puppeteer: { headless: true },
  });
  client = activeClient;

  activeClient.on('qr', (value) => {
    console.clear();
    console.log('Scan this QR code using the dedicated WhatsApp account: Linked devices → Link a device.');
    qrcode.generate(value, { small: true });
  });

  activeClient.on('authenticated', () => console.log('WhatsApp authenticated. Waiting for connection…'));
  activeClient.on('ready', () => { retryDelay = 5000; console.log('Chuka Hostel Search is online. Keep this terminal and PC running.'); });
  activeClient.on('auth_failure', (message) => scheduleRestart(activeClient, `authentication failed: ${message}`));
  activeClient.on('disconnected', (reason) => {
    if (reason === 'LOGOUT') {
      // whatsapp-web.js clears LocalAuth and reloads WhatsApp Web itself here.
      // Destroying the client races that recovery and prevents a fresh QR code.
      console.warn('WhatsApp logged out. Waiting for the library to reset the session and show a new QR code…');
      return;
    }
    scheduleRestart(activeClient, `disconnected: ${reason}`);
  });
  activeClient.on('error', (error) => console.error('WhatsApp client error:', error));

  activeClient.on('message', async (message) => {
    if (!message.from || message.from.endsWith('@g.us') || message.from === 'status@broadcast' || !message.body?.trim()) return;

    try {
      const contact = await message.getContact();
      const senderNumber = (contact.number || message.from.split('@')[0]).replace(/\D/g, '');
      if (!senderNumber) return;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${bridgeToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: message.id._serialized, from: senderNumber, body: message.body.trim() }),
      });
      if (!response.ok) throw new Error(`Search service returned HTTP ${response.status}.`);
      const result = await response.json();
      if (typeof result.reply === 'string' && result.reply.trim()) await message.reply(result.reply);
    } catch (error) {
      console.error('Could not process incoming message:', error instanceof Error ? error.message : error);
    }
  });

  activeClient.initialize().catch((error) => scheduleRestart(activeClient, `initialization failed: ${error instanceof Error ? error.message : error}`));
}

process.on('unhandledRejection', (reason) => {
  const detail = reason instanceof Error ? reason.message : String(reason);
  // Navigation can detach a Puppeteer frame while WhatsApp Web changes routes.
  // Restarting immediately interrupts the library's own reinjection/recovery.
  console.error('WhatsApp Web navigation warning (client left running):', detail);
});

startClient();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    console.log('\nClosing WhatsApp client…');
    process.exitCode = 0;
    clearTimeout(restartTimer);
    try { await client?.destroy(); } catch { /* shutdown already started */ }
    process.exit(0);
  });
}
