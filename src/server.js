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
    limit: Number(process.env.RATE
