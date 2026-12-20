#!/bin/sh
# Installs the latest netavail release on Linux or macOS:
#   curl -LsSf https://michaelchennn.github.io/netavail/install.sh | sh
# NETAVAIL_INSTALL_DIR: where to put netavail (default ~/.local/bin)
# NETAVAIL_DOWNLOAD_URL: where the release archives are (default the latest GitHub Release)
set -eu

# Everything runs in main, so a download cut short runs nothing
main() {
  base=${NETAVAIL_DOWNLOAD_URL:-https://github.com/MichaelChennn/netavail/releases/latest/download}
  dir=${NETAVAIL_INSTALL_DIR:-$HOME/.local/bin}

  case "$(uname -s)" in
    Linux) os=unknown-linux-musl ;;
    Darwin) os=apple-darwin ;;
    *) err "no build for $(uname -s); on Windows use install.ps1" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x86_64 ;;
    aarch64 | arm64) arch=aarch64 ;;
    *) err "no build for CPU $(uname -m)" ;;
  esac
  name=netavail-$arch-$os

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT

  say "downloading $name.tar.gz"
  curl -fsSL "$base/$name.tar.gz" -o "$tmp/$name.tar.gz"
  curl -fsSL "$base/$name.tar.gz.sha256" -o "$tmp/$name.tar.gz.sha256"
  want=$(cut -d ' ' -f 1 < "$tmp/$name.tar.gz.sha256")
  if command -v sha256sum > /dev/null; then
    got=$(sha256sum "$tmp/$name.tar.gz" | cut -d ' ' -f 1)
  else
    got=$(shasum -a 256 "$tmp/$name.tar.gz" | cut -d ' ' -f 1)
  fi
  [ "$got" = "$want" ] || err "checksum of $name.tar.gz does not match"

  tar -xzf "$tmp/$name.tar.gz" -C "$tmp"
  mkdir -p "$dir"
  # Copy then rename, so a running netavail is replaced, not overwritten
  cp "$tmp/$name/netavail" "$dir/.netavail.new"
  chmod +x "$dir/.netavail.new"
  mv "$dir/.netavail.new" "$dir/netavail"
  say "installed $("$dir/netavail" --version) to $dir/netavail"

  case ":$PATH:" in
    *":$dir:"*) ;;
    *)
      say "$dir is not on your PATH. Add this line to ~/.bashrc, ~/.zshrc or your shell's startup file:"
      say "  export PATH=\"$dir:\$PATH\""
      ;;
  esac
}

say() { printf 'netavail-install: %s\n' "$1"; }
err() { say "error: $1" >&2; exit 1; }

main "$@"
