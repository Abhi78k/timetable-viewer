# Timetable Visualizer

A frontend-only viewer for theory and lab timetables. No build step and no backend.

## Update the timetable

Replace these two files, keeping the same names, then commit and push:

- `theory_schedule.csv`
- `lab_schedule.csv`

The pages read the files each time they load.

## Deploy on Netlify

Connect the repository and leave the build command empty. The publish directory is
the repository root. You can also drag this folder onto the Netlify deploy page.

## Preview on your computer

Opening `index.html` by double-click will not work, because browsers block file
loading that way. Run a local server in this folder instead:

    python -m http.server 8000

Then open http://localhost:8000.

Everything in the two CSV files, including teacher names, is visible to anyone who
can open the site.
