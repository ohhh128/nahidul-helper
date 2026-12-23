const { SlashCommandBuilder: S, PermissionFlagsBits: P } = require('discord.js');
const { Config, Warning, Case } = require('../db');
const { embed, say, log } = require('../utils');

const why = (i) => i.options.getString('reason') || 'No reason given';
const opt = {
  user: (s) => s.addUserOption((o) => o.setName('user').setDescription('Target').setRequired(true)),
  reason: (s) => s.addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400)),
  role: (s) => s.addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)),
  text: (name) => (s) => s.addStringOption((o) => o.setName(name).setDescription(name).setMaxLength(1000).setRequired(true)),
  int: (name, min, max) => (s) => s.addIntegerOption((o) => o.setName(name).setDescription(name).setMinValue(min).setMaxValue(max).setRequired(true)),
};
const cmd = (name, perm, options, run) => {
  const data = new S().setName(name).setDescription(`${name} command`).setDefaultMemberPermissions(perm).setDMPermission(false);
  options.forEach((add) => add(data));
  return { data, async run(i) { await i.deferReply({ flags: 64 }); await run(i); } };
};

async function protect(i, userId) {
  if ([i.user.id, i.guild.ownerId, i.client.user.id].includes(userId)) throw new Error('That user is protected.');
  const member = await i.guild.members.fetch({ user: userId, force: true }).catch((e) => { if (e.code === 10007 || e.code === 10013) return null; throw e; });
  if (member && i.user.id !== i.guild.ownerId && i.member.roles.highest.comparePositionTo(member.roles.highest) <= 0) throw new Error('Their role is equal to or above yours.');
  return member;
}

async function record(i, type, targetId, reason = why(i), expiresAt) {
  const { caseCounter: number } = await Config.findByIdAndUpdate(i.guildId, { $inc: { caseCounter: 1 } }, { new: true, upsert: true });
  await Case.create({ guildId: i.guildId, number, type, modId: i.user.id, targetId, reason, expiresAt, done: false });
  await log(i.guild, `🛡️ Case #${number}: ${type}`, `Moderator: <@${i.user.id}>\nTarget: <@${targetId}>\nReason: ${reason}`);
  return number;
}
const notify = (i, user, type) => user.send({ embeds: [embed(i.guild.name, `Action: ${type}\nReason: ${why(i)}`)] }).catch(() => {});
const liftTimers = (guildId, targetId) => Case.updateMany({ guildId, targetId, type: 'tempban' }, { done: true });

async function punish(i, type, need, act, expiresAt) {
  const user = i.options.getUser('user');
  const member = await protect(i, user.id);
  if (need && !member?.[need]) throw new Error('Member not found, or my role is too low.');
  if (!need && member && !member.bannable && type.endsWith('ban')) throw new Error('My role is too low.');
  if (member) await notify(i, user, type);
  await act(user, member);
  if (type.endsWith('ban')) await liftTimers(i.guildId, user.id);
  const number = await record(i, type, user.id, why(i), expiresAt);
  if (type === 'warn') await Warning.create({ guildId: i.guildId, userId: user.id, modId: i.user.id, reason: why(i), caseNumber: number });
  await say(i, `${type}: ${user.tag} (case #${number})`);
}

const until = (i) => new Date(Date.now() + i.options.getInteger('minutes') * 60000);
const minutes = opt.int('minutes', 1, 40320);
const timeout = (name) => cmd(name, P.ModerateMembers, [opt.user, minutes, opt.reason], (i) => punish(i, name, 'moderatable', (u, m) => m.timeout(i.options.getInteger('minutes') * 60000, why(i)), until(i)));

const overwrite = (name, perms) => cmd(name, P.ManageChannels, [opt.reason], async (i) => {
  await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, perms);
  await log(i.guild, `/${name}`, `${i.channel} by ${i.user}: ${why(i)}`);
  await say(i, `${name} complete`);
});

const roleCmd = (name, method) => cmd(name, P.ManageRoles, [opt.user, opt.role, opt.reason], async (i) => {
  const user = i.options.getUser('user');
  const role = i.options.getRole('role');
  const member = user.id === i.user.id ? i.member : await protect(i, user.id);
  if (!member || !role.editable || role.id === i.guildId || (i.user.id !== i.guild.ownerId && i.member.roles.highest.comparePositionTo(role) <= 0)) throw new Error('You or I cannot manage that role for this member.');
  await member.roles[method](role, why(i));
  await say(i, `Done (case #${await record(i, name, user.id, `${role.name}: ${why(i)}`)})`);
});

const purge = (name, extra) => cmd(name, P.ManageMessages, [opt.int('amount', 1, 100), ...extra], async (i) => {
  const amount = i.options.getInteger('amount');
  const user = i.options.getUser('user');
  let target = amount;
  if (user) target = [...(await i.channel.messages.fetch({ limit: 100 })).filter((m) => m.author.id === user.id).values()].slice(0, amount);
  const deleted = await i.channel.bulkDelete(target, true);
  await log(i.guild, `/${name}`, `${deleted.size} messages in ${i.channel} by ${i.user}`);
  await say(i, `Deleted ${deleted.size} messages`);
});

const findCase = async (i) => {
  const c = await Case.findOne({ guildId: i.guildId, number: i.options.getInteger('number') });
  if (!c) throw new Error('Case not found.');
  return c;
};
const show = (i, title, lines) => i.editReply({ embeds: [embed(title, lines.join('\n').slice(0, 4000) || 'Nothing found.')] });
const line = (c) => `**#${c.number}** ${c.type} • <@${c.targetId}> by <@${c.modId}> • <t:${Math.floor(c.createdAt / 1000)}:d>\n${c.reason.slice(0, 100)}`;
const num = opt.int('number', 1, 1e9);

module.exports = [
  cmd('ban', P.BanMembers, [opt.user, opt.reason], (i) => punish(i, 'ban', null, (u) => i.guild.members.ban(u.id, { reason: why(i) }))),
  cmd('softban', P.BanMembers, [opt.user, opt.reason], (i) => punish(i, 'softban', 'bannable', async (u) => { await i.guild.members.ban(u.id, { reason: why(i), deleteMessageSeconds: 86400 }); await i.guild.bans.remove(u.id); })),
  cmd('tempban', P.BanMembers, [opt.user, minutes, opt.reason], (i) => punish(i, 'tempban', null, (u) => i.guild.members.ban(u.id, { reason: why(i) }), until(i))),
  cmd('massban', P.Administrator, [opt.text('userids'), opt.reason], async (i) => {
    const ids = [...new Set(i.options.getString('userids').match(/\d{17,20}/g))].slice(0, 20);
    let count = 0;
    for (const id of ids) {
      try {
        const m = await protect(i, id);
        if (m && !m.bannable) continue;
        await i.guild.members.ban(id, { reason: why(i) });
        await liftTimers(i.guildId, id);
        await record(i, 'massban', id);
        count++;
      } catch (e) { console.error(e); }
    }
    await say(i, `Banned ${count} of ${ids.length} (maximum 20 per use)`);
  }),
  cmd('unban', P.BanMembers, [opt.text('userid'), opt.reason], async (i) => {
    const id = i.options.getString('userid');
    await i.guild.bans.remove(id, why(i));
    await liftTimers(i.guildId, id);
    await say(i, `Unbanned (case #${await record(i, 'unban', id)})`);
  }),
  cmd('kick', P.KickMembers, [opt.user, opt.reason], (i) => punish(i, 'kick', 'kickable', (u, m) => m.kick(why(i)))),
  timeout('timeout'), timeout('tempmute'),
  cmd('untimeout', P.ModerateMembers, [opt.user, opt.reason], (i) => punish(i, 'untimeout', 'moderatable', (u, m) => m.timeout(null, why(i)))),
  cmd('warn', P.ModerateMembers, [opt.user, opt.reason], (i) => punish(i, 'warn', null, () => {})),
  cmd('warnings', P.ModerateMembers, [opt.user], async (i) => {
    const list = await Warning.find({ guildId: i.guildId, userId: i.options.getUser('user').id }).sort({ createdAt: -1 }).limit(15);
    await show(i, 'Warnings', list.map((w) => `${w.caseNumber ? `#${w.caseNumber}` : '•'} ${w.reason} (<@${w.modId}>)`));
  }),
  cmd('unwarn', P.ModerateMembers, [num, opt.reason], async (i) => {
    const w = await Warning.findOne({ guildId: i.guildId, caseNumber: i.options.getInteger('number') });
    if (!w) throw new Error('No warning with that case number.');
    await protect(i, w.userId);
    await w.deleteOne();
    await say(i, `Removed (case #${await record(i, 'unwarn', w.userId)})`);
  }),
  cmd('clear-warnings', P.ModerateMembers, [opt.user, opt.reason], async (i) => {
    const { id } = i.options.getUser('user');
    await protect(i, id);
    const { deletedCount } = await Warning.deleteMany({ guildId: i.guildId, userId: id });
    await say(i, `Cleared ${deletedCount} (case #${await record(i, 'clear-warnings', id)})`);
  }),
  cmd('nickname', P.ManageNicknames, [opt.user, opt.text('name'), opt.reason], (i) => punish(i, 'nickname', 'manageable', (u, m) => m.setNickname(i.options.getString('name').slice(0, 32), why(i)))),
  roleCmd('role-add', 'add'), roleCmd('role-remove', 'remove'),
  overwrite('lock', { SendMessages: false }), overwrite('unlock', { SendMessages: null }),
  overwrite('hide', { ViewChannel: false }), overwrite('unhide', { ViewChannel: null }),
  cmd('slowmode', P.ManageChannels, [opt.int('seconds', 0, 21600)], async (i) => {
    await i.channel.setRateLimitPerUser(i.options.getInteger('seconds'));
    await log(i.guild, '/slowmode', `${i.channel} by ${i.user}`);
    await say(i, 'Slowmode updated');
  }),
  purge('clear', []),
  purge('purge', [(s) => s.addUserOption((o) => o.setName('user').setDescription('Only this user (last 100 messages)'))]),
  cmd('modlogs', P.ModerateMembers, [opt.user], async (i) => show(i, 'Mod logs', (await Case.find({ guildId: i.guildId, targetId: i.options.getUser('user').id }).sort({ number: -1 }).limit(10)).map(line))),
  cmd('modstats', P.ModerateMembers, [opt.user], async (i) => {
    const rows = await Case.aggregate([{ $match: { guildId: i.guildId, modId: i.options.getUser('user').id } }, { $group: { _id: '$type', n: { $sum: 1 } } }]);
    await show(i, 'Moderator stats', rows.map((r) => `${r._id}: ${r.n}`));
  }),
  cmd('case', P.ModerateMembers, [num], async (i) => show(i, 'Case', [line(await findCase(i))])),
  cmd('reason', P.ModerateMembers, [num, opt.text('reason')], async (i) => {
    const c = await findCase(i);
    if (c.modId !== i.user.id && !i.member.permissions.has(P.Administrator)) throw new Error('Only the case moderator or an admin can edit it.');
    c.reason = i.options.getString('reason');
    await c.save();
    await Warning.updateOne({ guildId: i.guildId, caseNumber: c.number }, { reason: c.reason });
    await log(i.guild, `Case #${c.number} edited`, `By ${i.user}: ${c.reason}`);
    await say(i, 'Reason updated');
  }),
];

// Lifts expired temporary bans, including ones that expired while the bot was offline
module.exports.sweep = async (client) => {
  for (const c of await Case.find({ type: 'tempban', done: false, expiresAt: { $lte: new Date() } })) {
    try {
      const guild = client.guilds.cache.get(c.guildId);
      if (!guild) continue;
      await guild.bans.remove(c.targetId, 'Temporary ban expired').catch((e) => { if (e.code !== 10026) throw e; });
      c.done = true;
      await c.save();
    } catch (e) { console.error(e); }
  }
};
