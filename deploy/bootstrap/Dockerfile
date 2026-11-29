FROM moby/buildkit:v0.27.0 AS buildkit
FROM rancher/k3s:v1.35.9-k3s1 AS k3s
FROM alpine/helm:3.19.0 AS helm
FROM alpine:3.23
RUN apk add --no-cache ca-certificates curl jq openssl
COPY --from=buildkit /usr/bin/buildctl /usr/local/bin/buildctl
COPY --from=k3s /bin/k3s /usr/local/bin/k3s
COPY --from=helm /usr/bin/helm /usr/local/bin/helm
RUN ln -s /usr/local/bin/k3s /usr/local/bin/kubectl
COPY deploy/bootstrap/run.sh /usr/local/bin/atlas-bootstrap
WORKDIR /source
ENTRYPOINT ["/bin/sh", "/usr/local/bin/atlas-bootstrap"]
