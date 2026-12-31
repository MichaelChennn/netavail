# netavail

## Design

Before changing how the web UI, the docs pages or the README look, or making an image for them, read `DESIGN.md`.
It overrides the palette, type and shape choices of any design skill, `beautify-github-readme` included.

## Releases

A pushed `v*` tag is the whole release: `.github/workflows/release.yml` builds five targets, installs each with the install scripts on five runners, then publishes the GitHub Release with generated notes.
The same workflow builds an abi3 Python wheel per platform and tests each with pip and pytest on Python 3.10; a failing wheel blocks the release.
Wheels are not attached to the Release: after it, the `pypi` job uploads them to PyPI, or to TestPyPI for a tag with `-`, by trusted publishing (environments `pypi` and `testpypi`, no token).
No step on the Releases page is manual.

- A tag push publishes a public Release and a PyPI version, which can never be replaced or reused, so tag only on the user's own words.
- To cut a new version, first bump `version` in the root `Cargo.toml` (it also changes `Cargo.lock`) then run `python3 tools/docs_output.py` to refresh the docs output, `netavail --version` included (CI fails until you do), merge that to main, then tag main.
  The workflow fails when the tag is not `v<Cargo.toml version>` or `v<version>-<suffix>`.
- A tag with `-` (e.g. `v0.2.0-rc.1`) becomes a pre-release, which `releases/latest` skips, so the one-line install keeps serving the last full release.
- `web/public/install.sh` and `install.ps1` are served from GitHub Pages and download `releases/latest/download/netavail-<target>.tar.gz` (`.zip` on Windows).
  Archive names carry no version on purpose; renaming them or changing the target list means changing both scripts in the same PR.
- A PR that changes the workflow, the scripts or `crates/netavail-py/pyproject.toml` runs the build, install and wheel jobs and stops before publishing; a manual run does the same.
  That is how to test a release change before tagging.
