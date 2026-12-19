'use strict';
const crypto = require('crypto');

const UA = { 'User-Agent': '4L-Username-Checker/1.0', Accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TTL = (Number(process.env.CACHE_TTL_SECONDS) || 300) * 1000;
const cache = new Map();

// Serial queue with a minimum gap between upstream calls, per platform.
function gate(gapMs) {
  let tail = Promise.resolve();
  let next = 0;
  return (fn) => {
    const run = tail.then(async () => {
      const wait = next - Date.now();
      if (wait > 0) await sleep(wait);
      next = Date.now() + gapMs;
      return fn();
    });
    tail = run.catch(() => {});
    return run;
  };
}

const gates = { discord: gate(1200), roblox: gate(250), minecraft: gate(400) };
const blockedUntil = { discord: 0, roblox: 0, minecraft: 0 };

const unknown = (note) => ({ status: 'unknown', note });
const available = (note) => ({ status: 'available', ...(note && { note }) });
const taken = () => ({ status: 'taken' });

function rateLimited(platform, res) {
  const retry = Number(res.headers.get('retry-after')) || 30;
  blockedUntil[platform] = Date.now() + Math.min(retry, 120) * 1000;
  return unknown('Rate limited by platform, try again shortly');
}

async function get(url, opts = {}) {
  return fetch(url, { headers: UA, signal: AbortSignal.timeout(8000), ...opts });
}

const checkers = {
  // Official Roblox signup validation endpoint.
  async roblox(u) {
    const res = await get(
      `https://auth.roblox.com/v1/usernames/validate?username=${u}&birthday=2000-01-01&context=Signup`
    );
    if (res.status === 429) return rateLimited('roblox', res);
    if (!res.ok) return unknown(`Roblox returned HTTP ${res.status}`);
    const { code } = await res.json();
    if (code === 0) return available();
    if (code === 1) return taken();
    if (code === 2) return unknown('Blocked by Roblox content filter');
    return unknown(`Not allowed by Roblox (code ${code})`);
  },

  // Official Minecraft services profile lookup: 200 = owned, 404 = no owner.
  async minecraft(u) {
    const res = await get(`https://api.minecraftservices.com/minecraft/profile/lookup/name/${u}`);
    if (res.status === 429) return rateLimited('minecraft', res);
    if (res.status === 200) return taken();
    if (res.status === 404) return available('No current owner (recently changed names may be on hold)');
    return unknown(`Mojang returned HTTP ${res.status}`);
  },

  // Discord has no public API for this. Off by default.
  async discord(u) {
    if (process.env.DISCORD_CHECK_MODE !== 'unofficial') {
      return unknown('Discord offers no public availability API');
    }
    const res = await get('https://discord.com/api/v9/unique-username/username-attempt-unauthed', {
      method: 'POST',
      headers: { ...UA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u }),
    });
    if (res.status === 429) return rateLimited('discord', res);
    if (!res.ok) return unknown(`Discord returned HTTP ${res.status}`);
    const data = await res.json().catch(() => ({}));
    if (typeof data.taken !== 'boolean') return unknown('Unexpected Discord response');
    return data.taken ? taken() : available('Unofficial endpoint');
  },
};

async function runPlatform(platform, u) {
  if (Date.now() < blockedUntil[platform]) return unknown('Rate limited by platform, try again shortly');
  try {
    return await gates[platform](() => checkers[platform](u));
  } catch (err) {
    return unknown(err.name === 'TimeoutError' ? 'Request timed out' : 'Could not reach platform');
  }
}

function validate(u, charset = 'both') {
  if (typeof u !== 'string' || !/^[a-z0-9]{4}$/i.test(u)) return 'Usernames must be exactly 4 letters or numbers.';
  if (charset === 'letters' && /\d/.test(u)) return 'Letters only is selected.';
  if (charset === 'numbers' && /\D/.test(u)) return 'Numbers only is selected.';
  return null;
}

async function checkUsername(raw) {
  const username = raw.toLowerCase();
  const hit = cache.get(username);
  if (hit && hit.exp > Date.now()) return hit.data;

  const names = Object.keys(checkers);
  const list = await Promise.all(names.map((p) => runPlatform(p, username)));
  const results = Object.fromEntries(names.map((p, i) => [p, list[i]]));
  const data = { username, checkedAt: new Date().toISOString(), results };

  const hasUnknown = list.some((r) => r.status === 'unknown');
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  cache.set(username, { data, exp: Date.now() + (hasUnknown ? Math.min(TTL, 30000) : TTL) });
  return data;
}

function generate(count = 10, charset = 'both') {
  const pool = { letters: 'abcdefghijklmnopqrstuvwxyz', num
