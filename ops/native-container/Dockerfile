# AJN staging only: preserve the native rootless Selkies runtime.
# Verified OCI manifests, linux/amd64.
FROM docker.io/cloudflare/cloudflared@sha256:dc11db6ef602e6817b15649c3273ed7f468119fbe90d2879bcac2d2b5b52cf8a AS tunnel
FROM ghcr.io/selkies-project/selkies-egl-desktop@sha256:8407f54395ca80471d35ba30420e90117aeb5efbc285b43f37ef253a5d8fd63d
USER 0
SHELL ["/bin/sh", "-c"]
COPY --from=tunnel --chown=1000:1000 --chmod=755 /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY --chown=1000:1000 --chmod=755 entrypoint.sh /usr/local/bin/ajn-native-entrypoint
COPY --chown=1000:1000 --chmod=755 tunnel-run.sh /etc/service/ajn-tunnel/run
# Keep rootless apt ownership as shipped by Selkies. Only package diagnostics.
RUN selkies-privileged-files release
USER 1000
SHELL ["/usr/bin/fakeroot","--","/bin/sh","-c"]
RUN apt-get update && apt-get install --no-install-recommends -y ffmpeg vulkan-tools && apt-get clean && rm -rf /var/lib/apt/lists/*
USER 0
SHELL ["/bin/sh","-c"]
RUN selkies-privileged-files restore
USER 1000
WORKDIR /home/ubuntu
ENV HOME=/home/ubuntu USER=ubuntu SHELL=/bin/bash
ENTRYPOINT ["/usr/local/bin/ajn-native-entrypoint"]
