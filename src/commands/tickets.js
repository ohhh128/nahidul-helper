const { SlashCommandBuilder: S, PermissionFlagsBits: P, ChannelType, ActionRowBuilder: Row, ButtonBuilder, StringSelectMenuBuilder, AttachmentBuilder } = require('discord.js');
const { Config, Ticket, getConfig } = require('../db');
const { embed, say, log } = require('../utils');
const TYPES = ['General Support', 'Technical Support', 'Partnership Support', 'Report a Member', 'Staff Application'];
const ACCESS = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true };
const buttons = (...list) => new Row().addComponents(list.map(([id, label, style]) => new ButtonBuilder().setCustomId(`t:${id}`).setLabel(label).setStyle(style)));
const openButtons = () => buttons(['claim', 'Claim', 1], ['close', 'Close', 4]);
const isStaff = (i, cfg) => i.member.permissions.has(P.ManageGuild) || i.member.roles.cache.has(cfg.staffRole);
const opening = new Set();

const data = new S().setName('ticket').setDescription('Ticket system').setDMPermission(false)
  .addSubcommand((s) => s.setName('panel').setDescription('Post the ticket panel'))
  .addSubcommand((s) => s.setName('add').setDescription('Add a user').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)))
  .addSubcommand((s) => s.setName('remove').setDescription('Remove a user').addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)))
  .addSubcommand((s) => s.setName('stats').setDescription('Ticket statistics'));

async function run(i) {
  const cfg = await getConfig(i.guildId);
  const sub = i.options.getSubcommand();
  if (!isStaff(i, cfg)) throw new Error('Staff only.');
  if (sub === 'panel') {
    const menu = new StringSelectMenuBuilder().setCustomId('t:open').setPlaceholder('🎫 Create a ticket').addOptions(TYPES.map((t) => ({ label: t, value: t })));
    await i.channel.send({ embeds: [embed('🎫 Support Center', 'Choose a category below to open a private ticket.')], components: [new Row().addComponents(menu)] });
    return say(i, 'Panel posted.');
  }
  if (sub === 'stats') {
    const count = (q) => Ticket.countDocuments({ guildId: i.guildId, ...q });
    return say(i, `Total: ${await count()}\nOpen: ${await count({ status: 'open' })}\nClosed: ${await count({ status: 'closed' })}`);
  }
  const t = await Ticket.findOne({ channelId: i.channelId });
  if (!t) throw new Error('Use this inside a ticket.');
  const u = i.options.getUser('user');
  if (sub === 'add') await i.channel.permissionOverwrites.edit(u, ACCESS);
  else {
    if (u.id === t.userId) throw new Error('You cannot remove the ticket owner.');
    await i.channel.permissionOverwrites.delete(u.id);
  }
  return say(i, `${u.tag}: ${sub} complete.`);
}

async function open(i) {
  await i.deferReply({ flags: 64 });
  const key = `${i.guildId}:${i.user.id}`;
  if (opening.has(key)) throw new Error('Your ticket is already being created.');
  opening.add(key);
  try {
    const cfg = await getConfig(i.guildId);
    if (!cfg.staffRole) throw new Error('An admin must run /setup first.');
    const old = await Ticket.findOne({ guildId: i.guildId, userId: i.user.id, status: 'open' });
    if (old && await i.guild.channels.fetch(old.channelId).catch(() => null)) throw new Error(`You already have a ticket: <#${old.channelId}>`);
    if (old) await old.deleteOne();
    const { counter } = await Config.findByIdAndUpdate(i.guildId, { $inc: { counter: 1 } }, { new: true });
    const allow = Object.keys(ACCESS).map((k) => P[k]);
    const channel = await i.guild.channels.create({
      name: `ticket-${String(counter).padStart(4, '0')}`,
      type: ChannelType.GuildText,
      parent: cfg.ticketCategory,
      permissionOverwrites: [
        { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
        ...[i.user.id, cfg.staffRole, i.client.user.id].map((id) => ({ id, allow })),
      ],
    });
    await Ticket.create({ guildId: i.guildId, channelId: channel.id, number: counter, userId: i.user.id, type: i.values[0] });
    await channel.send({ content: `${i.user} <@&${cfg.staffRole}>`, embeds: [embed(`🎫 ${i.values[0]} #${counter}`, 'Describe your issue and staff will help you.')], components: [openButtons()] });
    await i.editReply(`Ticket created: ${channel}`);
    await log(i.guild, 'Ticket opened', `${channel.name} by ${i.user} (${i.values[0]})`);
  } finally { opening.delete(key); }
}

async function transcript(channel) {
  const lines = [];
  let before;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    if (!batch.size) break;
    for (const m of batch.values()) lines.push(`[${m.createdAt.toISOString()}] ${m.author.tag}: ${m.content} ${[...m.attachments.values()].map((a) => a.url).join(' ')}`);
    before = batch.last().id;
  }
  return new AttachmentBuilder(Buffer.from(lines.reverse().join('\n') || 'Empty'), { name: `${channel.name}.txt` });
}

async function component(i) {
  const action = i.customId.slice(2);
  if (action === 'open') return open(i);
  const t = await Ticket.findOne({ channelId: i.channelId });
  if (!t) throw new Error('Ticket record not found.');
  const staff = isStaff(i, await getConfig(i.guildId));
  if (!staff && !(action === 'close' && i.user.id === t.userId)) throw new Error('Staff only.');
  await i.deferReply();
  if (action === 'claim') {
    if (t.claimedBy) return i.editReply(`Already claimed by <@${t.claimedBy}>.`);
    t.claimedBy = i.user.id;
    await t.save();
    return i.editReply(`Claimed by ${i.user}.`);
  }
  if (action === 'close' || action === 'reopen') {
    const closing = action === 'close';
    if ((t.status === 'closed') === closing) return i.editReply(`Ticket is already ${t.status}.`);
    await i.channel.permissionOverwrites.edit(t.userId, { ViewChannel: !closing });
    t.status = closing ? 'closed' : 'open';
    await t.save();
    if (closing) {
      const file = await transcript(i.channel);
      await log(i.guild, 'Ticket closed', `${i.channel.name} by ${i.user}`, [file]);
      const owner = await i.client.users.fetch(t.userId);
      await owner.send({ content: 'Your ticket transcript:', files: [file] }).catch(() => {});
    }
    return i.editReply({ content: `Ticket ${t.status}.`, components: [closing ? buttons(['reopen', 'Reopen', 3], ['delete', 'Delete', 4]) : openButtons()] });
  }
  if (action === 'delete' && t.status === 'closed') {
    await i.editReply('Deleting…');
    await log(i.guild, 'Ticket deleted', `${i.channel.name} by ${i.user}`);
    return i.channel.delete();
  }
  return i.editReply('Close the ticket first.');
}
module.exports = { data, run, component };
