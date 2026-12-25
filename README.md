# Tankbad

The escape from endless calls for water.

Tankbad is an idea for Hyderabad's gated communities: choose a water tanker on your phone, the way you book a ride, and watch it reach your gate. It is being tested at Ozone Heights, Tellapur, first. Once it works there, every community comes next.

This is a prototype. Nothing can be booked yet. The tankers, their positions, the filling points and the prices in the demo are made up. The roads are real.

Built by Bhavish Reddy Maddela, 16, Hyderabad.

## Run it

It is a plain website with no build step.

```
py -m http.server 5173
```

Then open http://localhost:5173

## What is where

| File | What it does |
|---|---|
| `index.html` | All four pages: Home, The idea, Drive, Communities |
| `styles.css` | The whole look |
| `app.js` | Tabs, sharing, the calls question |
| `hook.js` | The opening on the home page |
| `idea.js` | The demo: map, tankers, and the phone you book from |
| `roads.js` | Real roads of west Hyderabad, from OpenStreetMap |

## Credits

Maps by OpenFreeMap © OpenMapTiles, data from OpenStreetMap contributors (ODbL). City photos are from Wikimedia Commons; each photographer and licence is listed in the website footer. The founder and Ozone Heights photos are not free to reuse.
