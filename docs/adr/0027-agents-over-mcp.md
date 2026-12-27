# 0027. Agents talk to Blip over MCP

Status: Accepted
Date: 2026-12-26

## Context

The user wants other AI agents, such as Claude Code, to use Blip. Mayfly, another project of theirs, does this with an MCP server, a key for each agent, and a plugin with a skill.

## Decision

- **An MCP server in TypeScript**, in `mcp/`, over streamable HTTP at `/mcp`. It keeps nothing between two calls.
- **It uses the app's own engine, snapshot and command schemas.** So an agent hears the same statuses and reasons as the screen, and one place says what a command may do (ADR 0006, ADR 0007).
- **It holds no secret.** It passes the agent's key on to the API, which checks it.
- **A key for each agent**, made in the settings, shown once, stored as a hash, ended with one tap. A key may be read only.
- **Agents see names and rough distances, never coordinates, notes or arrivals**, as the director does (ADR 0013). The API leaves them out, and not only the MCP server: an agent that has a key and a shell can ask the API itself.
- **A key opens only the routes that agents need**, listed in `backend/blip/security/agents.py`. It can't change the account or what it can't see. It can ask for the map of a city, only by its name: the server looks that up on the public map and never says which areas are there.
- **A delete needs `confirm: true`**, and every change has its Undo. An Undo can't be undone, so one that takes back something that no agent did needs `confirm: true` too.
- Changes carry the source `agent`. The API sets it for every request with a key.
- **A key outlives a changed password**, and signing out everywhere. Agents run on other machines, and each key is ended by itself with one tap. After a stolen password, look at the list of agents too.

## Options considered

- **Python with FastMCP, as Mayfly does.** It would need a second copy of the engine in Python, and two copies drift apart.
- **MCP inside the Django process.** The same problem, and streaming holds a worker.
- **OAuth.** Right for many users. Blip has one.

## Consequences

One more small container. Agents and the screen can never disagree. Harder: a change of the engine changes both.

## Reopen if

More than one person uses an installation, or a client asks for OAuth.
