# 0031. A kind of place around me: the AI names it, and the map of the device has it

Status: Accepted
Date: 2026-12-29

## Context

"Find nearby food spots" had no answer. Blip could look for a place by its name (ADR 0010), or offer something nice for free time (3F). The user wants to ask for any kind of place around them, and get answers they can go to.

## Decision

- **The AI only says what kind.** Its answer has `nearby`: the kind in plural ("food places"), the values that OpenStreetMap has for it (`restaurant`, `fast_food`, `cafe`), and sometimes words that the name or the cuisine has to say ("biryani", "biriyani"). It knows these values, and the map is made of them. So any kind works, from an ATM to a hardware shop, and no list of kinds is kept in the app.
- **The device looks.** The places are in the map tiles of the unlocked areas already. It reads them within 1 km, and within 3 km when there are fewer than three spots. Nothing about where I am or what was found goes to the AI or to a search service (ADR 0013). As with every line that Blip says aloud, the name and distance of the closest one go to the voice service.
- **Five spots, the closest first,** with the same number on the pin and on the answer. What stands within 60 m of a pin belongs to its spot, and its card names it: five pins on one shopping mall are no choice. My own places to eat are among them, and not while they are closed.
- **They are answers to pick from, and no question.** What I say next is a new request, unless it means one of them: "the second one", "number two", or its name.
- **Blip says only what the map knows.** It knows a name, the kind, and sometimes the cuisine. Hours are there for 4 to 16% of the places to eat in three Indian city centres, and no ratings at all. So the card says that it doesn't know the hours, and a button opens the place in Google Maps, which has all of that.
- **When nothing has the word, it says so** and shows the others: "The map names no biryani places near you."

## Options considered

- **Google Places in the app.** Ratings and "open now", but a paid key, a request with my position to Google for each search, and terms that restrict its content on another map. The button gives the same with one more tap, and Google learns one place instead of where I am.
- **A search service with a position** (Photon, Overpass). Works where nothing is unlocked. ADR 0013 asks for a yes from the user for that, and the tiles have the same data.
- **The AI chooses the best of them,** as with side missions. It would know no more than the list says, and takes 1.3 s more.
- **A fixed list of kinds in the app.** Every kind that is not on it would have no answer.

## Evidence

`docs/evidence/nearby/README.md`. The real AI: 94 of 94 requests right, 66 of them about this, in English and Malayalam, with 8 that look alike and are something else. In some 5 km by 5 km of Kochi, the map has about 270 restaurants, 90 cafes, 90 ATMs and 70 pharmacies.

## Consequences

It works offline once the tiles are on the device, but for the AI. Harder: where the ground is locked there is nothing, and Blip says to unlock it first. How good the answer is depends on OpenStreetMap, which knows cities well and villages less.

The link to Google Maps has the position in its path. Google does not document that form. The documented one led to a place of the same name in another city.

## Reopen if

The link stops working, or places that exist are missing too often.
