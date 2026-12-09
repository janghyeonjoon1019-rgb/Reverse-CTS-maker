let runtime;

async function initialize() {
  const indexURL = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
  importScripts(indexURL + 'pyodide.js');
  const py = await loadPyodide({indexURL});
  await py.loadPackage(['numpy', 'scipy', 'astropy', 'matplotlib', 'pandas', 'h5py', 'wrapt', 'micropip']);
  await py.runPythonAsync(`import micropip
await micropip.install(['xarray==2025.1.2', 'plasmapy==2025.8.0', 'lmfit==1.3.4'])`);
  await Promise.all(['analysis.py', 'synthesis.py'].map(async name => {
    const response = await fetch(`${name}${self.location.search}`);
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    py.FS.writeFile(name, await response.text());
  }));
  py.globals.set('report_progress', (done, total) => postMessage({type: 'progress', done, total}));
  return py;
}

onmessage = async ({data}) => {
  try {
    runtime ??= initialize().catch(error => {
      runtime = null;
      throw error;
    });
    const py = await runtime;
    py.globals.set('payload_json', JSON.stringify(data));
    const details = await py.runPythonAsync(`import json
from synthesis import synthesize
payload = json.loads(payload_json)
pixels, details = synthesize(**payload, progress=report_progress)
json.dumps(details, allow_nan=False)`);
    const proxy = py.globals.get('pixels');
    let pixels;
    try {
      pixels = proxy.toJs();
    } finally {
      proxy.destroy();
    }
    postMessage({type: 'result', pixels, details: JSON.parse(details)}, [pixels.buffer]);
  } catch (error) {
    postMessage({type: 'error', message: String(error)});
  }
};
