# GPXstack — sports activity comparison

GPXstack is a local browser app for comparing sports activities on one shared
timeline. Load several rides, runs or swims and compare heart rate, power,
pace/speed, cadence, elevation, temperature and intervals side by side.

The aim is simplicity, responsiveness, and the ability to look at your data
the way you want.

## Contents

- [Goals](#goals)
- [Main features](#main-features)
- [Highlights](#highlights)
- [VO2max estimation](#vo2max-estimation)
- [How to start](#how-to-run)
- [Import activities](#import-activities)
- [Import workouts](#import-workouts)
- [Saved comparisons](#saved-comparisons-server-only)
- [CLI](#cli)
- [Notes](#notes)

## Goals

- Put multiple activities on one time or distance axis.
- Make discipline-specific structure visible: cycling power and workout
  intervals, running pace/laps/routes, swimming sets/strokes/SWOLF.
- Stay local and simple: one HTML file works without a server; Python is only
  needed for the optional local server, workout files and sync.
- Data analysis flexibility: show only data you need, set axis extents as you want.
- Load 1000+ activities, search and filter them quickly by type / name / distance etc.
- Responsive interaction with 1000+ activities.

## Main features

- Import `.fit`, `.tcx`, `.gpx` and original activity `.zip` exports.
- Stacked, synchronized charts for heart rate, power, speed/pace, cadence,
  elevation and temperature.
- Elapsed-time or distance X-axis, smoothing, zoom/pan, hover readout and
  per-plot Y min/max boxes.
- Searchable, sortable activity table with discipline-aware columns, range
  filters, baseline deltas, visibility/remove controls.
- Focus windows for 1–4 runs, swims or bikes: colored and named laps/sets/workout intervals,
  type/column filters, summaries, route maps for runs, bikes and open-water
  swims, plus interval-aware plots.
- Statistics for selected parts of the activity: compare how you did on
  the same climb on different occasions.
- Total statistics for all loaded activities: time, distance, elevation gained
- Your file does not have info about workout structure? No problem!
  Attach workout meta-information to your activities and enable structured workout analysis
- Workout editor with time or distance intervals, mixed repeats, local JSON
  storage and attachment to bikes, runs and swims.
- Saved comparisons (server only): store the loaded activity set, eye
  visibility, compare checkboxes, baseline and chart options for later reload.
- VO2 max estimation from run activities.
- Activity overrides: modify activity distance, or turn off selected activities
  for VO2max estimation.
- Cache activity statistics for fast loading of saved activity sets. This allows
  really fast work with 1000+ activities.
- Dark/light theme.
- Optional activity sync CLI.

## Highlights

The screenshots in this section are from example real activities. On GitHub, each paired
shot follows your light/dark theme automatically; the local `README.html`
preview adds a manual Dark/Light switch.

**Main window.** Saved comparisons, total loaded activity summary, baseline deltas, name/distance/power filters,
stacked metric plots sharing one distance axis.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/main_dark.png">
  <img src="doc/main_light.png" alt="GPXstack main window: saved comparison bar, total loaded activity summary, baseline deltas, filters and synchronized.">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/main_dark_charts.png">
  <img src="doc/main_light_charts.png" alt="GPXstack main window: heart-rate, pace and cadence charts for some chosen activities.">
</picture>

**Run focus window.** Interval bands are colored by type, and the shared
interval table puts each run’s lap on its own row with a date column. The
separate Summary below follows the visible interval types.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/focus_dark.png">
  <img src="doc/focus_light.png" alt="Run comparison focus window with interval-colored plots and a shared lap table listing one row per run per lap, with date, type, pace, heart rate, cadence and stride.">
</picture>

**Comparison overview.** Per-activity summary cards and route playback; the
longest route sets the shared timeline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/focus_overview_dark.png">
  <img src="doc/focus_overview_light.png" alt="Bike comparison overview with per-ride summary cards and a shared route playback map.">
</picture>

**Interval filters.** Unchecking warm-up, recovery and cool-down leaves only
the Run reps; the plots, lap table and Summary follow the visible types.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/focus_filtered_dark.png">
  <img src="doc/focus_filtered_light.png" alt="Run comparison filtered to Run intervals only, with matching plot bands, lap-table rows and a Summary table.">
</picture>

**Selection stats.** Drag across any focus plot to select one shared range;
the table below reports each activity’s date, distance, time, pace or speed,
heart rate, power, cadence, elevation gain and stride where available.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/selection_stats_dark.png">
  <img src="doc/selection_stats_light.png" alt="Focus-window elevation plot with a drag-selected range and a Selection stats table showing activity, date and bike metrics.">
</picture>

**Workouts.** Define intervals by time or distance, group them into repeats,
and attach a saved workout to a run, bike or swim in its focus window.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/workouts_dark.png">
  <img src="doc/workouts_light.png" alt="GPXstack Workouts editor with reusable intervals and repeat groups.">
</picture>

## VO2max estimation

GPXstack estimates an effective running VO2max from pace and average heart
rate, using the dated max-HR history from the Athlete page. The Settings window
can apply an optional elevation correction to the distance and a display factor
to scale the result. The value appears for runs in the activity table and run
focus tables; the main page shows a Running VO2max trend with one dot per run
and the 30-day duration-weighted average.

The pace-to-oxygen-cost part follows the Daniels–Gilbert running equation; see
[The Daniels/Gilbert Formula](https://www.simpsonassociatesinc.com/runningmath1.htm)
and Jack Daniels and Jimmy Gilbert's *Oxygen Power* tables. The heart-rate
scaling is the effective-VO2max adjustment GPXstack applies on top.

**Running VO2max trend.** Illustrative trend with synthetic data: one dot per
run matching the table filters, with the 30-day duration-weighted average;
hover a run for its VO2max and the current average.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/vo2max_example_dark.svg">
  <img src="doc/vo2max_example_light.svg" alt="Illustrative Running VO2max trend with one dot per run and a 30-day duration-weighted average; the dark preview also shows a sample hover readout.">
</picture>

## How to start

### Basic app — no server

Open `overlay.html` in a browser (double-click it). Activities load from local
files, and the Workouts panel, Athlete page, Settings dialog and activity
overrides use browser storage. No Python or install is required.

The browser cannot reopen a folder by path, so each session starts with the
file picker. Server-backed conveniences are unavailable:

- saved comparisons, including their cached activity summaries and files
- automatic corrections from the shared `data/activity-overrides.json`; the
  activity editor saves overrides in this browser
- loading files on demand; all selected activities are parsed into memory

### Full app (Linux)

```bash
./run.sh
```

Open <http://127.0.0.1:8000/>. This serves the modular app and the local workout
and comparison APIs; workouts and saved comparisons are written under
`workouts/` and `comparisons/`. Requires Python 3.

### Full app (Windows)

Double-click `install-windows.cmd`. It installs a per-user copy under
`%LOCALAPPDATA%\Programs\GPXstack`, checks for Python 3.8+, creates the data
folders, and adds **GPXstack Server** shortcuts to the Start Menu and Desktop.
Start the shortcut; the runner serves the app at <http://127.0.0.1:8000/> and
opens the browser. Pass an optional port with `run-windows.cmd 8080`.

No administrator rights are required, but Python 3.8+ must already be installed.
See [WINDOWS.md](WINDOWS.md) for details.

## Import activities

- Drag files onto the app, use **Add files**, or use **Load folder**.
- Supported formats: `.fit`, `.tcx`, `.gpx`, original activity `.zip`.
- From your activity service, export an activity as Original/TCX/GPX.
- If you use the sync CLI, files land in `data/activities/`; load that folder
  so the app can use the activity names from `index.json`.
- Activity files are parsed in the browser and not uploaded. Route maps request
  Esri tiles, so coordinates go to that service only when a map is opened.

## Import workouts

- **Served by `./run.sh`:** the header **Workouts** page writes
  `workouts/<slug>.json`. Attach a workout from the dropdown in a bike, run or
  swim focus window.
- **Opened from `overlay.html`:** the header **Workouts** button opens the
  in-app editor and stores workouts in browser storage. Use **Export/Import**
  to back them up or move them.
- **Import** accepts the exported bundle, individual `workouts/*.json` files,
  several JSON files at once, or `attachments.json`.
- Opening the standalone `workouts.html` directly from disk still requires the
  local server; use the header **Workouts** button in `overlay.html` instead.

Workout JSON shape:

```json
{
  "name": "3 x 8 min",
  "intervals": [
    { "type": "warmup", "duration": 600 },
    {
      "type": "repeat",
      "repeat": 3,
      "intervals": [
        { "type": "work", "duration": 480 },
        { "type": "recovery", "duration": 240 }
      ]
    },
    { "type": "cooldown", "duration": 300 }
  ]
}
```

Intervals use `type` plus either `duration` in seconds or `distance` in metres;
repeat groups may mix time and distance. The schema does not store power
targets such as `% LTP`.

## Saved comparisons

When served by `./run.sh`, the **Saved comparison** bar is visible before any
activity is loaded. Saving stores the activity set, eye visibility, compare
checkboxes, baseline, X-axis mode, smoothing and metric toggles under
`comparisons/<slug>.json`, and caches the loaded activity files under
`data/activity-cache/`. Files already in `data/activities/` with matching
content are reused instead of copied. Loading restores the activities and that
view state in one click, even when the originals came from another folder; the
browser does not expose absolute file paths, so the server keeps a local copy.
Comparisons created before file caching fall back to `data/activities/` by
filename, then to the pending “load the folder” flow; re-saving one stores its
files for next time. The bar is hidden when `overlay.html` is opened from disk
or when the comparison API is unavailable.

## CLI

```bash
./sync/setup_env.sh                         # one-time local Python env
./sync/garmin_sync.py login
./sync/garmin_sync.py list --days 30
./sync/garmin_sync.py download --days 30 --sport cycling
./sync/garmin_sync.py status --files
./sync/garmin_sync.py rename --dry-run
```

Downloads go to `data/activities/` plus `index.json`. The Garmin API is
unofficial and may change; exporting activities manually from Garmin Connect
always works.

## Notes

- Use a current desktop browser. Route maps need internet access.
- The basic app is local; the optional server and sync CLI store data on this
  machine.
- FIT developer fields are skipped, and activities align by elapsed time or
  distance from their own start.
- Full details, options and troubleshooting: [doc/README-full.md](doc/README-full.md)
