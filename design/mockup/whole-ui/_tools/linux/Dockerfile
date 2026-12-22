FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
  libwebkit2gtk-4.1-0 gir1.2-webkit2-4.1 python3-gi gir1.2-gtk-3.0 xvfb x11-utils x11-xserver-utils \
  libxdamage1 imagemagick picom feh dbus-x11 libgl1-mesa-dri procps > /tmp/apt.log 2>&1 || (tail -20 /tmp/apt.log; exit 1)
RUN dpkg-query -W -f '${Package} ${Version}\n' libwebkit2gtk-4.1-0 libgtk-3-0
