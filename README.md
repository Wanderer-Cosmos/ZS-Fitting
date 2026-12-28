# Z-Scan Analysis Suite

A desktop and browser workspace for fitting open aperture (OA) and closed aperture (CA) Z-scan measurements. It supports CSV and Excel data, reusable laser presets, editable fit parameters, and saved fit sessions.

## Desktop App

Install the desktop dependencies and start the PyQt6 application:

```powershell
python -m pip install -r requirements-desktop.txt
python zscan_desktop.py
```

The workspace has separate Data, Laser, and Fit Model sections. In Data, select the position column, add one or more Y columns, then choose one Y column with **Fit**. Other rows with **Plot** selected appear as additional traces. Only the selected Fit column is used to estimate model parameters.

Saved fits are placed in `Data Fitting`, each in a timestamped folder named from the uploaded file. A saved folder contains the `.zfit` session, a CSV table, and a PNG plot. The desktop app also supports profiles and laser presets.

## Local Web App

Install the project dependencies, then run:

```powershell
python -m pip install -r requirements.txt
python zscan_web.py
```

Open `http://127.0.0.1:8765` in a browser. This version stores profiles and fit files in the project folder. Add Y columns in the Scan Data panel; select one for fitting and toggle Plot for any traces to overlay. The exported CSV includes the additional traces when their sampled z values overlap the fitted range.

## GitHub Pages

The repository root contains the static browser build. Configure GitHub Pages to deploy from the `main` branch and `/(root)`. The browser build runs the fitting engine through Pyodide and Web Workers. Its first load needs an internet connection to load the browser scientific runtime. Profiles and saved fit sessions are stored in that browser's local storage; use **Open Session File** to load a `.zfit` file from disk.

## Fit and Laser Notes

- OA supports saturable absorption, reverse saturable absorption, two-photon absorption, and combined model terms available in the fit controls.
- CA fits the closed-aperture phase response and can optionally fit the Rayleigh range.
- Laser presets include continuous-wave mode, pulse duration with fs/ps/ns units, repetition rate, beam waist, wavelength, peak intensity, Rayleigh range, and effective length. Repetition rate is intentionally blank unless entered or loaded from a preset.
- Additional plotted Y columns are overlays. They do not receive independent nonlinear fits; the selected Fit column drives the fit result and reported metrics.

## Files

- `zscan_desktop.py` — PyQt6 desktop interface
- `zscan_web.py` and `zscan_web/` — local Python web application
- `index.html`, `app.js`, `worker.js`, `engine.py` — static GitHub Pages application
- `zscan_models.py` — shared Z-scan models
- `Data Fitting/` — saved fit sessions and exports

