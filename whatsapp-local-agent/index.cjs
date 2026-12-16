require('dotenv').config();

const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const endpoint = process.env.WHATSAPP_AGENT_URL;
const bridgeToken = process.env.WHATSAPP_LOCAL_BRIDGE_TOKEN;

if (!endpoint || !bridgeToken || bridgeToken.length < 32 || bridgeToken.startsWith('replace-')) {
  console.error('Set WHATSAPP_AGENT_URL and a strong WHATSAPP_LOCAL_BRIDGE_TOKEN in whatsapp-local-agent/.env first.');
  process.exit(1);
}

const client = new Client({
  authStrategy: new LocalAuth({ clientId: 'chuka-hostel-search', dataPath: '.wwebjs_auth' }),
  puppeteer: { headless: true },
});

client.on('qr', (value) => {
  console.clear();
  console.log('Scan this QR code using the dedicated WhatsApp account: Linked devices → Link a device.');
  qrcode.generate(value, { small: true });
});

client.on('authenticated', () => console.log('WhatsApp authenticated. Waiting for connection…'));
client.on('ready', () => console.log('Chuka Hostel Search is online. Keep this terminal and PC running.'));
client.on('auth_failure', (message) => console.error('WhatsApp authentication failed:', message));
client.on('disconnected', (reason) => console.error('WhatsApp disconnected:', reason));

client.on('message', async (message) => {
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

client.initialize().catch((error) => {
  console.error('Could not start the WhatsApp client:', error);
  process.exitCode = 1;
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    console.log('\nClosing WhatsApp client…');
    await client.destroy();
    process.exit(0);
  });
}
