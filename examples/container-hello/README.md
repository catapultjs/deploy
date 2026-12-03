# Hello World in a container

A static HTML page served by BusyBox. Catapult builds the image with local Podman, transfers it over SSH and starts it with Podman on the server.

From this directory, copy `deploy.config.example.json` to `deploy.config.json`, then replace `SSH_USER` and `SSH_IP` in `deploy.config.json`. Podman must work for the local user and for the SSH user on the server. The server needs `curl` for the HTTP check.

```sh
cata config:validate
cata deploy:setup
cata deploy -vvv
```

The service listens on port 8787 on the server's loopback interface. To check the response from this directory:

```sh
cata run 'curl -fsS http://127.0.0.1:8787/'
```

The response contains `Hello World`.
