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
- **Agents see names and rough distances, never coordinates**, as the director does (ADR 0013).
- **A delete needs `confirm: true`**, and every change has its Undo.
- Changes carry the source `agent`.

## Options considered

- **Python with FastMCP, as Mayfly does.** It would need a second copy of the engine in Python, and two copies drift apart.
- **MCP inside the Django process.** The same problem, and streaming holds a worker.
- **OAuth.** Right for many users. Blip has one.

## Consequences

One more small container. Agents and the screen can never disagree. Harder: a change of the engine changes both.

## Reopen if

More than one person uses an installation, or a client asks for OAuth.
