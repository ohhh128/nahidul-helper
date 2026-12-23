require('dotenv').config();
const { Client, GatewayIntentBits: G, Events } = require('discord.js');
const mongoose = require('mongoose');
const { say } = require('./utils');
const tickets = require('./commands/tickets');
const commands = new Map([...require('./commands/moderation'), ...require('./commands/admin'), ...require('./commands/staff'), ...require('./commands/community'), tickets].map((c) => [c.data.name, c]));
const client = new Client({ intents: [G.Guilds, G.GuildMessages, G.MessageContent, G.GuildMembers, G.GuildModeration] });
require('./security')(client);

client.once(Events.ClientReady, async () => {
  const body = [...commands.values()].map((c) => c.data.toJSON());
  await client.application.commands.set(body, process.env.GUILD_ID || undefined);
  console.log(`Online as ${client.user.tag}, ${body.length} commands registered`);
  const { sweep } = require('./commands/moderation');
  const tick = () => sweep(client).catch(console.error);
  tick();
  setInterval(tick, 60000);
});
client.on(Events.InteractionCreate, async (i) => {
  try {
    if (!i.inGuild()) return;
    if (i.isChatInputCommand()) await commands.get(i.commandName)?.run(i);
    else if (i.customId?.startsWith('t:')) await tickets.component(i);
  } catch (e) {
    console.error(e);
    await say(i, e.message || 'Something went wrong.', false).catch(() => {});
  }
});
process.on('unhandledRejection', console.error);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await client.destroy(); await mongoose.disconnect(); process.exit(0); });

(async () => {
  if (!process.env.DISCORD_TOKEN || !process.env.MONGODB_URI) throw new Error('Set DISCORD_TOKEN and MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI);
  await client.login(process.env.DISCORD_TOKEN);
})().catch((e) => { console.error(e); process.exit(1); });
