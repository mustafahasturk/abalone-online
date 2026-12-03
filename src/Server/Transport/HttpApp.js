'use strict';

const express = require('express');
const path = require('path');

function CreateHttpApp(PublicDir, RoomRepo, UserRepo, Io) {
  const App = express();
  App.disable('x-powered-by');

  App.use((Req, Res, Next) => {
    Res.setHeader('X-Content-Type-Options', 'nosniff');
    Res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    Res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    Next();
  });

  App.use(express.static(PublicDir, {
    setHeaders: (Res, FilePath) => {
      const Normalized = FilePath.replace(/\\/g, '/');
      if (Normalized.endsWith('.html') || Normalized.endsWith('/sw.js')) {
        Res.setHeader('Cache-Control', 'no-cache');
      } else if (Normalized.includes('/icons/')) {
        Res.setHeader('Cache-Control', 'public, max-age=86400');
      } else {
        Res.setHeader('Cache-Control', 'public, max-age=300');
      }
    }
  }));

  App.get('/health', (Req, Res) => {
    Res.setHeader('Access-Control-Allow-Origin', '*');
    Res.setHeader('Cache-Control', 'no-store');
    Res.json({
      Ok: true,
      Uptime: Math.floor(process.uptime()),
      MemoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      Online: Io.engine.clientsCount,
      Rooms: RoomRepo.Count(),
      Users: UserRepo.Count()
    });
  });

  App.get(['/play', '/play/*', '/friends', '/messages', '/history', '/settings', '/game/*'], (Req, Res) => {
    Res.setHeader('Cache-Control', 'no-cache');
    Res.sendFile(path.join(PublicDir, 'index.html'));
  });

  return App;
}

module.exports = { CreateHttpApp };
