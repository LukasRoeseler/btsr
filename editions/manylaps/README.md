# ManyLaps (WIP)

A short online study with virtual driving: a replication of the **better-than-average effect**
(Svenson, 1981, *Acta Psychologica*, 47, 143-148). Participants rate how well they drive compared with the other
participants, drive one practice lap and three timed laps on a Carrera track, rate themselves again and get feedback.

**Test mode.** There is no ethics approval yet, so the study collects nothing: no data is sent anywhere. A record stays
in the participant's browser only and can be deleted on the last screen. The page enforces this three times:
a Content-Security-Policy (connections only to this site), a guard that refuses every POST and every request to another
host, and `MANYLAPS_SENDEN = false` in the study code. There is no analytics and no service worker.

## Procedure (draft, to be confirmed)

1. Welcome and consent (placeholder text until the ethics approval), 18+ confirmation
2. Age (18 to 99) and gender (female, male, diverse, prefer not to say)
3. Car colour (the colour row of the OmegaSim garage), car is always the Vulture V5.R
4. Track and controls (keyboard, gamepad, touch)
5. One practice lap (not counted)
6. Rating before: "How well do you drive on this track compared with the other participants?" as a percentile slider
   (0 % = worse than everyone, 50 % = average, 100 % = better than everyone)
7. Three timed laps
8. The same rating again
9. Feedback: own lap times, best and mean lap, both ratings, a short explanation of the effect
10. Thanks, participant code, delete the local record

Everyone drives the same conditions: track Balkonia, kerbs on the outside of corners only (the inside of a corner is
grass right at the track edge), no other cars, no ghost, GT3 handling, automatic gearbox, dry, midday.

Record fields (local only): code, time, version, language, age, gender, colour, rating before, rating after,
practice lap, the three laps, best lap, mean lap, input device, screen size class, number of aborted drives.

Languages: German, English, Spanish.

## How this is built

This folder is generated; do not edit it by hand. The source lives in
[LukasRoeseler/btsr](https://github.com/LukasRoeseler/btsr) (OmegaSim):

```
python tools/build_manylaps.py      # manylaps/index.html from src/ plus editions/manylaps/
python tools/manylaps_dateien.py    # records which files the page loads (editions/manylaps/dateien.txt)
python tools/manylaps_export.py --ziel <this folder>
```

`BUILD.txt` names the btsr commit. Run it locally with any static web server (for example
`python -m http.server`), not from `file://`.

## Licences

- Code: OmegaSim, GNU Affero General Public License v3.0 (`LICENSE`). The complete source is in the btsr repository.
- Car model and textures (Vulture V5.R, Speed Dreams): Free Art License 1.3; vehicle data GPL-2.0-or-later
  (`img/autos/v5r/LIZENZ.txt`).
- Sounds: see `audio/CREDITS.md`.
