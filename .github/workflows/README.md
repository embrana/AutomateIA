# Github Workflows

## Testing CI Locally

Test GitHub Actions workflows locally using [act](https://nektosact.com/):

```bash
# Test all PR checks
act pull_request

# Test specific job
act pull_request -j nix-flake-validate

# Dry run to see what would execute
act pull_request --dryrun
```

The `.actrc` file configures act to use the appropriate Docker image.



## Agent AI pilot

`agent-ai-pilot.yml` runs `node scripts/verify-agent-ai.mjs --output NEW_DIRECTORY` on Ubuntu, macOS and Windows with Node 20 and Python 3.12. It includes runtime/configuration and archive/closeout tests, the native CLI path test, verification-runner tests, offline mock evaluations, strict specs and diagram synchronization. Every platform uploads its report, source-input fingerprint, test JSON and step logs, including partial results on failure.

A passing platform report does not certify the others. Close AIC-01/2.7 only after all three native reports pass with matching v2 source fingerprints (reviewed Planning fixtures are hashed byte-for-byte and checked out as LF) and no skipped tests. The local macOS report uses Node 22 and does not certify CI Node 20. [Evidence and remaining work](../../docs/agentic-runtime/AIC-01-TASK-2.7-VERIFICATION.md).
