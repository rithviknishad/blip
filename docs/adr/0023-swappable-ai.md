# 0023. Every AI vendor sits behind an adapter chosen by a setting

Status: Accepted
Date: 2026-12-26

## Context

Prices and quality change monthly. The best vendor for Malayalam may not be the best for text.

## Decision

Three adapters, chosen separately by settings: `BLIP_TEXT_PROVIDER`, `BLIP_STT_PROVIDER` and `BLIP_TTS_PROVIDER`. Each has a fake that needs no key, and tests use only the fakes. Vendor names appear only inside `providers/` and settings. Our own schema is the source of truth, and the server checks every reply. The voice session route tells the browser which listening adapter to load.

## Options considered

- **One vendor for everything.** Less code, but a price change or a weak language means a rewrite.
- **A general library such as LiteLLM or LangChain.** Covers text well, live speech poorly, and adds a large dependency for three small interfaces.
- **A gateway service.** Another party would see every request.

## Evidence

`docs/evidence/phase-0/provider-research.md`, section 8. A test fails if a vendor name appears outside `providers/`. S5 and S2 called the real services through throwaway scripts. **Unverified:** the adapters themselves, which packets 1J, 2A and 2E write.

## Consequences

Trying another vendor is one file and one setting. Harder: features only one vendor has are left unused, or need a common shape first.

## Reopen if

A vendor offers something worth having that cannot fit the three interfaces.
