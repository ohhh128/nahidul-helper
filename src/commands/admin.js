const { SlashCommandBuilder: S, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { Config } = require('../db');
const { say } = require('../utils');
module.exports = [
  { data: new S().setName('setup').setDescription('Configure the bot').setDMPermission(false).setDefaultMemberPermissions(P.Administrator)
    .addChannelOption((o) => o.setName('logs').setDescription('Private log channel').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addRoleOption((o) => o.setName('staff').setDescription('Staff role').setRequired(true))
    .addChannelOption((o) => o.setName('category').setDescription('Ticket category').addChannelTypes(ChannelType.GuildCategory).setRequired(true)),
  async run(i) {
    await Config.findByIdAndUpdate(i.guildId, { logChannel: i.options.getChannel('logs').id, staffRole: i.options.getRole('staff').id, ticketCategory: i.options.getChannel('category').id }, { upsert: true });
    await say(i, 'Saved. Now run /ticket panel.');
  } },
  { data: new S().setName('ping').setDescription('Bot latency'), run: (i) => say(i, `Pong! ${i.client.ws.ping} ms`) },
];
