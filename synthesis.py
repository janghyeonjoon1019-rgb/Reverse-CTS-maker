"""Generate detector rows using the CTS_Signal_Analysis forward model."""
import numpy as np

import analysis


def velocity_widths(rows, pixels_per_km_s):
    """Use adjacent intervals in detector order, preserving input order."""
    ordered = sorted(enumerate(rows), key=lambda pair: pair[1]['start'])
    widths = np.zeros(len(rows))
    for position, (index, row) in enumerate(ordered):
        above = ordered[position - 1][1] if position > 0 else None
        below = ordered[position + 1][1] if position + 1 < len(ordered) else None
        has_above = above is not None and above['end'] == row['start']
        has_below = below is not None and row['end'] == below['start']
        upper_velocity = above['velocity'] if has_above else row['velocity']
        lower_velocity = below['velocity'] if has_below else row['velocity']
        span = 2 if has_above and has_below else 1
        widths[index] = abs(lower_velocity - upper_velocity) * pixels_per_km_s / span
    return widths


def synthesize(rows, height, mask_notch, instrument_fwhm=8, dispersion_pm=2.266,
               progress=lambda *_: None):
    options = dict(n1=475, n2=485, ELR=1, ELT=1, shot_R=6, shot_T=1,
                   fwhm=instrument_fwhm, pixel_nm=dispersion_pm / 1000)
    analysis.configure(options)
    # Invert the analysis engine's reported velocity convention.
    pixels_per_km_s = 1000 * analysis.probe_wavelength
    pixels_per_km_s *= 2 * np.sin(analysis.scattering_angle / 2) / (3e8 * analysis.pixel)
    widths = velocity_widths(rows, pixels_per_km_s)
    max_density = max(row['ne'] for row in rows)
    pixels = np.zeros((height, 1024), dtype=np.uint8)
    results = []
    for index, row in enumerate(rows):
        ne, te = row['ne'], row['te']
        center = analysis.centerpixel - row['velocity'] * pixels_per_km_s
        width = widths[index]
        charge = analysis.get_z_avg(ne, te)
        spectrum = analysis.custom_thomson_model(
            analysis.wavelengths, ne, te, te, center, width)
        if not np.isfinite(spectrum).all() or spectrum.max() <= 0:
            raise ValueError(f"Y={row['start']}: no usable detector spectrum")
        if mask_notch:
            spectrum[analysis.n1:analysis.n2 + 1] = 0
        peak = spectrum.max()
        if peak <= 0:
            raise ValueError(f"Y={row['start']}: no spectrum outside the notch")
        fraction = ne / max_density
        normalized = np.clip(spectrum / peak, 0, 1)
        gray = np.rint(normalized * fraction * 255)
        pixels[row['start']:row['end']] = gray.astype(np.uint8)
        results.append(dict(start=row['start'], end=row['end'], ne=ne, te=te,
                            velocity=row['velocity'], z=charge, model_z=max(1, charge),
                            brightness=100*fraction, velocity_width=float(width),
                            wavelength_start=float(analysis.wavelengths[0]),
                            wavelength_step=analysis.pixel, spectrum=normalized.tolist()))
        progress(index + 1, len(rows))
    return pixels.reshape(-1), results
