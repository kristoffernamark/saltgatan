# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Runners in Stockholm in winter, first. They want to run outside on paths that are less likely to be icy, often starting from home, and check on a phone before heading out. Walkers and cyclists use the same salted network and benefit, but runners steer design decisions. Saltgatan began as the founder's own tool and is shared when it is good enough.

## Product Purpose

Shows which walking and cycling paths Stockholms stad sweep-salts (sopsaltar), on a map you can zoom, search and tap. Success is a runner deciding in seconds where to run without guessing about ice.

## Positioning

The alternative is the city's static PDF, which shows the network without street names, search or your own position. Saltgatan uses the city's own open data, so it carries the same network, but makes it findable: search a street or an address, see whether it is salted, tap a path to see what kind it is and how far it runs, and check the current temperature against the point where salt stops working.

## Operating Context

- Used mostly on a phone, outdoors or just before a run, often in the dark and cold.
- Swedish only, Stockholm only.
- Stand-alone web app (no install), also usable on desktop.
- Salt data is rebuilt nightly from the city's open geodata; temperature comes from SMHI.

## Capabilities and Constraints

- Map of the salted network in three kinds: shared walking and cycling paths, walking paths, cycling paths.
- Street and address search; tapping a path or street opens a card; tapping a salted path shows the whole connected path (stråk) it belongs to.
- Current temperature with a verdict; below −8 °C the city ploughs instead of salting, and the app must say so.
- Locate button, with help when location is blocked.
- In prototype (route-planner branch): loop planner from home with distance choices and GPX export.
- No accounts, cookies or analytics; location stays in the browser.
- The data says which paths the city commits to salting, not whether a path was salted today.
- Open decision: the city's terms for reusing the data ("Vidareutnyttjande") are not yet confirmed.
- Open decision: whether to add a feedback or contact channel.

## Brand Commitments

- Name: Saltgatan. Domain saltgatan.se planned.
- The logo and the cards are Stockholm enamel street signs.
- Voice: Swedish, sentence case, short and plain.
- Must state that it is not affiliated with Stockholms stad.
- Never promise ice-free streets.

## Evidence on Hand

- Real network data: about 377 km of salted paths from Stockholms stad's open geodata (public/data/salt.geojson).
- Credits: Stockholms stad, OpenFreeMap / OpenMapTiles / OpenStreetMap, SMHI (CC BY 4.0), Photon by komoot.
- No users, testimonials, usage numbers or press yet. Do not invent any.

## Product Principles

1. The map is the product. Everything else stays out of its way: one search bar, one key, a card only when something is tapped.
2. Colour means salt. Nothing else on the map competes for colour.
3. Honest over reassuring. Show what is salted and what is not, and the conditions under which salt fails.
4. Faster than the PDF. Every feature should shorten the path from "where can I run?" to an answer.
5. New features need a strong reason.
