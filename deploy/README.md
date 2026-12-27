# Running Blip

Blip is three images, a Postgres and a Redis. It runs with Docker on one machine, or on any
Kubernetes. It is made for one person: one installation, one account.

| Part | What it is |
|---|---|
| `web` | nginx with the built page. The front door. Port **8080** has everything: the page, the API, the map and the door for agents. Port **8081** has the page only |
| `api` | Django. Reached only through `web` |
| `mcp` | Lets agents such as Claude Code work with Blip, at `/mcp`. See [mcp/README.md](../mcp/README.md) |
| `maps` | The image of `api` again. Cuts the map, and needs the internet. See "The map" |
| `alerts` | The image of `api` again. Sends each alert to your phone at its minute, and needs the internet. See "Alerts" |
| `db`, `redis` | Postgres 17 keeps the data. Redis keeps nothing on disk |
| `backup` | Runs when asked, or every night. Encrypts a copy of the database and puts it where you say |

## Docker

Needs Docker with Compose, 5 GB of disk (the map takes up to 2 of them), and nothing
else.

```
git clone https://github.com/rithviknishad/blip.git
cd blip/deploy
cp .env.example .env
```

Fill in the two passwords in `.env`. The file explains every setting. Then:

```
docker compose up -d
docker compose exec api python manage.py create_owner me
```

The second command asks for the password of your account. Open http://localhost:8080 and sign
in. If the images can't be downloaded, Compose builds them, which takes a few minutes.

To change a setting, edit `.env` and run `docker compose up -d` again.

## AI and voice

Blip works without both, but then you tap and type, and it does not plan for you. Each needs an
account of your own, a key in `.env`, and a provider set to its name:

| What | Key | Settings |
|---|---|---|
| Understands you, plans, and says why | `ANTHROPIC_API_KEY` | `BLIP_TEXT_PROVIDER=claude` |
| Hears you, and speaks to you | `ELEVENLABS_API_KEY` | `BLIP_STT_PROVIDER=elevenlabs`, `BLIP_TTS_PROVIDER=elevenlabs` |

The key for ElevenLabs needs the permissions "Speech to Text" and "Text to Speech". Write the
languages you speak in `BLIP_SPEECH_LANGUAGES`, such as `en,ml`. What Blip writes and says is
English.

`BLIP_MONTHLY_LIMIT` is the most that all of it may cost in a month. The keys never reach the
page. While you speak, the page sends the sound straight to ElevenLabs, with a pass that is good
for one conversation.

## Reach it from your phone

Browsers give a page the position and the offline mode only over **HTTPS**. So put something in
front that has a certificate, and let it send every request to port 8080. Blip does not care
what it is: Caddy, Traefik, nginx, a tunnel or a cloud load balancer. Such a program on
the same machine reaches `127.0.0.1:8080`. For one on another machine, set `BLIP_PORT`.

### One address (simplest)

Point one HTTPS address at port 8080. There is nothing to set in Blip.

If you use [Tailscale](https://tailscale.com), this one command is enough. It gives
`https://<machine>.<your tailnet>.ts.net`, with a certificate, to the devices on your tailnet
and to nobody else:

```
tailscale serve --bg 8080
```

### Two addresses (public page, private data)

The page can open from a normal web address, while the API and the map stay on your private
network. Without that network, the page opens and can reach nothing.

1. Point the **public** address at port **8081**. It has no API and no map.
2. Point the **private** address at port **8080**, for example with the command above.
3. Say so in `.env`, and start again:
   ```
   BLIP_WEB_URL=https://blip.example.com
   BLIP_API_URL=https://<machine>.<your tailnet>.ts.net
   ```

Both need HTTPS. Chrome asks once whether the page may reach your local network. Everybody can
read the private address in the page's `/config.json`. It opens nothing by itself.

## The map

There is nothing to do. At the first start, `maps` fetches a coarse map of the whole world. The
streets come in areas, 25 to 40 km wide, when you unlock one in the app. Each is fetched once and
stays on your server, in the folder `map`. The backup leaves that folder out: after a restore on
another machine, Blip fetches the areas again by itself.

**The internet.** The server has to reach two addresses over HTTPS. They belong to
[Protomaps](https://protomaps.com), which gives its map of the planet away for free:

- `build-metadata.protomaps.dev` has the list of the newest maps
- `build.protomaps.com` has the maps

It sees which part of the planet your server fetches, but not who looks at it. Your devices ask
only your server.

**Space.** The world takes 15 MB. An area takes 2 MB for farmland, and 70 MB for the middle of a
very large city. Blip stops at 40 areas, 2 GB for all of them and 150 MB for one.
`.env.example` has the settings for that. To see what it does, without the names of the areas:

```
docker compose logs maps
```

**Where it opens.** Set `BLIP_MAP_CENTER` and `BLIP_MAP_ZOOM`. Everybody who can open the page can
read them, so take the middle of your city, never your home.

## Alerts

Switch them on in the app, under Settings, Alerts, on each device. An iPhone shows them only for
an app on its home screen. The server has to reach the push service of the browser over HTTPS:
`web.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com` or one below
`notify.windows.com`. It sees that
something was sent, and when. What it says is encrypted for your device.

## Kubernetes

Works on any Kubernetes with a default storage class. The files choose no ingress controller,
no certificate manager and no cloud.

1. Copy `k8s/overlays/example` to `k8s/overlays/local`, which git ignores. Change `settings.env`
   and `ingress.yaml`. You can delete the ingress and send your own proxy to the service
   `blip-web`: port 80 has everything, port 8081 has the page only.

   **Look at your storage class first.** Some delete the data together with the claim. The
   overlay shows how to name another one. That can't be changed after the install.
2. Make the namespace and the secret. `secrets.env` holds the lines under "Secrets" in
   `.env.example`:
   ```
   kubectl apply -f k8s/base/namespace.yaml
   kubectl -n blip create secret generic blip-secrets --from-env-file=secrets.env
   ```
3. Install, and wait until all pods run:
   ```
   kubectl apply -k k8s/overlays/local
   kubectl -n blip get pods --watch
   ```
4. Make your account:
   ```
   kubectl -n blip exec -it deploy/blip-api -c api -- python manage.py create_owner me
   ```

The map comes by itself (see "The map"). `blip-maps` writes it into the volume `blip-map` of 2 GB,
which `blip-web` reads, so both run on the same machine of the cluster. For more areas than
that, make the volume bigger in the overlay before the first install, and set
`BLIP_AREA_TOTAL_MB` in `settings.env`.

The images are built for amd64 and arm64, by GitHub, for each tag such as `v0.1.0`. To use your own registry, set `images` in the
overlay (or `BLIP_IMAGES` in `.env`), and build from the root of the repo:

```
docker buildx build --platform linux/amd64,linux/arm64 --push -f deploy/web/Dockerfile --build-arg VERSION=0.1.0 -t registry.example.com/blip-web:0.1.0 .
docker buildx build --platform linux/amd64,linux/arm64 --push -t registry.example.com/blip-api:0.1.0 backend
docker buildx build --platform linux/amd64,linux/arm64 --push -f mcp/Dockerfile --build-arg VERSION=0.1.0 -t registry.example.com/blip-mcp:0.1.0 .
docker buildx build --platform linux/amd64,linux/arm64 --push -t registry.example.com/blip-backup:0.1.0 deploy/backup
```

## Secrets with sops

Optional. [sops](https://getsops.io) keeps the secrets in an encrypted file, that you can store
in a private repo of your own. Put the lines under "Secrets" of `.env` into `secrets.env`,
delete them from `.env`, and encrypt the file for the age key of whoever installs Blip:

```
sops encrypt --age <age public key> secrets.env > secrets.enc.env
rm secrets.env
```

With Docker, every `docker compose` command then runs inside sops:

```
sops exec-env secrets.enc.env 'docker compose up -d'
```

With Kubernetes, this takes the place of the second command in step 2:

```
sops decrypt secrets.enc.env | kubectl -n blip create secret generic blip-secrets --from-env-file=/dev/stdin
```

## Backups

**There are none until you set them up.** Until then the database is the only copy.

Each backup is encrypted for an [age](https://age-encryption.org) key. The public key goes in the
settings. The private key opens the backups. Keep it somewhere else. 14 daily and 8 weekly files
are kept.

With Docker, make the key, and put the public one in `.env` as `BLIP_AGE_RECIPIENT`:

```
mkdir -p backups
docker compose run --rm -T --entrypoint age-keygen backup > blip-age.txt
```

Move `blip-age.txt` off this machine. Then run this every night, for example with cron:

```
docker compose run --rm --user "$(id -u)" backup
```

The files land in `deploy/backups`, on the same machine. For another place, put an
[rclone](https://rclone.org) config in `deploy/rclone/rclone.conf` and set `BLIP_BACKUP_REMOTE`,
such as `remote:blip-backups`.

With Kubernetes, add `../../../backup` to `resources` in the overlay. It runs at 02:30 UTC. Set
`BLIP_AGE_RECIPIENT` and `BLIP_BACKUP_REMOTE` in the ConfigMap `blip-backup-config` with a
`configMapGenerator` that has `behavior: merge`, and make the secret:
`kubectl -n blip create secret generic blip-backup --from-file=rclone.conf`.

### Restore

`restore.sh` never overwrites a database. It makes a new one, and compares the number of rows in
every table with the list inside the backup. With Docker:

```
docker compose run --rm --user "$(id -u)" -v "$PWD/blip-age.txt:/key.txt:ro" -e AGE_IDENTITY=/key.txt \
  -e BLIP_RESTORE_ADMIN_URL='postgres://blip:<POSTGRES_PASSWORD>@db:5432/postgres' \
  backup /usr/local/bin/restore.sh /backups/daily/<file>.tar.age
```

With Kubernetes, run the same image on your computer, and reach the database with
`kubectl -n blip port-forward statefulset/blip-postgres 15432:5432`.

It prints the name of the new database. Stop the three parts that use the database, give the new
database the name of the old one, and start them again. With Kubernetes, scale `blip-api`,
`blip-maps` and `blip-alerts` to 0 and back to 1.

```
docker compose stop api maps alerts
docker compose exec db psql -U blip -d postgres \
  -c 'ALTER DATABASE blip RENAME TO blip_old' -c 'ALTER DATABASE <new name> RENAME TO blip'
docker compose up -d
```

## Update

Make a backup. Then set the new version, `BLIP_VERSION` in `.env` or `newTag` in the overlay,
and run `docker compose up -d` or `kubectl apply -k` again. The API changes the database before
it starts. An older version may not understand the changed database, so to go back, restore the
backup.

**From 0.1.0.** The map that you cut by hand goes on working while `BLIP_MAP_FILE=city.pmtiles` is
in `.env`, or in `settings.env` of the overlay. It is no longer the default. When its city is
unlocked as an area, delete that line and the file.

## Checks

| Script | What it does |
|---|---|
| `deploy/check.sh` | Starts Blip with the Compose file, cuts a map out of a tiny planet, sends an agent in, sends an alert to a push service of its own, and uses Blip in a browser in both ways, one address and two |
| `deploy/check-cluster.sh` | Follows "Kubernetes" above on a small cluster inside Docker |

Both have their own names and ports, and remove what they started.
