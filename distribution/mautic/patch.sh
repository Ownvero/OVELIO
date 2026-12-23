#!/bin/sh
# C19. Run only in the pinned Mautic image at build time. No service startup.
set -eu
umask 022
manifest=/run/ownvero-crm-apache/apache2.sha256
arch=$(dpkg --print-architecture)
case "$arch" in amd64|arm64) ;; *) echo "Unsupported architecture: $arch" >&2; exit 1;; esac
version=2.4.72-1~deb12u1
packages='apache2 apache2-bin apache2-data apache2-utils'
archive=https://deb.debian.org/debian-security
snapshot=https://snapshot.debian.org/archive/debian-security/20261214T212759Z

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
cd "$work"

# Select by exact filename before constructing arguments to dpkg. Refuse missing
# or duplicate pins. All four SHA-256 checks precede any package scripts.
set --
for pkg in $packages; do
  case "$pkg" in apache2-data) platform=all;; *) platform=$arch;; esac
  file=${pkg}_${version}_${platform}.deb
  awk -v file="$file" '$2 == file { print $1 "  " file; n++ } END { if (n != 1) exit 1 }' "$manifest" >> checks
  path=pool/updates/main/a/apache2/$file
  # The active security archive can retire a package after the next update.
  curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 -fsSL "$archive/$path" -o "$file" ||
    curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 -fsSL "$snapshot/$path" -o "$file"
  set -- "$@" "$file"
done
sha256sum --strict --check checks

# Keep the base image's PHP/Apache configuration. dpkg updates the package
# database and file lists and runs the distribution's signed-package scripts.
DEBIAN_FRONTEND=noninteractive dpkg --force-confold --install "$@"
for pkg in $packages; do
  [ "$(dpkg-query -W -f='${Status} ${Version}' "$pkg")" = "install ok installed $version" ]
done
[ -z "$(dpkg --audit)" ]
apache2ctl -t
