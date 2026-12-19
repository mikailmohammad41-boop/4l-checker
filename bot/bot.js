'use strict';
require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder, SlashCommandBuilder } = require('discord.js');

const API = (process.env.API_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ICON = { available: '✅', taken: '❌', unknown: '❔' };
const LABEL = { available: 'Available', taken: 'Taken', unknown: 'Unknown' };
const NAMES = { discord: 'Discord', roblox: 'Roblox', minecraft: 'Minecraft' };
const COLOR = { ok: 0x3ddc97, bad: 0xff6b6b, neutral: 0x8b8b94, brand: 0x8fb4ff };

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.BOT_API_KEY && { 'x-api-key': process.env.BOT_API_KEY }),
    },
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Backend error (${res.status})`);
  return data;
}

const commands = [
  new SlashCommandBuilder().setName('check').setDescription('Check a 4-character username')
    .addStringOption((o) => o.setName('username').setDescription('Exactly 4 letters/numbers').setRequired(true).setMinLength(4).setMaxLength(4)),
  new SlashCommandBuilder().setName('generate').setDescription('Generate random 4L usernames')
    .addIntegerOption((o) => o.setName('count').setDescription('How many (1-30)').setMinValue(1).setMaxValue(30))
    .addStringOption((o) => o.setName('type').setDescription('Characters to use').addChoices(
      { name: 'Letters and numbers', value: 'both' }, { name: 'Letters only', value: 'letters' }, { name: 'Numbers only', value: 'numbers' })),
  new SlashCommandBuilder().setName('masscheck').setDescription('Check several usernames at once')
    .addStringOption((o) => o.setName('usernames').setDescription('Separated by spaces or commas (max 20)').setRequired(true)),
  new SlashCommandBuilder().setName('help').setDescription('Show all commands'),
].map((c) => c.toJSON());

function summaryColor(results) {
  const s = Object.values(results).map((r) => r.status);
  if (s.includes('available')) return COLOR.ok;
  if (s.every((x) => x === 'taken')) return COLOR.bad;
  return COLOR.neutral;
}

const handlers = {
  async check(i) {
    const u = i.options.getString('username').toLowerCase();
    const d = await api(`/api/check/${encodeURIComponent(u)}`);
    const embed = new EmbedBuilder().setTitle(`\`${d.username}\``).setColor(summaryColor(d.results))
      .addFields(Object.entries(d.results).map(([p, r]) => ({
        name: NAMES[p], value: `${ICON[r.status]} **${LABEL[r.status]}**${r.note ? `\n-# ${r.note}` : ''}`, inline: true,
      })))
      .setFooter({ text: 'Unknown means the platform could not be checked reliably' }).setTimestamp(new Date(d.checkedAt));
    return i.editReply({ embeds: [embed] });
  },

  async generate(i) {
    const count = i.options.getInteger('count') || 10;
    const type = i.options.getString('type') || 'both';
    const { usernames } = await api(`/api/generate?count=${count}&charset=${type}`);
    const embed = new EmbedBuilder().setTitle('Random 4L usernames').setColor(COLOR.brand)
      .setDescription('```\n' + usernames.join('  ') + '\n```')
      .setFooter({ text: 'Run /masscheck with these to see availability' });
    return i.editReply({ embeds: [embed] });
  },

  async masscheck(i) {
    const list = [...new Set(i.options.getString('usernames').toLowerCase().split(/[\s,;]+/).filter(Boolean))];
    if (!list.length || list.length > 20) throw new Error('Provide between 1 and 20 usernames.');
    const { results } = await api('/api/mass', { method: 'POST', body: JSON.stringify({ usernames: list }) });
    const short = { discord: 'Discord', roblox: 'Roblox', minecraft: 'Minecraft' };
    const lines = results.map((r) =>
      `\`${r.username}\`  ` + Object.keys(short).map((p) => `${ICON[r.results[p].status]} ${short[p]}`).join('  '));
    const free = results.filter((r) => Object.values(r.results).some((x) => x.status === 'available')).map((r) => r.username);
    const embed = new EmbedBuilder().setTitle(`Mass check (${results.length})`).setColor(free.length ? COLOR.ok : COLOR.neutral)
      .setDescription(lines.join('\n'))
      .setFooter({ text: free.length ? `Available somewhere: ${free.join(', ')}` : 'Nothing available on a checkable platform' });
    return i.editReply({ embeds: [embed] });
  },

  async help(i) {
    const embed = new EmbedBuilder().setTitle('4L Username Checker').setColor(COLOR.brand)
      .setDescription([
        '`/check username` Check one username on Discord, Roblox and Minecraft',
        '`/generate [count] [type]` Random 4-character usernames',
        '`/masscheck usernames` Check up to 20 usernames at once',
        '`/help` Show this message',
        '',
        '✅ Available   ❌ Taken   ❔ Unknown (could not be verified reliably)',
      ].join('\n'));
    return i.editReply({ embeds: [embed] });
  },
};

const cooldown = new Map();
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('ready', async () => {
  const guild = process.env.DISCORD_GUILD_ID;
  if (guild) await client.application.commands.set(commands, guild);
  else await client.application.commands.set(commands);
  console.log(`Bot online as ${client.user.tag}`);
});

client.on('interactionCreate', async (i) => {
  if (!i.isChatInputCommand() || !handlers[i.commandName]) return;
  const last = cooldown.get(i.user.id) || 0;
  if (Date.now() - last < 3000) {
    return i.reply({ content: 'Slow down. Wait a few seconds between commands.', ephemeral: true });
  }
  cooldown.set(i.user.id, Date.now());
  try {
    await i.deferReply();
    await handlers[i.commandName](i);
  } catch (err) {
    const msg = { content: `⚠️ ${err.message || 'Something went wrong.'}` };
    if (i.deferred || i.replied) await i.editReply({ ...msg, embeds: [] }).catch(() => {});
    else await i.reply({ ...msg, ephemeral: true }).catch(() => {});
  }
});

if (!process.env.DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN is missing. Set it in .env to start the bot.');
  if (require.main === module) process.exit(1);
} else {
  client.login(process.env.DISCORD_TOKEN);
}
