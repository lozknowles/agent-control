# Experimental Mac Studio inference selection

This opt-in runner uses Agent Control's OpenAICompatibleProviderClient and the
Configuration 11 output schema. It leaves the default provider, frozen suite,
and existing services alone. Run from the repository root, one trial at a time.

## First run

Use native arm64 Node 24, Homebrew and macOS 26.4 or later. Allow space for
both Qwen4-35B-A3B GGUF variants, draft weights and caches. First start can
download tens of GB. [Splash](https://github.com/IncoAI/splash) automatically
pairs supported Qwen4 checkpoints with DFlash2. Record the CLI version and
confirm the draft in startup diagnostics before attributing performance to it.
Model identity checks alone do not verify speculative decoding.

```sh
npm ci
brew install incoai/tap/splash
splash --version
node --import tsx experiments/splash/run.mjs plan
node --import tsx --test experiments/splash/*.test.mjs
node --import tsx experiments/splash/run.mjs compare
```

For the recommended coding qualification start Docker Desktop and run

```sh
docker pull python:3.13-bookworm
AC_REQUIRE_CODING=1 AC_WIDTH=1 node --import tsx experiments/splash/run.mjs serve
```

Each invocation measures fresh candidates sequentially. Splash Q6_K_XL and
Q4_K_M use localhost ports 18761 and 18762, 64K context and up to eight
requests. Only the managed winner is restarted in serve mode. Stop it with
Ctrl-C. Use demo instead of serve to run the local AC11 Python exercise on
the winner and exit. No Codex fallback. The optional AC_REQUIRE_CODING=1
gate runs that same Docker exercise on each candidate before selection.

## Compare additional engines

Start compatible servers separately on 127.0.0.1 with /v1/models and
/v1/chat/completions. Set OMLX_MODEL for port 18763 and/or LLAMA_MODEL for
18764 to their exact served IDs. Use the same Qwen family, comparable
precision, reasoning settings and context. These servers are never stopped.
Watch memory pressure since loaded external models can bias timing.

```sh
OMLX_MODEL=mlx-community/Qwen4-35B-A3B-oQ6e-mtp AC_WIDTH=4 node --import tsx experiments/splash/run.mjs compare
```

Repeat at widths 1, 2, 4 and 8. Copy experiments/splash/result.json before
each rerun. It contains the last report, including failures and the selected
ID. Every candidate must return a valid marker tool call and all 24 structured
code-tracing answers across three timed rounds. Lowest median round duration
wins. Token rates include prompt and network time. Ties favour earlier entries.
The first tool call and optional coding gate are outside the timed rounds.
No eligible engine means no selection. A single survivor is not a comparison.
This short warm-cache screen cannot establish full coding accuracy.

## Run the frozen suite separately

Use a disposable x86 Linux grader following the [suite guide](../../benchmarks/configuration-11/full500/README.md).
Keep serve running. From the Mac forward only the selected port to the
grader over SSH (example for 18761). Replace grader with the SSH host.

```sh
ssh -NT -o ExitOnForwardFailure=yes -R 127.0.0.1:18765:127.0.0.1:18761 grader
```

In the prepared grader checkout, use the printed LOCAL_MODEL exactly.

```sh
cd benchmarks/configuration-11/full500
export LOCAL_URL=http://127.0.0.1:18765/v1
export LOCAL_MODEL=unsloth/Qwen4-35B-A3B-GGUF:UD-Q6_K_XL
node --import tsx run.mjs --mode local --config 11 --run mac-q6-01 --limit 10
```

Resume with the same settings and --limit 500. Use a unique run name per
configuration. Compare local passes and elapsed time before any deployment.
