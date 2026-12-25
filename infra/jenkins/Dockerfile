FROM docker:29-cli AS docker
FROM ghcr.io/astral-sh/uv:latest AS uv
FROM jenkins/jenkins:lts-jdk21
USER root
RUN apt-get update && apt-get install -y --no-install-recommends rsync openssh-client build-essential libxml2-dev libxslt1-dev zlib1g-dev && rm -rf /var/lib/apt/lists/*
COPY --from=docker /usr/local/bin/docker /usr/local/bin/docker
COPY --from=uv /uv /usr/local/bin/uv
COPY github_known_hosts /usr/local/share/github_known_hosts
COPY --chmod=755 entrypoint.sh /usr/local/bin/entrypoint.sh
COPY casc.yaml /usr/local/share/casc.yaml
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
USER jenkins
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
