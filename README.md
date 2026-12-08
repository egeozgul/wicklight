<div align="center">

# 🕯️ WICKLIGHT
### *The Long Night*

**A co-op voxel survival game that runs entirely in your browser.**
The sun has gone out. Carry your Lumen down through the strata, drive back the Gloom,
relight the three ancient Shrines and bring the dawn home, together.

### [▶ Play now](https://egeozgul.github.io/wicklight/) · [🎬 Trailer & tour](https://egeozgul.github.io/wicklight/about/) · [📊 Play stats](https://egeozgul.github.io/wicklight/playstats/)

<a href="https://egeozgul.github.io/wicklight/about/#trailer"><img src="media/trailer.jpg" alt="Wicklight trailer: watch it on the game's page" width="860"></a>

<sub>▶ Click for the 30-second trailer</sub>

</div>

---

## ✨ Features

- **Light is life.** Torches, lanterns and beacons push back the dark. Let your Lumen run out and the Gloom closes in.
- **Three strata deep.** Caves, ruins and lost caches, with harder creatures the deeper you go.
- **Take to the sky.** Four aircraft for every player:

  | | Aircraft | Seats | Character |
  |---|---|---|---|
  | 🛩️ | **Flyer** | 2 | The original: slow and forgiving |
  | 🐦 | **Swallow** | 2 | Fast, nimble taildragger |
  | 🦢 | **Heron** | 4 | Flying boat that takes off from water or land |
  | 🎈 | **Lantern Balloon** | 5 | No engine: pick a height, ride the wind |

- **Up to 5 friends**, with no install, no account and no server to rent.

## 🎮 Ways to play

| Mode | What happens |
|---|---|
| **Play solo** | The whole game, server included, runs in your tab. The world is saved in your browser, and it even works offline after your first visit. |
| **Host for friends** | Your browser becomes the server and shows a room code like `K7M2QP`. Click the code in game to copy an invite link. |
| **Join with code** | Type a friend's code and your browser connects straight to theirs. |

Shared worlds are saved online, so **anyone who has played a world can host it next time**, even after the original host leaves.

<img src="media/title.jpg" alt="Title screen with Play solo, Host for friends and Join with code" width="860">

## ⌨️ Controls

| | |
|---|---|
| **WASD** / mouse | Move / look |
| **Left / right click** | Dig, attack / place, use |
| **E** · **Q** · **T** | Inventory and crafting · flare · chat |
| **Right-click with an aircraft** | Launch it (right-click someone's aircraft to ride along) |
| **R / F**, **X** | Throttle or burner up/down, step out |

A controller and touch screens work too.

## 📊 Play stats & privacy

The game keeps simple play stats (no account or sign-up involved): the name you type, a country guessed from your time zone
(never your location or IP address), device type, operating system, browser and play time.
**Public totals, with no names,** are at [/playstats](https://egeozgul.github.io/wicklight/playstats/).
Only the developer sees the names. To turn stats off, open **Settings → Share play stats**.

## 🛠️ How it's made

Written from scratch in **C++** and compiled to **WebAssembly** with a custom **WebGL2** renderer.
The game server is the same C++ code, built a second time to run in a Web Worker. Players connect browser to browser over **WebRTC**.
A small **Firebase** database handles matchmaking, shared worlds and play stats. Gameplay itself never passes through it.

---

<div align="center"><sub>Every torch you place in the dark counts. 🕯️</sub></div>
