# Plug-in Solar Preview

**What if you could plug a solar panel into your building like any other appliance?**

In New Zealand you can't, at least not yet. This is a preview of what it could look like on your building if that changes.

Find an address in New Zealand, drop a few panels on the roof, the balcony, a wall, the fence or the lawn, and see roughly what they'd make there. The trees, the hills and the building next door all count.

![Aerial view of a library roof with four blue solar panels on it, beside a results panel showing a sun score of 91 and about 1630 to 2050 kWh a year](docs/desktop.jpg)
*Four imaginary panels on the roof of Remuera Library. The library isn't involved in this project; it just has a nice north-facing roof.*

> **This is an unofficial personal project**, not linked to the Government, any political party, or any power or solar company. The numbers are rough estimates for interest only, so please don't plan, buy or install from them. Plug-in solar is still banned in New Zealand. Get professional advice first.

## The story so far
Plug-in solar is a panel or two, a small inverter and a cable to a power point. In Germany, people hang them off their balconies. You don't need to own the roof, and when you move, the panels can come too.

New Zealand [banned plug-in inverters in 2012](https://gazette.govt.nz/notice/id/2012-go152), and the reasons were real: wiring that could overheat, and safety switches that might not do their job.

In 2026 the question came back. A government [review of solar rules](https://www.regulation.govt.nz/regulatory-reviews/residential-and-small-to-medium-scale-solar-review/) recommended making plug-in solar legal, and in August Cabinet agreed to work on the rule changes. The Electricity Authority has since [asked the public](https://www.ea.govt.nz/your-power/plug-in-generation/) what they'd need to know before using it.

That's where it sits. The ban still applies, there's no date for lifting it, and the safety rules and size limits are still to be settled. *(Last checked 28 December 2026.)*

## Why I made this
Rule changes are hard to picture. A panel on your own roof isn't.

I wanted to skip the averages and ask a smaller question: **on this building, in this spot, what would you actually get?** Sometimes the answer is good. Sometimes there's a big tree to the north and the answer is "not much". The preview shows you both.

## What it shows
- **What a panel could make** in that exact spot, and how much the shade takes away.
- **What that could be worth** in a year, and how long it might take to pay off.
- **When a spot just doesn't work.**

It can't tell you whether your wiring is safe for it, or whether your landlord or body corporate would say yes.

It works across New Zealand's main islands, but the estimates have only been checked against real panels in Auckland. Anywhere else, treat them as rougher. It also borrows Germany's limit of four panels sharing one 800 W inverter, because New Zealand hasn't set its own.

<table>
<tr>
<td width="60%"><img src="docs/shade.jpg" alt="Chart of the sun's path in December, September and June above a dark skyline of nearby buildings and trees"><br><em>What the panel sees: the sun's path through the year, and what gets in its way.</em></td>
<td width="40%"><img src="docs/phone.jpg" alt="The preview on a phone, with the map above the results"><br><em>It works on a phone too.</em></td>
</tr>
</table>

*Aerial photos and heights: LINZ and regional councils, CC BY 4.0.*

## Run it
    npm start      # then open http://127.0.0.1:8130 (needs Python)
    npm test

It is a static site: no server code or API keys, and `npm run build` only copies files. `node_modules` is only the source of the copies in `vendor/`.

## Data
| What | Source | Notes |
|---|---|---|
| Sunlight | NASA POWER hourly, 2021-2025, `data/sun/` and `data/auckland-sun.json` | One file per 1 degree square, NASA's own resolution. Rebuild with `scripts/sunlight.mjs` |
| Heights | LINZ national 1 m DSM and DEM, CC BY 4.0 | Read live; surveyed 2016-2024. Some remote areas have none |
| Mountains | LINZ 8 m contour DEM, CC BY 4.0 | Read live, out to 20 km |
| Photos | LINZ and regional councils, 0.04-0.5 m, CC BY 4.0 | Read live. `data/photos.json` lists which files cover each place, newest and sharpest first. Rebuild with `scripts/photo-index.mjs` |
| Addresses | Photon / OpenStreetMap | Public service: replace before a real launch |

## Placing panels
- Click a roof and the height, slope and direction are read from LINZ's laser survey. Click open ground and panels stand on a frame. Balcony, wall and fence are chosen by hand; balcony and wall panels attach to the nearest wall.
- Roof panels slide up to 2 m onto the cleanest nearby side, so they don't straddle a ridge. Treetops, ridges and edges aren't counted. Panels that don't sit flat turn orange.
- Each click adds one panel, up to 24, and each can be moved or removed by itself. A panel dropped next to another lines up with it. Up to 4 panels share one 800 W plug-in inverter (Germany's limit; NZ has none yet). More is treated as a wired-in solar system.
- Slope check, 28 December 2026: on about 2,700 matched pairs of roof sides in Mt Eden, Sandringham and Glenfield, opposite slopes typically differed by 1.4 degrees or less, and by about 5 degrees or less for nine in ten. This shows the readings are consistent, not that they match a tape measure.
- Limits: heights are 1 m apart and photos can sit a metre or so off them, so narrow or steep roof sides can be misread. Panels don't shade each other. System costs are guesses.

## What the comparison means
The app can't tell a home from a shop or a shed, or know how much power it uses, so it compares with made-up examples (home 18 kWh a day, flat 10, shop or small office 60) unless someone enters a real figure.

## Assumptions to replace with evidence
- Household load shapes (`js/savings.js`) are illustrative, not measured.
- 14% system losses, kit costs and the 800 W size are placeholders.
- Shading is judged at one point on the panel. Trees are solid all year.

## Checked against measured output
`tests/measured.test.js` compares the engine with published Auckland systems (sources in `tests/data/measured.json`).
- Zero Energy House, 2013: the only site with a known direction. Its tilt is assumed.
- Four homes from a SEANZ study: direction and tilt unpublished, so they only show the total is plausible.

The engine first read high, so output is cut by 6% (`CALIBRATION` in `js/solar.js`). The same sites set and test that cut, so this is not independent proof. All are open rooftops.

Upright panels are checked against a test rig at Helmholtz-Zentrum Berlin that ran 35 and 90 degree panels side by side. The 90/35 output ratio matches within 5% in each of six months, and the engine is about 3% generous to upright panels overall. This covers south-facing, unshaded, free-standing panels only. It uses finer satellite sunlight: NASA's data runs low for Berlin, which says nothing about Auckland, where it agrees with ERA5.

**Outside Auckland, nothing has been checked against real panels.** NASA's yearly sunlight was only compared with another model, ERA5, in 19 towns from Kaitaia to Invercargill: it ranged from 8% lower (Tekapo) to 6% higher (Taupo, Whangarei). That shows no obvious mistakes, not that either is right. One reading covers a square about 100 km across, so estimates can jump at the edge of a square and miss local weather, especially near mountains.

**Still no measured check anywhere:** shading, upright panels facing east or west, and panels mounted close to a wall or balcony.

## Before launch
- See [HOSTING.md](HOSTING.md) for putting it online.
- Re-read the sources in `js/rules.js` and update the date.
- Check estimates against 10-20 real systems, including shaded ones and real balconies.
- Compare with measured output in other regions, then remove the note shown outside Auckland.
