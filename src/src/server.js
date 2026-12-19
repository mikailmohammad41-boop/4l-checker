'use strict';
require('dotenv').config();
const path = require('path');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { checkUsername, validate, generate, config } = require('./checker');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const BOT_KEY = process.env.BOT_API_KEY;
const MAX_MASS = Number(process.env.MAX_MASS) || 25;

app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);
app.use(express.json({ limit: '10kb' }));

app.use(
  '/api',
  rateLimit({
    windowMs: 60_000,
    limit: Number(process.env.RATE_LIMIT_PER_MIN) || 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => Boolean(BOT_KEY) && req.get('x-api-key') === BOT_KEY,
    message: { error: 'Too many requests. Wait a minute and try again.' },
  })
);

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

app.get('/api/health', (req, res) => res.json({ ok: true, platforms: config(), maxMass: MAX_MASS }));

app.get('/api/check/:username', wrap(async (req, res) => {
  const err = validate(req.params.username);
  if (err) return res.status(400).json({ error: err });
  res.json(await checkUsername(req.params.username));
}));

app.post('/api/mass', wrap(async (req, res) => {
  const raw = req.body && req.body.usernames;
  if (!Array.isArray(raw)) return res.status(400).json({ error: 'Send {"usernames": [...]}.' });
  const list = [...new Set(raw.map((x) => String(x).toLowerCase()))];
  if (!list.length || list.length > MAX_MASS) {
    return res.status(400).json({ error: `Provide between 1 and ${MAX_MASS} usernames.` });
  }
  const bad = list.find((u) => validate(u));
  if (bad) return res.status(400).json({ error: `"${bad.slice(0, 20)}" is not a valid 4-character username.` });
  res.json({ results: await Promise.all(list.map(checkUsername)) });
}));

app.get('/api/generate', (req, res) => {
  const count = Math.min(Math.max(parseInt(req.query.count, 10) || 10, 1), 50);
  const charset = ['letters', 'numbers', 'both'].includes(req.query.charset) ? req.query.charset : 'both';
  res.json({ usernames: generate(count, charset) });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => res.status(400).json({ error: 'Bad request.' }));

app.listen(PORT, () => {
  console.log(`4L checker running on http://localhost:${PORT}`);
  if (process.env.RUN_BOT === 'true') require('../bot/bot');
});
