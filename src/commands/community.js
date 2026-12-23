const { SlashCommandBuilder: S, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { Config, getConfig } = require('../db');
const { say } = require('../utils');
const base = (name, description) => new S().setName(name).setDescription(description).setDMPermission(false).setDefaultMemberPermissions(P.Administrator);
const save = (i, data) => Config.findByIdAndUpdate(i.guildId, data, { upsert: true });

const greeting = (name, key) => ({
  data: base(`${name}-setup`, `Set up ${name} messages`)
    .addChannelOption((o) => o.setName('channel').setDescription('Channel').addChannelTypes(ChannelType.GuildText).setRequired(true))
    .addStringOption((o) => o.setName('message').setDescription('Use {user} {server} {count}').setMaxLength(1000)),
  async run(i) {
    const channel = i.options.getChannel('channel');
    const message = i.options.getString('message') || (key === 'welcome' ? 'Welcome {user} to {server}! You are member #{count}.' : '{user} has left {server}.');
    await save(i, { [`${key}Channel`]: channel.id, [`${key}Message`]: message });
    await say(i, `${name} messages will be sent in ${channel}.`);
  },
});

const autorole = {
  data: base('autorole', 'Role given to new members (leave empty to turn off)').addRoleOption((o) => o.setName('role').setDescription('Role')),
  async run(i) {
    const role = i.options.getRole('role');
    if (role && (!role.editable || role.id === i.guildId || role.permissions.any([P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers]))) throw new Error('Pick a normal role below my role.');
    await save(i, { autoRole: role?.id || null });
    await say(i, role ? `New members will get ${role}.` : 'Auto-role turned off.');
  },
};

const FILTERS = ['antispam', 'antilink', 'antiinvite', 'antimention'];
const automod = {
  data: base('automod', 'Turn chat protections on or off'),
  async run(i) {
    const changes = {};
    for (const f of FILTERS) { const v = i.options.getBoolean(f); if (v !== null) changes[f] = v; }
    await save(i, changes);
    const cfg = await getConfig(i.guildId);
    await say(i, FILTERS.map((f) => `${f}: ${cfg[f] ? 'on' : 'off'}`).join('\n'));
  },
};
FILTERS.forEach((f) => automod.data.addBooleanOption((o) => o.setName(f).setDescription(f)));

const antinuke = {
  data: base('antinuke', 'Anti-nuke protection (server owner only)')
    .addBooleanOption((o) => o.setName('enabled').setDescription('On or off').setRequired(true))
    .addIntegerOption((o) => o.setName('limit').setDescription('Actions allowed in 10 seconds').setMinValue(2).setMaxValue(20)),
  async run(i) {
    if (i.user.id !== i.guild.ownerId) throw new Error('Only the server owner can change this.');
    const enabled = i.options.getBoolean('enabled');
    const limit = i.options.getInteger('limit') || 3;
    await save(i, { antinuke: enabled, nukeLimit: limit });
    await say(i, `Anti-nuke ${enabled ? `on, limit ${limit}` : 'off'}.`);
  },
};
module.exports = [greeting('welcome', 'welcome'), greeting('goodbye', 'goodbye'), autorole, automod, antinuke];
