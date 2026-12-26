# Blip

A map that makes real life feel like a game. Real tasks appear as missions where they happen, and an AI director says what is next.

Built for one person, on an iPhone first and a desktop second. See [BUILD.md](BUILD.md) for the plan, [docs/STATUS.md](docs/STATUS.md) for progress and [AGENTS.md](AGENTS.md) for how to work on it.

To see the idea, open [docs/design/prototype/prototype.html](docs/design/prototype/prototype.html) in a browser. It works offline.

## Try it on this computer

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

To put it on a server, see [deploy/README.md](deploy/README.md).

## Work on it

```
make check
```

needs Docker, [uv](https://docs.astral.sh/uv/) and Node 24 or later.

The architecture follows [Care](https://github.com/ohcnetwork/care) and [care_fe](https://github.com/ohcnetwork/care_fe), both MIT licensed. Map data © OpenStreetMap contributors.
