# Install the server wheel

Distribution name and command: `harken-server`. Wheel filenames use underscores
because the Python wheel standard normalizes distribution names.

Requires Python 3.10+ on a POSIX/Linux host, with Herdr installed and available
on PATH. Installing the wheel does not install/start Herdr or launch an agent.
The wheel includes the browser UI and third-party notices. No speech models,
audio, credentials or journals are bundled.

## Full URL installation

pip can install a wheel directly from a publicly downloadable HTTPS URL:

```sh
python3 -m pip install 'https://YOUR-DOWNLOAD-HOST/harken_server-0.1.0-py3-none-any.whl'
```

The URL above is a placeholder, not a published download. For GitHub Releases,
use the wheel asset's browser download URL, not a release HTML page or an
Actions artifact ZIP. Optional speech dependencies can use a direct reference:

```sh
python3 -m pip install 'harken-server[local-stt] @ https://YOUR-DOWNLOAD-HOST/harken_server-0.1.0-py3-none-any.whl'
```

Use a virtual environment appropriate to your host. A separate model download
and HARKEN_WHISPER_MODEL_DIR are required for local STT; see dictation.md.

## Run

```sh
harken-server --version
harken-server --discover --enable-send --state-dir "/scratch/$USER/harken-state"
```

Choose private persistent storage suitable for your host. There is deliberately
no silent state-directory choice or automatic service startup. Omit --enable-send
for read-only operation. The printed private token URL serves the bundled UI;
the Windows client connects through SSH as before.

## Build

```sh
python3 -m pip install build
python3 -m build --wheel
```

Builds should run in a scratch staging directory if the checkout must stay free
of generated output. Output: dist/harken_server-0.1.0-py3-none-any.whl.
Publishing a release asset is a separate explicit action; no PyPI upload occurs.

Validation: built and installed through a full localhost HTTP URL into isolated
scratch storage; installed package imports and --version succeed. Public HTTPS
release download remains pending until a release asset is published.
