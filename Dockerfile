# Tablefolk on your own computer, in one lightweight container:
#
#   docker run --rm -p 127.0.0.1:8000:8000 runvnc/tablefolk
#   # then open http://localhost:8000/
#
# Build locally:
#   docker build -t runvnc/tablefolk .
#
# Optional provider keys (the server's own models for building worlds):
#   docker run --rm -p 127.0.0.1:8000:8000 --env-file .env runvnc/tablefolk
#   docker run --rm -p 127.0.0.1:8000:8000 -e OPENROUTER_API_KEY=... runvnc/tablefolk
#
# The server needs no npm packages: Bun runs server/server.js directly, and the
# page's models run in the browser (or connect to a local LLM / image server).
# Inside the container it listens on 0.0.0.0 so the published port reaches it;
# "127.0.0.1:" in -p keeps it to this computer.
FROM oven/bun:1-slim

WORKDIR /app

# Copy large static assets & vendored libs in their own layers so future
# code-only rebuilds and docker pushes reuse them without re-uploading.
COPY assets ./assets
COPY libs ./libs

# Copy the app, server, scenarios, and runtime data (no duplicate copy of assets/libs)
COPY app ./app
COPY server ./server
COPY scenarios ./scenarios
COPY jobs ./jobs
COPY roles ./roles
COPY skills ./skills
COPY llm_js ./llm_js
COPY pocket_tts_min ./pocket_tts_min
COPY registry ./registry
COPY index.html home.js home.css llm.html LICENSE README.md ./

ENV HOST=0.0.0.0 \
    PORT=8000
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:8000/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["bun", "server/server.js", "8000"]
