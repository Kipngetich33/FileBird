# Ubuntu desktop stand-in for running BridgeX on Linux (Milestone 12).
#
# Not a product image: it is where the Linux build is installed, smoke-tested
# and packaged. It has what an Ubuntu desktop gives an app — X (here Xvfb), a
# D-Bus session and a Secret Service keyring (gnome-keyring) — plus Node, the
# OpenSSH client tools the tests use, and a Docker client for the test server.
#
# Built and run by scripts/linux-test.mjs; see that file for how.
FROM ubuntu:24.04

ARG NODE_VERSION=24.14.1
ARG DOCKER_VERSION=27.5.1
ENV DEBIAN_FRONTEND=noninteractive

# Electron's runtime libraries (as a .deb's Depends would pull in), the desktop
# services above, and build tools node-gyp may want for optional modules.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl xz-utils git \
      xvfb xauth dbus dbus-x11 gnome-keyring libsecret-1-0 libsecret-tools \
      libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 libxtst6 libdrm2 \
      libatk-bridge2.0-0t64 libxkbcommon0 libcups2t64 libnotify4 xdg-utils \
      openssh-client zsh bash procps lsof psmisc rsync \
      python3 make g++ \
      rpm fakeroot dpkg-dev \
      fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
      | tar -xJ -C /usr/local --strip-components=1 \
    && curl -fsSL "https://download.docker.com/linux/static/stable/x86_64/docker-${DOCKER_VERSION}.tgz" \
      | tar -xz -C /usr/local/bin --strip-components=1 docker/docker

# An ordinary desktop user: Chromium will not start as root without
# --no-sandbox, and the app must run with its sandbox on.
RUN useradd --create-home --shell /bin/bash tester
WORKDIR /home/tester/app
