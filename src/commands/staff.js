const { SlashCommandBuilder: S, PermissionFlagsBits: P } = require('discord.js');
const { Duty, getConfig } = require('../db');
const { embed, say, log } = require('../utils');
const hours = (list) => (list.reduce((t, d) => t + ((d.end || Date.now()) - d.start), 0) / 3600000).toFixed(2);
const cmd = (name, description, run, withUser) => {
  const data = new S().setName(name).setDescription(description).setDMPermission(false);
  if (withUser) data.addUserOption((o) => o.setName('user').setDescription('Staff member'));
  return { data, async run(i) {
    await i.deferReply({ flags: 64 });
    const { staffRole } = await getConfig(i.guildId);
    if (!i.member.permissions.has(P.ManageGuild) && !i.member.roles.cache.has(staffRole)) throw new Error('Staff only.');
    await run(i);
  } };
};
const show = (i, title, text) => i.editReply({ embeds: [embed(title, text)] });
module.exports = [
  cmd('staff-duty', 'Start or end your duty', async (i) => {
    const key = { guildId: i.guildId, userId: i.user.id };
    const done = await Duty.findOneAndUpdate({ ...key, end: null }, { end: new Date() }, { new: true });
    if (!done) await Duty.create(key);
    const text = done ? `Duty ended: ${hours([done])} hours` : 'Duty started';
    await log(i.guild, 'Staff duty', `${i.user}: ${text}`);
    await say(i, text);
  }),
  cmd('staff-duty-status', 'Who is on duty', async (i) => {
    const list = await Duty.find({ guildId: i.guildId, end: null }).limit(40);
    await show(i, '🟢 On duty', list.map((d) => `<@${d.userId}> since <t:${Math.floor(d.start / 1000)}:R>`).join('\n') || 'Nobody.');
  }),
  cmd('staff-attendance', 'Duty hours and history', async (i) => {
    const user = i.options.getUser('user') || i.user;
    const all = await Duty.find({ guildId: i.guildId, userId: user.id }).sort({ start: -1 });
    await show(i, `Attendance: ${user.tag}`, `Total: ${hours(all)} hours\n` + all.slice(0, 10).map((d) => `<t:${Math.floor(d.start / 1000)}:f> • ${hours([d])}h`).join('\n'));
  }, true),
];
