# S7 evidence: a road route out of the map file

Date: 2026-12-26. An experiment in `spikes/s7-road-route/`, on this Mac, not the app and not a phone.

**Result: the detail tiles hold all that a route needs.** Between five pairs of landmarks, the way on foot is 1 to 3% from what a full routing engine says. By car it is right within 20%, because turn bans are not in the map, and one of five was not found.

| Step | What it needs |
|---|---|
| Read the streets of the tiles between start and goal | 50 to 108 tiles, already on the phone in an unlocked area |
| Join them where they meet on the same level | Without this step most routes were not found: the simplified map has lost many shared points |
| Search | 5 to 20 ms, after 0.1 to 0.7 s for the network |

The numbers of the routing engine come from the public server of FOSSGIS, asked ten times with public landmarks. The app never asks it.

## Not run

A phone: memory and time. The route has to be found in a worker, so that the map does not stand still.

## Output

Written by `scripts/evidence.py`.

<!-- run: node spikes/s7-road-route/route.mjs spikes/s6-world-map/data/paris.pmtiles -->
### `node spikes/s7-road-route/route.mjs spikes/s6-world-map/data/paris.pmtiles`

Exit code **0**, 2026-12-26 21:51, on `e1076a7` and changes that are not committed.

```text
Notre-Dame to Sacré-Cœur, foot: 4367 m, engine 4440 m (-1.6%); 50 tiles, 91105 nodes, 97% joined, graph 419 ms, search 14 ms
Notre-Dame to Sacré-Cœur, car: NOT FOUND, engine 5505 m (-); 50 tiles, 15657 nodes, 96% joined, graph 140 ms, search 1 ms
Louvre to Gare de Lyon, foot: 3493 m, engine 3596 m (-2.9%); 63 tiles, 116002 nodes, 98% joined, graph 608 ms, search 9 ms
Louvre to Gare de Lyon, car: 3449 m, engine 4222 m (-18.3%); 63 tiles, 19581 nodes, 97% joined, graph 281 ms, search 4 ms
Arc de Triomphe to Place de la Bastille, foot: 6092 m, engine 6169 m (-1.2%); 96 tiles, 168809 nodes, 98% joined, graph 769 ms, search 16 ms
Arc de Triomphe to Place de la Bastille, car: 7879 m, engine 7647 m (3.0%); 96 tiles, 29044 nodes, 97% joined, graph 153 ms, search 16 ms
Panthéon to Parc de la Villette, foot: 6796 m, engine 6998 m (-2.9%); 108 tiles, 169394 nodes, 98% joined, graph 751 ms, search 20 ms
Panthéon to Parc de la Villette, car: 7983 m, engine 9006 m (-11.4%); 108 tiles, 33559 nodes, 97% joined, graph 175 ms, search 4 ms
Place d'Italie to Musée d'Orsay, foot: 4138 m, engine 4279 m (-3.3%); 72 tiles, 132536 nodes, 98% joined, graph 556 ms, search 7 ms
Place d'Italie to Musée d'Orsay, car: 4585 m, engine 4525 m (1.3%); 72 tiles, 23685 nodes, 97% joined, graph 174 ms, search 2 ms
```
<!-- end -->
