"""Generate detector rows using the CTS_Signal_Analysis forward model."""
import numpy as np

import analysis


def synthesize(rows, height, width, mask_notch, progress=lambda *_: None):
    options = dict(n1=475, n2=485, ELR=1, ELT=1, shot_R=6, shot_T=1)
    analysis.configure(options)
    max_density = max(row['ne'] for row in rows)
    pixels = np.zeros((height, 1024), dtype=np.uint8)
    results = []
    for index, row in enumerate(rows):
        ne, te = row['ne'], row['te']
        # Invert the analysis engine's reported velocity convention (m/s).
        shift = row['velocity'] * 1000 * analysis.probe_wavelength
        shift *= 2 * np.sin(analysis.scattering_angle / 2) / (3e8 * analysis.pixel)
        center = analysis.centerpixel - shift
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
                            brightness=100*fraction, spectrum=normalized.tolist()))
        progress(index + 1, len(rows))
    return pixels.reshape(-1), results
