# Compare routes in a distance window

The user picks a route and a stretch of it in kilometres. The map, every profile and the segment figures follow that window.

## Sub-features

- Select a route, compare all or show one
- Window start and end, which cannot cross
- Segment distance, ascent and descent
- Phone layout

## How to get to it (user POV)

Click a route in the list. Drag **From** and **To** under **Explore the climb**. **Comparing routes** switches between all routes and the selected one.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Select Ridge Traverse and set the window to 2 to 4 km. `look` shows `*Ridge Traverse` and `2.0 – 4.0 km`. The segment figures read `From 2.0 km`, `To 4.0 km`, `Distance 2.0 km`.

   ```sh
   fresh; tap 'Ridge Traverse 10'; set_to 'Window start' 2; set_to 'Window end' 4; look
   pw --raw eval '() => document.querySelector(".explore").innerText.replace(/\s+/g, " ")'
   quiet screenshot --full-page --filename=window.png
   ```

   In `window.png` both demo routes are drawn. The same 2 to 4 km is highlighted on the map and shaded on both profiles.

2. Push the start past the end, then the end below the start. The window stops at `4.0 – 4.0 km` both times.

   ```sh
   set_to 'Window start' 9; look; set_to 'Window end' 1; look
   ```

3. Show only the selected route. The button becomes `Compare routes` without `*`, and one profile remains.

   ```sh
   tap 'Comparing routes'; look; pw --raw eval '() => document.querySelectorAll(".profile").length'
   ```

4. Switch to a phone size. `true` means no sideways scroll. Open `phone.png`.

   ```sh
   quiet resize 390 844; pw --raw eval '() => document.documentElement.scrollWidth <= innerWidth'
   quiet screenshot --full-page --filename=phone.png; quiet resize 1280 720
   pw console warning
   ```

   The console reports 0 errors and 0 warnings.

## Gotchas

- The window is shared. A route shorter than the window start has nothing highlighted, which is correct.
