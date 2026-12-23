const { Events, AuditLogEvent: A, PermissionFlagsBits: P } = require('discord.js');
const { Config } = require('./db');
const { embed, log } = require('./utils');
const recent = new Map();
// Counts events per key inside a time window
function count(key, ms) {
  const now = Date.now();
  const list = [...(recent.get(key) || []).filter((t) => now - t < ms), now];
  recent.set(key, list);
  return list.length;
}
const WATCHED = [A.ChannelDelete, A.RoleDelete, A.MemberBanAdd, A.MemberKick, A.WebhookCreate];
const safe = (fn) => (...args) => fn(...args).catch(console.error);

async function greet(member, key) {
  const cfg = await Config.findById(member.guild.id);
  const channel = cfg?.[`${key}Channel`] && await member.guild.channels.fetch(cfg[`${key}Channel`]).catch(() => null);
  if (!channel) return;
  const text = cfg[`${key}Message`].replaceAll('{user}', `${member}`).replaceAll('{server}', member.guild.name).replaceAll('{count}', member.guild.memberCount);
  await channel.send({ content: `${member}`, embeds: [embed(key === 'welcome' ? '👋 Welcome' : 'Goodbye', text).setThumbnail(member.user.displayAvatarURL())], allowedMentions: { users: [member.id] } });
}

module.exports = (client) => {
  client.on(Events.GuildMemberAdd, safe(async (m) => {
    const cfg = await Config.findById(m.guild.id);
    if (cfg?.autoRole && !m.user.bot) await m.roles.add(cfg.autoRole).catch(console.error);
    await greet(m, 'welcome');
  }));
  client.on(Events.GuildMemberRemove, safe((m) => greet(m, 'goodbye')));

  client.on(Events.MessageCreate, safe(async (msg) => {
    if (!msg.guild || msg.author.bot || !msg.member || msg.member.permissions.has(P.ManageMessages)) return;
    const cfg = await Config.findById(msg.guild.id);
    if (!cfg) return;
    const spam = cfg.antispam && count(`m:${msg.guild.id}:${msg.author.id}`, 5000) > 5;
    const reason = spam ? 'Spam'
      : cfg.antiinvite && /(discord\.gg|discord(app)?\.com\/invite)\//i.test(msg.content) ? 'Invite link'
      : cfg.antilink && /(https?:\/\/|www\.)\S+/i.test(msg.content) ? 'Link'
      : cfg.antimention && msg.mentions.users.size + msg.mentions.roles.size >= 5 ? 'Mass mention' : null;
    if (!reason) return;
    await msg.delete().catch(() => {});
    if (spam && msg.member.moderatable) await msg.member.timeout(5 * 60000, 'Anti-spam');
    if (count(`w:${msg.author.id}:${msg.channelId}`, 10000) === 1) await log(msg.guild, `AutoMod: ${reason}`, `${msg.author} in ${msg.channel}`);
  }));

  client.on(Events.GuildAuditLogEntryCreate, safe(async (entry, guild) => {
    const id = entry.executorId;
    if (!WATCHED.includes(entry.action) || !id || id === guild.ownerId || id === client.user.id) return;
    const cfg = await Config.findById(guild.id);
    if (!cfg?.antinuke || count(`n:${guild.id}:${id}`, 10000) <= cfg.nukeLimit) return;
    const member = await guild.members.fetch(id);
    let result = 'Could not act: move my role higher.';
    if (member.user.bot && member.bannable) { await member.ban({ reason: 'Anti-nuke' }); result = 'Bot banned.'; }
    else {
      const roles = member.roles.cache.filter((r) => r.editable && r.id !== guild.id);
      if (roles.size) { await member.roles.remove(roles, 'Anti-nuke'); result = `Removed ${roles.size} roles.`; }
    }
    await log(guild, '🚨 Anti-nuke triggered', `<@${id}>: ${result}`);
  }));
};
