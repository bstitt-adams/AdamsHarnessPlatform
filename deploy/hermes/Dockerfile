# Hermes Agent + Adams bootstrap (cron scripts, config seed, repo workspace)
FROM nousresearch/hermes-agent:latest

USER root

# GitHub CLI for the branch/PR workflow
RUN set -eux; \
    mkdir -p -m 755 /etc/apt/keyrings; \
    curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg; \
    chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg; \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends gh; \
    rm -rf /var/lib/apt/lists/*

# git authenticates to github.com with $GITHUB_TOKEN (no token written to disk)
RUN git config --system credential.https://github.com.helper \
      '!f() { [ -n "$GITHUB_TOKEN" ] && echo username=x-access-token && echo "password=$GITHUB_TOKEN"; }; f'

# Azure Files (SMB) refuses AF_UNIX sockets with EACCES, not EOPNOTSUPP, so the gateway's
# "socket unsupported here -> use a private temp-dir socket" fallback never fired and the
# gateway aborted with "control listener unavailable". Treat EACCES/EPERM the same way.
RUN set -eux; f=/opt/hermes/gateway/control_socket.py; \
    sed -i 's/_SOCKET_UNSUPPORTED_ERRNOS = frozenset({errno.EOPNOTSUPP, errno.ENOTSUP})/_SOCKET_UNSUPPORTED_ERRNOS = frozenset({errno.EOPNOTSUPP, errno.ENOTSUP, errno.EACCES, errno.EPERM})/' "$f"; \
    grep -q 'errno.ENOTSUP, errno.EACCES, errno.EPERM' "$f"

COPY scripts/ /opt/adams/scripts/
COPY cont-init.d/ /etc/cont-init.d/
RUN chmod 0755 /etc/cont-init.d/03-adams-bootstrap /opt/adams/scripts/*.sh

# Keep the upstream entrypoint (s6-overlay); it drops privileges itself.
CMD ["gateway", "run"]
