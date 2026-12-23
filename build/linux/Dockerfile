# Builds the Linux release from macOS or Windows. `make linux` uses this;
# by hand: docker build -t ideator-linux build/linux
#           docker run --rm -v "$PWD":/src ideator-linux make binary linux-package OUT=bin/linux/ideator
FROM golang:1.27-trixie

# Wails needs GTK 4.14 or newer, which Debian 13 ships.
RUN apt-get update && apt-get install -y --no-install-recommends \
      pkg-config gcc libc6-dev libgtk-4-dev libwebkitgtk-6.0-dev libx11-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
