# Reverse CTS Maker

Synthesize Sn-119 Thomson scattering detector images from drift velocity, electron density, and electron temperature. The default output is 1024 × 1024 pixels. A Pyodide web worker runs the model in the browser and uses the CDN and PyPI to load scientific packages on the first run.

The page opens with an interactive example calculated from the default inputs.

1. Set the image height and add spatial intervals with a Y start and end, drift velocity (km/s), electron density (m⁻³), and electron temperature (eV).
2. Select **Generate image** to compute the interpolated Z and peak brightness for each interval.
3. Scroll over the image to zoom around the cursor. Drag to pan. Click a pixel to see its Y row's normalized spectrum and its plasma conditions. The marker on the plot shows the selected X column.
4. Select **Save PNG** or **Save JPG** to download the full-resolution image. Use PNG to preserve exact pixel values.

X is the wavelength pixel. Y increases downward. The start of each interval is included and the end is excluded. Unassigned rows appear black. Each spectrum is normalized to unit peak, scaled by its density divided by the maximum input density, and converted to 8-bit grayscale. If notch masking is enabled, columns 475–485 are zeroed before peak normalization.

The spectrum and Z calculations reuse `analysis.py` from [CTS_Signal_Analysis](https://github.com/janghyeonjoon1019-rgb/CTS_Signal_Analysis). The model sets ion temperature equal to electron temperature and inverts the original velocity conversion to shift the spectrum center. The Z interpolation clamps its inputs to 10²²–10²⁷ m⁻³ and 1–100 eV, and the spectrum model uses a minimum charge of 1.

To test locally, run `python -m http.server 8000` from the repository root. For GitHub Pages, select **Settings → Pages → Deploy from a branch → main → /(root)**.
