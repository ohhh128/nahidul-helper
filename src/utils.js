const { EmbedBuilder, MessageFlags } = require('discord.js');
const { getConfig } = require('./db');
const embed = (title, description, color = 0x2b2d31) => new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setFooter({ text: 'NAHIDUL COMMUNITY BOT' }).setTimestamp();
const say = (i, text, ok = true) => {
  const data = { embeds: [embed(ok ? '✅ Success' : '❌ Error', text, ok ? 0x57f287 : 0xed4245)], flags: MessageFlags.Ephemeral };
  return i.deferred || i.replied ? i.followUp(data) : i.reply(data);
};
async function log(guild, title, text, files = []) {
  const { logChannel } = await getConfig(guild.id);
  const channel = logChannel && await guild.channels.fetch(logChannel).catch(() => null);
  await channel?.send({ embeds: [embed(title, text)], files, allowedMentions: { parse: [] } }).catch(console.error);
}
module.exports = { embed, say, log };
