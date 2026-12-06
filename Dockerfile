# Tablefolk on your own computer, in one container (no docker compose):
#
#   docker build -t tablefolk .
#   docker run --rm -p 127.0.0.1:8000:8000 tablefolk        # then open http://localhost:8000/
#
# Optional provider keys (the server's own models for building worlds):
#   docker run --rm -p 127.0.0.1:8000:8000 --env-file .env tablefolk
#   docker run --rm -p 127.0.0.1:8000:8000 -e OPENROUTER_API_KEY=... tablefolk
#
# The server needs no packages: Bun runs server/server.js as it is, and the
# page's models run in the browser. Inside the container it listens on every
# interface (HOST=0.0.0.0) so the published port reaches it; "127.0.0.1:" in
# -p keeps it to this computer (the server spends your key for visitors).
# Requests through Docker's port arrive from the bridge, not loopback, so the
# page treats you as a visitor; the admin page's password is made up on the
# first start and written to /app/.admin/ (docker logs shows where).
FROM oven/bun:1.4.3

WORKDIR /app
COPY . .

ENV HOST=0.0.0.0 \
    PORT=8000
EXPOSE 8000

CMD ["bun", "server/server.js", "8000"]
