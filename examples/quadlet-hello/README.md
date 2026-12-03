# Hello World with Quadlet

A static HTML page served by BusyBox. Catapult builds the image with local Podman, transfers it over SSH and installs a Quadlet unit on the server.

From this directory, copy `deploy.config.example.json` to `deploy.config.json` and replace `SSH_USER` and `SSH_IP`. The server needs Podman with Quadlet, systemd, cgroups v2 and `curl`. For rootless deployments, the SSH user's systemd manager must be reachable and linger must be enabled.

```sh
cp deploy.config.example.json deploy.config.json
# Fill in the SSH user and IP in deploy.config.json before continuing.
cata config:validate
cata deploy:setup
cata deploy -vvv
```

Check the HTTP response from the example directory:

```sh
cata run 'curl -fsS http://127.0.0.1:8789/'
```

The response contains `Hello World`. Port 8789 is bound to the server's loopback interface and can be used alongside the other Hello World examples.

To stop the service or uninstall its Quadlet unit, run the corresponding task:

```sh
cata task quadlet:stop --host staging
cata task quadlet:uninstall --host staging
```
