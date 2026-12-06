<div align="center">

<img src="public/icons/logo.svg" alt="Abalone Online" width="88" height="88" />

<h1>Abalone Online</h1>

<p>Real-time hexagonal strategy game for desktop and mobile — challenge friends, join live matchmaking, or play against minimax AI.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" height="22" alt="Node.js 18+" />
  <img src="https://img.shields.io/badge/Socket.IO-4.x-010101?style=flat-square&logo=socketdotio&logoColor=white" height="22" alt="Socket.IO 4.x" />
  <img src="https://img.shields.io/badge/PWA-Installable-5A0FC8?style=flat-square&logo=pwa&logoColor=white" height="22" alt="Installable PWA" />
  <img src="https://img.shields.io/badge/Tests-7%2F7%20Passing-2ea44f?style=flat-square" height="22" alt="Tests passing" />
  <img src="https://img.shields.io/badge/License-MIT-3b82f6?style=flat-square" height="22" alt="MIT License" />
</p>

<p>
  <a href="#features">Features</a> &middot;
  <a href="#gallery">Gallery</a> &middot;
  <a href="#quick-start">Quick Start</a> &middot;
  <a href="#deploy">Deploy</a> &middot;
  <a href="#testing">Testing</a>
</p>

<br />

<img src="docs/screenshots/desktop-game.png" alt="Abalone Online desktop gameplay" width="90%" />

</div>

---

> [!WARNING]
> **Testing Phase Notice:** This project is currently in its testing phase. All chat activity (direct messages, group chats, room chats, and shared images) is logged on the server for debugging purposes. Please do not share private or sensitive information in chat.

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Authentic Sumito Rules</h3>
      <p>Full 61-cell hexagonal board with Classic, Belgian Daisy, and German Daisy setups, 2v1/3v1/3v2 inline pushes, broadside moves, and replay scrubbing.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Multiplayer &amp; Matchmaking</h3>
      <p>Live player lobby, quick matchmaking with Elo ratings and timed clocks, shareable room URLs, rematch negotiation, and a 15-second reconnect grace window.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>AI &amp; Pass-and-Play</h3>
      <p>Untimed offline matches against Easy, Medium, and Hard minimax/alpha-beta bots alongside local two-player Pass &amp; Play on one screen.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Social, Groups &amp; Chat</h3>
      <p>Unique 4-character player tags (<code>#TAG</code>), bidirectional friend sync, up to 3-member friend group chats, offline message queues, image sharing, and browser alerts.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Bilingual Interface</h3>
      <p>Automatic browser locale detection defaulting to English, with instant switching between English and Turkish across the board, bots, and chat.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Mobile PWA &amp; P2P</h3>
      <p>Installable web app with edge-to-edge SVG hex board controls, tap-or-swipe selection, offline caching, and WebRTC P2P rooms when no server is set.</p>
    </td>
  </tr>
</table>

---

## Gallery

<table align="center" width="100%">
  <tr>
    <td align="center" width="60%" valign="top">
      <img src="docs/screenshots/desktop-setup.png" alt="Matchmaking and setup view" height="320" />
      <br />
      <sub><b>Matchmaking &amp; Setup</b> &mdash; Live lobby, clocks, and board layouts</sub>
    </td>
    <td align="center" width="40%" valign="top">
      <img src="docs/screenshots/mobile-game.png" alt="Mobile responsive board view" height="320" />
      <br />
      <sub><b>Mobile PWA Board</b> &mdash; Full-width touch and swipe controls</sub>
    </td>
  </tr>
</table>

---

## Quick Start

Requires **Node.js 18+** and **npm**.

```bash
git clone https://github.com/mustafahasturk/abalone-online.git
cd abalone-online
npm install
npm start
```

Open `http://localhost:3000` in your browser, or open the LAN IP printed in your terminal on mobile devices.

---

## Deploy

### Render (Full Stack)

[`render.yaml`](render.yaml) is configured for Render's 512 MB free tier with a 384 MB V8 heap cap and `/health` monitoring:

<p>
  <a href="https://render.com/deploy?repo=https://github.com/mustafahasturk/abalone-online">
    <img src="https://render.com/images/deploy-to-render-button.svg" height="34" alt="Deploy to Render" />
  </a>
</p>

1. Fork or push this repository to your GitHub account.
2. Connect the repository in Render as a **Blueprint** or **Web Service**.
3. Render runs `npm install` and starts the server with `npm start`.

### GitHub Pages (Static Client)

[`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) publishes `public/` to GitHub Pages on pushes to `main` or `master`. Clients can play locally against bots, host WebRTC P2P games, or connect to a hosted Render URL in Settings.

---

## Testing

```bash
npm test
```

## Contributing &amp; License

Contributions are welcome at [mustafahasturk/abalone-online](https://github.com/mustafahasturk/abalone-online). Please ensure `npm test` passes and `public/Scripts/Infrastructure/I18nService.js` stays synchronized across `en` and `tr` before submitting a pull request.

Released under the [MIT License](LICENSE).
