# Blip

A map that makes real life feel like a game. Real tasks appear as missions where they happen, and an AI director says what is next.

| | |
|---|---|
| ![Blip on a phone, at sunset](docs/evidence/phase-3/look/phone.jpg) | ![Blip on a computer, at night](docs/evidence/phase-3/look/desktop.jpg) |

- **Say it or type it.** "Drop the parcel after four, then buy stamps" becomes two missions on the map. Hold the microphone and talk, in English, Malayalam or a mix, and let go to send.
- **One next thing.** Missions open, wait for each other and close with real opening hours. Blip says which one comes first, and why.
- **Chapters.** A trip, a move, a month of exams: a title when it begins, its missions first, a packing list, and a summary when it is over.
- **A world to unlock.** The whole Earth is there under a mist. Unlock a city and its streets light up, also offline.
- **The way there.** A line along real streets, worked out on your phone.
- **What is nearby.** "Find food nearby", "the closest pharmacy", "biryani". The closest are on the map with their distance, found on your own device.
- **Side missions.** With an hour free, Blip shows a few nice places nearby. Nothing is added without a tap.
- **Alerts** at the right time, with quiet hours.
- **Agents.** Claude Code and others can plan your day with you, over [MCP](mcp/README.md).
- **Yours.** It runs on your own machine. Your position never leaves your device, and no AI ever sees a coordinate.

Built for one person, on an iPhone first and a desktop second. See [BUILD.md](BUILD.md) for the plan, [docs/STATUS.md](docs/STATUS.md) for progress and [AGENTS.md](AGENTS.md) for how to work on it.

## Run it

With Docker, on any machine:

```
git clone https://github.com/rithviknishad/blip.git
cd blip/deploy
cp .env.example .env        # fill in the two passwords
docker compose up -d
docker compose exec api python manage.py create_owner me
```

Open http://localhost:8080. [deploy/README.md](deploy/README.md) says how to reach it from a phone, and how to add the AI, the voice and backups. It also covers Kubernetes.

Agents such as Claude Code can see your day and plan it with you. [mcp/README.md](mcp/README.md) says how to connect one.

## Work on it on this computer

1. Put `ANTHROPIC_API_KEY` in a file `.env` in this folder. Git ignores it.
2. Make your account. It asks for a password:
   ```
   make -C backend owner name=me
   ```
3. If you like, fill it with the invented sample world, with its Monday as today:
   ```
   make -C backend sample name=me
   ```
4. Start the API with the real AI and the real place search. Without the two settings, both are made up:
   ```
   BLIP_TEXT_PROVIDER=claude BLIP_SEARCH_PROVIDER=osm make -C backend run
   ```
5. Start the app in a second terminal, and open the address it prints:
   ```
   npm --prefix frontend run dev
   ```

Before you hand in a change, run `make check`. It needs Docker, [uv](https://docs.astral.sh/uv/) and Node 24 or later.

## Licence

Blip is under the [MIT licence](LICENSE).

The architecture follows [Care](https://github.com/ohcnetwork/care) and [care_fe](https://github.com/ohcnetwork/care_fe), both MIT licensed. The files adapted from them say so, and the licence texts are in [LICENSES](LICENSES). Map data © OpenStreetMap contributors.
