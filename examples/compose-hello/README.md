# Hello World with Compose

A static HTML page served by BusyBox. Catapult builds the image with local Podman, transfers it over SSH and starts the web service with Compose on the server.

From this directory, copy `deploy.config.example.json` to `deploy.config.json` and replace `SSH_USER` and `SSH_IP`. Podman must work for your local user and the SSH user on the server. On the server, `podman compose version` must succeed and `curl` must be available for the HTTP check.

```sh
cp deploy.config.example.json deploy.config.json
# Fill in the SSH user and IP in deploy.config.json before continuing.
cata config:validate
cata deploy:setup
cata deploy -vvv
```

Check the HTTP response from the example directory:

```sh
cata run 'curl -fsS http://127.0.0.1:8788/'
```

The response contains `Hello World`. The service binds to loopback on port 8788, so it can run alongside the `container-hello` example.
